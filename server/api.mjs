import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PLANS, ROOT_DIR, createConfig, createStoreConfigManager } from './lib/config.mjs';
import { createMailer } from './lib/mailer.mjs';
import { createRateLimiter } from './lib/rateLimit.mjs';
import { createReleaseService } from './lib/releases.mjs';
import {
  HttpError,
  canonicalizeEmail,
  generateLicenseKey,
  generateReferralCode,
  isAllowedNativeCallback,
  parseBearer,
  sendJson,
  setSecurityHeaders,
  verifySandboxToken,
} from './lib/security.mjs';
import { createStoreRepo, verifyFirebaseIdToken } from './lib/storage.mjs';
import { handleAdminRoute } from './routes/admin.mjs';
import { handleAuthRoute } from './routes/auth.mjs';
import { handleBillingRoute } from './routes/billing.mjs';
import { handleUserRoute } from './routes/user.mjs';
import { createLicenseService, isLicenseActive } from './services/licensing.mjs';

export {
  PLANS,
  canonicalizeEmail,
  generateLicenseKey,
  generateReferralCode,
  isAllowedNativeCallback,
  isLicenseActive,
};

function serveStaticDist(req, res, pathname) {
  const distDir = path.join(ROOT_DIR, 'dist');
  if (req.method !== 'GET' || !fs.existsSync(distDir)) return false;
  const cleanRel = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
  const target = path.resolve(distDir, cleanRel);
  const isInsideDist = target === distDir || target.startsWith(distDir + path.sep);
  if (!isInsideDist) {
    sendJson(res, 403, { error: 'Forbidden' });
    return true;
  }
  const filePath = fs.existsSync(target) && fs.statSync(target).isFile()
    ? target
    : path.join(distDir, 'index.html');
  const ext = path.extname(filePath);
  const mime = {
    '.html': 'text/html; charset=utf-8',
    '.js': 'text/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.svg': 'image/svg+xml',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.webp': 'image/webp',
    '.woff2': 'font/woff2',
    '.json': 'application/json',
    '.txt': 'text/plain; charset=utf-8',
  }[ext] || 'application/octet-stream';
  setSecurityHeaders(res, false);
  res.writeHead(200, { 'Content-Type': mime });
  fs.createReadStream(filePath).pipe(res);
  return true;
}

export function createStoreHandler(configOverrides = {}) {
  const cfg = createConfig(configOverrides);
  const repo = createStoreRepo(cfg);
  const storeCfg = createStoreConfigManager(cfg, repo);

  const lockQueue = new Map();
  function withLock(key, fn) {
    const prev = lockQueue.get(key) || Promise.resolve();
    const run = prev.catch(() => {}).then(fn);
    const tracked = run.finally(() => {
      if (lockQueue.get(key) === tracked) lockQueue.delete(key);
    });
    lockQueue.set(key, tracked);
    return tracked;
  }

  async function verifyTokenString(token) {
    if (!token) return null;
    if (token.startsWith('sbx.') && cfg.sandboxMode) {
      const payload = verifySandboxToken(cfg.tokenSecret, token);
      if (!payload?.uid) return null;
      return {
        uid: payload.uid,
        email: payload.email || '',
        emailVerified: payload.emailVerified !== false,
        authTimeSec: Number(payload.authTimeSec || 0),
        mode: 'sandbox',
        token,
      };
    }
    const fbUser = await verifyFirebaseIdToken(cfg, token);
    if (!fbUser) return null;
    return { ...fbUser, mode: 'firebase', token };
  }

  async function authenticateRequest(req) {
    return verifyTokenString(parseBearer(req));
  }

  const rateLimiter = createRateLimiter(cfg, repo, withLock);
  const mailer = createMailer(cfg, repo);
  const licensing = createLicenseService(cfg, repo, storeCfg, rateLimiter, withLock);
  const releases = createReleaseService(cfg, {
    authenticateRequest,
    getLicenseForUser: licensing.getLicenseForUser,
    isLicenseActive,
  });

  const routeCtx = {
    cfg,
    repo,
    storeCfg,
    mailer,
    rateLimiter,
    licensing,
    releases,
    withLock,
    verifyTokenString,
    authenticateRequest,
    isLicenseActive,
  };
  const routeAuth = handleAuthRoute(routeCtx);
  const routeUser = handleUserRoute(routeCtx);
  const routeAdmin = handleAdminRoute(routeCtx);
  const routeBilling = handleBillingRoute(routeCtx);

  return async function handler(req, res) {
    const rawUrlPath = String(req.url || '/').split('?')[0].split('#')[0];
    let decodedRawPath = rawUrlPath;
    try {
      decodedRawPath = decodeURIComponent(rawUrlPath);
    } catch {
      return sendJson(res, 400, { error: 'Malformed request path.' });
    }
    if (/(^|[\\/])\.\.([\\/]|$)/.test(rawUrlPath) || /(^|[\\/])\.\.([\\/]|$)/.test(decodedRawPath)) {
      setSecurityHeaders(res, false);
      return sendJson(res, 403, { error: 'Forbidden' });
    }

    const reqHost = req.headers['x-forwarded-host'] || req.headers.host || '127.0.0.1';
    const url = new URL(req.url || '/', `https://${reqHost}`);
    const pathname = url.pathname;

    const reqOrigin = String(req.headers.origin || '').trim().replace(/\/$/, '');
    const sameOriginHttps = `https://${reqHost}`;
    const sameOriginHttp = !cfg.isVercelProd ? `http://${reqHost}` : '';
    const originAllowed = Boolean(
      reqOrigin &&
      (cfg.allowedOrigins.has(reqOrigin) || reqOrigin === sameOriginHttps || (sameOriginHttp && reqOrigin === sameOriginHttp))
    );

    if (originAllowed) {
      res.setHeader('Access-Control-Allow-Origin', reqOrigin);
      res.setHeader('Access-Control-Allow-Credentials', 'true');
      res.setHeader('Vary', 'Origin');
    }
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Admin-Secret, X-Admin-Session');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');

    if (req.method === 'OPTIONS') {
      setSecurityHeaders(res, true);
      if (reqOrigin && !originAllowed) {
        res.writeHead(403);
        res.end();
        return;
      }
      res.writeHead(204);
      res.end();
      return;
    }

    try {
      if (await routeAuth(req, res, pathname, reqOrigin, originAllowed) !== false) return;
      if (await routeUser(req, res, pathname, url, reqOrigin, originAllowed) !== false) return;
      if (await routeAdmin(req, res, pathname, url, reqOrigin, originAllowed) !== false) return;
      if (await routeBilling(req, res, pathname) !== false) return;
      if (serveStaticDist(req, res, pathname)) return;

      return sendJson(res, 404, { error: 'Not found' });
    } catch (err) {
      if (err instanceof HttpError) {
        return sendJson(res, err.statusCode, { error: err.message, ...(err.code ? { code: err.code } : {}) });
      }
      console.error('[store-api]', pathname, err?.message || err);
      return sendJson(res, 500, { error: cfg.isVercelProd ? 'Internal server error' : (err?.message || 'Internal server error') });
    }
  };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const cfg = createConfig();
  const server = http.createServer(createStoreHandler());
  server.listen(cfg.port, '127.0.0.1', () => {
    console.log(`BingeIt Store API listening on http://127.0.0.1:${cfg.port} (sandboxMode=${cfg.sandboxMode})`);
  });
}
