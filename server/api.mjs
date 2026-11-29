import http from 'node:http';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const DATA_DIR = process.env.VERCEL ? path.join(os.tmpdir(), 'nm-store') : path.join(__dirname, '.data');
const STORE_PATH = path.join(DATA_DIR, 'store.json');
const EPHEMERAL_FALLBACK_SECRET = crypto.randomBytes(32).toString('hex');

const VALID_UID_RE = /^[A-Za-z0-9_-]{6,128}$/;
const VALID_RZP_ORDER_RE = /^order_[A-Za-z0-9]{6,40}$/;
const VALID_RZP_PAY_RE = /^pay_[A-Za-z0-9]{6,40}$/;
const VALID_HEX64_RE = /^[0-9a-f]{64}$/i;

class HttpError extends Error {
  constructor(statusCode, message) {
    super(message);
    this.statusCode = statusCode;
  }
}

function loadDotEnv() {
  for (const name of ['.env.local', '.env']) {
    const p = path.join(ROOT_DIR, name);
    if (!fs.existsSync(p)) continue;
    for (const rawLine of fs.readFileSync(p, 'utf8').split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line || line.startsWith('#')) continue;
      const eq = line.indexOf('=');
      if (eq <= 0) continue;
      const k = line.slice(0, eq).trim();
      const v = line.slice(eq + 1).trim().replace(/^["']|["']$/g, '');
      if (!(k in process.env)) process.env[k] = v;
    }
  }
}

loadDotEnv();

export const PLANS = {
  personal: {
    id: 'personal',
    name: 'Annual License',
    priceInr: 69,
    priceUsd: 1,
    durationDays: 365,
    billingCycle: '1 Year',
    maxDevices: 3,
    summary: 'Full access for 1 year across macOS, Windows, and Android.',
    features: [
      'macOS Universal, Windows x64/x86 & Android APK',
      'Valid for 1 full year (365 days) · up to 3 devices',
      'Signed v3.6+ app updates & ad-free streaming',
      'Instant Razorpay UPI, cards & netbanking activation',
    ],
  },
};

function deriveTokenSecret(env, serviceAccount, razorpayKeySecret) {
  const explicit = (env.STORE_TOKEN_SECRET || '').trim();
  if (explicit.length >= 16) return explicit;
  const seed = serviceAccount?.private_key || razorpayKeySecret || (env.GITHUB_TOKEN || '').trim();
  if (seed) {
    return crypto.createHmac('sha256', seed).update('nm-store-token-v1').digest('hex');
  }
  return EPHEMERAL_FALLBACK_SECRET;
}

export function createConfig(overrides = {}) {
  const env = { ...process.env, ...overrides };
  const firebaseApiKey = (env.VITE_FIREBASE_API_KEY || env.FIREBASE_API_KEY || '').trim();
  const firebaseProjectId = (env.VITE_FIREBASE_PROJECT_ID || env.FIREBASE_PROJECT_ID || '').trim();
  const serviceAccountRaw = (env.FIREBASE_SERVICE_ACCOUNT_JSON || '').trim();
  let serviceAccount = null;
  if (serviceAccountRaw) {
    try {
      serviceAccount = JSON.parse(serviceAccountRaw);
    } catch {
      serviceAccount = null;
    }
  }
  const razorpayKeyId = (env.RAZORPAY_KEY_ID || env.VITE_RAZORPAY_KEY_ID || '').trim();
  const razorpayKeySecret = (env.RAZORPAY_KEY_SECRET || '').trim();
  const stripeSecretKey = (env.STRIPE_SECRET_KEY || '').trim();
  const isVercelProd = env.VERCEL_ENV === 'production';
  const sandboxMode = isVercelProd
    ? false
    : String(env.ALLOW_SANDBOX_MODE ?? (!firebaseApiKey ? 'true' : 'false')).toLowerCase() === 'true';

  const allowedOrigins = new Set();
  for (const candidate of [
    env.APP_ORIGIN,
    env.VERCEL_URL ? `https://${env.VERCEL_URL}` : '',
    env.VERCEL_BRANCH_URL ? `https://${env.VERCEL_BRANCH_URL}` : '',
    env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${env.VERCEL_PROJECT_PRODUCTION_URL}` : '',
    ...(isVercelProd ? [] : ['http://localhost:5173', 'http://127.0.0.1:8787', 'http://localhost:8787']),
  ]) {
    const clean = String(candidate || '').trim().replace(/\/$/, '');
    if (clean) allowedOrigins.add(clean);
  }

  const githubRepo = (env.GITHUB_REPO || 'Wroughtline/bingeIt').trim();
  const githubReleaseTag = (env.GITHUB_RELEASE_TAG || 'latest').trim();
  const githubApiBase = (env.GITHUB_API_BASE || 'https://api.github.com').replace(/\/$/, '');
  const githubToken = (env.GITHUB_TOKEN || '').trim();
  const enableLiveReleaseLookup = Boolean(
    githubToken ||
    env.GITHUB_API_BASE ||
    env.VERCEL ||
    String(env.GITHUB_RELEASE_DISCOVERY || '').toLowerCase() === 'true'
  );

  return {
    port: Number(env.PORT || 8787),
    appOrigin: (env.APP_ORIGIN || 'http://localhost:5173').replace(/\/$/, ''),
    allowedOrigins,
    isVercelProd,
    isVercel: Boolean(env.VERCEL),
    releasesBase: (env.GITHUB_RELEASES_BASE || `https://github.com/${githubRepo}/releases/latest/download`).replace(/\/$/, ''),
    hasCustomReleasesBase: Boolean(env.GITHUB_RELEASES_BASE),
    githubToken,
    githubRepo,
    githubReleaseTag,
    githubApiBase,
    enableLiveReleaseLookup,
    razorpayApiBase: (env.RAZORPAY_API_BASE || 'https://api.razorpay.com').replace(/\/$/, ''),
    firebaseApiKey,
    firebaseProjectId,
    serviceAccount,
    razorpayKeyId,
    razorpayKeySecret,
    razorpayWebhookSecret: (env.RAZORPAY_WEBHOOK_SECRET || '').trim(),
    stripeSecretKey,
    stripeWebhookSecret: (env.STRIPE_WEBHOOK_SECRET || '').trim(),
    sandboxMode,
    storeFile: env.STORE_FILE || STORE_PATH,
    tokenSecret: deriveTokenSecret(env, serviceAccount, razorpayKeySecret),
    tokenSecretConfigured: Boolean((env.STORE_TOKEN_SECRET || '').trim().length >= 16),
  };
}

function loadStore(storeFile) {
  try {
    if (fs.existsSync(storeFile)) {
      const parsed = JSON.parse(fs.readFileSync(storeFile, 'utf8'));
      return {
        users: parsed.users || {},
        licenses: parsed.licenses || {},
        processedOrders: parsed.processedOrders || {},
      };
    }
  } catch {
    // ignore corrupt cache and recover empty store
  }
  return { users: {}, licenses: {}, processedOrders: {} };
}

function saveStore(storeFile, data) {
  fs.mkdirSync(path.dirname(storeFile), { recursive: true });
  const tmp = `${storeFile}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2));
  fs.renameSync(tmp, storeFile);
}

function timingSafeHexEqual(a, b) {
  if (!a || !b || a.length !== b.length) return false;
  return crypto.timingSafeEqual(Buffer.from(a, 'utf8'), Buffer.from(b, 'utf8'));
}

function signHmac(secret, payload) {
  return crypto.createHmac('sha256', secret).update(payload).digest('hex');
}

export function generateLicenseKey() {
  const bytes = crypto.randomBytes(8).toString('hex').toUpperCase();
  return `BI-${bytes.slice(0, 4)}-${bytes.slice(4, 8)}-${bytes.slice(8, 12)}-${bytes.slice(12, 16)}`;
}

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

function verifyPassword(password, stored) {
  const [salt, expected] = String(stored || '').split(':');
  if (!salt || !expected) return false;
  const actual = crypto.scryptSync(password, salt, 64).toString('hex');
  return timingSafeHexEqual(actual, expected);
}

function issueSandboxToken(secret, payloadObj) {
  const body = Buffer.from(JSON.stringify(payloadObj)).toString('base64url');
  const sig = crypto.createHmac('sha256', secret).update(body).digest('base64url');
  return `sbx.${body}.${sig}`;
}

function verifySandboxToken(secret, token) {
  if (!token || !token.startsWith('sbx.')) return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [, body, sig] = parts;
  const expected = crypto.createHmac('sha256', secret).update(body).digest('base64url');
  if (!timingSafeHexEqual(sig, expected)) return null;
  try {
    const decoded = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
    if (decoded.exp && Date.now() > decoded.exp) return null;
    return decoded;
  } catch {
    return null;
  }
}

async function verifyFirebaseIdToken(cfg, idToken) {
  if (!cfg.firebaseApiKey || !idToken || idToken.length > 8192) return null;
  const res = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(cfg.firebaseApiKey)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ idToken }),
  });
  if (!res.ok) return null;
  const data = await res.json();
  const user = data?.users?.[0];
  if (!user?.localId || user.disabled === true || !VALID_UID_RE.test(user.localId)) return null;
  return {
    uid: user.localId,
    email: user.email || '',
    displayName: user.displayName || '',
  };
}

async function getGoogleAccessToken(serviceAccount) {
  if (!serviceAccount?.client_email || !serviceAccount?.private_key) return null;
  const now = Math.floor(Date.now() / 1000);
  const header = Buffer.from(JSON.stringify({ alg: 'RS256', typ: 'JWT' })).toString('base64url');
  const claim = Buffer.from(JSON.stringify({
    iss: serviceAccount.client_email,
    scope: 'https://www.googleapis.com/auth/datastore',
    aud: 'https://oauth2.googleapis.com/token',
    iat: now,
    exp: now + 3600,
  })).toString('base64url');
  const signer = crypto.createSign('RSA-SHA256');
  signer.update(`${header}.${claim}`);
  const signature = signer.sign(serviceAccount.private_key, 'base64url');
  const assertion = `${header}.${claim}.${signature}`;

  const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion,
    }),
  });
  if (!tokenRes.ok) {
    throw new Error(`Failed to mint Google OAuth token (${tokenRes.status})`);
  }
  const tokenJson = await tokenRes.json();
  return tokenJson.access_token;
}

function toFirestoreFields(record) {
  const fields = {};
  for (const [k, v] of Object.entries(record)) {
    if (typeof v === 'boolean') fields[k] = { booleanValue: v };
    else if (typeof v === 'number') fields[k] = { integerValue: String(Math.trunc(v)) };
    else if (v != null) fields[k] = { stringValue: String(v) };
  }
  return { fields };
}

function fromFirestoreDoc(doc) {
  const fields = doc?.fields;
  if (!fields) return null;
  const out = {};
  for (const [k, v] of Object.entries(fields)) {
    if ('stringValue' in v) out[k] = v.stringValue;
    else if ('booleanValue' in v) out[k] = v.booleanValue;
    else if ('integerValue' in v) out[k] = Number(v.integerValue);
  }
  return out;
}

async function writeFirestoreDoc(cfg, collection, docId, record) {
  if (!cfg.firebaseProjectId || !cfg.serviceAccount) return false;
  const accessToken = await getGoogleAccessToken(cfg.serviceAccount);
  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(cfg.firebaseProjectId)}/databases/(default)/documents/${encodeURIComponent(collection)}/${encodeURIComponent(docId)}`;
  const res = await fetch(url, {
    method: 'PATCH',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(toFirestoreFields(record)),
  });
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Firestore write failed (${res.status}): ${errText}`);
  }
  return true;
}

async function readFirestoreAdminDoc(cfg, collection, docId) {
  if (!cfg.firebaseProjectId || !cfg.serviceAccount) return null;
  const accessToken = await getGoogleAccessToken(cfg.serviceAccount);
  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(cfg.firebaseProjectId)}/databases/(default)/documents/${encodeURIComponent(collection)}/${encodeURIComponent(docId)}`;
  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!res.ok) return null;
  return fromFirestoreDoc(await res.json());
}

async function readFirestoreLicense(cfg, uid, bearerToken) {
  if (!cfg.firebaseProjectId || !bearerToken) return null;
  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(cfg.firebaseProjectId)}/databases/(default)/documents/licenses/${encodeURIComponent(uid)}`;
  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${bearerToken}` },
  });
  if (!res.ok) return null;
  const json = await res.json();
  return fromFirestoreDoc(json);
}

export function isLicenseActive(lic) {
  if (!lic) return false;
  const flag = lic.status === 'active' || lic.licensed === true;
  if (!flag) return false;
  if (lic.expiresAt) {
    const expMs = Date.parse(lic.expiresAt);
    if (!Number.isFinite(expMs) || expMs <= Date.now()) return false;
  }
  return true;
}

function setSecurityHeaders(res, isApi = false) {
  res.setHeader('Strict-Transport-Security', 'max-age=63072000; includeSubDomains; preload');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), browsing-topics=()');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
  if (isApi) {
    res.setHeader('Cache-Control', 'private, no-store, max-age=0');
    res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  }
}

function parseBearer(req) {
  const auth = req.headers.authorization || '';
  if (!auth.toLowerCase().startsWith('bearer ')) return '';
  return auth.slice(7).trim();
}

function sendJson(res, status, data) {
  const payload = JSON.stringify(data);
  setSecurityHeaders(res, true);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
  });
  res.end(payload);
}

function readRawBody(req, maxBytes = 1024 * 1024) {
  if (Buffer.isBuffer(req.body)) {
    if (req.body.length > maxBytes) return Promise.reject(new HttpError(413, 'Request payload too large'));
    return Promise.resolve(req.body);
  }
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > maxBytes) {
        reject(new HttpError(413, 'Request payload too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

function parseJsonSafe(buf) {
  try {
    return JSON.parse(buf.toString('utf8') || '{}');
  } catch {
    return null;
  }
}

export function createStoreHandler(configOverrides = {}) {
  const cfg = createConfig(configOverrides);

  async function authenticateRequest(req) {
    const token = parseBearer(req);
    if (!token) return null;
    if (token.startsWith('sbx.') && cfg.sandboxMode) {
      const payload = verifySandboxToken(cfg.tokenSecret, token);
      if (!payload?.uid) return null;
      return { uid: payload.uid, email: payload.email || '', mode: 'sandbox', token };
    }
    const fbUser = await verifyFirebaseIdToken(cfg, token);
    if (!fbUser) return null;
    return { ...fbUser, mode: 'firebase', token };
  }

  async function getLicenseForUser(user) {
    if (!user) return null;
    if (user.mode === 'firebase' && cfg.firebaseProjectId) {
      const remote = await readFirestoreLicense(cfg, user.uid, user.token);
      if (remote) return remote;
      if (cfg.serviceAccount) {
        const adminRemote = await readFirestoreAdminDoc(cfg, 'licenses', user.uid);
        if (adminRemote) return adminRemote;
      }
    }
    const store = loadStore(cfg.storeFile);
    return store.licenses[user.uid] || null;
  }

  async function razorpayRequest(method, apiPath, bodyObj = null) {
    const authHeader = Buffer.from(`${cfg.razorpayKeyId}:${cfg.razorpayKeySecret}`).toString('base64');
    const res = await fetch(`${cfg.razorpayApiBase}${apiPath}`, {
      method,
      headers: {
        Authorization: `Basic ${authHeader}`,
        ...(bodyObj ? { 'Content-Type': 'application/json' } : {}),
      },
      ...(bodyObj ? { body: JSON.stringify(bodyObj) } : {}),
    });
    const data = await res.json().catch(() => ({}));
    return { ok: res.ok, status: res.status, data };
  }

  async function activateLicense({ uid, email, planId, provider, orderId, paymentId }) {
    if (!VALID_UID_RE.test(String(uid || ''))) {
      throw new HttpError(400, 'Invalid account identifier.');
    }
    if (!cfg.sandboxMode && !(cfg.serviceAccount && cfg.firebaseProjectId)) {
      throw new HttpError(503, 'FIREBASE_SERVICE_ACCOUNT_JSON is required in production to persist licenses.');
    }

    const plan = PLANS[planId] || PLANS.personal;
    const store = loadStore(cfg.storeFile);

    if (orderId) {
      const existingOrder = (cfg.serviceAccount && cfg.firebaseProjectId)
        ? await readFirestoreAdminDoc(cfg, 'processedOrders', orderId)
        : store.processedOrders[orderId];
      if (existingOrder) {
        if (existingOrder.uid && existingOrder.uid !== uid) {
          throw new HttpError(409, 'This payment order is already linked to a different account.');
        }
        const curLic = (cfg.serviceAccount && cfg.firebaseProjectId)
          ? await readFirestoreAdminDoc(cfg, 'licenses', uid)
          : store.licenses[uid];
        if (curLic) return curLic;
      }
    }

    const existing = (cfg.serviceAccount && cfg.firebaseProjectId)
      ? await readFirestoreAdminDoc(cfg, 'licenses', uid)
      : store.licenses[uid];
    const nowMs = Date.now();
    const prevExpMs = existing?.expiresAt ? Date.parse(existing.expiresAt) : 0;
    const baseMs = Number.isFinite(prevExpMs) && prevExpMs > nowMs ? prevExpMs : nowMs;
    const expiresAt = new Date(baseMs + plan.durationDays * 86400 * 1000).toISOString();
    const nowIso = new Date(nowMs).toISOString();

    const record = {
      uid,
      email: email || existing?.email || '',
      planId: plan.id,
      planName: plan.name,
      status: 'active',
      licensed: true,
      maxDevices: plan.maxDevices,
      licenseKey: existing?.licenseKey || generateLicenseKey(),
      provider,
      orderId: orderId || '',
      paymentId: paymentId || '',
      expiresAt,
      updatedAt: nowIso,
      purchasedAt: existing?.purchasedAt || nowIso,
    };

    if (cfg.serviceAccount && cfg.firebaseProjectId) {
      await writeFirestoreDoc(cfg, 'licenses', uid, record);
      if (orderId) {
        await writeFirestoreDoc(cfg, 'processedOrders', orderId, {
          uid,
          orderId,
          paymentId: paymentId || '',
          planId: plan.id,
          amountInr: plan.priceInr,
          activatedAt: nowIso,
        });
      }
    }

    if (!cfg.isVercel || cfg.sandboxMode) {
      store.licenses[uid] = record;
      if (orderId) store.processedOrders[orderId] = record;
      saveStore(cfg.storeFile, store);
    }
    return record;
  }

  const RELEASE_ARTIFACTS = [
    {
      id: 'macos-dmg',
      platform: 'macOS',
      arch: 'Universal (Apple Silicon + Intel)',
      format: 'DMG Installer',
      filename: 'BingeIt-macOS.dmg',
    },
    {
      id: 'macos-zip',
      platform: 'macOS',
      arch: 'Universal Archive',
      format: 'ZIP App Bundle',
      filename: 'BingeIt-macOS.zip',
    },
    {
      id: 'windows-x64',
      platform: 'Windows',
      arch: 'x86_64 (64-bit)',
      format: 'Portable EXE',
      filename: 'BingeIt-windows-x64.exe',
    },
    {
      id: 'windows-x86',
      platform: 'Windows',
      arch: 'x86 (32-bit)',
      format: 'Portable EXE',
      filename: 'BingeIt-windows-x86.exe',
    },
    {
      id: 'android-apk',
      platform: 'Android',
      arch: 'ARM64 / ARMv7 / x86 Universal',
      format: 'Signed APK',
      filename: 'BingeIt-android.apk',
    },
  ];

  function buildDownloads(cfgObj, dlToken = '', resolvedTag = '') {
    const preferDynamicTag = resolvedTag && resolvedTag !== 'latest' &&
      (!cfgObj.hasCustomReleasesBase || (cfgObj.githubReleaseTag === 'latest' && cfgObj.releasesBase.includes('github.com/')));
    const base = preferDynamicTag
      ? `https://github.com/${cfgObj.githubRepo}/releases/download/${resolvedTag}`
      : cfgObj.releasesBase;
    return RELEASE_ARTIFACTS.map((item) => ({
      ...item,
      url: cfgObj.githubToken && dlToken
        ? `/api/download/${item.id}?dt=${encodeURIComponent(dlToken)}`
        : `${base}/${item.filename}`,
    }));
  }

  async function authorizeDownloadRequest(req, url) {
    const dt = url.searchParams.get('dt');
    if (dt !== null) {
      const payload = verifySandboxToken(cfg.tokenSecret, dt);
      if (!payload || payload.kind !== 'download' || !payload.uid) {
        return { errorStatus: 403, error: 'Invalid or expired download link.' };
      }
      return { uid: payload.uid };
    }
    const user = await authenticateRequest(req);
    if (!user) return { errorStatus: 401, error: 'Sign in required to download builds.' };
    const lic = await getLicenseForUser(user);
    if (!isLicenseActive(lic)) {
      return { errorStatus: 403, error: 'Active 1-year BingeIt license required before downloading builds.' };
    }
    return { uid: user.uid };
  }

  let releaseCache = { key: '', exp: 0, value: null };
  const RELEASE_CACHE_TTL_MS = 5 * 60 * 1000;

  async function fetchTargetGithubRelease(tagName) {
    const ghHeaders = {
      Accept: 'application/vnd.github+json',
      'User-Agent': 'BingeIt-Store',
    };
    if (cfg.githubToken) {
      ghHeaders.Authorization = `Bearer ${cfg.githubToken}`;
    }
    const relPath = !tagName || tagName === 'latest'
      ? 'latest'
      : `tags/${encodeURIComponent(tagName)}`;
    const relRes = await fetch(`${cfg.githubApiBase}/repos/${cfg.githubRepo}/releases/${relPath}`, {
      headers: ghHeaders,
      signal: AbortSignal.timeout(4000),
    });
    if (relRes.ok) {
      return { ok: true, release: await relRes.json() };
    }
    if ((!tagName || tagName === 'latest') && relRes.status === 404) {
      const listRes = await fetch(`${cfg.githubApiBase}/repos/${cfg.githubRepo}/releases?per_page=1`, {
        headers: ghHeaders,
        signal: AbortSignal.timeout(4000),
      });
      if (listRes.ok) {
        const list = await listRes.json();
        const first = Array.isArray(list) ? list.find((r) => r && !r.draft) || list[0] : null;
        if (first?.tag_name) return { ok: true, release: first };
      }
    }
    if (!cfg.githubToken && (!tagName || tagName === 'latest') && cfg.githubApiBase === 'https://api.github.com') {
      try {
        const redir = await fetch(`https://github.com/${cfg.githubRepo}/releases/latest`, {
          method: 'HEAD',
          redirect: 'manual',
          headers: { 'User-Agent': 'BingeIt-Store' },
          signal: AbortSignal.timeout(2500),
        });
        const loc = redir.headers.get('location') || '';
        const m = loc.match(/\/releases\/tag\/([^/?#]+)/);
        if (m?.[1]) {
          return { ok: true, release: { tag_name: m[1], name: `BingeIt ${m[1]}`, body: '', assets: [] } };
        }
      } catch {
        // ignore fallback timeout
      }
    }
    return { ok: false, status: relRes.status };
  }

  async function resolveActiveRelease(forceFresh = false) {
    if (!cfg.enableLiveReleaseLookup) {
      const m = cfg.releasesBase.match(/\/download\/([^/]+)$/);
      return { ok: false, tag: m ? m[1] : (cfg.githubReleaseTag !== 'latest' ? cfg.githubReleaseTag : null), release: null };
    }
    const cacheKey = `${cfg.githubRepo}:${cfg.githubReleaseTag}:${cfg.githubApiBase}`;
    if (!forceFresh && releaseCache.key === cacheKey && releaseCache.exp > Date.now() && releaseCache.value) {
      return releaseCache.value;
    }
    try {
      const relOut = await fetchTargetGithubRelease(cfg.githubReleaseTag);
      if (relOut.ok && relOut.release?.tag_name) {
        const result = { ok: true, tag: relOut.release.tag_name, release: relOut.release };
        releaseCache = { key: cacheKey, exp: Date.now() + RELEASE_CACHE_TTL_MS, value: result };
        return result;
      }
      return { ok: false, status: relOut.status || 502, tag: null, release: null };
    } catch {
      return { ok: false, status: 502, tag: null, release: null };
    }
  }

  async function fetchGithubAssetText(asset) {
    if (!asset?.url) return '';
    let assetRes = await fetch(asset.url, {
      headers: {
        Authorization: `Bearer ${cfg.githubToken}`,
        Accept: 'application/octet-stream',
        'User-Agent': 'BingeIt-Store',
      },
      redirect: 'manual',
    });
    if (assetRes.status >= 300 && assetRes.status < 400) {
      const location = assetRes.headers.get('location');
      if (!location) return '';
      assetRes = await fetch(location, {
        headers: { 'User-Agent': 'BingeIt-Store' },
      });
    }
    if (!assetRes.ok) return '';
    return assetRes.text();
  }

  function parseSha256Sums(text) {
    const map = {};
    for (const line of String(text || '').split(/\r?\n/)) {
      const m = line.trim().match(/^([a-f0-9]{64})\s+\*?(.+)$/i);
      if (m) {
        map[m[2].trim()] = m[1].toLowerCase();
      }
    }
    return map;
  }

  function requestOrigin(req) {
    const host = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim();
    if (!host) return cfg.appOrigin || '';
    const protoRaw = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim();
    const proto = protoRaw || (req.socket?.encrypted ? 'https' : (host.startsWith('127.0.0.1') || host.startsWith('localhost') ? 'http' : 'https'));
    return `${proto}://${host}`;
  }

  async function streamGithubAsset(res, artifact) {
    const relOut = await fetchTargetGithubRelease(cfg.githubReleaseTag);
    if (!relOut.ok) {
      return sendJson(res, 502, {
        error: `GitHub release lookup failed (${relOut.status}) for ${cfg.githubRepo}. Verify GITHUB_TOKEN has Contents: Read access to this repository.`,
      });
    }
    const release = relOut.release;
    const asset = (release.assets || []).find((a) => a.name === artifact.filename);
    if (!asset?.url) {
      return sendJson(res, 404, {
        error: `Asset ${artifact.filename} not found in release ${release.tag_name || cfg.githubReleaseTag}.`,
      });
    }
    let assetRes = await fetch(asset.url, {
      headers: {
        Authorization: `Bearer ${cfg.githubToken}`,
        Accept: 'application/octet-stream',
        'User-Agent': 'BingeIt-Store',
      },
      redirect: 'manual',
    });
    if (assetRes.status >= 300 && assetRes.status < 400) {
      const location = assetRes.headers.get('location');
      if (!location) {
        return sendJson(res, 502, { error: `GitHub redirect missing Location header (${assetRes.status}).` });
      }
      assetRes = await fetch(location, {
        headers: { 'User-Agent': 'BingeIt-Store' },
      });
    }
    if (!assetRes.ok || !assetRes.body) {
      return sendJson(res, 502, { error: `Failed to download release asset (${assetRes.status}).` });
    }
    const headers = {
      'Content-Type': assetRes.headers.get('content-type') || 'application/octet-stream',
      'Content-Disposition': `attachment; filename="${artifact.filename}"`,
      'Cache-Control': 'private, no-store, max-age=0',
    };
    setSecurityHeaders(res, true);
    const len = assetRes.headers.get('content-length');
    if (len) headers['Content-Length'] = len;
    res.writeHead(200, headers);
    Readable.fromWeb(assetRes.body).pipe(res);
  }

  return async function handler(req, res) {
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
      res.setHeader('Vary', 'Origin');
    }
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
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
      if (pathname === '/api/health' && req.method === 'GET') {
        const rel = await resolveActiveRelease();
        return sendJson(res, 200, {
          ok: true,
          firebaseConfigured: Boolean(cfg.firebaseApiKey && cfg.firebaseProjectId),
          firestoreAdminConfigured: Boolean(cfg.serviceAccount && cfg.firebaseProjectId),
          razorpayConfigured: Boolean(cfg.razorpayKeyId && cfg.razorpayKeySecret),
          stripeConfigured: Boolean(cfg.stripeSecretKey),
          githubProxyConfigured: Boolean(cfg.githubToken && cfg.githubRepo),
          tokenSecretConfigured: cfg.tokenSecretConfigured,
          latestVersion: rel?.tag || null,
          sandboxMode: cfg.sandboxMode,
          plans: Object.values(PLANS),
        });
      }

      if (pathname === '/api/auth/register' && req.method === 'POST') {
        if (!cfg.sandboxMode) {
          return sendJson(res, 403, { error: 'Use Firebase Auth client SDK when Firebase is configured.' });
        }
        const raw = await readRawBody(req);
        const body = parseJsonSafe(raw);
        const email = String(body?.email || '').trim().toLowerCase();
        const password = String(body?.password || '');
        if (!email.includes('@') || password.length < 6) {
          return sendJson(res, 400, { error: 'Valid email and password (6+ chars) required.' });
        }
        const store = loadStore(cfg.storeFile);
        if (store.users[email]) {
          return sendJson(res, 409, { error: 'Account already exists. Please sign in.' });
        }
        const uid = `usr_${crypto.randomBytes(8).toString('hex')}`;
        store.users[email] = {
          uid,
          email,
          passwordHash: hashPassword(password),
          createdAt: new Date().toISOString(),
        };
        saveStore(cfg.storeFile, store);
        const idToken = issueSandboxToken(cfg.tokenSecret, {
          uid,
          email,
          exp: Date.now() + 7 * 24 * 3600 * 1000,
        });
        return sendJson(res, 201, { uid, email, idToken, mode: 'sandbox' });
      }

      if (pathname === '/api/auth/login' && req.method === 'POST') {
        if (!cfg.sandboxMode) {
          return sendJson(res, 403, { error: 'Use Firebase Auth client SDK when Firebase is configured.' });
        }
        const raw = await readRawBody(req);
        const body = parseJsonSafe(raw);
        const email = String(body?.email || '').trim().toLowerCase();
        const password = String(body?.password || '');
        const store = loadStore(cfg.storeFile);
        const user = store.users[email];
        if (!user || !verifyPassword(password, user.passwordHash)) {
          return sendJson(res, 401, { error: 'Invalid email or password.' });
        }
        const idToken = issueSandboxToken(cfg.tokenSecret, {
          uid: user.uid,
          email: user.email,
          exp: Date.now() + 7 * 24 * 3600 * 1000,
        });
        const license = store.licenses[user.uid] || null;
        return sendJson(res, 200, {
          uid: user.uid,
          email: user.email,
          idToken,
          mode: 'sandbox',
          licensed: isLicenseActive(license),
          license,
        });
      }

      if (pathname === '/api/license' && req.method === 'GET') {
        const user = await authenticateRequest(req);
        if (!user) return sendJson(res, 401, { error: 'Sign in required.' });
        const lic = await getLicenseForUser(user);
        const active = isLicenseActive(lic);
        return sendJson(res, 200, {
          uid: user.uid,
          email: user.email,
          licensed: active,
          license: lic,
        });
      }

      if (pathname === '/api/updates/latest' && req.method === 'GET') {
        const user = await authenticateRequest(req);
        if (!user) return sendJson(res, 401, { error: 'Sign in required to check for updates.' });
        const lic = await getLicenseForUser(user);
        if (!isLicenseActive(lic)) {
          return sendJson(res, 403, { error: 'Active 1-year BingeIt license required for updates.' });
        }
        const origin = requestOrigin(req);
        const relOut = await resolveActiveRelease(true);
        if (!cfg.githubToken) {
          const release = relOut.release;
          const fallbackTagMatch = cfg.releasesBase.match(/\/download\/([^/]+)$/);
          const tag = relOut.tag || (fallbackTagMatch ? fallbackTagMatch[1] : (cfg.githubReleaseTag !== 'latest' ? cfg.githubReleaseTag : 'latest'));
          const preferDynamicBase = tag && tag !== 'latest' &&
            (!cfg.hasCustomReleasesBase || (cfg.githubReleaseTag === 'latest' && cfg.releasesBase.includes('github.com/')));
          const dlBase = preferDynamicBase
            ? `https://github.com/${cfg.githubRepo}/releases/download/${tag}`
            : cfg.releasesBase;
          const sumsAsset = release?.assets ? release.assets.find((a) => a.name === 'SHA256SUMS.txt') : null;
          let shaMap = {};
          if (sumsAsset?.browser_download_url || sumsAsset?.url) {
            try {
              const sRes = await fetch(sumsAsset.browser_download_url || sumsAsset.url, { headers: { 'User-Agent': 'BingeIt-Store' }, signal: AbortSignal.timeout(3000) });
              if (sRes.ok) shaMap = parseSha256Sums(await sRes.text());
            } catch {}
          }
          setSecurityHeaders(res, true);
          return sendJson(res, 200, {
            tag_name: tag,
            name: release?.name || `BingeIt ${tag}`,
            body: release?.body || 'Includes latest catalog showcase refinements and stability updates.',
            html_url: origin || 'https://bingeitstore.vercel.app',
            published_at: release?.published_at || '',
            assets: RELEASE_ARTIFACTS.map((item) => {
              const ghAsset = release?.assets ? release.assets.find((a) => a.name === item.filename) : null;
              return {
                name: item.filename,
                browser_download_url: ghAsset?.browser_download_url || `${dlBase}/${item.filename}`,
                size: Number(ghAsset?.size || 0),
                sha256: shaMap[item.filename] || '',
              };
            }),
          });
        }
        if (!relOut.ok || !relOut.release?.tag_name) {
          return sendJson(res, 502, {
            error: `Update lookup failed (${relOut.status || 502}) for ${cfg.githubRepo}.`,
          });
        }
        const release = relOut.release;
        const sumsAsset = (release.assets || []).find((a) => a.name === 'SHA256SUMS.txt');
        const shaMap = sumsAsset ? parseSha256Sums(await fetchGithubAssetText(sumsAsset)) : {};
        const dlToken = issueSandboxToken(cfg.tokenSecret, {
          kind: 'download',
          uid: user.uid,
          exp: Date.now() + 20 * 60 * 1000,
        });
        const assets = [];
        for (const item of RELEASE_ARTIFACTS) {
          const ghAsset = (release.assets || []).find((a) => a.name === item.filename);
          if (!ghAsset) continue;
          assets.push({
            name: item.filename,
            browser_download_url: `${origin}/api/download/${item.id}?dt=${encodeURIComponent(dlToken)}`,
            size: Number(ghAsset.size || 0),
            sha256: shaMap[item.filename] || '',
          });
        }
        res.setHeader('Cache-Control', 'private, no-store, max-age=0');
        setSecurityHeaders(res, true);
        return sendJson(res, 200, {
          tag_name: release.tag_name,
          name: release.name || release.tag_name,
          body: release.body || '',
          html_url: origin || 'https://bingeitstore.vercel.app',
          published_at: release.published_at || '',
          assets,
        });
      }

      if (pathname === '/api/downloads' && req.method === 'GET') {
        const user = await authenticateRequest(req);
        if (!user) return sendJson(res, 401, { error: 'Sign in to access downloads.' });
        const lic = await getLicenseForUser(user);
        if (!isLicenseActive(lic)) {
          return sendJson(res, 403, { error: 'Active 1-year BingeIt license required before downloading builds.' });
        }
        const rel = await resolveActiveRelease();
        const dlToken = cfg.githubToken
          ? issueSandboxToken(cfg.tokenSecret, {
              kind: 'download',
              uid: user.uid,
              exp: Date.now() + 15 * 60 * 1000,
            })
          : '';
        return sendJson(res, 200, {
          licenseKey: lic.licenseKey,
          planName: lic.planName,
          expiresAt: lic.expiresAt || '',
          releaseTag: rel?.tag || cfg.githubReleaseTag,
          artifacts: buildDownloads(cfg, dlToken, rel?.tag || ''),
        });
      }

      if (pathname.startsWith('/api/download/') && req.method === 'GET') {
        const assetId = decodeURIComponent(pathname.slice('/api/download/'.length));
        const artifact = RELEASE_ARTIFACTS.find((a) => a.id === assetId);
        if (!artifact) return sendJson(res, 404, { error: 'Unknown download artifact.' });
        const authResult = await authorizeDownloadRequest(req, url);
        if (authResult.error) return sendJson(res, authResult.errorStatus, { error: authResult.error });
        if (!cfg.githubToken) {
          res.writeHead(302, { Location: `${cfg.releasesBase}/${artifact.filename}` });
          res.end();
          return;
        }
        await streamGithubAsset(res, artifact);
        return;
      }

      if (pathname === '/api/checkout/create' && req.method === 'POST') {
        const user = await authenticateRequest(req);
        if (!user) return sendJson(res, 401, { error: 'Sign in before purchasing.' });
        const body = parseJsonSafe(await readRawBody(req));
        const plan = PLANS[body?.planId] || PLANS.personal;
        const provider = String(body?.provider || (cfg.razorpayKeyId ? 'razorpay' : cfg.stripeSecretKey ? 'stripe' : 'sandbox'));

        if (!cfg.sandboxMode && !(cfg.serviceAccount && cfg.firebaseProjectId)) {
          return sendJson(res, 503, { error: 'FIREBASE_SERVICE_ACCOUNT_JSON must be configured before accepting live payments.' });
        }

        if (provider === 'razorpay' && cfg.razorpayKeyId && cfg.razorpayKeySecret) {
          const rzpOrder = await razorpayRequest('POST', '/v1/orders', {
            amount: plan.priceInr * 100,
            currency: 'INR',
            receipt: `bi_${user.uid.slice(0, 12)}_${Date.now()}`,
            notes: { uid: user.uid, planId: plan.id },
          });
          if (!rzpOrder.ok) {
            return sendJson(res, 502, { error: rzpOrder.data?.error?.description || 'Razorpay order error' });
          }
          return sendJson(res, 200, {
            provider: 'razorpay',
            orderId: rzpOrder.data.id,
            amount: rzpOrder.data.amount,
            currency: rzpOrder.data.currency,
            keyId: cfg.razorpayKeyId,
            plan,
          });
        }

        if (provider === 'stripe' && cfg.stripeSecretKey) {
          const origin = cfg.appOrigin;
          const params = new URLSearchParams({
            mode: 'payment',
            success_url: `${origin}/?checkout=success&provider=stripe&session_id={CHECKOUT_SESSION_ID}&plan=${plan.id}`,
            cancel_url: `${origin}/?checkout=cancelled`,
            'line_items[0][price_data][currency]': 'usd',
            'line_items[0][price_data][product_data][name]': `BingeIt — ${plan.name}`,
            'line_items[0][price_data][unit_amount]': String(plan.priceUsd * 100),
            'line_items[0][quantity]': '1',
            customer_email: user.email || '',
            'metadata[uid]': user.uid,
            'metadata[planId]': plan.id,
          });
          const stripeRes = await fetch('https://api.stripe.com/v1/checkout/sessions', {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${cfg.stripeSecretKey}`,
              'Content-Type': 'application/x-www-form-urlencoded',
            },
            body: params,
          });
          const session = await stripeRes.json();
          if (!stripeRes.ok) return sendJson(res, 502, { error: session?.error?.message || 'Stripe session error' });
          return sendJson(res, 200, {
            provider: 'stripe',
            sessionId: session.id,
            checkoutUrl: session.url,
            plan,
          });
        }

        if (!cfg.sandboxMode) {
          return sendJson(res, 503, { error: 'Payment gateway keys are not configured on server.' });
        }

        const orderId = `ord_sbx_${crypto.randomBytes(6).toString('hex')}`;
        const orderToken = issueSandboxToken(cfg.tokenSecret, {
          kind: 'sandbox_order',
          uid: user.uid,
          email: user.email,
          planId: plan.id,
          orderId,
          exp: Date.now() + 15 * 60 * 1000,
        });
        return sendJson(res, 200, {
          provider: 'sandbox',
          orderId,
          orderToken,
          amount: plan.priceInr,
          currency: 'INR',
          plan,
        });
      }

      if (pathname === '/api/checkout/verify' && req.method === 'POST') {
        const user = await authenticateRequest(req);
        if (!user) return sendJson(res, 401, { error: 'Sign in required.' });
        const body = parseJsonSafe(await readRawBody(req));
        if (!body) return sendJson(res, 400, { error: 'Invalid JSON request body.' });
        const provider = String(body.provider || '');

        if (provider === 'razorpay') {
          if (!cfg.razorpayKeyId || !cfg.razorpayKeySecret) {
            return sendJson(res, 503, { error: 'Razorpay credentials missing.' });
          }
          const orderId = String(body.razorpay_order_id || '').trim();
          const paymentId = String(body.razorpay_payment_id || '').trim();
          const sig = String(body.razorpay_signature || '').trim().toLowerCase();
          if (!VALID_RZP_ORDER_RE.test(orderId) || !VALID_RZP_PAY_RE.test(paymentId) || !VALID_HEX64_RE.test(sig)) {
            return sendJson(res, 400, { error: 'Malformed Razorpay verification parameters.' });
          }
          const expected = signHmac(cfg.razorpayKeySecret, `${orderId}|${paymentId}`);
          if (!timingSafeHexEqual(sig, expected)) {
            return sendJson(res, 400, { error: 'Invalid Razorpay payment signature.' });
          }

          // Cross-check order ownership and captured INR amount directly with Razorpay REST API.
          const orderRes = await razorpayRequest('GET', `/v1/orders/${encodeURIComponent(orderId)}`);
          if (!orderRes.ok || !orderRes.data?.id) {
            return sendJson(res, 502, { error: 'Could not verify Razorpay order with gateway.' });
          }
          if (orderRes.data.notes?.uid !== user.uid) {
            return sendJson(res, 403, { error: 'Razorpay order belongs to a different account.' });
          }

          const plan = PLANS[orderRes.data.notes?.planId] || PLANS.personal;
          const minPaise = plan.priceInr * 100;
          const payRes = await razorpayRequest('GET', `/v1/payments/${encodeURIComponent(paymentId)}`);
          if (!payRes.ok || !payRes.data?.id) {
            return sendJson(res, 502, { error: 'Could not retrieve Razorpay payment status.' });
          }
          const payment = payRes.data;
          if (payment.order_id !== orderId) {
            return sendJson(res, 400, { error: 'Razorpay payment does not match order.' });
          }
          if (String(payment.currency || '').toUpperCase() !== 'INR' || Number(payment.amount) < minPaise) {
            return sendJson(res, 400, { error: 'Razorpay payment currency or amount mismatch.' });
          }
          if (payment.status === 'authorized') {
            const capRes = await razorpayRequest('POST', `/v1/payments/${encodeURIComponent(paymentId)}/capture`, {
              amount: Number(payment.amount),
              currency: 'INR',
            });
            if (!capRes.ok || capRes.data?.status !== 'captured') {
              return sendJson(res, 402, { error: 'Authorized Razorpay payment could not be captured.' });
            }
          } else if (payment.status !== 'captured') {
            return sendJson(res, 402, { error: `Razorpay payment is ${payment.status || 'incomplete'}.` });
          }

          const rec = await activateLicense({
            uid: user.uid,
            email: user.email,
            planId: plan.id,
            provider: 'razorpay',
            orderId,
            paymentId,
          });
          return sendJson(res, 200, { licensed: true, license: rec });
        }

        if (provider === 'stripe') {
          if (!cfg.stripeSecretKey) return sendJson(res, 503, { error: 'Stripe secret missing.' });
          const sessionId = String(body?.sessionId || '');
          const sRes = await fetch(`https://api.stripe.com/v1/checkout/sessions/${encodeURIComponent(sessionId)}`, {
            headers: { Authorization: `Bearer ${cfg.stripeSecretKey}` },
          });
          const session = await sRes.json();
          if (!sRes.ok || session?.payment_status !== 'paid') {
            return sendJson(res, 402, { error: 'Stripe payment has not settled yet.' });
          }
          if (session?.metadata?.uid && session.metadata.uid !== user.uid) {
            return sendJson(res, 403, { error: 'Stripe session does not match signed-in account.' });
          }
          const rec = await activateLicense({
            uid: user.uid,
            email: user.email,
            planId: session?.metadata?.planId || body?.planId || 'personal',
            provider: 'stripe',
            orderId: session.id,
            paymentId: session.payment_intent || session.id,
          });
          return sendJson(res, 200, { licensed: true, license: rec });
        }

        if (provider === 'sandbox' && cfg.sandboxMode) {
          const decoded = verifySandboxToken(cfg.tokenSecret, String(body?.orderToken || ''));
          if (!decoded || decoded.kind !== 'sandbox_order' || decoded.uid !== user.uid) {
            return sendJson(res, 400, { error: 'Invalid or expired sandbox checkout token.' });
          }
          const rec = await activateLicense({
            uid: user.uid,
            email: user.email,
            planId: decoded.planId,
            provider: 'sandbox',
            orderId: decoded.orderId,
            paymentId: `pay_sbx_${crypto.randomBytes(5).toString('hex')}`,
          });
          return sendJson(res, 200, { licensed: true, license: rec });
        }

        return sendJson(res, 400, { error: 'Unsupported payment provider.' });
      }

      if (pathname === '/api/webhooks/razorpay' && req.method === 'POST') {
        const raw = await readRawBody(req);
        const sig = String(req.headers['x-razorpay-signature'] || '').trim().toLowerCase();
        if (!cfg.razorpayWebhookSecret) return sendJson(res, 503, { error: 'Webhook secret not configured.' });
        const expected = crypto.createHmac('sha256', cfg.razorpayWebhookSecret).update(raw).digest('hex');
        if (!timingSafeHexEqual(sig, expected)) return sendJson(res, 400, { error: 'Invalid webhook signature.' });
        const event = parseJsonSafe(raw);
        if (event?.event === 'payment.captured' || event?.event === 'order.paid') {
          const payment = event.payload?.payment?.entity;
          const order = event.payload?.order?.entity;
          const uid = payment?.notes?.uid || order?.notes?.uid;
          const plan = PLANS[payment?.notes?.planId || order?.notes?.planId] || PLANS.personal;
          const minPaise = plan.priceInr * 100;
          if (
            uid &&
            String(payment?.currency || 'INR').toUpperCase() === 'INR' &&
            Number(payment?.amount || 0) >= minPaise
          ) {
            await activateLicense({
              uid,
              email: payment?.notes?.email || order?.notes?.email || '',
              planId: plan.id,
              provider: 'razorpay',
              orderId: payment.order_id || order?.id,
              paymentId: payment.id,
            });
          }
        }
        return sendJson(res, 200, { received: true });
      }

      if (pathname === '/api/webhooks/stripe' && req.method === 'POST') {
        const raw = await readRawBody(req);
        if (!cfg.stripeWebhookSecret) return sendJson(res, 503, { error: 'Stripe webhook secret not configured.' });
        const header = String(req.headers['stripe-signature'] || '');
        const parts = Object.fromEntries(header.split(',').map((s) => s.split('=')));
        if (!parts.t || !parts.v1) return sendJson(res, 400, { error: 'Malformed stripe-signature header.' });
        const expected = crypto.createHmac('sha256', cfg.stripeWebhookSecret).update(`${parts.t}.${raw.toString('utf8')}`).digest('hex');
        if (!timingSafeHexEqual(parts.v1, expected)) return sendJson(res, 400, { error: 'Invalid Stripe webhook signature.' });
        const event = parseJsonSafe(raw);
        if (event?.type === 'checkout.session.completed') {
          const s = event.data?.object;
          if (s?.payment_status === 'paid' && s?.metadata?.uid) {
            await activateLicense({
              uid: s.metadata.uid,
              email: s.customer_details?.email || s.customer_email || '',
              planId: s.metadata?.planId || 'personal',
              provider: 'stripe',
              orderId: s.id,
              paymentId: s.payment_intent || s.id,
            });
          }
        }
        return sendJson(res, 200, { received: true });
      }

      // Serve static built frontend from dist/ when running standalone
      const distDir = path.join(ROOT_DIR, 'dist');
      if (req.method === 'GET' && fs.existsSync(distDir)) {
        const cleanRel = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
        const target = path.resolve(distDir, cleanRel);
        const filePath = target.startsWith(distDir) && fs.existsSync(target) && fs.statSync(target).isFile()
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
        }[ext] || 'application/octet-stream';
        setSecurityHeaders(res, false);
        res.writeHead(200, { 'Content-Type': mime });
        fs.createReadStream(filePath).pipe(res);
        return;
      }

      return sendJson(res, 404, { error: 'Not found' });
    } catch (err) {
      if (err instanceof HttpError) {
        return sendJson(res, err.statusCode, { error: err.message });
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
