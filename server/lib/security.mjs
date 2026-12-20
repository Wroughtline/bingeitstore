import crypto from 'node:crypto';

export const VALID_UID_RE = /^[A-Za-z0-9_-]{6,128}$/;
export const VALID_EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
export const VALID_PASS_KEY_RE = /^(?:BI|BINGE)(?:-[A-Z0-9]{4}){3,4}$/;
export const VALID_REFERRAL_CODE_RE = /^(?:BINGE-[A-Z0-9]{6}|[A-Z0-9]{6,10})$/;
export const VALID_RZP_ORDER_RE = /^order_[A-Za-z0-9]{6,40}$/;
export const VALID_RZP_PAY_RE = /^pay_[A-Za-z0-9]{6,40}$/;
export const VALID_HEX64_RE = /^[0-9a-f]{64}$/i;
export const VALID_APP_STATE_RE = /^[A-Za-z0-9_-]{16,128}$/;

const REFERRAL_ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';

export class HttpError extends Error {
  constructor(statusCode, message, code = '') {
    super(message);
    this.statusCode = statusCode;
    if (code) this.code = code;
  }
}

export function sha256Hex(value) {
  return crypto.createHash('sha256').update(String(value || '')).digest('hex');
}

export function timingSafeHexEqual(a, b) {
  if (!a || !b || a.length !== b.length) return false;
  return crypto.timingSafeEqual(Buffer.from(a, 'utf8'), Buffer.from(b, 'utf8'));
}

export function signHmac(secret, payload) {
  return crypto.createHmac('sha256', secret).update(payload).digest('hex');
}

export function generateLicenseKey() {
  const bytes = crypto.randomBytes(8).toString('hex').toUpperCase();
  return `BI-${bytes.slice(0, 4)}-${bytes.slice(4, 8)}-${bytes.slice(8, 12)}-${bytes.slice(12, 16)}`;
}

export function generateReferralCode() {
  const bytes = crypto.randomBytes(6);
  let suffix = '';
  for (let i = 0; i < 6; i++) {
    suffix += REFERRAL_ALPHABET[bytes[i] % REFERRAL_ALPHABET.length];
  }
  return `BINGE-${suffix}`;
}

export function normalizePassCode(raw) {
  return String(raw || '').trim().toUpperCase();
}

export function canonicalizeEmail(raw) {
  const cleaned = String(raw || '').trim().toLowerCase();
  const atIdx = cleaned.indexOf('@');
  if (atIdx <= 0) return cleaned;
  let local = cleaned.slice(0, atIdx);
  let domain = cleaned.slice(atIdx + 1);
  const plusIdx = local.indexOf('+');
  if (plusIdx > 0) local = local.slice(0, plusIdx);
  if (domain === 'gmail.com' || domain === 'googlemail.com') {
    domain = 'gmail.com';
    local = local.replace(/\./g, '');
  }
  return `${local}@${domain}`;
}

const DISPOSABLE_EMAIL_DOMAINS = new Set([
  '10minutemail.com', '10minutemail.net', '10minutemail.org', '20minutemail.com',
  'anonaddy.me', 'burnermail.io', 'dispostable.com', 'dropmail.me',
  'emailondeck.com', 'fakeinbox.com', 'getairmail.com', 'getnada.com',
  'guerrillamail.biz', 'guerrillamail.com', 'guerrillamail.de', 'guerrillamail.net',
  'guerrillamail.org', 'harakirimail.com', 'inboxbear.com', 'jetable.org',
  'mailcatch.com', 'maildrop.cc', 'mailinator.com', 'mailinator.net',
  'mailnesia.com', 'mintemail.com', 'mohmal.com', 'moakt.com',
  'mytemp.email', 'sharklasers.com', 'simplelogin.com', 'spam4.me',
  'spamgourmet.com', 'temp-mail.io', 'temp-mail.org', 'tempail.com',
  'tempmail.com', 'tempmail.net', 'tempmailo.com', 'throwawaymail.com',
  'trashmail.com', 'trashmail.net', 'yopmail.com', 'yopmail.fr', 'yopmail.net',
]);

export function isDisposableEmail(raw) {
  const cleaned = String(raw || '').trim().toLowerCase();
  const atIdx = cleaned.lastIndexOf('@');
  if (atIdx <= 0) return false;
  const domain = cleaned.slice(atIdx + 1);
  return DISPOSABLE_EMAIL_DOMAINS.has(domain);
}

export function isLoopbackIp(ip) {
  const clean = String(ip || '').trim().toLowerCase();
  return !clean || clean === 'unknown' || clean === '127.0.0.1' || clean === '::1' || clean === '::ffff:127.0.0.1';
}

export function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password, stored) {
  const [salt, expected] = String(stored || '').split(':');
  if (!salt || !expected) return false;
  const actual = crypto.scryptSync(password, salt, 64).toString('hex');
  return timingSafeHexEqual(actual, expected);
}

export function issueSandboxToken(secret, payloadObj) {
  const body = Buffer.from(JSON.stringify(payloadObj)).toString('base64url');
  const sig = crypto.createHmac('sha256', secret).update(body).digest('base64url');
  return `sbx.${body}.${sig}`;
}

export function verifySandboxToken(secret, token, nowMs = Date.now()) {
  if (!token || !token.startsWith('sbx.')) return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [, body, sig] = parts;
  const expected = crypto.createHmac('sha256', secret).update(body).digest('base64url');
  if (!timingSafeHexEqual(sig, expected)) return null;
  try {
    const decoded = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
    if (decoded.exp && nowMs > decoded.exp) return null;
    return decoded;
  } catch {
    return null;
  }
}

export function issueAdminSessionToken(secret, payloadObj) {
  const body = Buffer.from(JSON.stringify(payloadObj)).toString('base64url');
  const sig = crypto.createHmac('sha256', secret).update(`adm:${body}`).digest('base64url');
  return `adm.${body}.${sig}`;
}

export function verifyAdminSessionToken(secret, token, nowMs = Date.now()) {
  if (!token || !token.startsWith('adm.')) return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [, body, sig] = parts;
  const expected = crypto.createHmac('sha256', secret).update(`adm:${body}`).digest('base64url');
  if (!timingSafeHexEqual(sig, expected)) return null;
  try {
    const decoded = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
    if (!decoded?.jti || !decoded?.exp || nowMs > Number(decoded.exp)) return null;
    return decoded;
  } catch {
    return null;
  }
}

function appAuthAesKey(secret) {
  return crypto.createHash('sha256').update(String(secret || '')).update(':app-auth-v1').digest();
}

export function sealAppAuthCode(secret, payloadObj) {
  const key = appAuthAesKey(secret);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const plaintext = Buffer.from(JSON.stringify(payloadObj), 'utf8');
  const encrypted = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `bia_${Buffer.concat([iv, tag, encrypted]).toString('base64url')}`;
}

export function openAppAuthCode(secret, code) {
  if (typeof code !== 'string' || !code.startsWith('bia_') || code.length > 16384) return null;
  try {
    const raw = Buffer.from(code.slice(4), 'base64url');
    if (raw.length < 29) return null;
    const iv = raw.subarray(0, 12);
    const tag = raw.subarray(12, 28);
    const encrypted = raw.subarray(28);
    const decipher = crypto.createDecipheriv('aes-256-gcm', appAuthAesKey(secret), iv);
    decipher.setAuthTag(tag);
    const plaintext = Buffer.concat([decipher.update(encrypted), decipher.final()]).toString('utf8');
    const decoded = JSON.parse(plaintext);
    if (!decoded?.jti || !decoded?.uid || Number(decoded?.exp || 0) <= Date.now()) return null;
    return decoded;
  } catch {
    return null;
  }
}

export function isAllowedNativeCallback(raw) {
  try {
    const u = new URL(String(raw || ''));
    if (u.username || u.password) return false;
    if (u.protocol === 'bingeit:') {
      return u.hostname === 'auth' && (u.pathname === '' || u.pathname === '/');
    }
    if (u.protocol === 'http:') {
      if (u.hostname !== '127.0.0.1' && u.hostname !== 'localhost') return false;
      const port = Number(u.port);
      if (!Number.isInteger(port) || port < 1024 || port > 65535) return false;
      return /^\/[A-Za-z0-9/_-]*$/.test(u.pathname) && !u.pathname.includes('..');
    }
    return false;
  } catch {
    return false;
  }
}

export function escapeHtml(raw) {
  return String(raw || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function parseCookies(req) {
  const raw = String(req.headers.cookie || '');
  const out = {};
  for (const part of raw.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    if (k) out[k] = decodeURIComponent(v);
  }
  return out;
}

export function maskEmail(email) {
  const [local, domain] = String(email || '').split('@');
  if (!local || !domain) return 'owner@email';
  return `${local.slice(0, 2)}***@${domain}`;
}

export function maskIp(ip) {
  const clean = String(ip || '').split(',')[0].trim();
  if (!clean) return 'unknown';
  if (clean.includes('.')) {
    const parts = clean.split('.');
    return parts.length === 4 ? `${parts[0]}.${parts[1]}.*.*` : clean;
  }
  if (clean.includes(':')) {
    const parts = clean.split(':');
    return `${parts.slice(0, 3).join(':')}:*`;
  }
  return clean;
}

export function summarizeUa(uaRaw) {
  const ua = String(uaRaw || '');
  if (!ua) return 'Browser';
  const browser = /Edg\//.test(ua) ? 'Edge'
    : /Chrome\//.test(ua) ? 'Chrome'
    : /Firefox\//.test(ua) ? 'Firefox'
    : /Safari\//.test(ua) ? 'Safari'
    : 'Client';
  const osName = /Mac OS X|Macintosh/.test(ua) ? 'macOS'
    : /Android/.test(ua) ? 'Android'
    : /iPhone|iPad/.test(ua) ? 'iOS'
    : /Windows/.test(ua) ? 'Windows'
    : /Linux/.test(ua) ? 'Linux'
    : 'Device';
  return `${browser} on ${osName}`;
}

export function clientIp(req) {
  const vercelFwd = String(req.headers['x-vercel-forwarded-for'] || '').trim();
  if (vercelFwd) {
    return vercelFwd.split(',')[0].trim();
  }
  const realIp = String(req.headers['x-real-ip'] || '').trim();
  if (realIp) {
    return realIp.split(',')[0].trim();
  }
  const xff = String(req.headers['x-forwarded-for'] || '').trim();
  if (xff) {
    const parts = xff.split(',').map((s) => s.trim()).filter(Boolean);
    // Rightmost edge hop prevents clients from spoofing leftmost X-Forwarded-For addresses
    if (parts.length > 0) return parts[parts.length - 1];
  }
  return String(req.socket?.remoteAddress || 'unknown').trim() || 'unknown';
}

export function isHttpsRequest(cfg, req) {
  const proto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim().toLowerCase();
  return Boolean(cfg.isVercel || proto === 'https' || req.socket?.encrypted);
}

export function formatAdminCookie(cfg, token, maxAgeSec, req) {
  const secureAttr = isHttpsRequest(cfg, req) ? '; Secure' : '';
  return `bi_admin_sess=${encodeURIComponent(token)}; Path=/api/admin; HttpOnly; SameSite=Strict; Max-Age=${maxAgeSec}${secureAttr}`;
}

export function isTrustedMutationOrigin(cfg, req) {
  const fetchSite = String(req.headers['sec-fetch-site'] || '').trim().toLowerCase();
  if (fetchSite === 'cross-site') return false;
  const origin = String(req.headers.origin || '').trim().replace(/\/$/, '');
  if (!origin) return true;
  const host = req.headers['x-forwarded-host'] || req.headers.host || '';
  const sameHttps = host ? `https://${host}` : '';
  const sameHttp = (!cfg.isVercelProd && host) ? `http://${host}` : '';
  return Boolean(
    cfg.allowedOrigins.has(origin) ||
    (sameHttps && origin === sameHttps) ||
    (sameHttp && origin === sameHttp)
  );
}

export function setSecurityHeaders(res, isApi = false) {
  res.setHeader('Strict-Transport-Security', 'max-age=63072000; includeSubDomains; preload');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), browsing-topics=(), payment=(self "https://checkout.razorpay.com")');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
  if (isApi) {
    res.setHeader('Cache-Control', 'private, no-store, max-age=0');
    res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  }
}

export function parseBearer(req) {
  const auth = req.headers.authorization || '';
  if (!auth.toLowerCase().startsWith('bearer ')) return '';
  return auth.slice(7).trim();
}

export function sendJson(res, status, data) {
  const payload = JSON.stringify(data);
  setSecurityHeaders(res, true);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
  });
  res.end(payload);
}

export function readRawBody(req, maxBytes = 1024 * 1024) {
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

export function parseJsonSafe(buf) {
  try {
    return JSON.parse(buf.toString('utf8') || '{}');
  } catch {
    return null;
  }
}

export function requestOrigin(cfg, req) {
  const host = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim();
  if (!host) return cfg.appOrigin || '';
  const protoRaw = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim();
  const proto = protoRaw || (req.socket?.encrypted ? 'https' : (host.startsWith('127.0.0.1') || host.startsWith('localhost') ? 'http' : 'https'));
  return `${proto}://${host}`;
}
