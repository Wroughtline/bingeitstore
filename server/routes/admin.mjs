import crypto from 'node:crypto';
import { PLANS } from '../lib/config.mjs';
import {
  HttpError,
  VALID_EMAIL_RE,
  VALID_PASS_KEY_RE,
  VALID_UID_RE,
  canonicalizeEmail,
  clientIp,
  formatAdminCookie,
  generateLicenseKey,
  hashPassword,
  issueAdminSessionToken,
  isTrustedMutationOrigin,
  maskEmail,
  maskIp,
  normalizePassCode,
  parseCookies,
  parseJsonSafe,
  readRawBody,
  requestOrigin,
  sendJson,
  sha256Hex,
  summarizeUa,
  timingSafeHexEqual,
  verifyAdminSessionToken,
} from '../lib/security.mjs';

export function handleAdminRoute(ctx) {
  const {
    cfg,
    repo,
    storeCfg,
    mailer,
    rateLimiter,
    licensing,
    withLock,
    authenticateRequest,
    isLicenseActive,
  } = ctx;

  function isAuthorizedApproverEmail(emailRaw) {
    const clean = String(emailRaw || '').trim().toLowerCase();
    if (!clean) return false;
    const approverSet = cfg.adminApproverEmailSet || new Set(cfg.adminApproverEmails || []);
    const canonicalSet = cfg.adminApproverCanonicalSet || new Set();
    return approverSet.has(clean) || canonicalSet.has(canonicalizeEmail(clean));
  }

  async function authorizeAdminSession(req) {
    const cookies = parseCookies(req);
    const token = cookies.bi_admin_sess || String(req.headers['x-admin-session'] || '').trim();
    if (!token) return { ok: false, method: null, email: '', jti: '', expiresAtMs: 0 };
    const decoded = verifyAdminSessionToken(cfg.tokenSecret, token, cfg.nowFn());
    if (!decoded?.jti || !decoded?.uaHash || !decoded?.email) {
      return { ok: false, method: null, email: '', jti: '', expiresAtMs: 0 };
    }
    const reqUaHash = sha256Hex(req.headers['user-agent'] || '');
    if (!timingSafeHexEqual(decoded.uaHash, reqUaHash)) {
      return { ok: false, method: null, email: '', jti: '', expiresAtMs: 0 };
    }
    const rec = await repo.readDoc('adminSessions', decoded.jti);
    if (!rec || rec.active !== true || Number(rec.expiresAtMs || 0) <= cfg.nowFn()) {
      return { ok: false, method: null, email: '', jti: '', expiresAtMs: 0 };
    }
    if (!rec.email || canonicalizeEmail(rec.email) !== canonicalizeEmail(decoded.email)) {
      return { ok: false, method: null, email: '', jti: '', expiresAtMs: 0 };
    }
    if (!isAuthorizedApproverEmail(rec.email)) {
      return { ok: false, method: null, email: '', jti: '', expiresAtMs: 0 };
    }
    return {
      ok: true,
      method: '2fa_email',
      email: rec.email,
      jti: decoded.jti,
      expiresAtMs: Number(rec.expiresAtMs),
    };
  }

  function resolveTargetApprovers(requested) {
    const list = Array.isArray(cfg.adminApproverEmails) && cfg.adminApproverEmails.length
      ? cfg.adminApproverEmails
      : [cfg.adminApproverEmail];
    const cleanReq = String(requested || '').trim().toLowerCase();
    if (!cleanReq || cleanReq === 'all' || cleanReq === 'both') {
      return list;
    }
    const matched = list.find((em) => (
      em === cleanReq ||
      canonicalizeEmail(em) === canonicalizeEmail(cleanReq) ||
      maskEmail(em).toLowerCase() === cleanReq
    ));
    if (!matched) {
      throw new HttpError(400, 'Selected verification email is not an authorized admin approver.');
    }
    return [matched];
  }

  function resolveInspectApproverEmail(rec, tagParam) {
    const candidates = Array.isArray(rec.approverEmails) && rec.approverEmails.length
      ? rec.approverEmails
      : [rec.approverEmail || cfg.adminApproverEmail];
    const cleanTag = String(tagParam || '').trim().toLowerCase();
    if (!cleanTag) return candidates[0];
    return candidates.find((em) => (
      sha256Hex(em).slice(0, 12) === cleanTag ||
      maskEmail(em).toLowerCase() === cleanTag ||
      em.toLowerCase() === cleanTag
    )) || candidates[0];
  }

  return async function routeAdmin(req, res, pathname, url, reqOrigin, originAllowed) {
    if (!pathname.startsWith('/api/admin/')) return false;

    if (req.method === 'POST' && !isTrustedMutationOrigin(cfg, req)) {
      return sendJson(res, 403, { error: 'Untrusted cross-origin request rejected.' });
    }

    if (pathname === '/api/admin/session' && req.method === 'GET') {
      const authz = await authorizeAdminSession(req);
      const approverList = Array.isArray(cfg.adminApproverEmails) ? cfg.adminApproverEmails : [];
      const adminConfigured = Boolean(cfg.adminPassSecret.length >= 8 && approverList.length > 0);
      if (!authz.ok) {
        return sendJson(res, 200, {
          authorized: false,
          method: null,
          twoFactorRequired: true,
          adminConfigured,
          email: '',
          expiresAtMs: 0,
        });
      }
      return sendJson(res, 200, {
        authorized: true,
        method: authz.method,
        twoFactorRequired: true,
        approverMasked: approverList.map(maskEmail).join(' · '),
        approverOptions: approverList.map((em) => ({ id: maskEmail(em), masked: maskEmail(em) })),
        sessionTtlSec: cfg.adminSessionTtlSec,
        adminConfigured,
        secretConfigured: cfg.adminPassSecret.length >= 8,
        firestoreAdminConfigured: repo.useFirestore(),
        projectId: cfg.firebaseProjectId || (cfg.sandboxMode ? 'local-sandbox' : ''),
        email: authz.email,
        expiresAtMs: authz.expiresAtMs || 0,
      });
    }

    if (pathname === '/api/admin/challenge/start' && req.method === 'POST') {
      if (!repo.useFirestore() && !cfg.sandboxMode) {
        return sendJson(res, 503, { error: 'FIREBASE_SERVICE_ACCOUNT_JSON is required for admin 2FA.' });
      }
      if (cfg.adminPassSecret.length < 8) {
        return sendJson(res, 503, { error: 'ADMIN_PASS_SECRET is not configured on server.' });
      }
      if (!cfg.adminApproverEmails || cfg.adminApproverEmails.length === 0) {
        return sendJson(res, 503, { error: 'ADMIN_APPROVER_EMAIL is not configured on server.' });
      }
      const ip = clientIp(req);
      const rate = await rateLimiter.checkPasscode(ip);
      if (rate.blocked) {
        return sendJson(res, 429, { error: `Too many failed passcode attempts. Try again in ${rate.waitMin} minute(s).` });
      }
      const body = parseJsonSafe(await readRawBody(req)) || {};
      const provided = String(body.secret || '').trim();
      if (!provided || !timingSafeHexEqual(sha256Hex(provided), sha256Hex(cfg.adminPassSecret))) {
        await rateLimiter.recordPasscodeFailure(ip);
        await rateLimiter.recordAuditLog({ event: 'passcode_failed', actor: 'unknown', ipMasked: maskIp(ip) });
        return sendJson(res, 403, { error: 'Invalid owner passcode.' });
      }
      await rateLimiter.clearPasscodeFailures(ip);

      const targetEmails = resolveTargetApprovers(body.approver);
      const challengeId = `chg_${crypto.randomBytes(12).toString('hex')}`;
      const approvalNonce = crypto.randomBytes(24).toString('hex');
      const pollToken = crypto.randomBytes(24).toString('hex');
      const nowMs = cfg.nowFn();
      const expiresAtMs = nowMs + 10 * 60 * 1000;
      const ua = String(req.headers['user-agent'] || '');
      const uaHash = sha256Hex(ua);
      const requesterIpMasked = maskIp(ip);
      const requesterUaSummary = summarizeUa(ua);
      const continueOrigin = (originAllowed && reqOrigin) ? reqOrigin : (requestOrigin(cfg, req) || cfg.appOrigin);
      const baseContinueUrl = `${continueOrigin}/pass-gen?approve=${encodeURIComponent(challengeId)}&nonce=${encodeURIComponent(approvalNonce)}`;

      const sentRecipients = [];
      let lastMailErr = null;
      for (const targetEmail of targetEmails) {
        const targetContinueUrl = targetEmails.length > 1
          ? `${baseContinueUrl}&approver=${encodeURIComponent(sha256Hex(targetEmail).slice(0, 12))}`
          : baseContinueUrl;
        try {
          await mailer.sendAdminApprovalEmail({
            email: targetEmail,
            continueUrl: targetContinueUrl,
            challengeId,
            origin: continueOrigin,
            requesterIpMasked,
            requesterUaSummary,
          });
          sentRecipients.push(targetEmail);
        } catch (err) {
          lastMailErr = err;
          if (targetEmails.length === 1) throw err;
        }
      }
      if (sentRecipients.length === 0) {
        throw lastMailErr || new HttpError(502, 'Could not send 2FA verification email.');
      }

      const challengeDoc = {
        id: challengeId,
        status: 'pending',
        approvalNonceHash: sha256Hex(approvalNonce),
        pollTokenHash: sha256Hex(pollToken),
        approverEmail: sentRecipients[0],
        approverEmails: sentRecipients,
        requesterUaHash: uaHash,
        requesterUaSummary,
        requesterIpMasked,
        createdAtMs: nowMs,
        createdAtSec: Math.floor(nowMs / 1000),
        expiresAtMs,
        approvedAtMs: 0,
        approvedByEmail: '',
      };
      await repo.writeDoc('adminChallenges', challengeId, challengeDoc);
      await rateLimiter.recordAuditLog({
        event: 'challenge_started',
        actor: 'passcode',
        target: challengeId,
        ipMasked: requesterIpMasked,
      });
      return sendJson(res, 201, {
        challengeId,
        pollToken,
        expiresAtMs,
        approverMasked: sentRecipients.map(maskEmail).join(' · '),
        sessionTtlSec: cfg.adminSessionTtlSec,
      });
    }

    if (pathname === '/api/admin/challenge/inspect' && req.method === 'GET') {
      const ip = clientIp(req);
      const blocked = await rateLimiter.checkBlocked('admin_inspect_fail', ip);
      if (blocked.blocked) {
        return sendJson(res, 429, { error: `Too many invalid verification link checks. Try again in ${blocked.waitMin} minute(s).` });
      }
      const bucket = await rateLimiter.consumeBucket('admin_inspect_ip', ip, 25, 15 * 60 * 1000);
      if (!bucket.allowed) {
        return sendJson(res, 429, { error: `Too many verification requests. Wait ${bucket.retryAfterMin} minute(s).` });
      }
      const challengeId = String(url.searchParams.get('id') || '').trim();
      const nonce = String(url.searchParams.get('nonce') || '').trim();
      const approverTag = String(url.searchParams.get('approver') || '').trim();
      if (!/^chg_[a-f0-9]{16,40}$/.test(challengeId) || !nonce) {
        return sendJson(res, 400, { error: 'Invalid verification link parameters.' });
      }
      const rec = await repo.readDoc('adminChallenges', challengeId);
      if (!rec || !rec.approvalNonceHash || !timingSafeHexEqual(sha256Hex(nonce), rec.approvalNonceHash)) {
        await rateLimiter.recordFailure('admin_inspect_fail', ip, 5, 15 * 60 * 1000, 15 * 60 * 1000);
        await rateLimiter.recordAuditLog({ event: 'admin_inspect_failed', actor: 'unknown', target: challengeId, ipMasked: maskIp(ip) });
        return sendJson(res, 403, { error: 'This approval link is invalid, expired, or already used.' });
      }
      if (cfg.nowFn() > Number(rec.expiresAtMs || 0)) {
        return sendJson(res, 410, { error: 'This 2FA verification link has expired. Request a new one from the console.' });
      }
      await rateLimiter.clearFailures('admin_inspect_fail', ip);
      const resolvedApprover = resolveInspectApproverEmail(rec, approverTag);
      return sendJson(res, 200, {
        challengeId,
        status: rec.status,
        expiresAtMs: Number(rec.expiresAtMs),
        createdAtMs: Number(rec.createdAtMs),
        requesterUaSummary: rec.requesterUaSummary || 'Browser',
        requesterIpMasked: rec.requesterIpMasked || 'unknown',
        approverEmail: resolvedApprover,
        sessionTtlSec: cfg.adminSessionTtlSec,
      });
    }

    if (pathname === '/api/admin/challenge/approve' && req.method === 'POST') {
      if (!cfg.adminApproverEmails || cfg.adminApproverEmails.length === 0) {
        return sendJson(res, 503, { error: 'ADMIN_APPROVER_EMAIL is not configured on server.' });
      }
      const ip = clientIp(req);
      const blocked = await rateLimiter.checkBlocked('admin_approve_fail', ip);
      if (blocked.blocked) {
        return sendJson(res, 429, { error: `Too many failed approval attempts. Try again in ${blocked.waitMin} minute(s).` });
      }
      const user = await authenticateRequest(req);
      if (!user) return sendJson(res, 401, { error: 'Sign in verification via your email link is required.' });
      const userEmail = String(user.email || '').trim().toLowerCase();
      if (!isAuthorizedApproverEmail(userEmail)) {
        await rateLimiter.recordFailure('admin_approve_fail', ip, 5, 15 * 60 * 1000, 15 * 60 * 1000);
        await rateLimiter.recordAuditLog({ event: 'admin_approve_unauthorized', actor: userEmail || user.uid, ipMasked: maskIp(ip) });
        return sendJson(res, 403, { error: 'Your signed-in email is not authorized to approve admin access.' });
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
      const result = await withLock(`approve:${challengeId}`, async () => {
        const rec = await repo.readDoc('adminChallenges', challengeId);
        if (!rec) throw new HttpError(404, '2FA challenge not found.');
        if (rec.status !== 'pending') throw new HttpError(409, 'This 2FA request has already been used.');
        if (cfg.nowFn() > Number(rec.expiresAtMs || 0)) throw new HttpError(410, '2FA challenge expired.');
        if (!rec.approvalNonceHash || !timingSafeHexEqual(sha256Hex(approvalNonce), rec.approvalNonceHash)) {
          await rateLimiter.recordFailure('admin_approve_fail', ip, 5, 15 * 60 * 1000, 15 * 60 * 1000);
          throw new HttpError(403, 'Invalid approval verification token.');
        }
        if (Number(user.authTimeSec || 0) < Number(rec.createdAtSec || 0) - 15) {
          throw new HttpError(403, 'Fresh email verification sign-in is required for this 2FA request.');
        }
        const updated = {
          ...rec,
          status: 'approved',
          approvalNonceHash: '',
          approvedAtMs: cfg.nowFn(),
          approvedByEmail: userEmail,
        };
        await repo.writeDoc('adminChallenges', challengeId, updated);
        return updated;
      });
      await rateLimiter.clearFailures('admin_approve_fail', ip);
      await rateLimiter.recordAuditLog({
        event: 'challenge_approved',
        actor: userEmail,
        target: challengeId,
        ipMasked: maskIp(ip),
      });
      return sendJson(res, 200, { approved: true, challengeId: result.id });
    }

    if (pathname === '/api/admin/challenge/claim' && req.method === 'POST') {
      const ip = clientIp(req);
      const bucket = await rateLimiter.consumeBucket('admin_claim_ip', ip, 120, 5 * 60 * 1000);
      if (!bucket.allowed) {
        return sendJson(res, 429, { error: `Too many claim checks. Wait ${bucket.retryAfterMin} minute(s).` });
      }
      const body = parseJsonSafe(await readRawBody(req)) || {};
      const challengeId = String(body.challengeId || '').trim();
      const pollToken = String(body.pollToken || '').trim();
      if (!/^chg_[a-f0-9]{16,40}$/.test(challengeId) || !pollToken) {
        return sendJson(res, 400, { error: 'Invalid challenge poll parameters.' });
      }
      const reqUaHash = sha256Hex(req.headers['user-agent'] || '');

      const outcome = await withLock(`claim:${challengeId}`, async () => {
        const rec = await repo.readDoc('adminChallenges', challengeId);
        if (!rec) throw new HttpError(404, 'Challenge not found.');
        if (!rec.pollTokenHash || !timingSafeHexEqual(sha256Hex(pollToken), rec.pollTokenHash)) {
          throw new HttpError(403, 'Challenge claim token mismatch.');
        }
        if (rec.requesterUaHash && rec.requesterUaHash !== reqUaHash) {
          throw new HttpError(403, 'Admin 2FA claim must happen from the browser that started the request.');
        }
        if (cfg.nowFn() > Number(rec.expiresAtMs || 0)) {
          throw new HttpError(410, '2FA challenge expired.');
        }
        if (rec.status === 'pending') {
          return { status: 'pending', expiresAtMs: Number(rec.expiresAtMs) };
        }
        if (rec.status !== 'approved') {
          throw new HttpError(409, '2FA challenge already claimed.');
        }

        const jti = `adms_${crypto.randomBytes(12).toString('hex')}`;
        const nowMs = cfg.nowFn();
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
        await repo.writeDoc('adminSessions', jti, sessionDoc);
        await repo.writeDoc('adminChallenges', challengeId, {
          ...rec,
          status: 'claimed',
          pollTokenHash: '',
          approvalNonceHash: '',
        });
        return {
          status: 'claimed',
          authorized: true,
          expiresAtMs: sessionExpiresAtMs,
          sessionTtlSec: cfg.adminSessionTtlSec,
          adminToken,
          email: sessionDoc.email,
        };
      });

      if (outcome.status === 'pending') {
        return sendJson(res, 200, outcome);
      }
      await rateLimiter.recordAuditLog({
        event: 'admin_session_claimed',
        actor: outcome.email,
        target: challengeId,
        ipMasked: maskIp(clientIp(req)),
      });
      res.setHeader('Set-Cookie', formatAdminCookie(cfg, outcome.adminToken, cfg.adminSessionTtlSec, req));
      return sendJson(res, 200, outcome);
    }

    if (pathname === '/api/admin/logout' && req.method === 'POST') {
      const authz = await authorizeAdminSession(req);
      if (authz.ok && authz.jti) {
        const existing = await repo.readDoc('adminSessions', authz.jti);
        if (existing) {
          await repo.writeDoc('adminSessions', authz.jti, { ...existing, active: false });
        }
        await rateLimiter.recordAuditLog({
          event: 'admin_logout',
          actor: authz.email,
          target: authz.jti,
          ipMasked: maskIp(clientIp(req)),
        });
      }
      res.setHeader('Set-Cookie', formatAdminCookie(cfg, '', 0, req));
      return sendJson(res, 200, { loggedOut: true });
    }

    // All routes below strictly require an active 2FA session
    const authz = await authorizeAdminSession(req);
    if (!authz.ok) {
      return sendJson(res, 401, { error: '2FA email-verified admin session required.' });
    }

    if (pathname === '/api/admin/sessions/revoke-all' && req.method === 'POST') {
      const allSess = await repo.listAllDocs('adminSessions', 200);
      const nowMs = cfg.nowFn();
      let revokedCount = 0;
      for (const s of allSess) {
        const jti = s?.jti || s?._docId;
        if (!jti || s?.active !== true) continue;
        await repo.writeDoc('adminSessions', jti, {
          ...s,
          active: false,
          revokedAtMs: nowMs,
          revokedBy: authz.email,
        });
        revokedCount += 1;
      }
      await rateLimiter.recordAuditLog({
        event: 'admin_sessions_revoked_all',
        actor: authz.email,
        target: `count=${revokedCount}`,
        ipMasked: maskIp(clientIp(req)),
      });
      res.setHeader('Set-Cookie', formatAdminCookie(cfg, '', 0, req));
      return sendJson(res, 200, { revokedAll: true, revokedCount });
    }

    if (pathname === '/api/admin/pass/list' && req.method === 'GET') {
      const items = await repo.listAllDocs('passCodes', 300);
      items.sort((a, b) => Date.parse(b.createdAt || '') - Date.parse(a.createdAt || ''));
      return sendJson(res, 200, { passes: items.slice(0, 100) });
    }

    if (pathname === '/api/admin/pass/generate' && req.method === 'POST') {
      if (!repo.useFirestore() && !cfg.sandboxMode) {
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
        await repo.writeDoc('passCodes', code, record);
        records.push(record);
      }

      await rateLimiter.recordAuditLog({
        event: 'pass_generated',
        actor: createdBy,
        target: records.map((r) => r.code).join(','),
        ipMasked: maskIp(clientIp(req)),
      });

      const origin = requestOrigin(cfg, req) || cfg.appOrigin;
      return sendJson(res, 201, {
        codes: records.map((r) => r.code),
        records: records.map((r) => ({ ...r, redeemUrl: `${origin}/?redeem=${encodeURIComponent(r.code)}` })),
      });
    }

    if (pathname === '/api/admin/pass/grant' && req.method === 'POST') {
      if (!repo.useFirestore() && !cfg.sandboxMode) {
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
      if (repo.useFirestore()) {
        targetUser = await repo.lookupFirebaseUserByEmail(email);
        if (!targetUser && password) {
          targetUser = await repo.createFirebaseUserWithEmail(email, password);
          createdAccount = true;
        }
      } else {
        const store = repo.loadLocalStore();
        if (store.users[email]) {
          targetUser = { uid: store.users[email].uid, email };
        } else if (password) {
          const uid = `usr_${crypto.randomBytes(8).toString('hex')}`;
          store.users[email] = {
            uid,
            email,
            emailVerified: true,
            passwordHash: hashPassword(password),
            createdAt: new Date().toISOString(),
          };
          repo.saveLocalStore(store);
          targetUser = { uid, email };
          createdAccount = true;
        }
      }

      if (targetUser?.uid) {
        await licensing.ensureUserProfile({ uid: targetUser.uid, email: targetUser.email, emailVerified: true });
        const rec = await licensing.activateLicense({
          uid: targetUser.uid,
          email: targetUser.email,
          planId: 'personal',
          provider: 'admin_grant',
          orderId: `grant_${crypto.randomBytes(6).toString('hex')}`,
          paymentId: authz.email || cfg.adminApproverEmail,
          durationDays,
          maxDevices,
          planName,
          eventKind: 'admin_grant',
          eventLabel: `Owner granted ${durationDays}-day pass`,
          actor: authz.email,
        });
        await rateLimiter.recordAuditLog({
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
      await repo.writeDoc('pendingGrants', emailHash, pendingRecord);
      await rateLimiter.recordAuditLog({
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
      const body = parseJsonSafe(await readRawBody(req)) || {};
      const code = normalizePassCode(body.code);
      if (!VALID_PASS_KEY_RE.test(code)) {
        return sendJson(res, 400, { error: 'Valid pass key required.' });
      }
      const passDoc = await repo.readDoc('passCodes', code);
      if (!passDoc) {
        return sendJson(res, 404, { error: 'Pass key not found.' });
      }
      const updated = {
        ...passDoc,
        code,
        status: 'revoked',
        revokedAt: new Date().toISOString(),
      };
      await repo.writeDoc('passCodes', code, updated);
      await rateLimiter.recordAuditLog({
        event: 'pass_revoked',
        actor: authz.email,
        target: code,
        ipMasked: maskIp(clientIp(req)),
      });
      return sendJson(res, 200, { revoked: true, record: updated });
    }

    if (pathname === '/api/admin/overview' && req.method === 'GET') {
      const now = cfg.nowFn();
      const [users, licenses, passes, refEvents, auditLogs, effCfg] = await Promise.all([
        repo.listAllDocs('users', 500),
        repo.listAllDocs('licenses', 500),
        repo.listAllDocs('passCodes', 500),
        repo.listAllDocs('referralEvents', 500),
        repo.listAuditLogs(200),
        storeCfg.getEffective(true),
      ]);

      let activeLicenses = 0;
      let expiringSoon = 0;
      let expiredOrRevoked = 0;
      let launchOfferActive = 0;
      const threeDaysMs = 3 * 86400 * 1000;
      for (const lic of licenses) {
        if (isLicenseActive(lic, now)) {
          activeLicenses += 1;
          const expMs = (lic.expiresAt ? Date.parse(lic.expiresAt) : 0) || Number(lic.expiresAtMs || 0);
          if (expMs && expMs - now <= threeDaysMs) expiringSoon += 1;
          if (lic.provider === 'dec_launch_offer' || lic.planId === 'launch_15d') launchOfferActive += 1;
        } else {
          expiredOrRevoked += 1;
        }
      }

      const rewardedRefs = refEvents.filter((r) => r?.status === 'rewarded');
      const totalBonusDays = rewardedRefs.reduce((sum, r) => sum + Number(r.referrerDays || 0) + Number(r.refereeDays || 0), 0);
      const securityAlerts = auditLogs.filter((a) => String(a?.event || '').includes('fail') || String(a?.event || '').includes('throttl')).length;

      return sendJson(res, 200, {
        metrics: {
          totalUsers: Math.max(users.length, licenses.length),
          activeLicenses,
          expiringSoon,
          expiredOrRevoked,
          promoClaims: users.filter((u) => u?.promoClaimed).length || launchOfferActive,
          totalReferrals: rewardedRefs.length,
          pendingReferrals: refEvents.filter((r) => r?.status === 'pending_verification' || r?.status === 'awaiting_upgrade').length,
          totalBonusDays,
          unusedPasses: passes.filter((p) => p?.status === 'unused').length,
          redeemedPasses: passes.filter((p) => p?.status === 'redeemed').length,
          revokedPasses: passes.filter((p) => p?.status === 'revoked').length,
          securityAlerts,
        },
        config: effCfg,
        offer: storeCfg.evaluatePromo(effCfg),
      });
    }

    if (pathname === '/api/admin/config' && req.method === 'POST') {
      if (!repo.useFirestore() && !cfg.sandboxMode) {
        return sendJson(res, 503, { error: 'FIREBASE_SERVICE_ACCOUNT_JSON is required to save admin settings.' });
      }
      const body = parseJsonSafe(await readRawBody(req)) || {};
      const prev = await storeCfg.getEffective(true);
      const promoStartIso = String(body.promoStartIso ?? prev.promoStartIso).trim();
      const promoEndIso = String(body.promoEndIso ?? prev.promoEndIso).trim();
      const startMs = Date.parse(promoStartIso);
      const endMs = Date.parse(promoEndIso);
      if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs < startMs) {
        return sendJson(res, 400, { error: 'Provide valid offer start and end timestamps (end must be >= start).' });
      }
      const nextCfg = {
        promoEnabled: typeof body.promoEnabled === 'boolean' ? body.promoEnabled : prev.promoEnabled,
        promoStartIso,
        promoEndIso,
        promoDays: Math.min(60, Math.max(1, Math.trunc(Number(body.promoDays ?? prev.promoDays) || 15))),
        promoMaxDevices: Math.min(10, Math.max(1, Math.trunc(Number(body.promoMaxDevices ?? prev.promoMaxDevices) || 3))),
        referralEnabled: typeof body.referralEnabled === 'boolean' ? body.referralEnabled : prev.referralEnabled,
        referralRequiresPaid: typeof body.referralRequiresPaid === 'boolean' ? body.referralRequiresPaid : prev.referralRequiresPaid,
        referrerBonusDays: Math.min(30, Math.max(0, Math.trunc(Number(body.referrerBonusDays ?? prev.referrerBonusDays)))),
        refereeBonusDays: Math.min(30, Math.max(0, Math.trunc(Number(body.refereeBonusDays ?? prev.refereeBonusDays)))),
        maxReferralsPerUser: Math.min(100, Math.max(1, Math.trunc(Number(body.maxReferralsPerUser ?? prev.maxReferralsPerUser) || 12))),
        updatedAt: new Date(cfg.nowFn()).toISOString(),
        updatedBy: authz.email || cfg.adminApproverEmail,
      };
      await storeCfg.save(nextCfg);
      await rateLimiter.recordAuditLog({
        event: 'offer_config_updated',
        actor: authz.email,
        target: `promo=${nextCfg.promoEnabled}(${nextCfg.promoDays}d) paidOnly=${nextCfg.referralRequiresPaid} ref=${nextCfg.referrerBonusDays}d/${nextCfg.refereeBonusDays}d`,
        ipMasked: maskIp(clientIp(req)),
      });
      return sendJson(res, 200, { saved: true, config: nextCfg, offer: storeCfg.evaluatePromo(nextCfg) });
    }

    if (pathname === '/api/admin/users' && req.method === 'GET') {
      const queryText = String(url.searchParams.get('q') || '').trim().toLowerCase();
      const filter = String(url.searchParams.get('filter') || 'all').trim().toLowerCase();
      const [users, licenses] = await Promise.all([
        repo.listAllDocs('users', 500),
        repo.listAllDocs('licenses', 500),
      ]);

      const licByUid = new Map();
      for (const l of licenses) {
        const id = l?.uid || l?._docId;
        if (id) licByUid.set(id, l);
      }
      const userByUid = new Map();
      for (const u of users) {
        const id = u?.uid || u?._docId;
        if (id) userByUid.set(id, u);
      }
      const allUids = new Set([...userByUid.keys(), ...licByUid.keys()]);
      const rows = [];

      for (const uid of allUids) {
        const u = userByUid.get(uid) || {};
        const l = licByUid.get(uid) || null;
        const summary = licensing.computeLicenseSummary(l);
        const email = u.email || l?.email || '';
        const row = {
          uid,
          email,
          emailVerified: Boolean(u.emailVerified),
          referralCode: u.referralCode || '',
          referredByCode: u.referredByCode || '',
          referralCount: Number(u.referralCount || 0),
          referralBonusDays: Number(u.referralBonusDays || 0),
          referralBlocked: Boolean(u.referralBlocked),
          promoClaimed: Boolean(u.promoClaimed),
          promoClaimedAt: u.promoClaimedAt || '',
          createdAt: u.createdAt || l?.purchasedAt || '',
          license: l ? {
            planId: l.planId,
            planName: l.planName,
            status: summary.status,
            licensed: summary.active,
            licenseKey: l.licenseKey,
            provider: l.provider,
            maxDevices: Number(l.maxDevices || 3),
            expiresAt: l.expiresAt || '',
            daysRemaining: summary.daysRemaining,
            hoursRemaining: summary.hoursRemaining,
            revokedReason: l.revokedReason || '',
          } : null,
        };

        if (queryText) {
          const hay = `${row.email} ${row.uid} ${row.referralCode} ${row.referredByCode} ${row.license?.licenseKey || ''}`.toLowerCase();
          if (!hay.includes(queryText)) continue;
        }
        if (filter === 'active' && !row.license?.licensed) continue;
        if (filter === 'expired' && (!row.license || row.license.licensed || row.license.status === 'revoked')) continue;
        if (filter === 'revoked' && row.license?.status !== 'revoked') continue;
        if (filter === 'promo' && !row.promoClaimed && row.license?.provider !== 'dec_launch_offer') continue;
        if (filter === 'flagged' && !row.referralBlocked) continue;

        rows.push(row);
      }

      rows.sort((a, b) => (Date.parse(b.createdAt || '') || 0) - (Date.parse(a.createdAt || '') || 0));
      return sendJson(res, 200, { total: rows.length, users: rows.slice(0, 100), now: cfg.nowFn() });
    }

    if (pathname === '/api/admin/license/extend' && req.method === 'POST') {
      const body = parseJsonSafe(await readRawBody(req)) || {};
      const uid = String(body.uid || '').trim();
      if (!VALID_UID_RE.test(uid)) {
        return sendJson(res, 400, { error: 'Valid account UID required.' });
      }
      const days = Math.min(3650, Math.max(1, Math.trunc(Number(body.days) || 15)));
      const maxDevices = body.maxDevices ? Math.min(10, Math.max(1, Math.trunc(Number(body.maxDevices)))) : undefined;
      const planName = body.planName ? String(body.planName).trim().slice(0, 80) : undefined;
      const existingLic = await repo.readDoc('licenses', uid);
      const profile = await repo.readDoc('users', uid);
      const email = profile?.email || existingLic?.email || '';
      const updated = await licensing.activateLicense({
        uid,
        email,
        planId: existingLic?.planId || (days <= 30 ? 'launch_15d' : 'personal'),
        provider: 'admin_extend',
        orderId: `admext_${uid.slice(0, 10)}_${crypto.randomBytes(4).toString('hex')}`,
        paymentId: authz.email || cfg.adminApproverEmail,
        durationDays: days,
        maxDevices: maxDevices || existingLic?.maxDevices || 3,
        planName: planName || existingLic?.planName || `${days}-Day Extended Pass`,
        eventKind: 'admin_extend',
        eventLabel: `Owner extended subscription (+${days}d)`,
        actor: authz.email,
      });
      await rateLimiter.recordAuditLog({
        event: 'license_extended',
        actor: authz.email,
        target: `${email || uid} (+${days}d)`,
        ipMasked: maskIp(clientIp(req)),
      });
      return sendJson(res, 200, { extended: true, license: updated, summary: licensing.computeLicenseSummary(updated) });
    }

    if (pathname === '/api/admin/license/revoke' && req.method === 'POST') {
      const body = parseJsonSafe(await readRawBody(req)) || {};
      const uid = String(body.uid || '').trim();
      const reason = String(body.reason || 'Revoked by administrator').trim().slice(0, 140);
      const updated = await licensing.revokeLicense(uid, authz.email, reason);
      await rateLimiter.recordAuditLog({
        event: 'license_revoked',
        actor: authz.email,
        target: `${updated.email || uid} (${updated.revokedReason})`,
        ipMasked: maskIp(clientIp(req)),
      });
      return sendJson(res, 200, { revoked: true, license: updated, summary: licensing.computeLicenseSummary(updated) });
    }

    if (pathname === '/api/admin/user/referral-block' && req.method === 'POST') {
      const body = parseJsonSafe(await readRawBody(req)) || {};
      const uid = String(body.uid || '').trim();
      const blocked = Boolean(body.blocked);
      if (!VALID_UID_RE.test(uid)) {
        return sendJson(res, 400, { error: 'Valid account UID required.' });
      }
      const profile = await repo.readDoc('users', uid);
      if (!profile) {
        return sendJson(res, 404, { error: 'User profile not found.' });
      }
      const updated = {
        ...profile,
        referralBlocked: blocked,
        updatedAt: new Date(cfg.nowFn()).toISOString(),
      };
      await repo.writeDoc('users', uid, updated);
      await rateLimiter.recordAuditLog({
        event: blocked ? 'referral_blocked' : 'referral_unblocked',
        actor: authz.email,
        target: `${profile.email || uid} (${profile.referralCode || ''})`,
        ipMasked: maskIp(clientIp(req)),
      });
      return sendJson(res, 200, { updated: true, referralBlocked: blocked, user: updated });
    }

    if (pathname === '/api/admin/referrals' && req.method === 'GET') {
      const [users, refEvents] = await Promise.all([
        repo.listAllDocs('users', 500),
        repo.listAllDocs('referralEvents', 500),
      ]);
      const leaderboard = users
        .filter((u) => Number(u?.referralCount || 0) > 0 || u?.referralBlocked)
        .sort((a, b) => Number(b.referralCount || 0) - Number(a.referralCount || 0))
        .slice(0, 50)
        .map((u) => ({
          uid: u.uid,
          email: u.email,
          referralCode: u.referralCode,
          referralCount: Number(u.referralCount || 0),
          referralBonusDays: Number(u.referralBonusDays || 0),
          referralBlocked: Boolean(u.referralBlocked),
        }));

      const events = [...refEvents]
        .sort((a, b) => (Number(b.createdAtMs || 0) || Date.parse(b.createdAt || '')) - (Number(a.createdAtMs || 0) || Date.parse(a.createdAt || '')))
        .slice(0, 100);

      return sendJson(res, 200, { leaderboard, events });
    }

    if (pathname === '/api/admin/audit' && req.method === 'GET') {
      const logs = await rateLimiter.recordAuditLog ? await repo.listAuditLogs(100) : [];
      return sendJson(res, 200, { logs });
    }

    return false;
  };
}
