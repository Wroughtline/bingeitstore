import http from 'node:http';
import crypto from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import tls from 'node:tls';
import { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const DATA_DIR = process.env.VERCEL ? path.join(os.tmpdir(), 'nm-store') : path.join(__dirname, '.data');
const STORE_PATH = path.join(DATA_DIR, 'store.json');
const EPHEMERAL_FALLBACK_SECRET = crypto.randomBytes(32).toString('hex');

const VALID_UID_RE = /^[A-Za-z0-9_-]{6,128}$/;
const VALID_EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const VALID_PASS_KEY_RE = /^(?:BI|BINGE)(?:-[A-Z0-9]{4}){3,4}$/;
const VALID_RZP_ORDER_RE = /^order_[A-Za-z0-9]{6,40}$/;
const VALID_RZP_PAY_RE = /^pay_[A-Za-z0-9]{6,40}$/;
const VALID_HEX64_RE = /^[0-9a-f]{64}$/i;
const FETCH_TIMEOUT_MS = 10000;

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
    adminPassSecret: (env.ADMIN_PASS_SECRET || '').trim(),
    adminApproverEmail: String(env.ADMIN_APPROVER_EMAIL || 'mohanrajauria@gmail.com').trim().toLowerCase(),
    adminSessionTtlSec: Math.min(3600, Math.max(300, Number(env.ADMIN_SESSION_TTL_SEC || 1800))),
    sendAdminEmailHook: typeof overrides.sendAdminEmail === 'function' ? overrides.sendAdminEmail : null,
    sendCustomMailHook: typeof overrides.sendCustomMail === 'function' ? overrides.sendCustomMail : null,
    resendApiKey: (env.RESEND_API_KEY || '').trim(),
    mailFrom: String(env.MAIL_FROM || env.SMTP_FROM || (env.SMTP_USER || '').trim() || 'BingeIt <onboarding@resend.dev>').trim(),
    smtpHost: (env.SMTP_HOST || '').trim(),
    smtpPort: Math.min(65535, Math.max(1, Number(env.SMTP_PORT || 587))),
    smtpUser: (env.SMTP_USER || '').trim(),
    smtpPass: (env.SMTP_PASS || '').trim(),
    smtpSecure: String(env.SMTP_SECURE || '').toLowerCase() === 'true' || Number(env.SMTP_PORT || 587) === 465,
    adminEmails: new Set(
      String(env.ADMIN_EMAILS || env.VITE_SUPPORT_EMAIL || 'mohanrajauria@gmail.com')
        .split(',')
        .map((s) => s.trim().toLowerCase())
        .filter(Boolean)
    ),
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
        passCodes: parsed.passCodes || {},
        pendingGrants: parsed.pendingGrants || {},
        adminChallenges: parsed.adminChallenges || {},
        adminSessions: parsed.adminSessions || {},
        adminSecurity: parsed.adminSecurity || {},
        adminAuditLogs: parsed.adminAuditLogs || [],
      };
    }
  } catch {
    // ignore corrupt cache and recover empty store
  }
  return {
    users: {},
    licenses: {},
    processedOrders: {},
    passCodes: {},
    pendingGrants: {},
    adminChallenges: {},
    adminSessions: {},
    adminSecurity: {},
    adminAuditLogs: [],
  };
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

function issueAdminSessionToken(secret, payloadObj) {
  const body = Buffer.from(JSON.stringify(payloadObj)).toString('base64url');
  const sig = crypto.createHmac('sha256', secret).update(`adm:${body}`).digest('base64url');
  return `adm.${body}.${sig}`;
}

function verifyAdminSessionToken(secret, token) {
  if (!token || !token.startsWith('adm.')) return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [, body, sig] = parts;
  const expected = crypto.createHmac('sha256', secret).update(`adm:${body}`).digest('base64url');
  if (!timingSafeHexEqual(sig, expected)) return null;
  try {
    const decoded = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
    if (!decoded?.jti || !decoded?.exp || Date.now() > Number(decoded.exp)) return null;
    return decoded;
  } catch {
    return null;
  }
}

const VALID_APP_STATE_RE = /^[A-Za-z0-9_-]{16,128}$/;

function appAuthAesKey(secret) {
  return crypto.createHash('sha256').update(String(secret || '')).update(':app-auth-v1').digest();
}

function sealAppAuthCode(secret, payloadObj) {
  const key = appAuthAesKey(secret);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const plaintext = Buffer.from(JSON.stringify(payloadObj), 'utf8');
  const encrypted = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `bia_${Buffer.concat([iv, tag, encrypted]).toString('base64url')}`;
}

function openAppAuthCode(secret, code) {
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

function escapeHtml(raw) {
  return String(raw || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function rewriteOobLinkToActionPage(oobLink, origin) {
  const raw = String(oobLink || '').trim();
  if (!raw) return '';
  try {
    const src = new URL(raw);
    const dest = new URL(`${String(origin || 'https://bingeitstore.vercel.app').replace(/\/$/, '')}/auth-action`);
    for (const key of ['mode', 'oobCode', 'apiKey', 'continueUrl', 'lang']) {
      const val = src.searchParams.get(key);
      if (val) dest.searchParams.set(key, val);
    }
    return dest.toString();
  } catch {
    return raw;
  }
}

function buildBrandedAuthEmail({
  kind,
  actionUrl,
  email,
  requesterIpMasked = '',
  requesterUaSummary = '',
}) {
  const is2fa = kind === 'EMAIL_SIGNIN';
  const subject = is2fa
    ? 'Approve BingeIt Admin Console 2FA Request'
    : 'Reset your BingeIt account password';
  const kicker = is2fa ? 'BINGEIT ADMIN · 2FA SECURITY CHECK' : 'BINGEIT ACCOUNT · PASSWORD RESET';
  const headline = is2fa ? 'Approve Admin Pass Generator Access' : 'Reset Your BingeIt Password';
  const bodyCopy = is2fa
    ? 'Someone entered your BingeIt owner passcode and requested admin access to generate or grant passes.'
    : `We received a request to reset the BingeIt password for ${email}. Click below to choose a new password.`;
  const ctaLabel = is2fa ? 'Review & Approve 2FA Request' : 'Reset BingeIt Password';
  const metaHtml = is2fa && (requesterUaSummary || requesterIpMasked)
    ? `<p style="margin:14px 0 0;padding:12px 14px;background:#18181b;border:1px solid #27272a;border-radius:10px;color:#d4d4d8;font-size:13px;line-height:1.5;">
         <strong>Device:</strong> ${escapeHtml(requesterUaSummary || 'Browser')}<br/>
         <strong>Network:</strong> ${escapeHtml(requesterIpMasked || 'unknown')} · Expires in 10 minutes
       </p>`
    : '<p style="margin:14px 0 0;color:#a1a1aa;font-size:13px;line-height:1.5;">If you did not request this, you can safely ignore this email.</p>';

  const html = `<!doctype html>
<html>
<body style="margin:0;padding:32px 16px;background:#09090b;color:#f4f4f5;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;">
  <div style="max-width:540px;margin:0 auto;background:#111114;border:1px solid #27272a;border-radius:16px;padding:32px;">
    <div style="font-size:11px;letter-spacing:0.14em;font-weight:700;color:#f87171;text-transform:uppercase;">${escapeHtml(kicker)}</div>
    <h1 style="margin:10px 0 12px;font-size:24px;line-height:1.25;color:#ffffff;">${escapeHtml(headline)}</h1>
    <p style="margin:0;color:#d4d4d8;font-size:15px;line-height:1.6;">${escapeHtml(bodyCopy)}</p>
    ${metaHtml}
    <div style="margin:26px 0;">
      <a href="${escapeHtml(actionUrl)}" style="display:inline-block;padding:13px 22px;background:#e50914;color:#ffffff;text-decoration:none;font-weight:700;font-size:14px;letter-spacing:0.04em;border-radius:10px;">
        ${escapeHtml(ctaLabel)}
      </a>
    </div>
    <p style="margin:18px 0 0;color:#71717a;font-size:12px;line-height:1.5;word-break:break-all;">
      Direct link: <a href="${escapeHtml(actionUrl)}" style="color:#a1a1aa;">${escapeHtml(actionUrl)}</a>
    </p>
  </div>
</body>
</html>`;

  const text = `${headline}\n\n${bodyCopy}\n\nOpen this link to continue:\n${actionUrl}\n\nIf you did not request this, you can ignore this email.\n`;
  return { subject, html, text };
}

function readSmtpReply(socket) {
  return new Promise((resolve, reject) => {
    let buffer = '';
    const onData = (chunk) => {
      buffer += chunk.toString('utf8');
      const lines = buffer.split(/\r?\n/);
      if (!lines.length) return;
      for (let i = 0; i < lines.length - 1; i++) {
        const m = lines[i].match(/^(\d{3})([ -])/);
        if (m && m[2] === ' ') {
          cleanup();
          resolve({ code: Number(m[1]), message: buffer.trim() });
          return;
        }
      }
    };
    const onErr = (err) => { cleanup(); reject(err); };
    const onClose = () => { cleanup(); reject(new Error('SMTP connection closed unexpectedly.')); };
    const cleanup = () => {
      socket.off('data', onData);
      socket.off('error', onErr);
      socket.off('close', onClose);
    };
    socket.on('data', onData);
    socket.once('error', onErr);
    socket.once('close', onClose);
  });
}

async function sendSmtpMail(cfg, { to, subject, html, text, replyTo }) {
  const fromMatch = cfg.mailFrom.match(/<([^>]+)>/);
  const fromAddr = (fromMatch ? fromMatch[1] : cfg.smtpUser || cfg.mailFrom).trim();
  const port = Number(cfg.smtpPort || 587);
  let sock = cfg.smtpSecure
    ? tls.connect({ host: cfg.smtpHost, port, servername: cfg.smtpHost, timeout: FETCH_TIMEOUT_MS })
    : net.connect({ host: cfg.smtpHost, port, timeout: FETCH_TIMEOUT_MS });

  const expectCode = async (validCodes) => {
    const reply = await readSmtpReply(sock);
    if (!validCodes.includes(reply.code)) {
      throw new Error(`SMTP rejected step (${reply.code}): ${reply.message}`);
    }
    return reply;
  };
  const sendCmd = async (line, validCodes) => {
    sock.write(`${line}\r\n`);
    return expectCode(validCodes);
  };

  try {
    await expectCode([220]);
    const ehloHost = cfg.appOrigin.replace(/^https?:\/\//, '').split('/')[0] || 'localhost';
    await sendCmd(`EHLO ${ehloHost}`, [250]);
    if (!cfg.smtpSecure) {
      await sendCmd('STARTTLS', [220]);
      sock = await new Promise((resolve, reject) => {
        const tlsSock = tls.connect(
          { socket: sock, host: cfg.smtpHost, servername: cfg.smtpHost, timeout: FETCH_TIMEOUT_MS },
          () => resolve(tlsSock)
        );
        tlsSock.once('error', reject);
      });
      await sendCmd(`EHLO ${ehloHost}`, [250]);
    }
    await sendCmd('AUTH LOGIN', [334]);
    await sendCmd(Buffer.from(cfg.smtpUser, 'utf8').toString('base64'), [334]);
    await sendCmd(Buffer.from(cfg.smtpPass, 'utf8').toString('base64'), [235]);
    await sendCmd(`MAIL FROM:<${fromAddr}>`, [250]);
    await sendCmd(`RCPT TO:<${to}>`, [250, 251]);
    await sendCmd('DATA', [354]);
    const boundary = `bi_${crypto.randomBytes(8).toString('hex')}`;
    const mime = [
      `From: ${cfg.mailFrom}`,
      `To: ${to}`,
      ...(replyTo ? [`Reply-To: ${replyTo}`] : []),
      `Subject: =?UTF-8?B?${Buffer.from(subject, 'utf8').toString('base64')}?=`,
      'MIME-Version: 1.0',
      `Content-Type: multipart/alternative; boundary="${boundary}"`,
      '',
      `--${boundary}`,
      'Content-Type: text/plain; charset=UTF-8',
      'Content-Transfer-Encoding: base64',
      '',
      Buffer.from(text, 'utf8').toString('base64'),
      '',
      `--${boundary}`,
      'Content-Type: text/html; charset=UTF-8',
      'Content-Transfer-Encoding: base64',
      '',
      Buffer.from(html, 'utf8').toString('base64'),
      '',
      `--${boundary}--`,
      '.',
    ].join('\r\n');
    await sendCmd(mime, [250]);
    await sendCmd('QUIT', [221]).catch(() => {});
  } finally {
    sock.destroy();
  }
}

function parseCookies(req) {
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

function maskEmail(email) {
  const [local, domain] = String(email || '').split('@');
  if (!local || !domain) return 'owner@email';
  return `${local.slice(0, 2)}***@${domain}`;
}

function maskIp(ip) {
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

function summarizeUa(uaRaw) {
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

function decodeJwtPayloadUnsafe(jwt) {
  const parts = String(jwt || '').split('.');
  if (parts.length !== 3) return null;
  try {
    return JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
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
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });
  if (!res.ok) return null;
  const data = await res.json();
  const user = data?.users?.[0];
  if (!user?.localId || user.disabled === true || !VALID_UID_RE.test(user.localId)) return null;
  const jwtClaims = decodeJwtPayloadUnsafe(idToken);
  const authTimeSec = Number(jwtClaims?.auth_time || 0) || Math.floor(Number(user.lastLoginAt || 0) / 1000);
  return {
    uid: user.localId,
    email: user.email || '',
    emailVerified: Boolean(user.emailVerified),
    displayName: user.displayName || '',
    authTimeSec,
  };
}

async function getGoogleAccessToken(serviceAccount) {
  if (!serviceAccount?.client_email || !serviceAccount?.private_key) return null;
  const now = Math.floor(Date.now() / 1000);
  const header = Buffer.from(JSON.stringify({ alg: 'RS256', typ: 'JWT' })).toString('base64url');
  const claim = Buffer.from(JSON.stringify({
    iss: serviceAccount.client_email,
    scope: 'https://www.googleapis.com/auth/datastore https://www.googleapis.com/auth/identitytoolkit',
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
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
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
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Firestore write failed (${res.status}): ${errText}`);
  }
  return true;
}

async function createFirestoreDocIfAbsent(cfg, collection, docId, record) {
  if (!cfg.firebaseProjectId || !cfg.serviceAccount) return true;
  const accessToken = await getGoogleAccessToken(cfg.serviceAccount);
  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(cfg.firebaseProjectId)}/databases/(default)/documents/${encodeURIComponent(collection)}?documentId=${encodeURIComponent(docId)}`;
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(toFirestoreFields(record)),
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });
  if (res.status === 409) return false;
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Firestore atomic create failed (${res.status}): ${errText}`);
  }
  return true;
}

async function deleteFirestoreDoc(cfg, collection, docId) {
  if (!cfg.firebaseProjectId || !cfg.serviceAccount) return;
  const accessToken = await getGoogleAccessToken(cfg.serviceAccount);
  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(cfg.firebaseProjectId)}/databases/(default)/documents/${encodeURIComponent(collection)}/${encodeURIComponent(docId)}`;
  await fetch(url, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${accessToken}` },
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  }).catch(() => {});
}

async function readFirestoreAdminDoc(cfg, collection, docId) {
  if (!cfg.firebaseProjectId || !cfg.serviceAccount) return null;
  const accessToken = await getGoogleAccessToken(cfg.serviceAccount);
  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(cfg.firebaseProjectId)}/databases/(default)/documents/${encodeURIComponent(collection)}/${encodeURIComponent(docId)}`;
  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${accessToken}` },
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });
  if (!res.ok) return null;
  return fromFirestoreDoc(await res.json());
}

async function listFirestoreDocs(cfg, collection, pageSize = 50) {
  if (!cfg.firebaseProjectId || !cfg.serviceAccount) return [];
  const accessToken = await getGoogleAccessToken(cfg.serviceAccount);
  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(cfg.firebaseProjectId)}/databases/(default)/documents/${encodeURIComponent(collection)}?pageSize=${Math.min(100, Math.max(1, pageSize))}`;
  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${accessToken}` },
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });
  if (!res.ok) return [];
  const data = await res.json().catch(() => ({}));
  return (data.documents || [])
    .map((doc) => fromFirestoreDoc(doc))
    .filter(Boolean);
}

async function lookupFirebaseUserByEmail(cfg, email) {
  if (!cfg.firebaseProjectId || !cfg.serviceAccount) return null;
  const accessToken = await getGoogleAccessToken(cfg.serviceAccount);
  const url = `https://identitytoolkit.googleapis.com/v1/projects/${encodeURIComponent(cfg.firebaseProjectId)}/accounts:lookup`;
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ email: [email] }),
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });
  if (!res.ok) return null;
  const data = await res.json().catch(() => ({}));
  const u = data?.users?.[0];
  return u?.localId ? { uid: u.localId, email: u.email || email } : null;
}

async function createFirebaseUserWithEmail(cfg, email, password) {
  if (!cfg.firebaseProjectId || !cfg.serviceAccount) {
    throw new HttpError(503, 'FIREBASE_SERVICE_ACCOUNT_JSON is required to create accounts.');
  }
  const accessToken = await getGoogleAccessToken(cfg.serviceAccount);
  const url = `https://identitytoolkit.googleapis.com/v1/projects/${encodeURIComponent(cfg.firebaseProjectId)}/accounts`;
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ email, password, emailVerified: true }),
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.localId) {
    throw new HttpError(400, data?.error?.message || `Could not create user (${res.status}).`);
  }
  return { uid: data.localId, email: data.email || email };
}

function sha256Hex(value) {
  return crypto.createHash('sha256').update(String(value || '')).digest('hex');
}

function normalizePassCode(raw) {
  return String(raw || '').trim().toUpperCase();
}

async function readFirestoreLicense(cfg, uid, bearerToken) {
  if (!cfg.firebaseProjectId || !bearerToken) return null;
  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(cfg.firebaseProjectId)}/databases/(default)/documents/licenses/${encodeURIComponent(uid)}`;
  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${bearerToken}` },
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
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
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), browsing-topics=(), payment=(self "https://checkout.razorpay.com")');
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
    const token = parseBearer(req);
    return verifyTokenString(token);
  }

  function clientIp(req) {
    return String(req.headers['x-forwarded-for'] || req.socket?.remoteAddress || 'unknown').split(',')[0].trim();
  }

  function isHttpsRequest(req) {
    const proto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim().toLowerCase();
    return Boolean(cfg.isVercel || proto === 'https' || req.socket?.encrypted);
  }

  function formatAdminCookie(token, maxAgeSec, req) {
    const secureAttr = isHttpsRequest(req) ? '; Secure' : '';
    return `bi_admin_sess=${encodeURIComponent(token)}; Path=/api/admin; HttpOnly; SameSite=Strict; Max-Age=${maxAgeSec}${secureAttr}`;
  }

  async function recordAuditLog({ event, actor = '', target = '', ipMasked = '' }) {
    const entry = {
      id: `aud_${crypto.randomBytes(8).toString('hex')}`,
      event: String(event || ''),
      actor: String(actor || ''),
      target: String(target || ''),
      ipMasked: String(ipMasked || ''),
      at: new Date().toISOString(),
    };
    const useFirestore = Boolean(cfg.serviceAccount && cfg.firebaseProjectId);
    if (useFirestore) {
      await writeFirestoreDoc(cfg, 'adminAuditLogs', entry.id, entry).catch(() => {});
    } else {
      const store = loadStore(cfg.storeFile);
      store.adminAuditLogs = [entry, ...(store.adminAuditLogs || [])].slice(0, 100);
      saveStore(cfg.storeFile, store);
    }
  }

  async function readSecurityDoc(key) {
    const useFirestore = Boolean(cfg.serviceAccount && cfg.firebaseProjectId);
    if (useFirestore) {
      return await readFirestoreAdminDoc(cfg, 'adminSecurity', key);
    }
    return loadStore(cfg.storeFile).adminSecurity[key] || null;
  }

  async function writeSecurityDoc(key, data) {
    const useFirestore = Boolean(cfg.serviceAccount && cfg.firebaseProjectId);
    if (useFirestore) {
      await writeFirestoreDoc(cfg, 'adminSecurity', key, data);
      return;
    }
    const store = loadStore(cfg.storeFile);
    store.adminSecurity[key] = data;
    saveStore(cfg.storeFile, store);
  }

  async function checkPasscodeRateLimit(ip) {
    const now = Date.now();
    const keys = [`ip_${sha256Hex(ip).slice(0, 16)}`, 'global_pass'];
    for (const key of keys) {
      const rec = await readSecurityDoc(key);
      if (rec && Number(rec.blockedUntilMs || 0) > now) {
        const waitMin = Math.max(1, Math.ceil((Number(rec.blockedUntilMs) - now) / 60000));
        return { blocked: true, waitMin };
      }
    }
    return { blocked: false, waitMin: 0 };
  }

  async function recordPasscodeFailure(ip) {
    const now = Date.now();
    const windowMs = 15 * 60 * 1000;
    const lockMs = 15 * 60 * 1000;
    const specs = [
      { key: `ip_${sha256Hex(ip).slice(0, 16)}`, maxFails: 5 },
      { key: 'global_pass', maxFails: 12 },
    ];
    for (const spec of specs) {
      const prev = await readSecurityDoc(spec.key);
      const inWindow = prev && (now - Number(prev.windowStartMs || 0) < windowMs);
      const nextFails = inWindow ? Number(prev.fails || 0) + 1 : 1;
      const windowStartMs = inWindow ? Number(prev.windowStartMs) : now;
      const blockedUntilMs = nextFails >= spec.maxFails ? now + lockMs : 0;
      await writeSecurityDoc(spec.key, { fails: nextFails, windowStartMs, blockedUntilMs });
    }
  }

  async function clearPasscodeFailures(ip) {
    await writeSecurityDoc(`ip_${sha256Hex(ip).slice(0, 16)}`, { fails: 0, windowStartMs: 0, blockedUntilMs: 0 });
    await writeSecurityDoc('global_pass', { fails: 0, windowStartMs: 0, blockedUntilMs: 0 });
  }

  function hasCustomMailer() {
    return Boolean(
      cfg.sendCustomMailHook ||
      cfg.resendApiKey ||
      (cfg.smtpHost && cfg.smtpUser && cfg.smtpPass)
    );
  }

  async function dispatchBrandedMail({ to, subject, html, text }) {
    if (cfg.sendCustomMailHook) {
      await cfg.sendCustomMailHook({ to, subject, html, text, replyTo: cfg.adminApproverEmail });
      return true;
    }
    if (cfg.resendApiKey) {
      const res = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${cfg.resendApiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: cfg.mailFrom,
          to: [to],
          reply_to: cfg.adminApproverEmail,
          subject,
          html,
          text,
        }),
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      });
      if (!res.ok) {
        const errBody = await res.text().catch(() => '');
        throw new HttpError(502, `Email delivery failed (${res.status}): ${errBody.slice(0, 120)}`);
      }
      return true;
    }
    if (cfg.smtpHost && cfg.smtpUser && cfg.smtpPass) {
      await sendSmtpMail(cfg, {
        to,
        subject,
        html,
        text,
        replyTo: cfg.adminApproverEmail,
      });
      return true;
    }
    return false;
  }

  async function mintFirebaseOobLink({ requestType, email, continueUrl = '', canHandleCodeInApp = false }) {
    if (!cfg.serviceAccount || !cfg.firebaseProjectId) {
      throw new HttpError(503, 'FIREBASE_SERVICE_ACCOUNT_JSON is required for custom auth links.');
    }
    const accessToken = await getGoogleAccessToken(cfg.serviceAccount);
    const endpoint = `https://identitytoolkit.googleapis.com/v1/projects/${encodeURIComponent(cfg.firebaseProjectId)}/accounts:sendOobCode`;
    const body = {
      requestType,
      email,
      returnOobLink: true,
      ...(continueUrl ? { continueUrl, canHandleCodeInApp } : {}),
    };
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const msg = data?.error?.message || `OOB link error (${res.status})`;
      if (msg === 'EMAIL_NOT_FOUND') return null;
      throw new HttpError(502, msg);
    }
    return data?.oobLink || '';
  }

  async function sendAdminApprovalEmail({
    email,
    continueUrl,
    challengeId,
    origin = '',
    requesterIpMasked = '',
    requesterUaSummary = '',
  }) {
    if (cfg.sendAdminEmailHook) {
      await cfg.sendAdminEmailHook({ email, continueUrl, challengeId });
      return;
    }
    if (hasCustomMailer() && cfg.serviceAccount && cfg.firebaseProjectId) {
      const oobLink = await mintFirebaseOobLink({
        requestType: 'EMAIL_SIGNIN',
        email,
        continueUrl,
        canHandleCodeInApp: true,
      });
      if (oobLink) {
        const brandedUrl = rewriteOobLinkToActionPage(oobLink, origin || cfg.appOrigin);
        const mail = buildBrandedAuthEmail({
          kind: 'EMAIL_SIGNIN',
          actionUrl: brandedUrl,
          email,
          requesterIpMasked,
          requesterUaSummary,
        });
        await dispatchBrandedMail({ to: email, ...mail });
        return;
      }
    }
    if (!cfg.firebaseApiKey) {
      throw new HttpError(503, 'Firebase API key required to send admin 2FA verification email.');
    }
    const res = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:sendOobCode?key=${encodeURIComponent(cfg.firebaseApiKey)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        requestType: 'EMAIL_SIGNIN',
        email,
        continueUrl,
        canHandleCodeInApp: true,
      }),
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
    if (!res.ok) {
      const errData = await res.json().catch(() => ({}));
      throw new HttpError(502, errData?.error?.message || `Could not send 2FA verification email (${res.status}).`);
    }
  }

  async function authorizeAdminSession(req) {
    const cookies = parseCookies(req);
    const token = cookies.bi_admin_sess || String(req.headers['x-admin-session'] || '').trim();
    if (!token) return { ok: false, method: null, email: '', jti: '', expiresAtMs: 0 };
    const decoded = verifyAdminSessionToken(cfg.tokenSecret, token);
    if (!decoded?.jti) return { ok: false, method: null, email: '', jti: '', expiresAtMs: 0 };
    const reqUaHash = sha256Hex(req.headers['user-agent'] || '');
    if (decoded.uaHash && decoded.uaHash !== reqUaHash) {
      return { ok: false, method: null, email: '', jti: '', expiresAtMs: 0 };
    }
    const useFirestore = Boolean(cfg.serviceAccount && cfg.firebaseProjectId);
    const rec = useFirestore
      ? await readFirestoreAdminDoc(cfg, 'adminSessions', decoded.jti)
      : loadStore(cfg.storeFile).adminSessions[decoded.jti];
    if (!rec || rec.active !== true || Number(rec.expiresAtMs || 0) <= Date.now()) {
      return { ok: false, method: null, email: '', jti: '', expiresAtMs: 0 };
    }
    return {
      ok: true,
      method: '2fa_email',
      email: rec.email || decoded.email || cfg.adminApproverEmail,
      jti: decoded.jti,
      expiresAtMs: Number(rec.expiresAtMs),
    };
  }

  async function getLicenseForUser(user) {
    if (!user) return null;
    let found = null;
    if (user.mode === 'firebase' && cfg.firebaseProjectId) {
      const remote = await readFirestoreLicense(cfg, user.uid, user.token);
      if (remote) found = remote;
      else if (cfg.serviceAccount) {
        const adminRemote = await readFirestoreAdminDoc(cfg, 'licenses', user.uid);
        if (adminRemote) found = adminRemote;
      }
    } else {
      const store = loadStore(cfg.storeFile);
      found = store.licenses[user.uid] || null;
    }

    if (isLicenseActive(found)) return found;

    const normEmail = String(user.email || '').trim().toLowerCase();
    if (!normEmail) return found;
    const emailHash = sha256Hex(normEmail);
    const useFirestore = Boolean(cfg.serviceAccount && cfg.firebaseProjectId);
    const pending = useFirestore
      ? await readFirestoreAdminDoc(cfg, 'pendingGrants', emailHash)
      : loadStore(cfg.storeFile).pendingGrants[emailHash];
    if (pending && pending.status === 'pending') {
      const promoted = await activateLicense({
        uid: user.uid,
        email: normEmail,
        planId: pending.planId || 'personal',
        provider: pending.provider || 'admin_grant',
        orderId: pending.orderId || `grant_${emailHash.slice(0, 12)}`,
        paymentId: pending.code || `grant_${emailHash.slice(0, 12)}`,
        durationDays: pending.durationDays,
        maxDevices: pending.maxDevices,
        planName: pending.planName,
        preferredLicenseKey: pending.licenseKey || undefined,
      });
      if (useFirestore) {
        await deleteFirestoreDoc(cfg, 'pendingGrants', emailHash);
      } else {
        const store = loadStore(cfg.storeFile);
        delete store.pendingGrants[emailHash];
        saveStore(cfg.storeFile, store);
      }
      return promoted;
    }

    return found;
  }

  const activationQueue = new Map();

  function withActivationLock(key, fn) {
    const prev = activationQueue.get(key) || Promise.resolve();
    const run = prev.catch(() => {}).then(fn);
    const tracked = run.finally(() => {
      if (activationQueue.get(key) === tracked) activationQueue.delete(key);
    });
    activationQueue.set(key, tracked);
    return tracked;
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
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
    const data = await res.json().catch(() => ({}));
    return { ok: res.ok, status: res.status, data };
  }

  async function activateLicense({
    uid,
    email,
    planId,
    provider,
    orderId,
    paymentId,
    durationDays,
    maxDevices,
    planName,
    preferredLicenseKey,
  }) {
    if (!VALID_UID_RE.test(String(uid || ''))) {
      throw new HttpError(400, 'Invalid account identifier.');
    }
    if (!cfg.sandboxMode && !(cfg.serviceAccount && cfg.firebaseProjectId)) {
      throw new HttpError(503, 'FIREBASE_SERVICE_ACCOUNT_JSON is required in production to persist licenses.');
    }

    const lockKey = orderId ? `ord:${orderId}` : `uid:${uid}`;
    return withActivationLock(lockKey, async () => {
      const plan = PLANS[planId] || PLANS.personal;
      const effectiveDays = Math.min(3650, Math.max(1, Math.trunc(Number(durationDays) || plan.durationDays)));
      const effectiveMaxDevices = Math.min(10, Math.max(1, Math.trunc(Number(maxDevices) || plan.maxDevices)));
      const effectivePlanName = String(planName || plan.name).trim().slice(0, 80) || plan.name;
      const useFirestore = Boolean(cfg.serviceAccount && cfg.firebaseProjectId);
      const store = loadStore(cfg.storeFile);
      const nowMs = Date.now();
      const nowIso = new Date(nowMs).toISOString();
      let acquiredFirestoreOrderLock = false;

      if (orderId) {
        if (useFirestore) {
          acquiredFirestoreOrderLock = await createFirestoreDocIfAbsent(cfg, 'processedOrders', orderId, {
            uid,
            orderId,
            paymentId: paymentId || '',
            planId: plan.id,
            amountInr: plan.priceInr,
            activatedAt: nowIso,
          });
          if (!acquiredFirestoreOrderLock) {
            const existingOrder = await readFirestoreAdminDoc(cfg, 'processedOrders', orderId);
            if (existingOrder?.uid && existingOrder.uid !== uid) {
              throw new HttpError(409, 'This payment order is already linked to a different account.');
            }
            const curLic = await readFirestoreAdminDoc(cfg, 'licenses', uid);
            if (curLic) return curLic;
          }
        } else {
          const existingOrder = store.processedOrders[orderId];
          if (existingOrder) {
            if (existingOrder.uid && existingOrder.uid !== uid) {
              throw new HttpError(409, 'This payment order is already linked to a different account.');
            }
            const curLic = store.licenses[uid];
            if (curLic) return curLic;
          }
        }
      }

      const existing = useFirestore
        ? await readFirestoreAdminDoc(cfg, 'licenses', uid)
        : store.licenses[uid];
      const prevExpMs = existing?.expiresAt ? Date.parse(existing.expiresAt) : 0;
      const baseMs = Number.isFinite(prevExpMs) && prevExpMs > nowMs ? prevExpMs : nowMs;
      const expiresAt = new Date(baseMs + effectiveDays * 86400 * 1000).toISOString();

      const record = {
        uid,
        email: email || existing?.email || '',
        planId: plan.id,
        planName: effectivePlanName,
        status: 'active',
        licensed: true,
        maxDevices: effectiveMaxDevices,
        licenseKey: preferredLicenseKey || existing?.licenseKey || generateLicenseKey(),
        provider,
        orderId: orderId || '',
        paymentId: paymentId || '',
        expiresAt,
        updatedAt: nowIso,
        purchasedAt: existing?.purchasedAt || nowIso,
      };

      if (useFirestore) {
        try {
          await writeFirestoreDoc(cfg, 'licenses', uid, record);
        } catch (err) {
          if (acquiredFirestoreOrderLock && orderId) {
            await deleteFirestoreDoc(cfg, 'processedOrders', orderId);
          }
          throw err;
        }
      }

      if (!cfg.isVercel || cfg.sandboxMode) {
        store.licenses[uid] = record;
        if (orderId) store.processedOrders[orderId] = record;
        saveStore(cfg.storeFile, store);
      }
      return record;
    });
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
          customMailerConfigured: hasCustomMailer(),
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
        if (!VALID_EMAIL_RE.test(email) || email.length > 254 || password.length < 6 || password.length > 128) {
          return sendJson(res, 400, { error: 'Valid email and password (6–128 chars) required.' });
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
          authTimeSec: Math.floor(Date.now() / 1000),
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
        if (!VALID_EMAIL_RE.test(email) || email.length > 254 || !password || password.length > 128) {
          return sendJson(res, 400, { error: 'Valid email and password required.' });
        }
        const store = loadStore(cfg.storeFile);
        const user = store.users[email];
        if (!user || !verifyPassword(password, user.passwordHash)) {
          return sendJson(res, 401, { error: 'Invalid email or password.' });
        }
        const idToken = issueSandboxToken(cfg.tokenSecret, {
          uid: user.uid,
          email: user.email,
          authTimeSec: Math.floor(Date.now() / 1000),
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

      if (pathname === '/api/auth/password-reset' && req.method === 'POST') {
        const body = parseJsonSafe(await readRawBody(req)) || {};
        const email = String(body.email || '').trim().toLowerCase();
        if (!VALID_EMAIL_RE.test(email) || email.length > 254) {
          return sendJson(res, 400, { error: 'Enter a valid email address.' });
        }
        const canServerReset = hasCustomMailer() && Boolean(cfg.serviceAccount && cfg.firebaseProjectId);
        if (!canServerReset) {
          return sendJson(res, 200, { sent: false, handledByServer: false });
        }
        const origin = (originAllowed && reqOrigin) ? reqOrigin : (requestOrigin(req) || cfg.appOrigin);
        const oobLink = await mintFirebaseOobLink({ requestType: 'PASSWORD_RESET', email });
        if (oobLink) {
          const brandedUrl = rewriteOobLinkToActionPage(oobLink, origin);
          const mail = buildBrandedAuthEmail({
            kind: 'PASSWORD_RESET',
            actionUrl: brandedUrl,
            email,
          });
          await dispatchBrandedMail({ to: email, ...mail });
        }
        return sendJson(res, 200, { sent: true, handledByServer: true });
      }

      if (pathname === '/api/app-auth/handoff' && req.method === 'POST') {
        const body = parseJsonSafe(await readRawBody(req)) || {};
        const idToken = String(body.idToken || parseBearer(req) || '').trim();
        const refreshToken = String(body.refreshToken || '').trim();
        const callback = String(body.callback || '').trim();
        const state = String(body.state || '').trim();
        if (!VALID_APP_STATE_RE.test(state)) {
          return sendJson(res, 400, { error: 'Invalid native authentication state.' });
        }
        if (!isAllowedNativeCallback(callback)) {
          return sendJson(res, 400, { error: 'Untrusted native callback URL.' });
        }
        const user = await verifyTokenString(idToken);
        if (!user?.uid) {
          return sendJson(res, 401, { error: 'Valid Firebase session token required.' });
        }
        const jti = `appauth_${crypto.randomBytes(12).toString('hex')}`;
        const expiresAtMs = Date.now() + 120 * 1000;
        const code = sealAppAuthCode(cfg.tokenSecret, {
          jti,
          uid: user.uid,
          email: user.email || '',
          idToken,
          refreshToken: refreshToken.slice(0, 4096),
          exp: expiresAtMs,
        });
        const redirectTarget = new URL(callback);
        redirectTarget.searchParams.set('code', code);
        redirectTarget.searchParams.set('state', state);
        return sendJson(res, 200, {
          redirectUrl: redirectTarget.toString(),
          expiresAtMs,
        });
      }

      if (pathname === '/api/app-auth/exchange' && req.method === 'POST') {
        const body = parseJsonSafe(await readRawBody(req)) || {};
        const code = String(body.code || '').trim();
        const payload = openAppAuthCode(cfg.tokenSecret, code);
        if (!payload) {
          return sendJson(res, 401, { error: 'Invalid or expired app sign-in code.' });
        }
        const useFirestore = Boolean(cfg.serviceAccount && cfg.firebaseProjectId);
        await withActivationLock(`appauth:${payload.jti}`, async () => {
          const lockId = `app_${payload.jti}`;
          if (useFirestore) {
            const created = await createFirestoreDocIfAbsent(cfg, 'processedOrders', lockId, {
              kind: 'app_auth',
              uid: payload.uid,
              consumedAt: new Date().toISOString(),
            });
            if (!created) {
              throw new HttpError(409, 'This sign-in code has already been used.');
            }
          } else {
            const store = loadStore(cfg.storeFile);
            if (store.processedOrders[lockId]) {
              throw new HttpError(409, 'This sign-in code has already been used.');
            }
            store.processedOrders[lockId] = {
              kind: 'app_auth',
              uid: payload.uid,
              consumedAt: new Date().toISOString(),
            };
            saveStore(cfg.storeFile, store);
          }
        });
        return sendJson(res, 200, {
          uid: payload.uid,
          email: payload.email || '',
          idToken: payload.idToken,
          refreshToken: payload.refreshToken || '',
          expiresIn: 3600,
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

      if (pathname === '/api/pass/redeem' && req.method === 'POST') {
        const user = await authenticateRequest(req);
        if (!user) return sendJson(res, 401, { error: 'Sign in required before redeeming a pass key.' });
        const body = parseJsonSafe(await readRawBody(req));
        const code = normalizePassCode(body?.code);
        if (!VALID_PASS_KEY_RE.test(code)) {
          return sendJson(res, 400, { error: 'Enter a valid pass key (format: BI-XXXX-XXXX-XXXX-XXXX).' });
        }
        const useFirestore = Boolean(cfg.serviceAccount && cfg.firebaseProjectId);
        if (!useFirestore && !cfg.sandboxMode) {
          return sendJson(res, 503, { error: 'FIREBASE_SERVICE_ACCOUNT_JSON is required to redeem pass keys.' });
        }

        const lic = await withActivationLock(`pass:${code}`, async () => {
          const passDoc = useFirestore
            ? await readFirestoreAdminDoc(cfg, 'passCodes', code)
            : loadStore(cfg.storeFile).passCodes[code];
          if (!passDoc) {
            throw new HttpError(404, 'Pass key not found.');
          }
          if (passDoc.status !== 'unused') {
            throw new HttpError(409, `This pass key is already ${passDoc.status || 'used'}.`);
          }
          const orderId = `redeem_${code}`;
          const rec = await activateLicense({
            uid: user.uid,
            email: user.email,
            planId: passDoc.planId || 'personal',
            provider: 'pass_code',
            orderId,
            paymentId: code,
            durationDays: passDoc.durationDays,
            maxDevices: passDoc.maxDevices,
            planName: passDoc.planName || PLANS.personal.name,
            preferredLicenseKey: code,
          });
          const updatedPass = {
            ...passDoc,
            code,
            status: 'redeemed',
            redeemedByUid: user.uid,
            redeemedByEmail: user.email || '',
            redeemedAt: new Date().toISOString(),
          };
          if (useFirestore) {
            await writeFirestoreDoc(cfg, 'passCodes', code, updatedPass);
          } else {
            const store = loadStore(cfg.storeFile);
            store.passCodes[code] = updatedPass;
            saveStore(cfg.storeFile, store);
          }
          return rec;
        });

        return sendJson(res, 200, { licensed: true, license: lic });
      }

      if (pathname === '/api/admin/session' && req.method === 'GET') {
        const authz = await authorizeAdminSession(req);
        return sendJson(res, 200, {
          authorized: authz.ok,
          method: authz.method,
          twoFactorRequired: true,
          approverMasked: maskEmail(cfg.adminApproverEmail),
          adminConfigured: Boolean(cfg.adminPassSecret.length >= 8 && cfg.adminApproverEmail),
          secretConfigured: cfg.adminPassSecret.length >= 8,
          firestoreAdminConfigured: Boolean(cfg.serviceAccount && cfg.firebaseProjectId),
          projectId: cfg.firebaseProjectId || (cfg.sandboxMode ? 'local-sandbox' : ''),
          email: authz.ok ? authz.email : '',
          expiresAtMs: authz.expiresAtMs || 0,
        });
      }

      if (pathname === '/api/admin/challenge/start' && req.method === 'POST') {
        const useFirestore = Boolean(cfg.serviceAccount && cfg.firebaseProjectId);
        if (!useFirestore && !cfg.sandboxMode) {
          return sendJson(res, 503, { error: 'FIREBASE_SERVICE_ACCOUNT_JSON is required for admin 2FA.' });
        }
        if (cfg.adminPassSecret.length < 8) {
          return sendJson(res, 503, { error: 'ADMIN_PASS_SECRET is not configured on server.' });
        }
        const ip = clientIp(req);
        const rate = await checkPasscodeRateLimit(ip);
        if (rate.blocked) {
          return sendJson(res, 429, { error: `Too many failed passcode attempts. Try again in ${rate.waitMin} minute(s).` });
        }
        const body = parseJsonSafe(await readRawBody(req)) || {};
        const provided = String(body.secret || req.headers['x-admin-secret'] || '').trim();
        if (!provided || !timingSafeHexEqual(sha256Hex(provided), sha256Hex(cfg.adminPassSecret))) {
          await recordPasscodeFailure(ip);
          await recordAuditLog({ event: 'passcode_failed', actor: 'unknown', ipMasked: maskIp(ip) });
          return sendJson(res, 403, { error: 'Invalid owner passcode.' });
        }
        await clearPasscodeFailures(ip);

        const challengeId = `chg_${crypto.randomBytes(12).toString('hex')}`;
        const approvalNonce = crypto.randomBytes(24).toString('hex');
        const pollToken = crypto.randomBytes(24).toString('hex');
        const nowMs = Date.now();
        const expiresAtMs = nowMs + 10 * 60 * 1000;
        const ua = String(req.headers['user-agent'] || '');
        const uaHash = sha256Hex(ua);
        const requesterIpMasked = maskIp(ip);
        const requesterUaSummary = summarizeUa(ua);
        const continueOrigin = (originAllowed && reqOrigin) ? reqOrigin : (requestOrigin(req) || cfg.appOrigin);
        const continueUrl = `${continueOrigin}/pass-gen?approve=${encodeURIComponent(challengeId)}&nonce=${encodeURIComponent(approvalNonce)}`;

        await sendAdminApprovalEmail({
          email: cfg.adminApproverEmail,
          continueUrl,
          challengeId,
          origin: continueOrigin,
          requesterIpMasked,
          requesterUaSummary,
        });

        const challengeDoc = {
          id: challengeId,
          status: 'pending',
          approvalNonceHash: sha256Hex(approvalNonce),
          pollTokenHash: sha256Hex(pollToken),
          approverEmail: cfg.adminApproverEmail,
          requesterUaHash: uaHash,
          requesterUaSummary,
          requesterIpMasked,
          createdAtMs: nowMs,
          createdAtSec: Math.floor(nowMs / 1000),
          expiresAtMs,
          approvedAtMs: 0,
          approvedByEmail: '',
        };
        if (useFirestore) {
          await writeFirestoreDoc(cfg, 'adminChallenges', challengeId, challengeDoc);
        } else {
          const store = loadStore(cfg.storeFile);
          store.adminChallenges[challengeId] = challengeDoc;
          saveStore(cfg.storeFile, store);
        }
        await recordAuditLog({
          event: 'challenge_started',
          actor: 'passcode',
          target: challengeId,
          ipMasked: requesterIpMasked,
        });
        return sendJson(res, 201, {
          challengeId,
          pollToken,
          expiresAtMs,
          approverMasked: maskEmail(cfg.adminApproverEmail),
        });
      }

      if (pathname === '/api/admin/challenge/inspect' && req.method === 'GET') {
        const challengeId = String(url.searchParams.get('id') || '').trim();
        const nonce = String(url.searchParams.get('nonce') || '').trim();
        if (!/^chg_[a-f0-9]{16,40}$/.test(challengeId) || !nonce) {
          return sendJson(res, 400, { error: 'Invalid verification link parameters.' });
        }
        const useFirestore = Boolean(cfg.serviceAccount && cfg.firebaseProjectId);
        const rec = useFirestore
          ? await readFirestoreAdminDoc(cfg, 'adminChallenges', challengeId)
          : loadStore(cfg.storeFile).adminChallenges[challengeId];
        if (!rec || !rec.approvalNonceHash || !timingSafeHexEqual(sha256Hex(nonce), rec.approvalNonceHash)) {
          return sendJson(res, 403, { error: 'This approval link is invalid, expired, or already used.' });
        }
        if (Date.now() > Number(rec.expiresAtMs || 0)) {
          return sendJson(res, 410, { error: 'This 2FA verification link has expired. Request a new one from the console.' });
        }
        return sendJson(res, 200, {
          challengeId,
          status: rec.status,
          expiresAtMs: Number(rec.expiresAtMs),
          createdAtMs: Number(rec.createdAtMs),
          requesterUaSummary: rec.requesterUaSummary || 'Browser',
          requesterIpMasked: rec.requesterIpMasked || 'unknown',
          approverEmail: rec.approverEmail || cfg.adminApproverEmail,
        });
      }

      if (pathname === '/api/admin/challenge/approve' && req.method === 'POST') {
        const user = await authenticateRequest(req);
        if (!user) return sendJson(res, 401, { error: 'Sign in verification via your email link is required.' });
        const userEmail = String(user.email || '').trim().toLowerCase();
        if (userEmail !== cfg.adminApproverEmail) {
          return sendJson(res, 403, { error: `Only ${maskEmail(cfg.adminApproverEmail)} can approve admin access.` });
        }
        if (!user.emailVerified && !(cfg.sandboxMode && user.mode === 'sandbox')) {
          return sendJson(res, 403, { error: 'Verified owner email session is required.' });
        }
        const body = parseJsonSafe(await readRawBody(req)) || {};
        const challengeId = String(body.challengeId || '').trim();
        const approvalNonce = String(body.approvalNonce || '').trim();
        if (!/^chg_[a-f0-9]{16,40}$/.test(challengeId) || !approvalNonce) {
          return sendJson(res, 400, { error: 'Missing challenge identifier or verification nonce.' });
        }
        const useFirestore = Boolean(cfg.serviceAccount && cfg.firebaseProjectId);
        const result = await withActivationLock(`approve:${challengeId}`, async () => {
          const rec = useFirestore
            ? await readFirestoreAdminDoc(cfg, 'adminChallenges', challengeId)
            : loadStore(cfg.storeFile).adminChallenges[challengeId];
          if (!rec) throw new HttpError(404, '2FA challenge not found.');
          if (rec.status !== 'pending') throw new HttpError(409, 'This 2FA request has already been used.');
          if (Date.now() > Number(rec.expiresAtMs || 0)) throw new HttpError(410, '2FA challenge expired.');
          if (!rec.approvalNonceHash || !timingSafeHexEqual(sha256Hex(approvalNonce), rec.approvalNonceHash)) {
            throw new HttpError(403, 'Invalid approval verification token.');
          }
          if (Number(user.authTimeSec || 0) < Number(rec.createdAtSec || 0) - 15) {
            throw new HttpError(403, 'Fresh email verification sign-in is required for this 2FA request.');
          }
          const updated = {
            ...rec,
            status: 'approved',
            approvalNonceHash: '',
            approvedAtMs: Date.now(),
            approvedByEmail: userEmail,
          };
          if (useFirestore) {
            await writeFirestoreDoc(cfg, 'adminChallenges', challengeId, updated);
          } else {
            const store = loadStore(cfg.storeFile);
            store.adminChallenges[challengeId] = updated;
            saveStore(cfg.storeFile, store);
          }
          return updated;
        });
        await recordAuditLog({
          event: 'challenge_approved',
          actor: userEmail,
          target: challengeId,
          ipMasked: maskIp(clientIp(req)),
        });
        return sendJson(res, 200, { approved: true, challengeId: result.id });
      }

      if (pathname === '/api/admin/challenge/claim' && req.method === 'POST') {
        const body = parseJsonSafe(await readRawBody(req)) || {};
        const challengeId = String(body.challengeId || '').trim();
        const pollToken = String(body.pollToken || '').trim();
        if (!/^chg_[a-f0-9]{16,40}$/.test(challengeId) || !pollToken) {
          return sendJson(res, 400, { error: 'Invalid challenge poll parameters.' });
        }
        const useFirestore = Boolean(cfg.serviceAccount && cfg.firebaseProjectId);
        const reqUaHash = sha256Hex(req.headers['user-agent'] || '');

        const outcome = await withActivationLock(`claim:${challengeId}`, async () => {
          const rec = useFirestore
            ? await readFirestoreAdminDoc(cfg, 'adminChallenges', challengeId)
            : loadStore(cfg.storeFile).adminChallenges[challengeId];
          if (!rec) throw new HttpError(404, 'Challenge not found.');
          if (!rec.pollTokenHash || !timingSafeHexEqual(sha256Hex(pollToken), rec.pollTokenHash)) {
            throw new HttpError(403, 'Challenge claim token mismatch.');
          }
          if (rec.requesterUaHash && rec.requesterUaHash !== reqUaHash) {
            throw new HttpError(403, 'Admin 2FA claim must happen from the browser that started the request.');
          }
          if (Date.now() > Number(rec.expiresAtMs || 0)) {
            throw new HttpError(410, '2FA challenge expired.');
          }
          if (rec.status === 'pending') {
            return { status: 'pending', expiresAtMs: Number(rec.expiresAtMs) };
          }
          if (rec.status !== 'approved') {
            throw new HttpError(409, '2FA challenge already claimed.');
          }

          const jti = `adms_${crypto.randomBytes(12).toString('hex')}`;
          const nowMs = Date.now();
          const sessionExpiresAtMs = nowMs + cfg.adminSessionTtlSec * 1000;
          const adminToken = issueAdminSessionToken(cfg.tokenSecret, {
            jti,
            email: rec.approvedByEmail || cfg.adminApproverEmail,
            uaHash: reqUaHash,
            exp: sessionExpiresAtMs,
          });
          const sessionDoc = {
            jti,
            active: true,
            email: rec.approvedByEmail || cfg.adminApproverEmail,
            uaHash: reqUaHash,
            ipMasked: maskIp(clientIp(req)),
            createdAtMs: nowMs,
            expiresAtMs: sessionExpiresAtMs,
          };
          const claimedDoc = {
            ...rec,
            status: 'claimed',
            pollTokenHash: '',
            approvalNonceHash: '',
          };
          if (useFirestore) {
            await writeFirestoreDoc(cfg, 'adminSessions', jti, sessionDoc);
            await writeFirestoreDoc(cfg, 'adminChallenges', challengeId, claimedDoc);
          } else {
            const store = loadStore(cfg.storeFile);
            store.adminSessions[jti] = sessionDoc;
            store.adminChallenges[challengeId] = claimedDoc;
            saveStore(cfg.storeFile, store);
          }
          return {
            status: 'claimed',
            authorized: true,
            expiresAtMs: sessionExpiresAtMs,
            adminToken,
            email: sessionDoc.email,
          };
        });

        if (outcome.status === 'pending') {
          return sendJson(res, 200, outcome);
        }
        await recordAuditLog({
          event: 'admin_session_claimed',
          actor: outcome.email,
          target: challengeId,
          ipMasked: maskIp(clientIp(req)),
        });
        res.setHeader('Set-Cookie', formatAdminCookie(outcome.adminToken, cfg.adminSessionTtlSec, req));
        return sendJson(res, 200, outcome);
      }

      if (pathname === '/api/admin/logout' && req.method === 'POST') {
        const authz = await authorizeAdminSession(req);
        if (authz.ok && authz.jti) {
          const useFirestore = Boolean(cfg.serviceAccount && cfg.firebaseProjectId);
          if (useFirestore) {
            const existing = await readFirestoreAdminDoc(cfg, 'adminSessions', authz.jti);
            if (existing) {
              await writeFirestoreDoc(cfg, 'adminSessions', authz.jti, { ...existing, active: false });
            }
          } else {
            const store = loadStore(cfg.storeFile);
            if (store.adminSessions[authz.jti]) {
              store.adminSessions[authz.jti].active = false;
              saveStore(cfg.storeFile, store);
            }
          }
          await recordAuditLog({
            event: 'admin_logout',
            actor: authz.email,
            target: authz.jti,
            ipMasked: maskIp(clientIp(req)),
          });
        }
        res.setHeader('Set-Cookie', formatAdminCookie('', 0, req));
        return sendJson(res, 200, { loggedOut: true });
      }

      if (pathname === '/api/admin/pass/list' && req.method === 'GET') {
        const authz = await authorizeAdminSession(req);
        if (!authz.ok) {
          return sendJson(res, 401, { error: '2FA email-verified admin session required.' });
        }
        const useFirestore = Boolean(cfg.serviceAccount && cfg.firebaseProjectId);
        const items = useFirestore
          ? await listFirestoreDocs(cfg, 'passCodes', 60)
          : Object.values(loadStore(cfg.storeFile).passCodes || {});
        items.sort((a, b) => Date.parse(b.createdAt || '') - Date.parse(a.createdAt || ''));
        return sendJson(res, 200, { passes: items.slice(0, 50) });
      }

      if (pathname === '/api/admin/pass/generate' && req.method === 'POST') {
        const authz = await authorizeAdminSession(req);
        if (!authz.ok) {
          return sendJson(res, 401, { error: '2FA email-verified admin session required.' });
        }
        const useFirestore = Boolean(cfg.serviceAccount && cfg.firebaseProjectId);
        if (!useFirestore && !cfg.sandboxMode) {
          return sendJson(res, 503, { error: 'FIREBASE_SERVICE_ACCOUNT_JSON is required to store generated passes.' });
        }
        const body = parseJsonSafe(await readRawBody(req)) || {};
        const count = Math.min(10, Math.max(1, Math.trunc(Number(body.count) || 1)));
        const durationDays = Math.min(3650, Math.max(1, Math.trunc(Number(body.durationDays) || PLANS.personal.durationDays)));
        const maxDevices = Math.min(10, Math.max(1, Math.trunc(Number(body.maxDevices) || PLANS.personal.maxDevices)));
        const planName = String(body.planName || PLANS.personal.name).trim().slice(0, 80) || PLANS.personal.name;
        const note = String(body.note || '').trim().slice(0, 140);
        const createdAt = new Date().toISOString();
        const createdBy = authz.email || cfg.adminApproverEmail;
        const store = useFirestore ? null : loadStore(cfg.storeFile);
        const records = [];

        for (let i = 0; i < count; i++) {
          const code = generateLicenseKey();
          const record = {
            code,
            status: 'unused',
            planId: 'personal',
            planName,
            durationDays,
            maxDevices,
            note,
            createdBy,
            createdAt,
          };
          if (useFirestore) {
            await writeFirestoreDoc(cfg, 'passCodes', code, record);
          } else {
            store.passCodes[code] = record;
          }
          records.push(record);
        }
        if (store) saveStore(cfg.storeFile, store);

        await recordAuditLog({
          event: 'pass_generated',
          actor: createdBy,
          target: records.map((r) => r.code).join(','),
          ipMasked: maskIp(clientIp(req)),
        });

        const origin = requestOrigin(req) || cfg.appOrigin;
        return sendJson(res, 201, {
          codes: records.map((r) => r.code),
          records: records.map((r) => ({ ...r, redeemUrl: `${origin}/?redeem=${encodeURIComponent(r.code)}` })),
        });
      }

      if (pathname === '/api/admin/pass/grant' && req.method === 'POST') {
        const authz = await authorizeAdminSession(req);
        if (!authz.ok) {
          return sendJson(res, 401, { error: '2FA email-verified admin session required.' });
        }
        const useFirestore = Boolean(cfg.serviceAccount && cfg.firebaseProjectId);
        if (!useFirestore && !cfg.sandboxMode) {
          return sendJson(res, 503, { error: 'FIREBASE_SERVICE_ACCOUNT_JSON is required to grant passes.' });
        }
        const body = parseJsonSafe(await readRawBody(req)) || {};
        const email = String(body.email || '').trim().toLowerCase();
        const password = String(body.password || '');
        if (!VALID_EMAIL_RE.test(email) || email.length > 254) {
          return sendJson(res, 400, { error: 'Enter a valid target account email.' });
        }
        if (password && (password.length < 6 || password.length > 128)) {
          return sendJson(res, 400, { error: 'Password must be 6–128 characters if provided.' });
        }
        const durationDays = Math.min(3650, Math.max(1, Math.trunc(Number(body.durationDays) || PLANS.personal.durationDays)));
        const maxDevices = Math.min(10, Math.max(1, Math.trunc(Number(body.maxDevices) || PLANS.personal.maxDevices)));
        const planName = String(body.planName || PLANS.personal.name).trim().slice(0, 80) || PLANS.personal.name;

        let targetUser = null;
        let createdAccount = false;
        if (useFirestore) {
          targetUser = await lookupFirebaseUserByEmail(cfg, email);
          if (!targetUser && password) {
            targetUser = await createFirebaseUserWithEmail(cfg, email, password);
            createdAccount = true;
          }
        } else {
          const store = loadStore(cfg.storeFile);
          if (store.users[email]) {
            targetUser = { uid: store.users[email].uid, email };
          } else if (password) {
            const uid = `usr_${crypto.randomBytes(8).toString('hex')}`;
            store.users[email] = {
              uid,
              email,
              passwordHash: hashPassword(password),
              createdAt: new Date().toISOString(),
            };
            saveStore(cfg.storeFile, store);
            targetUser = { uid, email };
            createdAccount = true;
          }
        }

        if (targetUser?.uid) {
          const rec = await activateLicense({
            uid: targetUser.uid,
            email: targetUser.email,
            planId: 'personal',
            provider: 'admin_grant',
            orderId: `grant_${crypto.randomBytes(6).toString('hex')}`,
            paymentId: authz.email || cfg.adminApproverEmail,
            durationDays,
            maxDevices,
            planName,
          });
          await recordAuditLog({
            event: 'pass_granted_active',
            actor: authz.email,
            target: targetUser.email,
            ipMasked: maskIp(clientIp(req)),
          });
          return sendJson(res, 200, {
            status: 'active',
            createdAccount,
            uid: targetUser.uid,
            email: targetUser.email,
            license: rec,
          });
        }

        const emailHash = sha256Hex(email);
        const pendingRecord = {
          status: 'pending',
          email,
          planId: 'personal',
          planName,
          durationDays,
          maxDevices,
          licenseKey: generateLicenseKey(),
          provider: 'admin_grant',
          orderId: `grant_${crypto.randomBytes(6).toString('hex')}`,
          createdBy: authz.email || cfg.adminApproverEmail,
          createdAt: new Date().toISOString(),
        };
        if (useFirestore) {
          await writeFirestoreDoc(cfg, 'pendingGrants', emailHash, pendingRecord);
        } else {
          const store = loadStore(cfg.storeFile);
          store.pendingGrants[emailHash] = pendingRecord;
          saveStore(cfg.storeFile, store);
        }
        await recordAuditLog({
          event: 'pass_granted_pending',
          actor: authz.email,
          target: email,
          ipMasked: maskIp(clientIp(req)),
        });
        return sendJson(res, 200, {
          status: 'pending',
          createdAccount: false,
          email,
          licenseKey: pendingRecord.licenseKey,
          durationDays,
          message: `Account ${email} has not signed up in ${cfg.firebaseProjectId || 'the store'} yet. Pending pass queued — it will unlock automatically on first web sign-in (or provide an initial password above to create the account immediately).`,
        });
      }

      if (pathname === '/api/admin/pass/revoke' && req.method === 'POST') {
        const authz = await authorizeAdminSession(req);
        if (!authz.ok) {
          return sendJson(res, 401, { error: '2FA email-verified admin session required.' });
        }
        const body = parseJsonSafe(await readRawBody(req)) || {};
        const code = normalizePassCode(body.code);
        if (!VALID_PASS_KEY_RE.test(code)) {
          return sendJson(res, 400, { error: 'Valid pass key required.' });
        }
        const useFirestore = Boolean(cfg.serviceAccount && cfg.firebaseProjectId);
        const passDoc = useFirestore
          ? await readFirestoreAdminDoc(cfg, 'passCodes', code)
          : loadStore(cfg.storeFile).passCodes[code];
        if (!passDoc) {
          return sendJson(res, 404, { error: 'Pass key not found.' });
        }
        const updated = {
          ...passDoc,
          code,
          status: 'revoked',
          revokedAt: new Date().toISOString(),
        };
        if (useFirestore) {
          await writeFirestoreDoc(cfg, 'passCodes', code, updated);
        } else {
          const store = loadStore(cfg.storeFile);
          store.passCodes[code] = updated;
          saveStore(cfg.storeFile, store);
        }
        await recordAuditLog({
          event: 'pass_revoked',
          actor: authz.email,
          target: code,
          ipMasked: maskIp(clientIp(req)),
        });
        return sendJson(res, 200, { revoked: true, record: updated });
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
            signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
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
            signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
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
          const paidCurrency = String(payment?.currency || order?.currency || 'INR').toUpperCase();
          const paidAmount = Number(
            payment?.amount ?? order?.amount_paid ?? (order?.status === 'paid' ? order?.amount : 0) ?? 0
          );
          const resolvedOrderId = payment?.order_id || order?.id || '';
          const resolvedPaymentId = payment?.id || '';
          const isPaidState = payment
            ? (!payment.status || payment.status === 'captured')
            : order?.status === 'paid';
          if (
            uid &&
            isPaidState &&
            paidCurrency === 'INR' &&
            paidAmount >= minPaise &&
            resolvedOrderId
          ) {
            await activateLicense({
              uid,
              email: payment?.notes?.email || order?.notes?.email || '',
              planId: plan.id,
              provider: 'razorpay',
              orderId: resolvedOrderId,
              paymentId: resolvedPaymentId,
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
        const isInsideDist = target === distDir || target.startsWith(distDir + path.sep);
        if (!isInsideDist) {
          return sendJson(res, 403, { error: 'Forbidden' });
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
