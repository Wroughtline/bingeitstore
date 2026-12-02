import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { canonicalizeEmail } from './security.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const ROOT_DIR = path.resolve(__dirname, '../..');
const DEFAULT_DATA_DIR = process.env.VERCEL
  ? path.join(os.tmpdir(), 'nm-store')
  : path.join(ROOT_DIR, 'server', '.data');
export const DEFAULT_STORE_PATH = path.join(DEFAULT_DATA_DIR, 'store.json');
export const FETCH_TIMEOUT_MS = 10000;
export const DEFAULT_PROMO_START_ISO = '2026-12-01T00:00:00+05:30';
export const DEFAULT_PROMO_END_ISO = '2026-12-15T23:59:59+05:30';

const EPHEMERAL_FALLBACK_SECRET = crypto.randomBytes(32).toString('hex');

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
      'Cross-platform desktop and mobile sync',
    ],
  },
};

export const RELEASE_ARTIFACTS = [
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

let dotEnvLoaded = false;
export function loadDotEnv() {
  if (dotEnvLoaded) return;
  dotEnvLoaded = true;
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
  loadDotEnv();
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

  const rawApproverList = String(
    env.ADMIN_APPROVER_EMAILS || env.ADMIN_APPROVER_EMAIL || 'mohanrajauria@gmail.com,shubham007ff@gmail.com'
  );
  const adminApproverEmails = [];
  const adminApproverEmailSet = new Set();
  for (const rawItem of rawApproverList.split(',')) {
    const clean = rawItem.trim().toLowerCase();
    if (!clean || adminApproverEmailSet.has(clean)) continue;
    adminApproverEmailSet.add(clean);
    adminApproverEmails.push(clean);
  }
  if (adminApproverEmails.length === 0) {
    adminApproverEmails.push('mohanrajauria@gmail.com', 'shubham007ff@gmail.com');
    adminApproverEmailSet.add('mohanrajauria@gmail.com');
    adminApproverEmailSet.add('shubham007ff@gmail.com');
  }
  const adminApproverCanonicalSet = new Set(adminApproverEmails.map((em) => canonicalizeEmail(em)));

  const adminEmailSet = new Set(
    String(env.ADMIN_EMAILS || env.VITE_SUPPORT_EMAIL || 'mohanrajauria@gmail.com,shubham007ff@gmail.com')
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean)
  );
  for (const em of adminApproverEmails) adminEmailSet.add(em);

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
    adminApproverEmail: adminApproverEmails[0],
    adminApproverEmails,
    adminApproverEmailSet,
    adminApproverCanonicalSet,
    adminSessionTtlSec: Math.min(2592000, Math.max(300, Number(env.ADMIN_SESSION_TTL_SEC || 604800))),
    sendAdminEmailHook: typeof overrides.sendAdminEmail === 'function' ? overrides.sendAdminEmail : null,
    sendCustomMailHook: typeof overrides.sendCustomMail === 'function' ? overrides.sendCustomMail : null,
    resendApiKey: (env.RESEND_API_KEY || '').trim(),
    mailFrom: String(env.MAIL_FROM || env.SMTP_FROM || (env.SMTP_USER || '').trim() || 'BingeIt <onboarding@resend.dev>').trim(),
    smtpHost: (env.SMTP_HOST || '').trim(),
    smtpPort: Math.min(65535, Math.max(1, Number(env.SMTP_PORT || 587))),
    smtpUser: (env.SMTP_USER || '').trim(),
    smtpPass: (env.SMTP_PASS || '').trim(),
    smtpSecure: String(env.SMTP_SECURE || '').toLowerCase() === 'true' || Number(env.SMTP_PORT || 587) === 465,
    adminEmails: adminEmailSet,
    storeFile: env.STORE_FILE || DEFAULT_STORE_PATH,
    tokenSecret: deriveTokenSecret(env, serviceAccount, razorpayKeySecret),
    tokenSecretConfigured: Boolean((env.STORE_TOKEN_SECRET || '').trim().length >= 16),
    promoEnabled: String(env.PROMO_ENABLED ?? 'true').toLowerCase() === 'true',
    promoStartIso: String(env.PROMO_START_ISO || DEFAULT_PROMO_START_ISO).trim(),
    promoEndIso: String(env.PROMO_END_ISO || DEFAULT_PROMO_END_ISO).trim(),
    promoDays: Math.min(60, Math.max(1, Math.trunc(Number(env.PROMO_DAYS || 15)))),
    promoMaxDevices: Math.min(10, Math.max(1, Math.trunc(Number(env.PROMO_MAX_DEVICES || 3)))),
    referralEnabled: String(env.REFERRAL_ENABLED ?? 'true').toLowerCase() === 'true',
    referralRequiresPaid: String(env.REFERRAL_REQUIRES_PAID ?? 'true').toLowerCase() === 'true',
    referrerBonusDays: Math.min(30, Math.max(0, Math.trunc(Number(env.REFERRER_BONUS_DAYS ?? 7)))),
    refereeBonusDays: Math.min(30, Math.max(0, Math.trunc(Number(env.REFEREE_BONUS_DAYS ?? 0)))),
    maxReferralsPerUser: Math.min(100, Math.max(1, Math.trunc(Number(env.MAX_REFERRALS_PER_USER || 12)))),
    promoIpMaxPerDay: Math.min(100, Math.max(1, Math.trunc(Number(env.PROMO_IP_MAX || 3)))),
    referralIpMaxPerDay: Math.min(100, Math.max(1, Math.trunc(Number(env.REFERRAL_IP_MAX || 3)))),
    nowFn: typeof overrides.now === 'function' ? overrides.now : () => Date.now(),
  };
}

export function createStoreConfigManager(cfg, repo) {
  let cache = { exp: 0, value: null };

  async function getEffective(forceFresh = false) {
    const now = cfg.nowFn();
    if (!forceFresh && cache.exp > now && cache.value) {
      return cache.value;
    }
    const saved = await repo.getConfig('store').catch(() => null);
    const merged = {
      promoEnabled: typeof saved?.promoEnabled === 'boolean' ? saved.promoEnabled : cfg.promoEnabled,
      promoStartIso: String(saved?.promoStartIso || cfg.promoStartIso).trim() || DEFAULT_PROMO_START_ISO,
      promoEndIso: String(saved?.promoEndIso || cfg.promoEndIso).trim() || DEFAULT_PROMO_END_ISO,
      promoDays: Math.min(60, Math.max(1, Math.trunc(Number(saved?.promoDays ?? cfg.promoDays) || 15))),
      promoMaxDevices: Math.min(10, Math.max(1, Math.trunc(Number(saved?.promoMaxDevices ?? cfg.promoMaxDevices) || 3))),
      referralEnabled: typeof saved?.referralEnabled === 'boolean' ? saved.referralEnabled : cfg.referralEnabled,
      referralRequiresPaid: typeof saved?.referralRequiresPaid === 'boolean' ? saved.referralRequiresPaid : cfg.referralRequiresPaid,
      referrerBonusDays: Math.min(30, Math.max(0, Math.trunc(Number(saved?.referrerBonusDays ?? cfg.referrerBonusDays)))),
      refereeBonusDays: Math.min(30, Math.max(0, Math.trunc(Number(saved?.refereeBonusDays ?? cfg.refereeBonusDays)))),
      maxReferralsPerUser: Math.min(100, Math.max(1, Math.trunc(Number(saved?.maxReferralsPerUser ?? cfg.maxReferralsPerUser) || 12))),
      updatedAt: saved?.updatedAt || '',
      updatedBy: saved?.updatedBy || '',
    };
    cache = { exp: now + 15000, value: merged };
    return merged;
  }

  async function save(nextCfg) {
    await repo.saveConfig('store', nextCfg);
    cache = { exp: cfg.nowFn() + 15000, value: nextCfg };
    return nextCfg;
  }

  function evaluatePromo(effCfg) {
    const now = cfg.nowFn();
    const startsAtMs = Date.parse(effCfg.promoStartIso);
    const endsAtMs = Date.parse(effCfg.promoEndIso);
    const validDates = Number.isFinite(startsAtMs) && Number.isFinite(endsAtMs) && endsAtMs >= startsAtMs;
    const upcoming = Boolean(effCfg.promoEnabled && validDates && now < startsAtMs);
    const ended = Boolean(!validDates || now > endsAtMs);
    const active = Boolean(effCfg.promoEnabled && validDates && now >= startsAtMs && now <= endsAtMs);
    const msRemaining = active ? Math.max(0, endsAtMs - now) : 0;
    return {
      id: 'dec_launch_2026',
      name: `${effCfg.promoDays}-Day Launch Pass`,
      enabled: effCfg.promoEnabled,
      active,
      upcoming,
      ended,
      durationDays: effCfg.promoDays,
      maxDevices: effCfg.promoMaxDevices,
      priceInr: 0,
      startsAt: effCfg.promoStartIso,
      endsAt: effCfg.promoEndIso,
      startsAtMs: validDates ? startsAtMs : 0,
      endsAtMs: validDates ? endsAtMs : 0,
      msRemaining,
      paymentPaused: !cfg.razorpayKeyId && !cfg.stripeSecretKey,
    };
  }

  return { getEffective, save, evaluatePromo };
}
