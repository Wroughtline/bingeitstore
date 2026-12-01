import crypto from 'node:crypto';
import {
  HttpError,
  VALID_APP_STATE_RE,
  VALID_EMAIL_RE,
  clientIp,
  hashPassword,
  isAllowedNativeCallback,
  isDisposableEmail,
  issueSandboxToken,
  openAppAuthCode,
  parseBearer,
  parseJsonSafe,
  readRawBody,
  requestOrigin,
  sealAppAuthCode,
  sendJson,
  verifyPassword,
} from '../lib/security.mjs';

export function handleAuthRoute(ctx) {
  const {
    cfg,
    repo,
    mailer,
    rateLimiter,
    licensing,
    withLock,
    verifyTokenString,
    authenticateRequest,
    isLicenseActive,
  } = ctx;

  return async function routeAuth(req, res, pathname, reqOrigin, originAllowed) {
    if (pathname === '/api/auth/register' && req.method === 'POST') {
      if (!cfg.sandboxMode) {
        return sendJson(res, 403, { error: 'Use Firebase Auth client SDK when Firebase is configured.' });
      }
      const body = parseJsonSafe(await readRawBody(req));
      const email = String(body?.email || '').trim().toLowerCase();
      const password = String(body?.password || '');
      const emailVerified = body?.unverified ? false : true;
      if (!VALID_EMAIL_RE.test(email) || email.length > 254 || password.length < 6 || password.length > 128) {
        return sendJson(res, 400, { error: 'Valid email and password (6–128 chars) required.' });
      }
      if (isDisposableEmail(email)) {
        return sendJson(res, 403, { error: 'Disposable or temporary email addresses are not permitted.' });
      }
      const store = repo.loadLocalStore();
      if (store.users[email]) {
        return sendJson(res, 409, { error: 'Account already exists. Please sign in.' });
      }
      const uid = `usr_${crypto.randomBytes(8).toString('hex')}`;
      const nowIso = new Date(cfg.nowFn()).toISOString();
      store.users[email] = {
        uid,
        email,
        emailVerified,
        passwordHash: hashPassword(password),
        createdAt: nowIso,
      };
      repo.saveLocalStore(store);
      await licensing.ensureUserProfile({ uid, email, emailVerified }, clientIp(req));
      const idToken = issueSandboxToken(cfg.tokenSecret, {
        uid,
        email,
        emailVerified,
        authTimeSec: Math.floor(cfg.nowFn() / 1000),
        exp: cfg.nowFn() + 7 * 24 * 3600 * 1000,
      });
      return sendJson(res, 201, { uid, email, emailVerified, idToken, mode: 'sandbox' });
    }

    if (pathname === '/api/auth/login' && req.method === 'POST') {
      if (!cfg.sandboxMode) {
        return sendJson(res, 403, { error: 'Use Firebase Auth client SDK when Firebase is configured.' });
      }
      const body = parseJsonSafe(await readRawBody(req));
      const email = String(body?.email || '').trim().toLowerCase();
      const password = String(body?.password || '');
      if (!VALID_EMAIL_RE.test(email) || email.length > 254 || !password || password.length > 128) {
        return sendJson(res, 400, { error: 'Valid email and password required.' });
      }
      const store = repo.loadLocalStore();
      const user = store.users[email];
      if (!user || !verifyPassword(password, user.passwordHash)) {
        return sendJson(res, 401, { error: 'Invalid email or password.' });
      }
      const emailVerified = user.emailVerified !== false;
      const idToken = issueSandboxToken(cfg.tokenSecret, {
        uid: user.uid,
        email: user.email,
        emailVerified,
        authTimeSec: Math.floor(cfg.nowFn() / 1000),
        exp: cfg.nowFn() + 7 * 24 * 3600 * 1000,
      });
      const license = store.licenses[user.uid] || null;
      return sendJson(res, 200, {
        uid: user.uid,
        email: user.email,
        emailVerified,
        idToken,
        mode: 'sandbox',
        licensed: isLicenseActive(license, cfg.nowFn()),
        license,
      });
    }

    if (pathname === '/api/auth/sandbox-verify' && req.method === 'POST') {
      if (!cfg.sandboxMode) {
        return sendJson(res, 403, { error: 'Only available in sandbox test mode.' });
      }
      const user = await authenticateRequest(req);
      if (!user) return sendJson(res, 401, { error: 'Sign in required.' });
      const store = repo.loadLocalStore();
      if (store.users[user.email]) {
        store.users[user.email].emailVerified = true;
        repo.saveLocalStore(store);
      }
      await licensing.ensureUserProfile({ ...user, emailVerified: true });
      const idToken = issueSandboxToken(cfg.tokenSecret, {
        uid: user.uid,
        email: user.email,
        emailVerified: true,
        authTimeSec: Math.floor(cfg.nowFn() / 1000),
        exp: cfg.nowFn() + 7 * 24 * 3600 * 1000,
      });
      return sendJson(res, 200, { verified: true, idToken });
    }

    if (pathname === '/api/auth/password-reset' && req.method === 'POST') {
      const ip = clientIp(req);
      const rl = await rateLimiter.consumeBucket('reset_ip', ip, 8, 15 * 60 * 1000);
      if (!rl.allowed) {
        return sendJson(res, 429, { error: `Too many password reset requests. Try again in ${rl.retryAfterMin} minute(s).` });
      }
      const body = parseJsonSafe(await readRawBody(req)) || {};
      const email = String(body.email || '').trim().toLowerCase();
      if (!VALID_EMAIL_RE.test(email) || email.length > 254) {
        return sendJson(res, 400, { error: 'Enter a valid email address.' });
      }
      const canServerReset = mailer.hasCustomMailer() && repo.useFirestore();
      if (!canServerReset) {
        return sendJson(res, 200, { sent: false, handledByServer: false });
      }
      const origin = (originAllowed && reqOrigin) ? reqOrigin : (requestOrigin(cfg, req) || cfg.appOrigin);
      const oobLink = await repo.mintFirebaseOobLink({ requestType: 'PASSWORD_RESET', email });
      if (oobLink) {
        const brandedUrl = mailer.rewriteOobLinkToActionPage(oobLink, origin);
        const mail = mailer.buildBrandedAuthEmail({
          kind: 'PASSWORD_RESET',
          actionUrl: brandedUrl,
          email,
        });
        await mailer.dispatchBrandedMail({ to: email, ...mail });
      }
      return sendJson(res, 200, { sent: true, handledByServer: true });
    }

    if (pathname === '/api/auth/send-verification' && req.method === 'POST') {
      const user = await authenticateRequest(req);
      if (!user) return sendJson(res, 401, { error: 'Sign in required.' });
      if (user.emailVerified) {
        return sendJson(res, 200, { alreadyVerified: true, sent: false, handledByServer: true });
      }
      const ip = clientIp(req);
      const rl = await rateLimiter.consumeBucket('verify_ip', ip, 6, 15 * 60 * 1000);
      if (!rl.allowed) {
        return sendJson(res, 429, { error: `Too many verification email requests. Wait ${rl.retryAfterMin} minute(s).` });
      }
      const canServerVerify = mailer.hasCustomMailer() && repo.useFirestore() && Boolean(user.email);
      if (!canServerVerify) {
        return sendJson(res, 200, { sent: false, handledByServer: false });
      }
      const origin = (originAllowed && reqOrigin) ? reqOrigin : (requestOrigin(cfg, req) || cfg.appOrigin);
      const oobLink = await repo.mintFirebaseOobLink({
        requestType: 'VERIFY_EMAIL',
        email: user.email,
        continueUrl: `${origin}/dashboard`,
      });
      if (oobLink) {
        const brandedUrl = mailer.rewriteOobLinkToActionPage(oobLink, origin);
        const mail = mailer.buildBrandedAuthEmail({
          kind: 'VERIFY_EMAIL',
          actionUrl: brandedUrl,
          email: user.email,
        });
        await mailer.dispatchBrandedMail({ to: user.email, ...mail });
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
      await withLock(`appauth:${payload.jti}`, async () => {
        const lockId = `app_${payload.jti}`;
        const created = await repo.createDocIfAbsent('processedOrders', lockId, {
          kind: 'app_auth',
          uid: payload.uid,
          consumedAt: new Date().toISOString(),
        });
        if (!created) {
          throw new HttpError(409, 'This sign-in code has already been used.');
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

    return false;
  };
}
