import http from 'node:http';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const DATA_DIR = path.join(__dirname, '.data');
const STORE_PATH = path.join(DATA_DIR, 'store.json');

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
    name: 'Personal License',
    priceUsd: 19,
    priceInr: 799,
    maxDevices: 3,
    summary: 'Single user across macOS, Windows, and Android.',
    features: [
      'macOS Universal, Windows x64/x86 & Android APK',
      'Activate up to 3 personal devices',
      'Signed v3.6+ desktop & mobile app updates',
      'Ad-free playback & local offline downloader',
    ],
  },
  pro: {
    id: 'pro',
    name: 'Pro All-Device',
    priceUsd: 39,
    priceInr: 1499,
    maxDevices: 5,
    summary: 'Extended device slots with priority release builds.',
    features: [
      'Everything in Personal License',
      'Up to 5 concurrent family or studio devices',
      'Priority GitHub release mirror & early patches',
      'Lifetime license key linked to your Firebase login',
    ],
  },
};

export function createConfig(overrides = {}) {
  const env = { ...process.env, ...overrides };
  const firebaseApiKey = (env.VITE_FIREBASE_API_KEY || '').trim();
  const firebaseProjectId = (env.VITE_FIREBASE_PROJECT_ID || '').trim();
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
  const sandboxMode = String(env.ALLOW_SANDBOX_MODE ?? (!firebaseApiKey ? 'true' : 'false')).toLowerCase() === 'true';
  return {
    port: Number(env.PORT || 8787),
    appOrigin: (env.APP_ORIGIN || 'http://localhost:5173').replace(/\/$/, ''),
    releasesBase: (env.GITHUB_RELEASES_BASE || 'https://github.com/Wroughtline/netmirror/releases/download/v3.6.0').replace(/\/$/, ''),
    githubToken: (env.GITHUB_TOKEN || '').trim(),
    githubRepo: (env.GITHUB_REPO || 'Wroughtline/netmirror').trim(),
    githubReleaseTag: (env.GITHUB_RELEASE_TAG || 'latest').trim(),
    githubApiBase: (env.GITHUB_API_BASE || 'https://api.github.com').replace(/\/$/, ''),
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
    tokenSecret: (env.STORE_TOKEN_SECRET || crypto.createHash('sha256').update(`${ROOT_DIR}:nm-store-v1`).digest('hex')),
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
  return `NM-${bytes.slice(0, 4)}-${bytes.slice(4, 8)}-${bytes.slice(8, 12)}-${bytes.slice(12, 16)}`;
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
  if (!cfg.firebaseApiKey || !idToken) return null;
  const res = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(cfg.firebaseApiKey)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ idToken }),
  });
  if (!res.ok) return null;
  const data = await res.json();
  const user = data?.users?.[0];
  if (!user?.localId) return null;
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

async function writeFirestoreLicense(cfg, uid, record) {
  if (!cfg.firebaseProjectId || !cfg.serviceAccount) return false;
  const accessToken = await getGoogleAccessToken(cfg.serviceAccount);
  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(cfg.firebaseProjectId)}/databases/(default)/documents/licenses/${encodeURIComponent(uid)}`;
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

function parseBearer(req) {
  const auth = req.headers.authorization || '';
  if (!auth.toLowerCase().startsWith('bearer ')) return '';
  return auth.slice(7).trim();
}

function sendJson(res, status, data) {
  const payload = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(payload);
}

function readRawBody(req, maxBytes = 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > maxBytes) {
        reject(new Error('Request payload too large'));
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
    }
    const store = loadStore(cfg.storeFile);
    return store.licenses[user.uid] || null;
  }

  async function activateLicense({ uid, email, planId, provider, orderId, paymentId }) {
    const plan = PLANS[planId] || PLANS.personal;
    const store = loadStore(cfg.storeFile);
    if (orderId && store.processedOrders[orderId]) {
      return store.processedOrders[orderId];
    }
    const existing = store.licenses[uid];
    const nowIso = new Date().toISOString();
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
      updatedAt: nowIso,
      purchasedAt: existing?.purchasedAt || nowIso,
    };

    if (cfg.serviceAccount && cfg.firebaseProjectId) {
      await writeFirestoreLicense(cfg, uid, record);
    }

    store.licenses[uid] = record;
    if (orderId) store.processedOrders[orderId] = record;
    saveStore(cfg.storeFile, store);
    return record;
  }

  const RELEASE_ARTIFACTS = [
    {
      id: 'macos-dmg',
      platform: 'macOS',
      arch: 'Universal (Apple Silicon + Intel)',
      format: 'DMG Installer',
      filename: 'NetMirror-macOS.dmg',
    },
    {
      id: 'macos-zip',
      platform: 'macOS',
      arch: 'Universal Archive',
      format: 'ZIP App Bundle',
      filename: 'NetMirror-macOS.zip',
    },
    {
      id: 'windows-x64',
      platform: 'Windows',
      arch: 'x86_64 (64-bit)',
      format: 'Portable EXE',
      filename: 'NetMirror-windows-x64.exe',
    },
    {
      id: 'windows-x86',
      platform: 'Windows',
      arch: 'x86 (32-bit)',
      format: 'Portable EXE',
      filename: 'NetMirror-windows-x86.exe',
    },
    {
      id: 'android-apk',
      platform: 'Android',
      arch: 'ARM64 / ARMv7 / x86 Universal',
      format: 'Signed APK',
      filename: 'NetMirror-android.apk',
    },
  ];

  function buildDownloads(cfgObj, dlToken = '') {
    const base = cfgObj.releasesBase;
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
    if (!(lic?.status === 'active' || lic?.licensed === true)) {
      return { errorStatus: 403, error: 'Active NetMirror license required before downloading builds.' };
    }
    return { uid: user.uid };
  }

  async function streamGithubAsset(res, artifact) {
    const ghHeaders = {
      Authorization: `Bearer ${cfg.githubToken}`,
      Accept: 'application/vnd.github+json',
      'User-Agent': 'NetMirror-Store',
    };
    const relPath = cfg.githubReleaseTag === 'latest'
      ? 'latest'
      : `tags/${encodeURIComponent(cfg.githubReleaseTag)}`;
    const relRes = await fetch(`${cfg.githubApiBase}/repos/${cfg.githubRepo}/releases/${relPath}`, {
      headers: ghHeaders,
    });
    if (!relRes.ok) {
      return sendJson(res, 502, {
        error: `GitHub release lookup failed (${relRes.status}) for ${cfg.githubRepo}. Verify GITHUB_TOKEN has Contents: Read access to this repository.`,
      });
    }
    const release = await relRes.json();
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
        'User-Agent': 'NetMirror-Store',
      },
      redirect: 'manual',
    });
    if (assetRes.status >= 300 && assetRes.status < 400) {
      const location = assetRes.headers.get('location');
      if (!location) {
        return sendJson(res, 502, { error: `GitHub redirect missing Location header (${assetRes.status}).` });
      }
      assetRes = await fetch(location, {
        headers: { 'User-Agent': 'NetMirror-Store' },
      });
    }
    if (!assetRes.ok || !assetRes.body) {
      return sendJson(res, 502, { error: `Failed to download release asset (${assetRes.status}).` });
    }
    const headers = {
      'Content-Type': assetRes.headers.get('content-type') || 'application/octet-stream',
      'Content-Disposition': `attachment; filename="${artifact.filename}"`,
      'Cache-Control': 'private, no-store',
    };
    const len = assetRes.headers.get('content-length');
    if (len) headers['Content-Length'] = len;
    res.writeHead(200, headers);
    Readable.fromWeb(assetRes.body).pipe(res);
  }

  return async function handler(req, res) {
    const url = new URL(req.url || '/', `http://${req.headers.host || '127.0.0.1'}`);
    const pathname = url.pathname;

    res.setHeader('Access-Control-Allow-Origin', cfg.appOrigin);
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    if (req.method === 'OPTIONS') {
      res.writeHead(204);
      res.end();
      return;
    }

    try {
      if (pathname === '/api/health' && req.method === 'GET') {
        return sendJson(res, 200, {
          ok: true,
          firebaseConfigured: Boolean(cfg.firebaseApiKey && cfg.firebaseProjectId),
          razorpayConfigured: Boolean(cfg.razorpayKeyId && cfg.razorpayKeySecret),
          stripeConfigured: Boolean(cfg.stripeSecretKey),
          githubProxyConfigured: Boolean(cfg.githubToken && cfg.githubRepo),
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
          licensed: license?.status === 'active',
          license,
        });
      }

      if (pathname === '/api/license' && req.method === 'GET') {
        const user = await authenticateRequest(req);
        if (!user) return sendJson(res, 401, { error: 'Sign in required.' });
        const lic = await getLicenseForUser(user);
        const active = lic?.status === 'active' || lic?.licensed === true;
        return sendJson(res, 200, {
          uid: user.uid,
          email: user.email,
          licensed: Boolean(active),
          license: lic,
        });
      }

      if (pathname === '/api/downloads' && req.method === 'GET') {
        const user = await authenticateRequest(req);
        if (!user) return sendJson(res, 401, { error: 'Sign in to access downloads.' });
        const lic = await getLicenseForUser(user);
        if (!(lic?.status === 'active' || lic?.licensed === true)) {
          return sendJson(res, 403, { error: 'Active NetMirror license required before downloading builds.' });
        }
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
          releaseTag: cfg.githubReleaseTag,
          artifacts: buildDownloads(cfg, dlToken),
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

        if (provider === 'razorpay' && cfg.razorpayKeyId && cfg.razorpayKeySecret) {
          const authHeader = Buffer.from(`${cfg.razorpayKeyId}:${cfg.razorpayKeySecret}`).toString('base64');
          const rzpRes = await fetch('https://api.razorpay.com/v1/orders', {
            method: 'POST',
            headers: {
              Authorization: `Basic ${authHeader}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              amount: plan.priceInr * 100,
              currency: 'INR',
              receipt: `nm_${user.uid.slice(0, 12)}_${Date.now()}`,
              notes: { uid: user.uid, email: user.email, planId: plan.id },
            }),
          });
          const order = await rzpRes.json();
          if (!rzpRes.ok) return sendJson(res, 502, { error: order?.error?.description || 'Razorpay order error' });
          return sendJson(res, 200, {
            provider: 'razorpay',
            orderId: order.id,
            amount: order.amount,
            currency: order.currency,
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
            'line_items[0][price_data][product_data][name]': `NetMirror — ${plan.name}`,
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
          amount: plan.priceUsd,
          currency: 'USD',
          plan,
        });
      }

      if (pathname === '/api/checkout/verify' && req.method === 'POST') {
        const user = await authenticateRequest(req);
        if (!user) return sendJson(res, 401, { error: 'Sign in required.' });
        const body = parseJsonSafe(await readRawBody(req));
        const provider = String(body?.provider || '');

        if (provider === 'razorpay') {
          if (!cfg.razorpayKeySecret) return sendJson(res, 503, { error: 'Razorpay secret missing.' });
          const orderId = String(body?.razorpay_order_id || '');
          const paymentId = String(body?.razorpay_payment_id || '');
          const sig = String(body?.razorpay_signature || '');
          const expected = signHmac(cfg.razorpayKeySecret, `${orderId}|${paymentId}`);
          if (!timingSafeHexEqual(sig, expected)) {
            return sendJson(res, 400, { error: 'Invalid Razorpay payment signature.' });
          }
          const rec = await activateLicense({
            uid: user.uid,
            email: user.email,
            planId: body?.planId || 'personal',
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
        const sig = String(req.headers['x-razorpay-signature'] || '');
        if (!cfg.razorpayWebhookSecret) return sendJson(res, 503, { error: 'Webhook secret not configured.' });
        const expected = crypto.createHmac('sha256', cfg.razorpayWebhookSecret).update(raw).digest('hex');
        if (!timingSafeHexEqual(sig, expected)) return sendJson(res, 400, { error: 'Invalid webhook signature.' });
        const event = parseJsonSafe(raw);
        if (event?.event === 'payment.captured') {
          const entity = event.payload?.payment?.entity;
          const uid = entity?.notes?.uid;
          if (uid) {
            await activateLicense({
              uid,
              email: entity.notes?.email || entity.email || '',
              planId: entity.notes?.planId || 'personal',
              provider: 'razorpay',
              orderId: entity.order_id,
              paymentId: entity.id,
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
          '.json': 'application/json',
        }[ext] || 'application/octet-stream';
        res.writeHead(200, { 'Content-Type': mime });
        fs.createReadStream(filePath).pipe(res);
        return;
      }

      return sendJson(res, 404, { error: 'Not found' });
    } catch (err) {
      return sendJson(res, 500, { error: err?.message || 'Internal server error' });
    }
  };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const cfg = createConfig();
  const server = http.createServer(createStoreHandler());
  server.listen(cfg.port, '127.0.0.1', () => {
    console.log(`NetMirror Store API listening on http://127.0.0.1:${cfg.port} (sandboxMode=${cfg.sandboxMode})`);
  });
}
