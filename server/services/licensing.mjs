import crypto from 'node:crypto';
import { PLANS } from '../lib/config.mjs';
import {
  HttpError,
  VALID_REFERRAL_CODE_RE,
  VALID_UID_RE,
  canonicalizeEmail,
  generateLicenseKey,
  generateReferralCode,
  isDisposableEmail,
  isLoopbackIp,
  maskEmail,
  maskIp,
  sha256Hex,
} from '../lib/security.mjs';

const PAID_CONVERSION_PROVIDERS = new Set(['razorpay', 'stripe', 'sandbox', 'pass_code']);

export function isLicenseActive(lic, nowMs = Date.now()) {
  if (!lic) return false;
  if (lic.status === 'revoked' || lic.status === 'expired' || lic.licensed === false) return false;
  const flag = lic.status === 'active' || lic.licensed === true;
  if (!flag) return false;
  if (lic.expiresAt) {
    const expIsoMs = Date.parse(lic.expiresAt);
    if (!Number.isFinite(expIsoMs) || expIsoMs <= nowMs) return false;
  }
  if (lic.expiresAtMs !== undefined && lic.expiresAtMs !== null) {
    const expNumMs = Number(lic.expiresAtMs);
    if (!Number.isFinite(expNumMs) || expNumMs <= nowMs) return false;
  }
  return true;
}

export function createLicenseService(cfg, repo, storeCfg, rateLimiter, withLock) {
  function computeLicenseSummary(lic) {
    if (!lic) {
      return {
        status: 'none',
        active: false,
        expired: false,
        revoked: false,
        daysRemaining: 0,
        hoursRemaining: 0,
        msRemaining: 0,
        percentRemaining: 0,
      };
    }
    const now = cfg.nowFn();
    const expMs = (lic.expiresAt ? Date.parse(lic.expiresAt) : 0) || Number(lic.expiresAtMs || 0);
    const startMs = Date.parse(lic.purchasedAt || lic.updatedAt || '') || (expMs ? expMs - 15 * 86400 * 1000 : now);
    const revoked = lic.status === 'revoked';
    const active = isLicenseActive(lic, now);
    const expired = !revoked && !active && Boolean(expMs && expMs <= now);
    const msRemaining = active && expMs ? Math.max(0, expMs - now) : 0;
    const totalMs = expMs > startMs ? expMs - startMs : 15 * 86400 * 1000;
    return {
      status: revoked ? 'revoked' : active ? 'active' : expired ? 'expired' : (lic.status || 'inactive'),
      active,
      expired,
      revoked,
      daysRemaining: active ? Math.floor(msRemaining / (86400 * 1000)) : 0,
      hoursRemaining: active ? Math.floor((msRemaining % (86400 * 1000)) / (3600 * 1000)) : 0,
      msRemaining,
      percentRemaining: active ? Math.min(100, Math.max(4, Math.round((msRemaining / totalMs) * 100))) : 0,
    };
  }

  async function recordLicenseEvent({ uid, kind, label, deltaDays = 0, licenseKey = '', expiresAt = '', actor = '' }) {
    const now = cfg.nowFn();
    const evt = {
      id: `evt_${now}_${crypto.randomBytes(4).toString('hex')}`,
      uid: String(uid || ''),
      kind: String(kind || 'license'),
      label: String(label || 'License updated').slice(0, 160),
      deltaDays: Math.trunc(Number(deltaDays) || 0),
      licenseKey: String(licenseKey || ''),
      expiresAt: String(expiresAt || ''),
      actor: String(actor || ''),
      createdAt: new Date(now).toISOString(),
      createdAtMs: now,
    };
    await repo.writeDoc('licenseEvents', evt.id, evt).catch(() => {});
    return evt;
  }

  async function listUserLicenseEvents(uid) {
    const list = await repo.queryEqual('licenseEvents', 'uid', uid, 100);
    list.sort((a, b) => (Number(b.createdAtMs || 0) || Date.parse(b.createdAt || '')) - (Number(a.createdAtMs || 0) || Date.parse(a.createdAt || '')));
    return list.slice(0, 30);
  }

  async function listUserReferralEvents(uid) {
    const list = await repo.queryEqual('referralEvents', 'referrerUid', uid, 100);
    list.sort((a, b) => (Number(b.createdAtMs || 0) || Date.parse(b.createdAt || '')) - (Number(a.createdAtMs || 0) || Date.parse(a.createdAt || '')));
    return list.slice(0, 50);
  }

  async function ensureUserProfile(user, ip = '') {
    if (!user?.uid) throw new HttpError(401, 'Sign in required.');
    return withLock(`profile:${user.uid}`, async () => {
      const nowMs = cfg.nowFn();
      const nowIso = new Date(nowMs).toISOString();
      const email = String(user.email || '').trim().toLowerCase();
      const canonHash = email ? sha256Hex(canonicalizeEmail(email)) : '';
      const ipHash = ip && !isLoopbackIp(ip) ? sha256Hex(ip).slice(0, 16) : '';

      const existing = await repo.readDoc('users', user.uid);
      if (existing?.uid && existing?.referralCode) {
        let dirty = false;
        if (email && existing.email !== email) {
          existing.email = email;
          existing.canonicalEmailHash = canonHash;
          dirty = true;
        }
        if (ipHash && !existing.signupIpHash) {
          existing.signupIpHash = ipHash;
          dirty = true;
        }
        if (typeof user.emailVerified === 'boolean' && existing.emailVerified !== user.emailVerified) {
          existing.emailVerified = user.emailVerified;
          dirty = true;
        }
        if (dirty) {
          existing.updatedAt = nowIso;
          await repo.writeDoc('users', user.uid, existing);
        }
        return existing;
      }

      let code = '';
      for (let attempt = 0; attempt < 6; attempt++) {
        const candidate = generateReferralCode();
        const ok = await repo.createDocIfAbsent('referralCodes', candidate, {
          uid: user.uid,
          code: candidate,
          createdAt: nowIso,
        });
        if (ok) {
          code = candidate;
          break;
        }
      }
      if (!code) {
        throw new HttpError(500, 'Could not allocate unique referral code. Retry shortly.');
      }

      const created = {
        uid: user.uid,
        email,
        displayName: String(user.displayName || '').slice(0, 80),
        emailVerified: Boolean(user.emailVerified),
        canonicalEmailHash: canonHash,
        referralCode: code,
        referredByUid: existing?.referredByUid || '',
        referredByCode: existing?.referredByCode || '',
        referralCount: Number(existing?.referralCount || 0),
        referralBonusDays: Number(existing?.referralBonusDays || 0),
        referralBlocked: Boolean(existing?.referralBlocked),
        promoClaimed: Boolean(existing?.promoClaimed),
        promoClaimedAt: existing?.promoClaimedAt || '',
        promoIpHash: existing?.promoIpHash || '',
        signupIpHash: existing?.signupIpHash || ipHash,
        createdAt: existing?.createdAt || nowIso,
        createdAtMs: Number(existing?.createdAtMs || nowMs),
        updatedAt: nowIso,
      };
      await repo.writeDoc('users', user.uid, created);
      return created;
    });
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
    mode = 'extend',
    eventKind = '',
    eventLabel = '',
    actor = '',
  }) {
    if (!VALID_UID_RE.test(String(uid || ''))) {
      throw new HttpError(400, 'Invalid account identifier.');
    }
    if (!cfg.sandboxMode && !repo.useFirestore()) {
      throw new HttpError(503, 'FIREBASE_SERVICE_ACCOUNT_JSON is required in production to persist licenses.');
    }

    const lockKey = orderId ? `ord:${orderId}` : `uid:${uid}`;
    return withLock(lockKey, async () => {
      const plan = PLANS[planId] || PLANS.personal;
      const effectivePlanId = String(planId || plan.id).slice(0, 40) || 'personal';
      const effectiveDays = Math.min(3650, Math.max(1, Math.trunc(Number(durationDays) || plan.durationDays)));
      const effectiveMaxDevices = Math.min(10, Math.max(1, Math.trunc(Number(maxDevices) || plan.maxDevices)));
      const effectivePlanName = String(planName || plan.name).trim().slice(0, 80) || plan.name;
      const nowMs = cfg.nowFn();
      const nowIso = new Date(nowMs).toISOString();
      let acquiredOrderLock = false;

      if (orderId) {
        acquiredOrderLock = await repo.createDocIfAbsent('processedOrders', orderId, {
          uid,
          orderId,
          paymentId: paymentId || '',
          planId: effectivePlanId,
          amountInr: effectivePlanId === 'launch_15d' ? 0 : plan.priceInr,
          activatedAt: nowIso,
        });
        if (!acquiredOrderLock) {
          const existingOrder = await repo.readDoc('processedOrders', orderId);
          if (existingOrder?.uid && existingOrder.uid !== uid) {
            throw new HttpError(409, 'This payment order is already linked to a different account.');
          }
          const curLic = await repo.readDoc('licenses', uid);
          if (curLic) return curLic;
        }
      }

      const existing = await repo.readDoc('licenses', uid);
      const existingActive = existing && existing.status === 'active' && existing.licensed !== false;
      const prevExpMs = existingActive
        ? ((existing.expiresAt ? Date.parse(existing.expiresAt) : 0) || Number(existing.expiresAtMs || 0))
        : 0;
      const baseMs = mode === 'replace'
        ? nowMs
        : (Number.isFinite(prevExpMs) && prevExpMs > nowMs ? prevExpMs : nowMs);
      const expiresAtMs = baseMs + effectiveDays * 86400 * 1000;
      const expiresAt = new Date(expiresAtMs).toISOString();

      const record = {
        uid,
        email: email || existing?.email || '',
        planId: effectivePlanId,
        planName: effectivePlanName,
        status: 'active',
        licensed: true,
        maxDevices: effectiveMaxDevices,
        licenseKey: preferredLicenseKey || existing?.licenseKey || generateLicenseKey(),
        provider,
        orderId: orderId || '',
        paymentId: paymentId || '',
        expiresAt,
        expiresAtMs,
        updatedAt: nowIso,
        purchasedAt: existing?.purchasedAt || nowIso,
      };

      try {
        await repo.writeDoc('licenses', uid, record);
      } catch (err) {
        if (acquiredOrderLock && orderId) {
          await repo.deleteDoc('processedOrders', orderId);
        }
        throw err;
      }

      await recordLicenseEvent({
        uid,
        kind: eventKind || provider || 'activation',
        label: eventLabel || `${effectivePlanName} activated (+${effectiveDays}d)`,
        deltaDays: effectiveDays,
        licenseKey: record.licenseKey,
        expiresAt,
        actor,
      });

      return record;
    });
  }

  async function revokeLicense(uid, actorEmail, reason = 'Revoked by administrator') {
    if (!VALID_UID_RE.test(uid)) {
      throw new HttpError(400, 'Valid account UID required.');
    }
    const existingLic = await repo.readDoc('licenses', uid);
    if (!existingLic) {
      throw new HttpError(404, 'License not found for user.');
    }
    const nowMs = cfg.nowFn();
    const nowIso = new Date(nowMs).toISOString();
    const updated = {
      ...existingLic,
      uid,
      status: 'revoked',
      licensed: false,
      revokedAt: nowIso,
      revokedBy: actorEmail || cfg.adminApproverEmail,
      revokedReason: String(reason || 'Revoked by administrator').trim().slice(0, 140),
      updatedAt: nowIso,
    };
    await repo.writeDoc('licenses', uid, updated);
    await recordLicenseEvent({
      uid,
      kind: 'admin_revoke',
      label: `Subscription suspended: ${updated.revokedReason}`,
      deltaDays: 0,
      licenseKey: updated.licenseKey || '',
      expiresAt: updated.expiresAt || '',
      actor: actorEmail,
    });
    return updated;
  }

  async function getLicenseForUser(user) {
    if (!user) return null;
    const nowMs = cfg.nowFn();
    let found = null;
    if (user.mode === 'firebase' && cfg.firebaseProjectId) {
      found = repo.useFirestore()
        ? await repo.readDoc('licenses', user.uid)
        : await repo.readLicenseDirect(user.uid, user.token);
    } else {
      found = await repo.readDoc('licenses', user.uid);
    }

    if (isLicenseActive(found, nowMs)) return found;

    const normEmail = String(user.email || '').trim().toLowerCase();
    if (!normEmail) return found;
    const emailHash = sha256Hex(normEmail);
    const pending = await repo.readDoc('pendingGrants', emailHash);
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
        eventKind: 'admin_grant',
        eventLabel: `Activated admin pass (${pending.durationDays || 15}d)`,
      });
      await repo.deleteDoc('pendingGrants', emailHash);
      return promoted;
    }

    return found;
  }

  async function linkReferralForUser(user, rawCode, ip) {
    const cleaned = String(rawCode || '').trim().toUpperCase();
    if (!cleaned) return { applied: false, reason: '' };
    if (!VALID_REFERRAL_CODE_RE.test(cleaned)) {
      throw new HttpError(400, 'Invalid referral code format (e.g. BINGE-XXXXXX).');
    }
    if (isDisposableEmail(user?.email)) {
      throw new HttpError(403, 'Disposable or temporary email addresses cannot participate in referrals.');
    }
    const effCfg = await storeCfg.getEffective();
    if (!effCfg.referralEnabled) {
      throw new HttpError(403, 'Referral program is temporarily paused.');
    }

    const referee = await ensureUserProfile(user, ip);
    if (referee.referralCode === cleaned) {
      throw new HttpError(400, 'You cannot apply your own referral code.');
    }
    if (referee.promoClaimed && referee.promoClaimedAt) {
      const claimAgeMs = cfg.nowFn() - Date.parse(referee.promoClaimedAt);
      if (Number.isFinite(claimAgeMs) && claimAgeMs > 48 * 3600 * 1000) {
        throw new HttpError(403, 'Referral codes must be linked before or within 48 hours of activating your pass.');
      }
    }
    if (referee.referredByUid) {
      if (referee.referredByCode === cleaned) {
        return { applied: true, alreadyLinked: true, code: cleaned, referrerUid: referee.referredByUid };
      }
      throw new HttpError(409, `Account already linked to referral code ${referee.referredByCode}.`);
    }

    const codeDoc = await repo.readDoc('referralCodes', cleaned);
    if (!codeDoc?.uid) {
      throw new HttpError(404, 'Referral code not found.');
    }
    if (codeDoc.uid === referee.uid) {
      throw new HttpError(400, 'You cannot refer your own account.');
    }
    const referrer = await repo.readDoc('users', codeDoc.uid);
    if (!referrer?.uid) {
      throw new HttpError(404, 'Referrer account not found.');
    }
    if (referrer.referralBlocked) {
      throw new HttpError(403, 'This referral code is currently suspended.');
    }
    if (referee.canonicalEmailHash && referrer.canonicalEmailHash && referee.canonicalEmailHash === referrer.canonicalEmailHash) {
      throw new HttpError(400, 'Self-referrals across email aliases are not permitted.');
    }
    if (referrer.referredByUid && referrer.referredByUid === referee.uid) {
      throw new HttpError(400, 'Circular referrals between two accounts are not permitted.');
    }

    const ipHash = ip && !isLoopbackIp(ip) ? sha256Hex(ip).slice(0, 16) : '';
    if (ipHash && ((referrer.promoIpHash && referrer.promoIpHash === ipHash) || (referrer.signupIpHash && referrer.signupIpHash === ipHash))) {
      await rateLimiter.recordAuditLog({
        event: 'referral_same_ip_blocked',
        actor: referee.email || referee.uid,
        target: cleaned,
        ipMasked: maskIp(ip),
      });
      throw new HttpError(403, 'Self-referrals from the same network or device are not permitted.');
    }

    const nowMs = cfg.nowFn();
    const lockOk = await repo.createDocIfAbsent('referrals', referee.uid, {
      refereeUid: referee.uid,
      referrerUid: referrer.uid,
      code: cleaned,
      createdAt: new Date(nowMs).toISOString(),
      ipHash,
    });
    if (!lockOk) {
      throw new HttpError(409, 'A referral code has already been applied to this account.');
    }

    const updatedReferee = {
      ...referee,
      referredByUid: referrer.uid,
      referredByCode: cleaned,
      updatedAt: new Date(nowMs).toISOString(),
    };
    await repo.writeDoc('users', referee.uid, updatedReferee);

    const existingLic = await repo.readDoc('licenses', referee.uid);
    const hasPaidLic = Boolean(
      existingLic && isLicenseActive(existingLic, nowMs) && PAID_CONVERSION_PROVIDERS.has(String(existingLic.provider || ''))
    );
    const initialStatus = !referee.emailVerified
      ? 'pending_verification'
      : (effCfg.referralRequiresPaid && !hasPaidLic)
        ? 'awaiting_upgrade'
        : 'pending_verification';

    const pendingEvt = {
      id: `rev_${referee.uid}`,
      referrerUid: referrer.uid,
      refereeUid: referee.uid,
      refereeMaskedEmail: maskEmail(referee.email),
      refereeEmail: referee.email,
      code: cleaned,
      status: initialStatus,
      referrerDays: 0,
      refereeDays: 0,
      ipHash,
      createdAt: new Date(nowMs).toISOString(),
      createdAtMs: nowMs,
      verifiedAt: referee.emailVerified ? new Date(nowMs).toISOString() : '',
    };
    await repo.writeDoc('referralEvents', pendingEvt.id, pendingEvt).catch(() => {});

    return {
      applied: true,
      code: cleaned,
      referrerUid: referrer.uid,
      profile: updatedReferee,
    };
  }

  async function markReferralAwaitingUpgrade(referee, referrer, nowMs) {
    const evtId = `rev_${referee.uid}`;
    const existingEvt = await repo.readDoc('referralEvents', evtId).catch(() => null);
    if (existingEvt?.status === 'rewarded') return;
    await repo.writeDoc('referralEvents', evtId, {
      ...(existingEvt || {}),
      id: evtId,
      referrerUid: referrer.uid,
      refereeUid: referee.uid,
      refereeMaskedEmail: maskEmail(referee.email),
      refereeEmail: referee.email,
      code: referee.referredByCode || referrer.referralCode,
      status: 'awaiting_upgrade',
      referrerDays: 0,
      refereeDays: 0,
      createdAt: existingEvt?.createdAt || new Date(nowMs).toISOString(),
      createdAtMs: Number(existingEvt?.createdAtMs || nowMs),
      verifiedAt: existingEvt?.verifiedAt || new Date(nowMs).toISOString(),
    }).catch(() => {});
  }

  async function settleReferralRewardIfEligible(refereeUid, ip) {
    return withLock(`refsettle:${refereeUid}`, async () => {
      const effCfg = await storeCfg.getEffective();
      if (!effCfg.referralEnabled) return null;

      const referee = await repo.readDoc('users', refereeUid);
      if (!referee?.uid || !referee.referredByUid) return null;
      if (referee.emailVerified !== true || isDisposableEmail(referee.email)) return null;

      const nowMs = cfg.nowFn();
      const lic = await repo.readDoc('licenses', referee.uid);
      if (!lic || !isLicenseActive(lic, nowMs)) {
        return null;
      }

      const referrer = await repo.readDoc('users', referee.referredByUid);
      if (!referrer?.uid || referrer.referralBlocked || referrer.emailVerified === false || isDisposableEmail(referrer.email)) {
        return null;
      }
      if (referrer.canonicalEmailHash && referee.canonicalEmailHash && referrer.canonicalEmailHash === referee.canonicalEmailHash) {
        return null;
      }
      const referrerLic = await repo.readDoc('licenses', referrer.uid);
      if (referrerLic?.status === 'revoked') {
        return { settled: false, reason: 'referrer_revoked' };
      }

      // Close the free-premium loophole: free 15-day launch offer or admin grants never pay out referral bonus days
      // unless the invited user activates a Paid Pass (Razorpay/Stripe/Sandbox) or redeems a Paid Pass Key.
      const isPaidConversion = PAID_CONVERSION_PROVIDERS.has(String(lic.provider || ''));
      if (effCfg.referralRequiresPaid && !isPaidConversion) {
        await markReferralAwaitingUpgrade(referee, referrer, nowMs);
        return { settled: false, reason: 'paid_upgrade_required' };
      }

      const currentCount = Number(referrer.referralCount || 0);
      if (currentCount >= effCfg.maxReferralsPerUser) {
        return { settled: false, reason: 'referrer_cap_reached' };
      }

      const ipRate = await rateLimiter.consumeBucket('ref_ip', ip, cfg.referralIpMaxPerDay, 24 * 3600 * 1000);
      if (!ipRate.allowed) {
        await rateLimiter.recordAuditLog({
          event: 'referral_ip_throttled',
          actor: referee.email,
          target: referrer.referralCode,
          ipMasked: maskIp(ip),
        });
        return { settled: false, reason: 'ip_rate_limited' };
      }

      const lockId = `ref_reward_${referee.uid}`;
      const nowIso = new Date(nowMs).toISOString();
      const acquired = await repo.createDocIfAbsent('processedOrders', lockId, {
        kind: 'referral_reward',
        referrerUid: referrer.uid,
        refereeUid: referee.uid,
        activatedAt: nowIso,
      });
      if (!acquired) return null;

      try {
        const referrerDays = effCfg.referrerBonusDays;
        // Only grant referee bonus if they completed a paid upgrade AND owner explicitly configured > 0
        const refereeDays = isPaidConversion ? effCfg.refereeBonusDays : 0;
        let referrerLicOut = null;
        let refereeLic = null;

        if (referrerDays > 0) {
          referrerLicOut = await activateLicense({
            uid: referrer.uid,
            email: referrer.email,
            planId: referrerLic?.planId || PLANS.personal.id,
            provider: 'referral_reward',
            orderId: `ref_host_${referee.uid}_${crypto.randomBytes(3).toString('hex')}`,
            paymentId: referee.referredByCode || referrer.referralCode,
            durationDays: referrerDays,
            maxDevices: referrerLic?.maxDevices || PLANS.personal.maxDevices,
            planName: referrerLic?.planName || PLANS.personal.name,
            eventKind: 'referral_referrer',
            eventLabel: `Referral reward from ${maskEmail(referee.email)} (+${referrerDays}d)`,
          });
        }

        if (refereeDays > 0) {
          refereeLic = await activateLicense({
            uid: referee.uid,
            email: referee.email,
            planId: lic.planId || PLANS.personal.id,
            provider: 'referral_welcome',
            orderId: `ref_guest_${referee.uid}`,
            paymentId: referee.referredByCode || '',
            durationDays: refereeDays,
            maxDevices: lic.maxDevices || PLANS.personal.maxDevices,
            planName: lic.planName || PLANS.personal.name,
            eventKind: 'referral_referee',
            eventLabel: `Paid referral welcome bonus (${referee.referredByCode}) (+${refereeDays}d)`,
          });
        }

        await repo.writeDoc('users', referrer.uid, {
          ...referrer,
          referralCount: currentCount + 1,
          referralBonusDays: Number(referrer.referralBonusDays || 0) + referrerDays,
          updatedAt: nowIso,
        });

        const doneEvt = {
          id: `rev_${referee.uid}`,
          referrerUid: referrer.uid,
          refereeUid: referee.uid,
          refereeMaskedEmail: maskEmail(referee.email),
          refereeEmail: referee.email,
          code: referee.referredByCode || referrer.referralCode,
          status: 'rewarded',
          referrerDays,
          refereeDays,
          ipHash: sha256Hex(ip).slice(0, 16),
          createdAt: nowIso,
          createdAtMs: nowMs,
          verifiedAt: nowIso,
        };
        await repo.writeDoc('referralEvents', doneEvt.id, doneEvt).catch(() => {});

        await rateLimiter.recordAuditLog({
          event: 'referral_rewarded',
          actor: referrer.email || referrer.uid,
          target: `${referee.email || referee.uid} (+${referrerDays}d/+${refereeDays}d)`,
          ipMasked: maskIp(ip),
        });

        return { settled: true, referrerDays, refereeDays, referrerLic: referrerLicOut, refereeLic };
      } catch (err) {
        await repo.deleteDoc('processedOrders', lockId);
        throw err;
      }
    });
  }

  function formatOfferWindowLabels(promo) {
    const startMs = Date.parse(promo?.startsAt || '');
    const endMs = Date.parse(promo?.endsAt || '');
    if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs < startMs) {
      return {
        startDate: '1 Dec 2026',
        longRange: 'Dec 1 – Dec 31',
        compactRange: 'Dec 1–31',
      };
    }
    const fmt = new Intl.DateTimeFormat('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      timeZone: 'Asia/Kolkata',
    });
    const toParts = (ms) => Object.fromEntries(fmt.formatToParts(new Date(ms)).map((p) => [p.type, p.value]));
    const s = toParts(startMs);
    const e = toParts(endMs);
    const sameMonthYear = s.month === e.month && s.year === e.year;
    return {
      startDate: new Date(startMs).toLocaleDateString('en-IN', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
        timeZone: 'Asia/Kolkata',
      }),
      longRange: `${s.month} ${s.day} – ${e.month} ${e.day}`,
      compactRange: sameMonthYear
        ? `${s.month} ${s.day}–${e.day}`
        : `${s.month} ${s.day} – ${e.month} ${e.day}`,
    };
  }

  async function claimFreeLaunchOffer(user, referralCodeInput, ip) {
    if (!user?.uid) throw new HttpError(401, 'Sign in required before claiming the free pass.');
    if (!repo.useFirestore() && !cfg.sandboxMode) {
      throw new HttpError(503, 'FIREBASE_SERVICE_ACCOUNT_JSON is required in production to persist passes.');
    }

    const effCfg = await storeCfg.getEffective();
    const promo = storeCfg.evaluatePromo(effCfg);
    const windowLabels = formatOfferWindowLabels(promo);
    if (!effCfg.promoEnabled) {
      throw new HttpError(403, `The ${promo.durationDays}-day launch offer is currently paused by the administrator.`);
    }
    if (promo.upcoming) {
      throw new HttpError(403, `The ${windowLabels.longRange} free launch offer starts ${windowLabels.startDate}.`);
    }
    if (!promo.active) {
      throw new HttpError(403, `The ${windowLabels.longRange} free launch offer has ended.`);
    }
    if (user.emailVerified !== true) {
      throw new HttpError(403, `Verify your email address first to claim the free ${promo.durationDays}-day pass (or continue with Google).`, 'EMAIL_NOT_VERIFIED');
    }
    if (isDisposableEmail(user.email)) {
      throw new HttpError(403, 'Disposable or temporary email addresses cannot claim launch passes.');
    }

    return withLock(`promo:${user.uid}`, async () => {
      const profile = await ensureUserProfile(user, ip);
      if (profile.promoClaimed) {
        throw new HttpError(409, `You have already claimed the ${windowLabels.longRange} Free ${promo.durationDays}-Day Launch Pass.`);
      }

      const ipRate = await rateLimiter.consumeBucket('promo_ip', ip, cfg.promoIpMaxPerDay, 24 * 3600 * 1000);
      if (!ipRate.allowed) {
        throw new HttpError(429, `Too many free pass claims from this network today. Try again in ${ipRate.retryAfterMin} minute(s).`);
      }

      const uidLockId = `promo_${promo.id}_u_${user.uid}`;
      const canonEmail = canonicalizeEmail(user.email || '');
      const emailLockId = canonEmail ? `promo_${promo.id}_e_${sha256Hex(canonEmail)}` : '';
      const nowMs = cfg.nowFn();
      const nowIso = new Date(nowMs).toISOString();

      let acquiredUidLock = false;
      let acquiredEmailLock = false;
      const releaseLocks = async () => {
        if (acquiredEmailLock && emailLockId) await repo.deleteDoc('processedOrders', emailLockId);
        if (acquiredUidLock) await repo.deleteDoc('processedOrders', uidLockId);
      };

      acquiredUidLock = await repo.createDocIfAbsent('processedOrders', uidLockId, {
        kind: 'promo_uid',
        uid: user.uid,
        email: user.email || '',
        claimedAt: nowIso,
      });
      if (!acquiredUidLock) {
        throw new HttpError(409, `You have already claimed the ${windowLabels.longRange} Free ${promo.durationDays}-Day Launch Pass.`);
      }
      if (emailLockId) {
        acquiredEmailLock = await repo.createDocIfAbsent('processedOrders', emailLockId, {
          kind: 'promo_email',
          uid: user.uid,
          claimedAt: nowIso,
        });
        if (!acquiredEmailLock) {
          await releaseLocks();
          throw new HttpError(409, `This email (or an alias of it) has already claimed the ${promo.durationDays}-day launch offer.`);
        }
      }

      try {
        if (referralCodeInput) {
          await linkReferralForUser(user, referralCodeInput, ip);
        }

        let license = await activateLicense({
          uid: user.uid,
          email: user.email,
          planId: 'launch_15d',
          provider: 'dec_launch_offer',
          orderId: `offer_${promo.id}_${user.uid}`,
          paymentId: 'FREE_DEC_1_31',
          durationDays: promo.durationDays,
          maxDevices: promo.maxDevices,
          planName: promo.name,
          eventKind: 'promo_claim',
          eventLabel: `Claimed ${windowLabels.compactRange} Free Launch Offer (+${promo.durationDays}d)`,
        });

        const freshProfile = await repo.readDoc('users', user.uid);
        const updatedProfile = {
          ...(freshProfile || profile),
          promoClaimed: true,
          promoClaimedAt: nowIso,
          promoIpHash: !isLoopbackIp(ip) ? sha256Hex(ip).slice(0, 16) : (freshProfile?.promoIpHash || ''),
          updatedAt: nowIso,
        };
        await repo.writeDoc('users', user.uid, updatedProfile);

        const referralReward = await settleReferralRewardIfEligible(user.uid, ip);
        if (referralReward?.refereeLic) {
          license = referralReward.refereeLic;
        }

        await rateLimiter.recordAuditLog({
          event: 'promo_claimed',
          actor: user.email || user.uid,
          target: `${promo.durationDays}d (${license.licenseKey})`,
          ipMasked: maskIp(ip),
        });

        return {
          claimed: true,
          license,
          userProfile: updatedProfile,
          referralReward,
        };
      } catch (err) {
        await releaseLocks();
        throw err;
      }
    });
  }

  return {
    computeLicenseSummary,
    recordLicenseEvent,
    listUserLicenseEvents,
    listUserReferralEvents,
    ensureUserProfile,
    activateLicense,
    revokeLicense,
    getLicenseForUser,
    linkReferralForUser,
    settleReferralRewardIfEligible,
    claimFreeLaunchOffer,
  };
}
