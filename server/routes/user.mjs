import { PLANS, RELEASE_ARTIFACTS } from '../lib/config.mjs';
import {
  HttpError,
  VALID_PASS_KEY_RE,
  clientIp,
  issueSandboxToken,
  maskEmail,
  normalizePassCode,
  parseJsonSafe,
  readRawBody,
  requestOrigin,
  sendJson,
  setSecurityHeaders,
} from '../lib/security.mjs';
import { parseSha256Sums } from '../lib/releases.mjs';

export function handleUserRoute(ctx) {
  const {
    cfg,
    repo,
    storeCfg,
    mailer,
    rateLimiter,
    licensing,
    releases,
    withLock,
    authenticateRequest,
    isLicenseActive,
  } = ctx;

  return async function routeUser(req, res, pathname, url, reqOrigin, originAllowed) {
    if (pathname === '/api/health' && req.method === 'GET') {
      let releaseTimer;
      const releaseWithBudget = Promise.race([
        releases.resolveActiveRelease().finally(() => clearTimeout(releaseTimer)),
        new Promise((resolve) => {
          releaseTimer = setTimeout(() => resolve({ tag: null }), 1500);
          releaseTimer.unref?.();
        }),
      ]);
      const [rel, effCfg] = await Promise.all([releaseWithBudget, storeCfg.getEffective()]);
      const offer = storeCfg.evaluatePromo(effCfg);
      res.setHeader('Cache-Control', 'public, max-age=15, s-maxage=30, stale-while-revalidate=60');
      return sendJson(res, 200, {
        ok: true,
        firebaseConfigured: Boolean(cfg.firebaseApiKey && cfg.firebaseProjectId),
        firestoreAdminConfigured: repo.useFirestore(),
        razorpayConfigured: Boolean(cfg.razorpayKeyId && cfg.razorpayKeySecret),
        stripeConfigured: Boolean(cfg.stripeSecretKey),
        ...(cfg.isVercelProd ? {} : {
          githubProxyConfigured: Boolean(cfg.githubToken && cfg.githubRepo),
          tokenSecretConfigured: cfg.tokenSecretConfigured,
          customMailerConfigured: mailer.hasCustomMailer(),
        }),
        latestVersion: rel?.tag || null,
        sandboxMode: cfg.sandboxMode,
        plans: Object.values(PLANS),
        offer,
        referrals: {
          enabled: effCfg.referralEnabled,
          requiresPaidUpgrade: effCfg.referralRequiresPaid,
          referrerBonusDays: effCfg.referrerBonusDays,
          refereeBonusDays: effCfg.refereeBonusDays,
          maxReferralsPerUser: effCfg.maxReferralsPerUser,
        },
      });
    }

    if (pathname === '/api/license' && req.method === 'GET') {
      const user = await authenticateRequest(req);
      if (!user) return sendJson(res, 401, { error: 'Sign in required.' });
      const [lic, profile] = await Promise.all([
        licensing.getLicenseForUser(user),
        repo.readDoc('users', user.uid).catch(() => null),
      ]);
      const active = isLicenseActive(lic, cfg.nowFn());
      return sendJson(res, 200, {
        uid: user.uid,
        email: user.email,
        emailVerified: Boolean(user.emailVerified),
        promoClaimed: Boolean(profile?.promoClaimed),
        licensed: active,
        license: lic,
        summary: licensing.computeLicenseSummary(lic),
      });
    }

    if (pathname === '/api/dashboard' && req.method === 'GET') {
      const user = await authenticateRequest(req);
      if (!user) return sendJson(res, 401, { error: 'Sign in required to open your dashboard.' });
      const ip = clientIp(req);
      const [profile, lic, effCfg, refEvents, events, rel] = await Promise.all([
        licensing.ensureUserProfile(user, ip),
        licensing.getLicenseForUser(user),
        storeCfg.getEffective(),
        licensing.listUserReferralEvents(user.uid),
        licensing.listUserLicenseEvents(user.uid),
        releases.resolveActiveRelease(),
      ]);

      let currentLic = lic;
      let currentProfile = profile;
      if (user.emailVerified && currentProfile.referredByUid) {
        const settled = await licensing.settleReferralRewardIfEligible(user.uid, ip, { trigger: 'paid_check' }).catch(() => null);
        if (settled?.settled) {
          currentLic = settled.refereeLic || await licensing.getLicenseForUser(user);
          currentProfile = await licensing.ensureUserProfile(user, ip);
        }
      }

      const promo = storeCfg.evaluatePromo(effCfg);
      const summary = licensing.computeLicenseSummary(currentLic);
      const origin = (originAllowed && reqOrigin) ? reqOrigin : (requestOrigin(cfg, req) || cfg.appOrigin);
      const dlToken = summary.active && cfg.githubToken
        ? issueSandboxToken(cfg.tokenSecret, {
            kind: 'download',
            uid: user.uid,
            exp: cfg.nowFn() + 15 * 60 * 1000,
          })
        : '';

      let eligibleReason = '';
      if (currentProfile.promoClaimed) eligibleReason = 'already_claimed';
      else if (!promo.enabled) eligibleReason = 'paused';
      else if (promo.upcoming) eligibleReason = 'upcoming';
      else if (promo.ended) eligibleReason = 'ended';
      else if (!user.emailVerified) eligibleReason = 'verify_email_required';

      return sendJson(res, 200, {
        user: {
          uid: currentProfile.uid,
          email: currentProfile.email,
          displayName: currentProfile.displayName || '',
          emailVerified: Boolean(user.emailVerified),
          referralCode: currentProfile.referralCode,
          referredByCode: currentProfile.referredByCode || '',
          referralCount: Number(currentProfile.referralCount || 0),
          referralBonusDays: Number(currentProfile.referralBonusDays || 0),
          maxReferrals: effCfg.maxReferralsPerUser,
          referralBlocked: Boolean(currentProfile.referralBlocked),
          promoClaimed: Boolean(currentProfile.promoClaimed),
          promoClaimedAt: currentProfile.promoClaimedAt || '',
          createdAt: currentProfile.createdAt,
        },
        license: currentLic,
        summary,
        offer: {
          ...promo,
          eligibleToClaim: promo.active && !currentProfile.promoClaimed && Boolean(user.emailVerified),
          reason: eligibleReason,
        },
        referrals: {
          enabled: effCfg.referralEnabled,
          requiresPaidUpgrade: effCfg.referralRequiresPaid,
          code: currentProfile.referralCode,
          shareUrl: `${origin}/?ref=${encodeURIComponent(currentProfile.referralCode)}`,
          referrerBonusDays: effCfg.referrerBonusDays,
          refereeBonusDays: effCfg.refereeBonusDays,
          maxReferrals: effCfg.maxReferralsPerUser,
          count: Number(currentProfile.referralCount || 0),
          bonusDaysEarned: Number(currentProfile.referralBonusDays || 0),
          blocked: Boolean(currentProfile.referralBlocked),
          entries: refEvents.map((e) => ({
            id: e.id,
            maskedEmail: e.refereeMaskedEmail || maskEmail(e.refereeEmail || ''),
            status: e.status || 'pending_verification',
            rewardDays: Number(e.referrerDays || 0),
            createdAt: e.createdAt,
            verifiedAt: e.verifiedAt || '',
          })),
        },
        timeline: events.map((e) => ({
          id: e.id,
          kind: e.kind,
          label: e.label,
          deltaDays: Number(e.deltaDays || 0),
          expiresAt: e.expiresAt || '',
          createdAt: e.createdAt,
        })),
        releaseTag: rel?.tag || cfg.githubReleaseTag,
        artifacts: summary.active ? releases.buildDownloads(dlToken, rel?.tag || '') : [],
      });
    }

    if (pathname === '/api/offer/claim' && req.method === 'POST') {
      const user = await authenticateRequest(req);
      if (!user) return sendJson(res, 401, { error: 'Sign in first before claiming the free 15-day launch pass.' });
      const body = parseJsonSafe(await readRawBody(req)) || {};
      const referralCode = String(body.referralCode || '').trim().toUpperCase();
      const result = await licensing.claimFreeLaunchOffer(user, referralCode, clientIp(req));
      return sendJson(res, 200, {
        claimed: true,
        licensed: isLicenseActive(result.license, cfg.nowFn()),
        license: result.license,
        summary: licensing.computeLicenseSummary(result.license),
        referralReward: result.referralReward,
        referralCode: result.userProfile?.referralCode || '',
      });
    }

    if (pathname === '/api/referral/apply' && req.method === 'POST') {
      const user = await authenticateRequest(req);
      if (!user) return sendJson(res, 401, { error: 'Sign in required before applying a referral code.' });
      const ip = clientIp(req);
      const rl = await rateLimiter.consumeBucket('ref_apply', `${user.uid}_${ip}`, 10, 15 * 60 * 1000);
      if (!rl.allowed) {
        return sendJson(res, 429, { error: `Too many referral attempts. Try again in ${rl.retryAfterMin} minute(s).` });
      }
      const body = parseJsonSafe(await readRawBody(req)) || {};
      const code = String(body.code || '').trim().toUpperCase();
      if (!code) return sendJson(res, 400, { error: 'Enter a referral code.' });
      const linkRes = await licensing.linkReferralForUser(user, code, ip);
      const settled = user.emailVerified ? await licensing.settleReferralRewardIfEligible(user.uid, ip, { trigger: 'apply' }) : null;
      const lic = await licensing.getLicenseForUser(user);
      return sendJson(res, 200, {
        applied: true,
        code: linkRes.code,
        settled: Boolean(settled?.settled),
        reason: settled?.reason || '',
        bonusDays: Number(settled?.refereeDays || 0),
        licensed: isLicenseActive(lic, cfg.nowFn()),
        license: lic,
      });
    }

    if (pathname === '/api/pass/redeem' && req.method === 'POST') {
      const user = await authenticateRequest(req);
      if (!user) return sendJson(res, 401, { error: 'Sign in required before redeeming a pass key.' });
      const ip = clientIp(req);
      const blockKey = `${user.uid}_${ip}`;
      const blocked = await rateLimiter.checkBlocked('pass_fail', blockKey);
      if (blocked.blocked) {
        return sendJson(res, 429, { error: `Too many invalid key attempts. Try again in ${blocked.waitMin} minute(s).` });
      }
      const body = parseJsonSafe(await readRawBody(req));
      const code = normalizePassCode(body?.code);
      if (!VALID_PASS_KEY_RE.test(code)) {
        await rateLimiter.recordFailure('pass_fail', blockKey, 8, 15 * 60 * 1000, 15 * 60 * 1000);
        return sendJson(res, 400, { error: 'Enter a valid pass key (format: BI-XXXX-XXXX-XXXX-XXXX).' });
      }
      if (!repo.useFirestore() && !cfg.sandboxMode) {
        return sendJson(res, 503, { error: 'FIREBASE_SERVICE_ACCOUNT_JSON is required to redeem pass keys.' });
      }

      const lic = await withLock(`pass:${code}`, async () => {
        const passDoc = await repo.readDoc('passCodes', code);
        if (!passDoc) {
          await rateLimiter.recordFailure('pass_fail', blockKey, 8, 15 * 60 * 1000, 15 * 60 * 1000);
          throw new HttpError(404, 'Pass key not found.');
        }
        if (passDoc.status !== 'unused') {
          await rateLimiter.recordFailure('pass_fail', blockKey, 8, 15 * 60 * 1000, 15 * 60 * 1000);
          throw new HttpError(409, `This pass key is already ${passDoc.status || 'used'}.`);
        }
        await rateLimiter.clearFailures('pass_fail', blockKey);
        await licensing.ensureUserProfile(user);
        const rec = await licensing.activateLicense({
          uid: user.uid,
          email: user.email,
          planId: passDoc.planId || 'personal',
          provider: 'pass_code',
          orderId: `redeem_${code}`,
          paymentId: code,
          durationDays: passDoc.durationDays,
          maxDevices: passDoc.maxDevices,
          planName: passDoc.planName || PLANS.personal.name,
          preferredLicenseKey: code,
          eventKind: 'pass_redeem',
          eventLabel: `Redeemed pass key ${code} (+${passDoc.durationDays || PLANS.personal.durationDays}d)`,
        });
        await repo.writeDoc('passCodes', code, {
          ...passDoc,
          code,
          status: 'redeemed',
          redeemedByUid: user.uid,
          redeemedByEmail: user.email || '',
          redeemedAt: new Date(cfg.nowFn()).toISOString(),
        });
        return rec;
      });

      await licensing.settleReferralRewardIfEligible(user.uid, ip).catch(() => null);
      return sendJson(res, 200, { licensed: true, license: lic });
    }

    if (pathname === '/api/updates/latest' && req.method === 'GET') {
      const user = await authenticateRequest(req);
      if (!user) return sendJson(res, 401, { error: 'Sign in required to check for updates.' });
      const lic = await licensing.getLicenseForUser(user);
      if (!isLicenseActive(lic, cfg.nowFn())) {
        return sendJson(res, 403, { error: 'Active BingeIt license required for updates.' });
      }
      const origin = requestOrigin(cfg, req);
      const relOut = await releases.resolveActiveRelease(true);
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
      const shaMap = sumsAsset ? parseSha256Sums(await releases.fetchGithubAssetText(sumsAsset)) : {};
      const dlToken = issueSandboxToken(cfg.tokenSecret, {
        kind: 'download',
        uid: user.uid,
        exp: cfg.nowFn() + 20 * 60 * 1000,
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
      const lic = await licensing.getLicenseForUser(user);
      if (!isLicenseActive(lic, cfg.nowFn())) {
        return sendJson(res, 403, { error: 'Active BingeIt license required before downloading builds.' });
      }
      const rel = await releases.resolveActiveRelease();
      const dlToken = cfg.githubToken
        ? issueSandboxToken(cfg.tokenSecret, {
            kind: 'download',
            uid: user.uid,
            exp: cfg.nowFn() + 15 * 60 * 1000,
          })
        : '';
      return sendJson(res, 200, {
        licenseKey: lic.licenseKey,
        planName: lic.planName,
        expiresAt: lic.expiresAt || '',
        releaseTag: rel?.tag || cfg.githubReleaseTag,
        artifacts: releases.buildDownloads(dlToken, rel?.tag || ''),
      });
    }

    if (pathname.startsWith('/api/download/') && req.method === 'GET') {
      const assetId = decodeURIComponent(pathname.slice('/api/download/'.length));
      const artifact = RELEASE_ARTIFACTS.find((a) => a.id === assetId);
      if (!artifact) return sendJson(res, 404, { error: 'Unknown download artifact.' });
      const authResult = await releases.authorizeDownloadRequest(req, url);
      if (authResult.error) return sendJson(res, authResult.errorStatus, { error: authResult.error });
      if (!cfg.githubToken) {
        res.writeHead(302, { Location: `${cfg.releasesBase}/${artifact.filename}` });
        res.end();
        return;
      }
      await releases.streamGithubAsset(res, artifact);
      return;
    }

    return false;
  };
}
