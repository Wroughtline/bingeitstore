import crypto from 'node:crypto';
import { sha256Hex } from './security.mjs';

export function createRateLimiter(cfg, repo, withLock) {
  const memRateBuckets = new Map();

  async function recordAuditLog({ event, actor = '', target = '', ipMasked = '', detail = '' }) {
    const now = cfg.nowFn();
    await repo.appendAuditLog({
      id: `aud_${crypto.randomBytes(8).toString('hex')}`,
      event: String(event || ''),
      actor: String(actor || ''),
      target: String(target || ''),
      ipMasked: String(ipMasked || ''),
      detail: String(detail || '').slice(0, 180),
      at: new Date(now).toISOString(),
      atMs: now,
    });
  }

  async function consumeBucket(bucket, keyId, maxCount, windowMs) {
    const key = `${bucket}_${sha256Hex(keyId).slice(0, 16)}`;
    return withLock(`rl:${key}`, async () => {
      const now = cfg.nowFn();
      let prev = await repo.readDoc('adminSecurity', key).catch(() => null);
      if (!prev) prev = memRateBuckets.get(key) || null;
      const inWindow = prev && (now - Number(prev.windowStartMs || 0) < windowMs);
      const curCount = inWindow ? Number(prev.count || 0) : 0;
      if (curCount >= maxCount) {
        const retryAfterMin = Math.max(1, Math.ceil((Number(prev.windowStartMs) + windowMs - now) / 60000));
        return { allowed: false, count: curCount, retryAfterMin };
      }
      const nextCount = curCount + 1;
      const windowStartMs = inWindow ? Number(prev.windowStartMs) : now;
      const nextRec = { count: nextCount, windowStartMs };
      memRateBuckets.set(key, nextRec);
      await repo.writeDoc('adminSecurity', key, nextRec).catch(() => {});
      return { allowed: true, count: nextCount, retryAfterMin: 0 };
    });
  }

  async function checkBlocked(bucket, keyId) {
    const key = `${bucket}_${sha256Hex(keyId).slice(0, 16)}`;
    const rec = await repo.readDoc('adminSecurity', key).catch(() => null);
    const now = cfg.nowFn();
    if (rec && Number(rec.blockedUntilMs || 0) > now) {
      return {
        blocked: true,
        waitMin: Math.max(1, Math.ceil((Number(rec.blockedUntilMs) - now) / 60000)),
      };
    }
    return { blocked: false, waitMin: 0 };
  }

  async function recordFailure(bucket, keyId, maxFails, windowMs, lockMs) {
    const key = `${bucket}_${sha256Hex(keyId).slice(0, 16)}`;
    return withLock(`rlf:${key}`, async () => {
      const now = cfg.nowFn();
      const prev = await repo.readDoc('adminSecurity', key).catch(() => null);
      const inWindow = prev && (now - Number(prev.windowStartMs || 0) < windowMs);
      const fails = inWindow ? Number(prev.fails || 0) + 1 : 1;
      const windowStartMs = inWindow ? Number(prev.windowStartMs) : now;
      const blockedUntilMs = fails >= maxFails ? now + lockMs : 0;
      await repo.writeDoc('adminSecurity', key, { fails, windowStartMs, blockedUntilMs }).catch(() => {});
    });
  }

  async function clearFailures(bucket, keyId) {
    const key = `${bucket}_${sha256Hex(keyId).slice(0, 16)}`;
    await repo.writeDoc('adminSecurity', key, { fails: 0, windowStartMs: 0, blockedUntilMs: 0 }).catch(() => {});
  }

  async function checkPasscode(ip) {
    const now = cfg.nowFn();
    for (const key of [`ip_${sha256Hex(ip).slice(0, 16)}`, 'global_pass']) {
      const rec = await repo.readDoc('adminSecurity', key);
      if (rec && Number(rec.blockedUntilMs || 0) > now) {
        return {
          blocked: true,
          waitMin: Math.max(1, Math.ceil((Number(rec.blockedUntilMs) - now) / 60000)),
        };
      }
    }
    return { blocked: false, waitMin: 0 };
  }

  async function recordPasscodeFailure(ip) {
    const now = cfg.nowFn();
    const windowMs = 15 * 60 * 1000;
    const lockMs = 15 * 60 * 1000;
    for (const spec of [
      { key: `ip_${sha256Hex(ip).slice(0, 16)}`, maxFails: 5 },
      { key: 'global_pass', maxFails: 12 },
    ]) {
      const prev = await repo.readDoc('adminSecurity', spec.key);
      const inWindow = prev && (now - Number(prev.windowStartMs || 0) < windowMs);
      const nextFails = inWindow ? Number(prev.fails || 0) + 1 : 1;
      const windowStartMs = inWindow ? Number(prev.windowStartMs) : now;
      const blockedUntilMs = nextFails >= spec.maxFails ? now + lockMs : 0;
      await repo.writeDoc('adminSecurity', spec.key, { fails: nextFails, windowStartMs, blockedUntilMs });
    }
  }

  async function clearPasscodeFailures(ip) {
    await repo.writeDoc('adminSecurity', `ip_${sha256Hex(ip).slice(0, 16)}`, { fails: 0, windowStartMs: 0, blockedUntilMs: 0 });
    await repo.writeDoc('adminSecurity', 'global_pass', { fails: 0, windowStartMs: 0, blockedUntilMs: 0 });
  }

  return {
    recordAuditLog,
    consumeBucket,
    checkBlocked,
    recordFailure,
    clearFailures,
    checkPasscode,
    recordPasscodeFailure,
    clearPasscodeFailures,
  };
}
