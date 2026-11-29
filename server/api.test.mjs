import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createStoreHandler } from './api.mjs';
import vercelApiHandler from '../api/index.mjs';

function startTestServer(overrides = {}) {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nm-store-test-'));
  const storeFile = path.join(tmpDir, 'store.json');
  const handler = createStoreHandler({
    STORE_FILE: storeFile,
    ALLOW_SANDBOX_MODE: 'true',
    VITE_FIREBASE_API_KEY: '',
    VITE_FIREBASE_PROJECT_ID: '',
    FIREBASE_API_KEY: '',
    FIREBASE_PROJECT_ID: '',
    FIREBASE_SERVICE_ACCOUNT_JSON: '',
    GITHUB_TOKEN: '',
    RAZORPAY_KEY_ID: '',
    RAZORPAY_KEY_SECRET: '',
    STRIPE_SECRET_KEY: '',
    ...overrides,
  });
  const server = http.createServer(handler);
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({
        storeFile,
        baseUrl: `http://127.0.0.1:${addr.port}`,
        close: () => {
          server.close();
          fs.rmSync(tmpDir, { recursive: true, force: true });
        },
      });
    });
  });
}

test('unpaid and expired licenses cannot download, sandbox checkout grants 1-year ₹69 license', async () => {
  const srv = await startTestServer();
  try {
    // Disallowed cross-origin preflight must fail 403
    const badCors = await fetch(`${srv.baseUrl}/api/health`, {
      method: 'OPTIONS',
      headers: { Origin: 'https://attacker.example' },
    });
    assert.equal(badCors.status, 403);

    // Health exposes 69 INR 1-year plan and strict security headers
    const health = await fetch(`${srv.baseUrl}/api/health`);
    assert.equal(health.status, 200);
    assert.equal(health.headers.get('x-frame-options'), 'DENY');
    assert.equal(health.headers.get('x-content-type-options'), 'nosniff');
    const healthJson = await health.json();
    assert.equal(healthJson.plans.length, 1);
    assert.equal(healthJson.plans[0].priceInr, 69);
    assert.equal(healthJson.plans[0].durationDays, 365);

    // Register user
    const reg = await fetch(`${srv.baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'buyer@example.com', password: 'password123' }),
    });
    assert.equal(reg.status, 201);
    const { idToken, uid } = await reg.json();
    assert.ok(idToken);

    // Downloads must reject before purchase
    const dlBefore = await fetch(`${srv.baseUrl}/api/downloads`, {
      headers: { Authorization: `Bearer ${idToken}` },
    });
    assert.equal(dlBefore.status, 403);

    // Create & verify 1-year INR 69 checkout
    const ord = await fetch(`${srv.baseUrl}/api/checkout/create`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${idToken}` },
      body: JSON.stringify({ planId: 'personal', provider: 'sandbox' }),
    });
    assert.equal(ord.status, 200);
    const ordJson = await ord.json();
    assert.equal(ordJson.amount, 69);
    assert.equal(ordJson.currency, 'INR');

    const ver = await fetch(`${srv.baseUrl}/api/checkout/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${idToken}` },
      body: JSON.stringify({ provider: 'sandbox', orderToken: ordJson.orderToken }),
    });
    assert.equal(ver.status, 200);
    const verJson = await ver.json();
    assert.equal(verJson.licensed, true);
    assert.match(verJson.license.licenseKey, /^BI-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}$/);
    const daysValid = (Date.parse(verJson.license.expiresAt) - Date.now()) / (86400 * 1000);
    assert.ok(daysValid > 364 && daysValid <= 365.1);

    // Downloads unlock
    const dlAfter = await fetch(`${srv.baseUrl}/api/downloads`, {
      headers: { Authorization: `Bearer ${idToken}` },
    });
    assert.equal(dlAfter.status, 200);
    const dlJson = await dlAfter.json();
    assert.equal(dlJson.artifacts.length, 5);

    // Expired license must fail closed on /api/license and /api/downloads
    const storeData = JSON.parse(fs.readFileSync(srv.storeFile, 'utf8'));
    storeData.licenses[uid].expiresAt = new Date(Date.now() - 60_000).toISOString();
    fs.writeFileSync(srv.storeFile, JSON.stringify(storeData));

    const licExpired = await fetch(`${srv.baseUrl}/api/license`, {
      headers: { Authorization: `Bearer ${idToken}` },
    });
    assert.equal((await licExpired.json()).licensed, false);
    const dlExpired = await fetch(`${srv.baseUrl}/api/downloads`, {
      headers: { Authorization: `Bearer ${idToken}` },
    });
    assert.equal(dlExpired.status, 403);
  } finally {
    srv.close();
  }
});

test('razorpay verification enforces HMAC, REST amount/UID cross-check, capture, and anti-replay', async () => {
  const secret = 'rzp_test_secret_123';
  let capturedCount = 0;
  const mockOrders = new Map();
  const mockPayments = new Map();

  const mockRzp = http.createServer((req, res) => {
    const u = req.url || '';
    if (u.startsWith('/v1/orders/')) {
      const oid = decodeURIComponent(u.slice('/v1/orders/'.length));
      const obj = mockOrders.get(oid);
      res.writeHead(obj ? 200 : 404, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(obj || { error: { description: 'Order not found' } }));
      return;
    }
    if (u.startsWith('/v1/payments/') && u.endsWith('/capture')) {
      capturedCount += 1;
      const pid = decodeURIComponent(u.slice('/v1/payments/'.length, -'/capture'.length));
      const p = mockPayments.get(pid);
      if (p) p.status = 'captured';
      res.writeHead(p ? 200 : 404, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(p || {}));
      return;
    }
    if (u.startsWith('/v1/payments/')) {
      const pid = decodeURIComponent(u.slice('/v1/payments/'.length));
      const obj = mockPayments.get(pid);
      res.writeHead(obj ? 200 : 404, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(obj || { error: { description: 'Payment not found' } }));
      return;
    }
    res.writeHead(404);
    res.end();
  });

  await new Promise((resolve) => mockRzp.listen(0, '127.0.0.1', resolve));
  const rzpPort = mockRzp.address().port;

  const srv = await startTestServer({
    RAZORPAY_KEY_ID: 'rzp_test_1',
    RAZORPAY_KEY_SECRET: secret,
    RAZORPAY_API_BASE: `http://127.0.0.1:${rzpPort}`,
  });

  try {
    const regA = await fetch(`${srv.baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'rzpa@example.com', password: 'password123' }),
    });
    const userA = await regA.json();

    const regB = await fetch(`${srv.baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'rzpb@example.com', password: 'password123' }),
    });
    const userB = await regB.json();

    const ordId = 'order_Test69Rs01';
    const payId = 'pay_Test69Rs01';
    mockOrders.set(ordId, { id: ordId, amount: 6900, currency: 'INR', notes: { uid: userA.uid, planId: 'personal' } });
    mockPayments.set(payId, { id: payId, order_id: ordId, amount: 6900, currency: 'INR', status: 'authorized' });

    // Tampered signature -> 400
    const badSig = await fetch(`${srv.baseUrl}/api/checkout/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${userA.idToken}` },
      body: JSON.stringify({
        provider: 'razorpay',
        razorpay_order_id: ordId,
        razorpay_payment_id: payId,
        razorpay_signature: 'deadbeef'.repeat(8),
      }),
    });
    assert.equal(badSig.status, 400);

    // Different account trying to claim userA's order -> 403
    const sigGood = crypto.createHmac('sha256', secret).update(`${ordId}|${payId}`).digest('hex');
    const wrongUser = await fetch(`${srv.baseUrl}/api/checkout/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${userB.idToken}` },
      body: JSON.stringify({
        provider: 'razorpay',
        razorpay_order_id: ordId,
        razorpay_payment_id: payId,
        razorpay_signature: sigGood,
      }),
    });
    assert.equal(wrongUser.status, 403);

    // Underpaid order amount -> 400
    const lowOrd = 'order_UnderPaid1';
    const lowPay = 'pay_UnderPaid1';
    mockOrders.set(lowOrd, { id: lowOrd, amount: 100, currency: 'INR', notes: { uid: userA.uid, planId: 'personal' } });
    mockPayments.set(lowPay, { id: lowPay, order_id: lowOrd, amount: 100, currency: 'INR', status: 'captured' });
    const sigLow = crypto.createHmac('sha256', secret).update(`${lowOrd}|${lowPay}`).digest('hex');
    const lowRes = await fetch(`${srv.baseUrl}/api/checkout/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${userA.idToken}` },
      body: JSON.stringify({
        provider: 'razorpay',
        razorpay_order_id: lowOrd,
        razorpay_payment_id: lowPay,
        razorpay_signature: sigLow,
      }),
    });
    assert.equal(lowRes.status, 400);

    // Valid 69 INR authorized Razorpay payment -> captured + 1-year active license
    const good = await fetch(`${srv.baseUrl}/api/checkout/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${userA.idToken}` },
      body: JSON.stringify({
        provider: 'razorpay',
        razorpay_order_id: ordId,
        razorpay_payment_id: payId,
        razorpay_signature: sigGood,
      }),
    });
    assert.equal(good.status, 200);
    const goodJson = await good.json();
    assert.equal(goodJson.licensed, true);
    assert.equal(goodJson.license.planId, 'personal');
    assert.equal(goodJson.license.maxDevices, 3);
    assert.equal(capturedCount, 1);

    // Replay of same order by a different account or malformed IDs is rejected
    const replayOther = await fetch(`${srv.baseUrl}/api/checkout/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${userB.idToken}` },
      body: JSON.stringify({
        provider: 'razorpay',
        razorpay_order_id: ordId,
        razorpay_payment_id: payId,
        razorpay_signature: sigGood,
      }),
    });
    assert.equal(replayOther.status, 403);
  } finally {
    srv.close();
    mockRzp.close();
  }
});

test('production env forces sandbox off and requires Firestore service account', async () => {
  const srv = await startTestServer({
    VERCEL_ENV: 'production',
    ALLOW_SANDBOX_MODE: 'true',
    VITE_FIREBASE_API_KEY: 'dummy',
    VITE_FIREBASE_PROJECT_ID: 'dummy',
    FIREBASE_SERVICE_ACCOUNT_JSON: '',
  });
  try {
    const h = await (await fetch(`${srv.baseUrl}/api/health`)).json();
    assert.equal(h.sandboxMode, false);
    assert.equal(h.firestoreAdminConfigured, false);
    const reg = await fetch(`${srv.baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'prod@example.com', password: 'password123' }),
    });
    assert.equal(reg.status, 403);
  } finally {
    srv.close();
  }
});

test('vercel serverless api/index.mjs default handler responds to /api/health', async () => {
  const server = http.createServer(vercelApiHandler);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    const addr = server.address();
    const res = await fetch(`http://127.0.0.1:${addr.port}/api/health`);
    assert.equal(res.status, 200);
    const json = await res.json();
    assert.equal(json.ok, true);
    assert.equal(json.plans[0].priceInr, 69);
  } finally {
    server.close();
  }
});

test('private GitHub release proxy issues signed download URLs and streams APK without exposing PAT', async () => {
  const fakePat = 'github_pat_test_secret_token_value';
  const apkBytes = Buffer.from('PK\x03\x04FAKE_APK_PAYLOAD_BINARY');
  const apkSha = crypto.createHash('sha256').update(apkBytes).digest('hex');
  let sawPatOnRelease = false;
  let sawAssetRedirectTarget = false;
  let leakedPatOnRedirect = false;

  const mockGithub = http.createServer((req, res) => {
    const addr = mockGithub.address();
    if (req.url === '/repos/Wroughtline/netmirror/releases/tags/v3.5.0') {
      if (req.headers.authorization === `Bearer ${fakePat}`) sawPatOnRelease = true;
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({
        tag_name: 'v3.5.0',
        body: 'Release notes without PAT',
        assets: [
          {
            name: 'BingeIt-android.apk',
            size: apkBytes.length,
            url: `http://127.0.0.1:${addr.port}/repos/Wroughtline/netmirror/releases/assets/99`,
          },
          {
            name: 'SHA256SUMS.txt',
            size: 100,
            url: `http://127.0.0.1:${addr.port}/repos/Wroughtline/netmirror/releases/assets/100`,
          },
        ],
      }));
      return;
    }
    if (req.url === '/repos/Wroughtline/netmirror/releases/assets/100') {
      if (req.headers.authorization !== `Bearer ${fakePat}`) {
        res.writeHead(404);
        res.end();
        return;
      }
      res.writeHead(200, { 'Content-Type': 'text/plain' });
      res.end(`${apkSha}  BingeIt-android.apk\n`);
      return;
    }
    if (req.url === '/repos/Wroughtline/netmirror/releases/assets/99') {
      if (req.headers.authorization !== `Bearer ${fakePat}`) {
        res.writeHead(404);
        res.end();
        return;
      }
      res.writeHead(302, { Location: `http://127.0.0.1:${addr.port}/cdn/BingeIt-android.apk` });
      res.end();
      return;
    }
    if (req.url === '/cdn/BingeIt-android.apk') {
      sawAssetRedirectTarget = true;
      if (String(req.headers.authorization || '').includes(fakePat)) leakedPatOnRedirect = true;
      res.writeHead(200, {
        'Content-Type': 'application/vnd.android.package-archive',
        'Content-Length': String(apkBytes.length),
      });
      res.end(apkBytes);
      return;
    }
    res.writeHead(404);
    res.end();
  });

  await new Promise((resolve) => mockGithub.listen(0, '127.0.0.1', resolve));
  const ghPort = mockGithub.address().port;
  const srv = await startTestServer({
    GITHUB_TOKEN: fakePat,
    GITHUB_REPO: 'Wroughtline/netmirror',
    GITHUB_RELEASE_TAG: 'v3.5.0',
    GITHUB_API_BASE: `http://127.0.0.1:${ghPort}`,
  });

  try {
    // Reject unauthenticated or tampered download token
    const unauth = await fetch(`${srv.baseUrl}/api/download/android-apk`);
    assert.equal(unauth.status, 401);
    const badDt = await fetch(`${srv.baseUrl}/api/download/android-apk?dt=sbx.bad.sig`);
    assert.equal(badDt.status, 403);

    // Register, purchase sandbox checkout, inspect downloads URL
    const reg = await fetch(`${srv.baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'ghproxy@example.com', password: 'password123' }),
    });
    const { idToken } = await reg.json();
    const ord = await fetch(`${srv.baseUrl}/api/checkout/create`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${idToken}` },
      body: JSON.stringify({ planId: 'personal', provider: 'sandbox' }),
    });
    const { orderToken } = await ord.json();
    await fetch(`${srv.baseUrl}/api/checkout/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${idToken}` },
      body: JSON.stringify({ provider: 'sandbox', orderToken }),
    });

    const dlRes = await fetch(`${srv.baseUrl}/api/downloads`, {
      headers: { Authorization: `Bearer ${idToken}` },
    });
    const dlBodyText = await dlRes.text();
    assert.equal(dlRes.status, 200);
    assert.equal(dlBodyText.includes(fakePat), false, 'PAT must never appear in API payload');

    const { artifacts } = JSON.parse(dlBodyText);
    const apkItem = artifacts.find((a) => a.id === 'android-apk');
    assert.ok(apkItem?.url.startsWith('/api/download/android-apk?dt='));

    const binRes = await fetch(`${srv.baseUrl}${apkItem.url}`);
    assert.equal(binRes.status, 200);
    assert.equal(binRes.headers.get('content-disposition'), 'attachment; filename="BingeIt-android.apk"');
    const downloaded = Buffer.from(await binRes.arrayBuffer());
    assert.deepEqual(downloaded, apkBytes);
    assert.equal(sawPatOnRelease, true);
    assert.equal(sawAssetRedirectTarget, true);
    assert.equal(leakedPatOnRedirect, false);

    // Licensed client checks /api/updates/latest without needing any GitHub token
    const unauthUpd = await fetch(`${srv.baseUrl}/api/updates/latest`);
    assert.equal(unauthUpd.status, 401);

    const updRes = await fetch(`${srv.baseUrl}/api/updates/latest`, {
      headers: { Authorization: `Bearer ${idToken}` },
    });
    assert.equal(updRes.status, 200);
    const updText = await updRes.text();
    assert.equal(updText.includes(fakePat), false, 'PAT must never appear in update manifest');
    const updJson = JSON.parse(updText);
    assert.equal(updJson.tag_name, 'v3.5.0');
    const apkUpd = updJson.assets.find((a) => a.name === 'BingeIt-android.apk');
    assert.ok(apkUpd?.browser_download_url.startsWith(`${srv.baseUrl}/api/download/android-apk?dt=`));
    assert.equal(apkUpd?.sha256, crypto.createHash('sha256').update(apkBytes).digest('hex'));

    const binFromUpd = await fetch(apkUpd.browser_download_url);
    assert.equal(binFromUpd.status, 200);
    assert.deepEqual(Buffer.from(await binFromUpd.arrayBuffer()), apkBytes);
  } finally {
    srv.close();
    mockGithub.close();
  }
});

test('auto-discovers latest release version across health, downloads, and updates without hardcoding', async () => {
  let latestTag = 'v3.9.0';
  const mockGithub = http.createServer((req, res) => {
    if (req.url === '/repos/Wroughtline/bingeIt/releases/latest') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({
        tag_name: latestTag,
        name: `BingeIt ${latestTag}`,
        body: 'Automatic latest release test',
        assets: [
          {
            name: 'BingeIt-android.apk',
            size: 1234,
            browser_download_url: `https://github.com/Wroughtline/bingeIt/releases/download/${latestTag}/BingeIt-android.apk`,
          },
        ],
      }));
      return;
    }
    res.writeHead(404);
    res.end();
  });
  await new Promise((resolve) => mockGithub.listen(0, '127.0.0.1', resolve));
  const ghPort = mockGithub.address().port;
  const srv = await startTestServer({
    GITHUB_TOKEN: '',
    GITHUB_RELEASES_BASE: '',
    GITHUB_REPO: 'Wroughtline/bingeIt',
    GITHUB_RELEASE_TAG: 'latest',
    GITHUB_API_BASE: `http://127.0.0.1:${ghPort}`,
  });
  try {
    const h = await (await fetch(`${srv.baseUrl}/api/health`)).json();
    assert.equal(h.latestVersion, 'v3.9.0');

    const reg = await (await fetch(`${srv.baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'latest@example.com', password: 'password123' }),
    })).json();
    const ord = await (await fetch(`${srv.baseUrl}/api/checkout/create`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${reg.idToken}` },
      body: JSON.stringify({ planId: 'personal', provider: 'sandbox' }),
    })).json();
    await fetch(`${srv.baseUrl}/api/checkout/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${reg.idToken}` },
      body: JSON.stringify({ provider: 'sandbox', orderToken: ord.orderToken }),
    });

    const dl = await (await fetch(`${srv.baseUrl}/api/downloads`, {
      headers: { Authorization: `Bearer ${reg.idToken}` },
    })).json();
    assert.equal(dl.releaseTag, 'v3.9.0');
    assert.ok(dl.artifacts[0].url.includes('/download/v3.9.0/'));

    latestTag = 'v4.0.0';
    const upd = await (await fetch(`${srv.baseUrl}/api/updates/latest`, {
      headers: { Authorization: `Bearer ${reg.idToken}` },
    })).json();
    assert.equal(upd.tag_name, 'v4.0.0');
  } finally {
    srv.close();
    mockGithub.close();
  }
});
