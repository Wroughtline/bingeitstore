import { Readable } from 'node:stream';
import { RELEASE_ARTIFACTS } from './config.mjs';
import { sendJson, setSecurityHeaders, verifySandboxToken } from './security.mjs';

export function parseSha256Sums(text) {
  const map = {};
  for (const line of String(text || '').split(/\r?\n/)) {
    const m = line.trim().match(/^([a-f0-9]{64})\s+\*?(.+)$/i);
    if (m) map[m[2].trim()] = m[1].toLowerCase();
  }
  return map;
}

export function createReleaseService(cfg, { authenticateRequest, getLicenseForUser, isLicenseActive }) {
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

  function buildDownloads(dlToken = '', resolvedTag = '') {
    const preferDynamicTag = resolvedTag && resolvedTag !== 'latest' &&
      (!cfg.hasCustomReleasesBase || (cfg.githubReleaseTag === 'latest' && cfg.releasesBase.includes('github.com/')));
    const base = preferDynamicTag
      ? `https://github.com/${cfg.githubRepo}/releases/download/${resolvedTag}`
      : cfg.releasesBase;
    return RELEASE_ARTIFACTS.map((item) => ({
      ...item,
      url: cfg.githubToken && dlToken
        ? `/api/download/${item.id}?dt=${encodeURIComponent(dlToken)}`
        : `${base}/${item.filename}`,
    }));
  }

  async function authorizeDownloadRequest(req, url) {
    const dt = url.searchParams.get('dt');
    if (dt !== null) {
      const payload = verifySandboxToken(cfg.tokenSecret, dt, cfg.nowFn());
      if (!payload || payload.kind !== 'download' || !payload.uid) {
        return { errorStatus: 403, error: 'Invalid or expired download link.' };
      }
      return { uid: payload.uid };
    }
    const user = await authenticateRequest(req);
    if (!user) return { errorStatus: 401, error: 'Sign in required to download builds.' };
    const lic = await getLicenseForUser(user);
    if (!isLicenseActive(lic, cfg.nowFn())) {
      return { errorStatus: 403, error: 'Active BingeIt license required before downloading builds.' };
    }
    return { uid: user.uid };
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

  return {
    resolveActiveRelease,
    fetchGithubAssetText,
    buildDownloads,
    authorizeDownloadRequest,
    streamGithubAsset,
  };
}
