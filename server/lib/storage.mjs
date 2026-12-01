import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { FETCH_TIMEOUT_MS } from './config.mjs';
import { HttpError, VALID_UID_RE } from './security.mjs';

const COLLECTION_TO_STORE_KEY = {
  users: 'userProfiles',
  referralCodes: 'referralCodes',
  referrals: 'referrals',
  referralEvents: 'referralEvents',
  licenseEvents: 'licenseEvents',
  licenses: 'licenses',
  processedOrders: 'processedOrders',
  passCodes: 'passCodes',
  pendingGrants: 'pendingGrants',
  adminChallenges: 'adminChallenges',
  adminSessions: 'adminSessions',
  adminSecurity: 'adminSecurity',
};

export function loadStore(storeFile) {
  try {
    if (fs.existsSync(storeFile)) {
      const parsed = JSON.parse(fs.readFileSync(storeFile, 'utf8'));
      return {
        users: parsed.users || {},
        userProfiles: parsed.userProfiles || {},
        referralCodes: parsed.referralCodes || {},
        referrals: parsed.referrals || {},
        referralEvents: parsed.referralEvents || {},
        licenseEvents: parsed.licenseEvents || {},
        licenses: parsed.licenses || {},
        processedOrders: parsed.processedOrders || {},
        passCodes: parsed.passCodes || {},
        pendingGrants: parsed.pendingGrants || {},
        adminChallenges: parsed.adminChallenges || {},
        adminSessions: parsed.adminSessions || {},
        adminSecurity: parsed.adminSecurity || {},
        adminAuditLogs: parsed.adminAuditLogs || [],
        adminConfig: parsed.adminConfig || null,
      };
    }
  } catch {
    // recover cleanly if cache file is malformed
  }
  return {
    users: {},
    userProfiles: {},
    referralCodes: {},
    referrals: {},
    referralEvents: {},
    licenseEvents: {},
    licenses: {},
    processedOrders: {},
    passCodes: {},
    pendingGrants: {},
    adminChallenges: {},
    adminSessions: {},
    adminSecurity: {},
    adminAuditLogs: [],
    adminConfig: null,
  };
}

export function saveStore(storeFile, data) {
  fs.mkdirSync(path.dirname(storeFile), { recursive: true });
  const tmp = `${storeFile}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2));
  fs.renameSync(tmp, storeFile);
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

export async function verifyFirebaseIdToken(cfg, idToken) {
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

export async function getGoogleAccessToken(serviceAccount) {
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

function toFirestoreValue(v) {
  if (v === null || v === undefined) return { nullValue: null };
  if (typeof v === 'boolean') return { booleanValue: v };
  if (typeof v === 'number') {
    if (!Number.isFinite(v)) return { integerValue: '0' };
    return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
  }
  if (Array.isArray(v)) {
    return { arrayValue: { values: v.map((item) => toFirestoreValue(item)) } };
  }
  if (typeof v === 'object') {
    return { mapValue: toFirestoreFields(v) };
  }
  return { stringValue: String(v) };
}

export function toFirestoreFields(record) {
  const fields = {};
  for (const [k, v] of Object.entries(record || {})) {
    if (v !== undefined) fields[k] = toFirestoreValue(v);
  }
  return { fields };
}

function fromFirestoreValue(v) {
  if (!v || typeof v !== 'object') return undefined;
  if ('stringValue' in v) return v.stringValue;
  if ('booleanValue' in v) return v.booleanValue;
  if ('integerValue' in v) return Number(v.integerValue);
  if ('doubleValue' in v) return Number(v.doubleValue);
  if ('nullValue' in v) return null;
  if ('arrayValue' in v) return (v.arrayValue?.values || []).map(fromFirestoreValue);
  if ('mapValue' in v) return fromFirestoreFields(v.mapValue?.fields);
  return undefined;
}

function fromFirestoreFields(fields) {
  if (!fields) return null;
  const out = {};
  for (const [k, v] of Object.entries(fields)) {
    const decoded = fromFirestoreValue(v);
    if (decoded !== undefined) out[k] = decoded;
  }
  return out;
}

export function fromFirestoreDoc(doc) {
  const out = fromFirestoreFields(doc?.fields);
  if (!out) return null;
  if (doc?.name && !out._docId) {
    out._docId = doc.name.split('/').pop() || '';
  }
  return out;
}

export function createStoreRepo(cfg) {
  const useFirestore = () => Boolean(cfg.serviceAccount && cfg.firebaseProjectId);

  async function readDoc(collection, docId) {
    if (useFirestore()) {
      const accessToken = await getGoogleAccessToken(cfg.serviceAccount);
      const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(cfg.firebaseProjectId)}/databases/(default)/documents/${encodeURIComponent(collection)}/${encodeURIComponent(docId)}`;
      const res = await fetch(url, {
        headers: { Authorization: `Bearer ${accessToken}` },
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      });
      if (!res.ok) return null;
      return fromFirestoreDoc(await res.json());
    }
    const key = COLLECTION_TO_STORE_KEY[collection] || collection;
    return loadStore(cfg.storeFile)[key]?.[docId] || null;
  }

  async function writeDoc(collection, docId, record) {
    if (useFirestore()) {
      const accessToken = await getGoogleAccessToken(cfg.serviceAccount);
      const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(cfg.firebaseProjectId)}/databases/(default)/documents/${encodeURIComponent(collection)}/${encodeURIComponent(docId)}`;
      const cleanRecord = { ...record };
      delete cleanRecord._docId;
      const res = await fetch(url, {
        method: 'PATCH',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(toFirestoreFields(cleanRecord)),
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      });
      if (!res.ok) {
        const errText = await res.text();
        throw new Error(`Firestore write failed (${res.status}): ${errText}`);
      }
      return true;
    }
    const key = COLLECTION_TO_STORE_KEY[collection] || collection;
    const store = loadStore(cfg.storeFile);
    if (!store[key]) store[key] = {};
    store[key][docId] = record;
    saveStore(cfg.storeFile, store);
    return true;
  }

  async function createDocIfAbsent(collection, docId, record) {
    if (useFirestore()) {
      const accessToken = await getGoogleAccessToken(cfg.serviceAccount);
      const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(cfg.firebaseProjectId)}/databases/(default)/documents/${encodeURIComponent(collection)}?documentId=${encodeURIComponent(docId)}`;
      const cleanRecord = { ...record };
      delete cleanRecord._docId;
      const res = await fetch(url, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(toFirestoreFields(cleanRecord)),
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      });
      if (res.status === 409) return false;
      if (!res.ok) {
        const errText = await res.text();
        throw new Error(`Firestore atomic create failed (${res.status}): ${errText}`);
      }
      return true;
    }
    const key = COLLECTION_TO_STORE_KEY[collection] || collection;
    const store = loadStore(cfg.storeFile);
    if (!store[key]) store[key] = {};
    if (store[key][docId]) return false;
    store[key][docId] = record;
    saveStore(cfg.storeFile, store);
    return true;
  }

  async function deleteDoc(collection, docId) {
    if (useFirestore()) {
      const accessToken = await getGoogleAccessToken(cfg.serviceAccount);
      const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(cfg.firebaseProjectId)}/databases/(default)/documents/${encodeURIComponent(collection)}/${encodeURIComponent(docId)}`;
      await fetch(url, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${accessToken}` },
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      }).catch(() => {});
      return;
    }
    const key = COLLECTION_TO_STORE_KEY[collection] || collection;
    const store = loadStore(cfg.storeFile);
    if (store[key]) {
      delete store[key][docId];
      saveStore(cfg.storeFile, store);
    }
  }

  async function listAllDocs(collection, maxDocs = 500) {
    if (useFirestore()) {
      const accessToken = await getGoogleAccessToken(cfg.serviceAccount);
      const out = [];
      let pageToken = '';
      while (out.length < maxDocs) {
        const batch = Math.min(100, maxDocs - out.length);
        const qs = new URLSearchParams({ pageSize: String(batch) });
        if (pageToken) qs.set('pageToken', pageToken);
        const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(cfg.firebaseProjectId)}/databases/(default)/documents/${encodeURIComponent(collection)}?${qs.toString()}`;
        const res = await fetch(url, {
          headers: { Authorization: `Bearer ${accessToken}` },
          signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
        });
        if (!res.ok) break;
        const data = await res.json().catch(() => ({}));
        for (const doc of (data.documents || [])) {
          const decoded = fromFirestoreDoc(doc);
          if (decoded) out.push(decoded);
        }
        if (!data.nextPageToken) break;
        pageToken = data.nextPageToken;
      }
      return out;
    }
    const key = COLLECTION_TO_STORE_KEY[collection] || collection;
    const val = loadStore(cfg.storeFile)[key];
    return Array.isArray(val) ? val : Object.values(val || {});
  }

  async function queryEqual(collection, fieldPath, valueStr, limit = 100) {
    if (useFirestore()) {
      const accessToken = await getGoogleAccessToken(cfg.serviceAccount);
      const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(cfg.firebaseProjectId)}/databases/(default)/documents:runQuery`;
      const res = await fetch(url, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          structuredQuery: {
            from: [{ collectionId: collection }],
            where: {
              fieldFilter: {
                field: { fieldPath },
                op: 'EQUAL',
                value: { stringValue: String(valueStr || '') },
              },
            },
            limit: Math.min(200, Math.max(1, limit)),
          },
        }),
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      });
      if (!res.ok) return [];
      const rows = await res.json().catch(() => []);
      if (!Array.isArray(rows)) return [];
      return rows.map((r) => fromFirestoreDoc(r.document)).filter(Boolean);
    }
    const key = COLLECTION_TO_STORE_KEY[collection] || collection;
    return Object.values(loadStore(cfg.storeFile)[key] || {}).filter((item) => item?.[fieldPath] === valueStr);
  }

  async function readLicenseDirect(uid, bearerToken) {
    if (!cfg.firebaseProjectId || !bearerToken) return null;
    const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(cfg.firebaseProjectId)}/databases/(default)/documents/licenses/${encodeURIComponent(uid)}`;
    const res = await fetch(url, {
      headers: { Authorization: `Bearer ${bearerToken}` },
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
    if (!res.ok) return null;
    return fromFirestoreDoc(await res.json());
  }

  async function getConfig(docId = 'store') {
    if (useFirestore()) return await readDoc('adminConfig', docId);
    return loadStore(cfg.storeFile).adminConfig || null;
  }

  async function saveConfig(docId = 'store', value) {
    if (useFirestore()) return await writeDoc('adminConfig', docId, value);
    const store = loadStore(cfg.storeFile);
    store.adminConfig = value;
    saveStore(cfg.storeFile, store);
    return true;
  }

  async function appendAuditLog(entry) {
    if (useFirestore()) {
      await writeDoc('adminAuditLogs', entry.id, entry).catch(() => {});
      return;
    }
    const store = loadStore(cfg.storeFile);
    store.adminAuditLogs = [entry, ...(store.adminAuditLogs || [])].slice(0, 200);
    saveStore(cfg.storeFile, store);
  }

  async function listAuditLogs(limit = 100) {
    if (useFirestore()) {
      const logs = await listAllDocs('adminAuditLogs', Math.max(limit, 200));
      logs.sort((a, b) => (Number(b.atMs || 0) || Date.parse(b.at || '')) - (Number(a.atMs || 0) || Date.parse(a.at || '')));
      return logs.slice(0, limit);
    }
    const logs = loadStore(cfg.storeFile).adminAuditLogs || [];
    return [...logs]
      .sort((a, b) => (Number(b.atMs || 0) || Date.parse(b.at || '')) - (Number(a.atMs || 0) || Date.parse(a.at || '')))
      .slice(0, limit);
  }

  async function lookupFirebaseUserByEmail(email) {
    if (!useFirestore()) return null;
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

  async function createFirebaseUserWithEmail(email, password) {
    if (!useFirestore()) {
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

  async function mintFirebaseOobLink({ requestType, email, continueUrl = '', canHandleCodeInApp = false }) {
    if (!useFirestore()) {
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

  return {
    useFirestore,
    loadLocalStore: () => loadStore(cfg.storeFile),
    saveLocalStore: (data) => saveStore(cfg.storeFile, data),
    readDoc,
    writeDoc,
    createDocIfAbsent,
    deleteDoc,
    listAllDocs,
    queryEqual,
    readLicenseDirect,
    getConfig,
    saveConfig,
    appendAuditLog,
    listAuditLogs,
    lookupFirebaseUserByEmail,
    createFirebaseUserWithEmail,
    mintFirebaseOobLink,
  };
}
