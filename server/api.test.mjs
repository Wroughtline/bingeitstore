import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createStoreHandler, isAllowedNativeCallback } from './api.mjs';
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
    if (req.url === '/repos/Wroughtline/bingeit-test/releases/tags/v3.5.0') {
      if (req.headers.authorization === `Bearer ${fakePat}`) sawPatOnRelease = true;
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({
        tag_name: 'v3.5.0',
        body: 'Release notes without PAT',
        assets: [
          {
            name: 'BingeIt-android.apk',
            size: apkBytes.length,
            url: `http://127.0.0.1:${addr.port}/repos/Wroughtline/bingeit-test/releases/assets/99`,
          },
          {
            name: 'SHA256SUMS.txt',
            size: 100,
            url: `http://127.0.0.1:${addr.port}/repos/Wroughtline/bingeit-test/releases/assets/100`,
          },
        ],
      }));
      return;
    }
    if (req.url === '/repos/Wroughtline/bingeit-test/releases/assets/100') {
      if (req.headers.authorization !== `Bearer ${fakePat}`) {
        res.writeHead(404);
        res.end();
        return;
      }
      res.writeHead(200, { 'Content-Type': 'text/plain' });
      res.end(`${apkSha}  BingeIt-android.apk\n`);
      return;
    }
    if (req.url === '/repos/Wroughtline/bingeit-test/releases/assets/99') {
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
    GITHUB_REPO: 'Wroughtline/bingeit-test',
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

test('handles concurrent Razorpay verify and order.paid webhook without payment entity or double expiry', async () => {
  const secret = 'rzp_race_secret_456';
  const webhookSecret = 'rzp_wh_secret_789';
  const mockRzp = http.createServer((req, res) => {
    if (req.url === '/v1/orders/order_RaceTest01') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({
        id: 'order_RaceTest01',
        amount: 6900,
        currency: 'INR',
        notes: { uid: currentUid, planId: 'personal' },
      }));
      return;
    }
    if (req.url === '/v1/payments/pay_RaceTest01') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({
        id: 'pay_RaceTest01',
        order_id: 'order_RaceTest01',
        amount: 6900,
        currency: 'INR',
        status: 'captured',
      }));
      return;
    }
    res.writeHead(404);
    res.end();
  });

  let currentUid = '';
  await new Promise((resolve) => mockRzp.listen(0, '127.0.0.1', resolve));
  const rzpPort = mockRzp.address().port;

  const srv = await startTestServer({
    RAZORPAY_KEY_ID: 'rzp_test_race',
    RAZORPAY_KEY_SECRET: secret,
    RAZORPAY_WEBHOOK_SECRET: webhookSecret,
    RAZORPAY_API_BASE: `http://127.0.0.1:${rzpPort}`,
  });

  try {
    const reg = await (await fetch(`${srv.baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'race@example.com', password: 'password123' }),
    })).json();
    currentUid = reg.uid;

    const sig = crypto.createHmac('sha256', secret).update('order_RaceTest01|pay_RaceTest01').digest('hex');
    const webhookBody = JSON.stringify({
      event: 'order.paid',
      payload: {
        order: {
          entity: {
            id: 'order_RaceTest01',
            amount: 6900,
            amount_paid: 6900,
            currency: 'INR',
            status: 'paid',
            notes: { uid: reg.uid, planId: 'personal', email: 'race@example.com' },
          },
        },
      },
    });
    const whSig = crypto.createHmac('sha256', webhookSecret).update(webhookBody).digest('hex');

    const [verifyRes, webhookRes] = await Promise.all([
      fetch(`${srv.baseUrl}/api/checkout/verify`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${reg.idToken}` },
        body: JSON.stringify({
          provider: 'razorpay',
          razorpay_order_id: 'order_RaceTest01',
          razorpay_payment_id: 'pay_RaceTest01',
          razorpay_signature: sig,
        }),
      }),
      fetch(`${srv.baseUrl}/api/webhooks/razorpay`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-razorpay-signature': whSig },
        body: webhookBody,
      }),
    ]);

    assert.equal(verifyRes.status, 200);
    assert.equal(webhookRes.status, 200);

    const licRes = await (await fetch(`${srv.baseUrl}/api/license`, {
      headers: { Authorization: `Bearer ${reg.idToken}` },
    })).json();
    assert.equal(licRes.licensed, true);
    const daysRemaining = (Date.parse(licRes.license.expiresAt) - Date.now()) / (86400 * 1000);
    assert.ok(daysRemaining > 360 && daysRemaining < 370, `Expected ~365 days, got ${daysRemaining}`);
  } finally {
    srv.close();
    mockRzp.close();
  }
});

test('enforces email format and password upper-length bounds on auth routes', async () => {
  const srv = await startTestServer();
  try {
    const badEmail = await fetch(`${srv.baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'not-an-email', password: 'password123' }),
    });
    assert.equal(badEmail.status, 400);

    const longPassReg = await fetch(`${srv.baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'dos@example.com', password: 'a'.repeat(200) }),
    });
    assert.equal(longPassReg.status, 400);

    const longPassLogin = await fetch(`${srv.baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'dos@example.com', password: 'a'.repeat(200) }),
    });
    assert.equal(longPassLogin.status, 400);
  } finally {
    srv.close();
  }
});

test('rejects path traversal and serves legal SPA routes and robots.txt cleanly', async () => {
  const distDir = path.resolve(process.cwd(), 'dist');
  assert.ok(fs.existsSync(path.join(distDir, 'index.html')), 'Build dist/ before running tests');

  const srv = await startTestServer();
  try {
    const targetUrl = new URL(srv.baseUrl);
    const traversalStatus = await new Promise((resolve, reject) => {
      const req = http.request({
        hostname: targetUrl.hostname,
        port: targetUrl.port,
        path: '/../package.json',
        method: 'GET',
      }, (res) => {
        res.resume();
        res.on('end', () => resolve(res.statusCode));
      });
      req.on('error', reject);
      req.end();
    });
    assert.equal(traversalStatus, 403);

    const robotsRes = await fetch(`${srv.baseUrl}/robots.txt`);
    assert.equal(robotsRes.status, 200);
    const robotsText = await robotsRes.text();
    assert.ok(robotsText.includes('Allow: /privacy'));
    assert.ok(robotsText.includes('Disallow: /api/'));

    const privacyRes = await fetch(`${srv.baseUrl}/privacy`);
    assert.equal(privacyRes.status, 200);
    const html = await privacyRes.text();
    assert.ok(html.includes('<div id="root">'));
    assert.equal(privacyRes.headers.get('x-frame-options'), 'DENY');
    assert.ok(privacyRes.headers.get('permissions-policy')?.includes('checkout.razorpay.com'));
  } finally {
    srv.close();
  }
});

test('owner admin panel enforces 2FA email approval, lockout, session binding, and revocation', async () => {
  const sentEmails = [];
  const srv = await startTestServer({
    ADMIN_PASS_SECRET: 'test-owner-secret-99',
    ADMIN_APPROVER_EMAIL: 'mohanrajauria@gmail.com',
    sendAdminEmail: async (payload) => {
      sentEmails.push(payload);
    },
  });
  const uaHeaders = { 'User-Agent': 'BingeIt-Owner-Browser/1.0', 'Content-Type': 'application/json' };

  try {
    // 1. Even with the exact ADMIN_PASS_SECRET header, direct /api/admin/pass/* access is DENIED (requires 2FA session)
    const directAttempt = await fetch(`${srv.baseUrl}/api/admin/pass/generate`, {
      method: 'POST',
      headers: { ...uaHeaders, 'x-admin-secret': 'test-owner-secret-99' },
      body: JSON.stringify({ durationDays: 365 }),
    });
    assert.equal(directAttempt.status, 401);

    // 2. Wrong passcode 5 times triggers 429 brute-force lockout
    for (let i = 0; i < 5; i++) {
      const badStart = await fetch(`${srv.baseUrl}/api/admin/challenge/start`, {
        method: 'POST',
        headers: uaHeaders,
        body: JSON.stringify({ secret: `wrong-${i}` }),
      });
      assert.equal(badStart.status, 403);
    }
    const lockedOut = await fetch(`${srv.baseUrl}/api/admin/challenge/start`, {
      method: 'POST',
      headers: uaHeaders,
      body: JSON.stringify({ secret: 'test-owner-secret-99' }),
    });
    assert.equal(lockedOut.status, 429);

    // Unlock fresh server for happy-path 2FA + pass gen tests (lockout proved above)
  } finally {
    srv.close();
  }

  const emails2 = [];
  const srv2 = await startTestServer({
    ADMIN_PASS_SECRET: 'test-owner-secret-99',
    ADMIN_APPROVER_EMAIL: 'mohanrajauria@gmail.com',
    sendAdminEmail: async (payload) => {
      emails2.push(payload);
    },
  });
  try {
    // Factor 1: passcode triggers verification email strictly to mohanrajauria@gmail.com
    const startRes = await fetch(`${srv2.baseUrl}/api/admin/challenge/start`, {
      method: 'POST',
      headers: uaHeaders,
      body: JSON.stringify({ secret: 'test-owner-secret-99' }),
    });
    assert.equal(startRes.status, 201);
    const startJson = await startRes.json();
    assert.ok(startJson.challengeId && startJson.pollToken);
    assert.equal(startJson.approverMasked, 'mo***@gmail.com');
    assert.equal('approvalNonce' in startJson, false); // never exposed to requesting browser
    assert.equal(emails2.length, 1);
    assert.equal(emails2[0].email, 'mohanrajauria@gmail.com');

    const emailUrl = new URL(emails2[0].continueUrl);
    const nonce = emailUrl.searchParams.get('nonce');
    assert.ok(nonce);

    // Requesting browser cannot claim before email approval
    const preClaim = await (await fetch(`${srv2.baseUrl}/api/admin/challenge/claim`, {
      method: 'POST',
      headers: uaHeaders,
      body: JSON.stringify({ challengeId: startJson.challengeId, pollToken: startJson.pollToken }),
    })).json();
    assert.equal(preClaim.status, 'pending');

    // Non-owner email cannot approve even with emailed nonce
    const outsiderReg = await (await fetch(`${srv2.baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'attacker@example.com', password: 'password123' }),
    })).json();
    const badApprover = await fetch(`${srv2.baseUrl}/api/admin/challenge/approve`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${outsiderReg.idToken}` },
      body: JSON.stringify({ challengeId: startJson.challengeId, approvalNonce: nonce }),
    });
    assert.equal(badApprover.status, 403);

    // Owner email mohanrajauria@gmail.com approves cleanly
    const ownerReg = await (await fetch(`${srv2.baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'mohanrajauria@gmail.com', password: 'password123' }),
    })).json();
    const approveRes = await fetch(`${srv2.baseUrl}/api/admin/challenge/approve`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ownerReg.idToken}` },
      body: JSON.stringify({ challengeId: startJson.challengeId, approvalNonce: nonce }),
    });
    assert.equal(approveRes.status, 200);

    // Mismatched browser UA cannot hijack claim
    const stolenClaim = await fetch(`${srv2.baseUrl}/api/admin/challenge/claim`, {
      method: 'POST',
      headers: { 'User-Agent': 'Attacker-Client/9.9', 'Content-Type': 'application/json' },
      body: JSON.stringify({ challengeId: startJson.challengeId, pollToken: startJson.pollToken }),
    });
    assert.equal(stolenClaim.status, 403);

    // Original requesting browser claims HttpOnly admin cookie + session token
    const claimRes = await fetch(`${srv2.baseUrl}/api/admin/challenge/claim`, {
      method: 'POST',
      headers: uaHeaders,
      body: JSON.stringify({ challengeId: startJson.challengeId, pollToken: startJson.pollToken }),
    });
    assert.equal(claimRes.status, 200);
    const claimCookie = claimRes.headers.get('set-cookie') || '';
    assert.ok(claimCookie.includes('HttpOnly') && claimCookie.includes('SameSite=Strict'));
    const claimJson = await claimRes.json();
    assert.equal(claimJson.authorized, true);
    const adminCookieHeader = claimCookie.split(';')[0];

    // Stolen admin session from another UA fails 401
    const uaMismatchUse = await fetch(`${srv2.baseUrl}/api/admin/pass/list`, {
      headers: { 'User-Agent': 'Evil/1.0', Cookie: adminCookieHeader },
    });
    assert.equal(uaMismatchUse.status, 401);

    // Authorized owner session generates 2 passes, redeems & revokes cleanly
    const genRes = await fetch(`${srv2.baseUrl}/api/admin/pass/generate`, {
      method: 'POST',
      headers: { ...uaHeaders, Cookie: adminCookieHeader },
      body: JSON.stringify({ count: 2, durationDays: 365, note: 'Tester batch' }),
    });
    assert.equal(genRes.status, 201);
    const [passOne, passTwo] = (await genRes.json()).codes;
    assert.match(passOne, /^BI-[A-F0-9]{4}-[A-F0-9]{4}-[A-F0-9]{4}-[A-F0-9]{4}$/);

    // Normal users still authenticate & redeem cleanly with 1 step (no 2FA for normal users)
    const reg1 = await (await fetch(`${srv2.baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'passuser1@example.com', password: 'password123' }),
    })).json();
    const reg2 = await (await fetch(`${srv2.baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'passuser2@example.com', password: 'password123' }),
    })).json();

    const [r1, r2] = await Promise.all([
      fetch(`${srv2.baseUrl}/api/pass/redeem`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${reg1.idToken}` },
        body: JSON.stringify({ code: passOne }),
      }),
      fetch(`${srv2.baseUrl}/api/pass/redeem`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${reg2.idToken}` },
        body: JSON.stringify({ code: passOne }),
      }),
    ]);
    assert.deepEqual([r1.status, r2.status].sort(), [200, 409]);

    const winnerToken = r1.status === 200 ? reg1.idToken : reg2.idToken;
    assert.equal((await fetch(`${srv2.baseUrl}/api/downloads`, { headers: { Authorization: `Bearer ${winnerToken}` } })).status, 200);

    // Revoke unused passTwo
    const revRes = await fetch(`${srv2.baseUrl}/api/admin/pass/revoke`, {
      method: 'POST',
      headers: { ...uaHeaders, Cookie: adminCookieHeader },
      body: JSON.stringify({ code: passTwo }),
    });
    assert.equal(revRes.status, 200);
    const loserToken = r1.status === 200 ? reg2.idToken : reg1.idToken;
    assert.equal((await fetch(`${srv2.baseUrl}/api/pass/redeem`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${loserToken}` },
      body: JSON.stringify({ code: passTwo }),
    })).status, 409);

    // Direct admin grant for new + pending user
    const grantNew = await (await fetch(`${srv2.baseUrl}/api/admin/pass/grant`, {
      method: 'POST',
      headers: { ...uaHeaders, Cookie: adminCookieHeader },
      body: JSON.stringify({ email: 'createdbyadmin@example.com', password: 'password123', durationDays: 90 }),
    })).json();
    assert.equal(grantNew.status, 'active');
    assert.equal(grantNew.createdAccount, true);

    const pendingGrant = await (await fetch(`${srv2.baseUrl}/api/admin/pass/grant`, {
      method: 'POST',
      headers: { ...uaHeaders, Cookie: adminCookieHeader },
      body: JSON.stringify({ email: 'futureuser@example.com', durationDays: 30 }),
    })).json();
    assert.equal(pendingGrant.status, 'pending');

    const regFuture = await (await fetch(`${srv2.baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'futureuser@example.com', password: 'password123' }),
    })).json();
    const futureLic = await (await fetch(`${srv2.baseUrl}/api/license`, {
      headers: { Authorization: `Bearer ${regFuture.idToken}` },
    })).json();
    assert.equal(futureLic.licensed, true);

    // Logout revokes session server-side immediately
    await fetch(`${srv2.baseUrl}/api/admin/logout`, {
      method: 'POST',
      headers: { ...uaHeaders, Cookie: adminCookieHeader },
    });
    const postLogoutUse = await fetch(`${srv2.baseUrl}/api/admin/pass/list`, {
      headers: { ...uaHeaders, Cookie: adminCookieHeader },
    });
    assert.equal(postLogoutUse.status, 401);
  } finally {
    srv2.close();
  }
});

test('native app auth bridge validates callbacks, mints encrypted single-use exchange codes, and blocks replay', async () => {
  assert.equal(isAllowedNativeCallback('http://127.0.0.1:49200/auth-callback'), true);
  assert.equal(isAllowedNativeCallback('http://localhost:54321/auth-callback'), true);
  assert.equal(isAllowedNativeCallback('bingeit://auth'), true);
  assert.equal(isAllowedNativeCallback('https://evil.example/steal'), false);
  assert.equal(isAllowedNativeCallback('http://127.0.0.1:80/auth-callback'), false);
  assert.equal(isAllowedNativeCallback('bingeit://otherhost'), false);
  assert.equal(isAllowedNativeCallback('javascript:alert(1)'), false);

  const srv = await startTestServer({ STORE_TOKEN_SECRET: 'native-bridge-test-secret-0123456' });
  try {
    const reg = await (await fetch(`${srv.baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'nativegoogle@example.com', password: 'password123' }),
    })).json();
    assert.ok(reg.idToken);

    const state = crypto.randomBytes(16).toString('hex');

    // Open-redirect and invalid-state checks
    const evilCb = await fetch(`${srv.baseUrl}/api/app-auth/handoff`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        idToken: reg.idToken,
        refreshToken: 'rt_test_1',
        callback: 'https://attacker.example/steal',
        state,
      }),
    });
    assert.equal(evilCb.status, 400);

    const badState = await fetch(`${srv.baseUrl}/api/app-auth/handoff`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        idToken: reg.idToken,
        refreshToken: 'rt_test_1',
        callback: 'bingeit://auth',
        state: 'short',
      }),
    });
    assert.equal(badState.status, 400);

    // Loopback + custom Android scheme handoff -> single-use exchange
    for (const cb of ['http://127.0.0.1:51234/auth-callback', 'bingeit://auth']) {
      const hoRes = await fetch(`${srv.baseUrl}/api/app-auth/handoff`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          idToken: reg.idToken,
          refreshToken: 'rt_demo_999',
          callback: cb,
          state,
        }),
      });
      assert.equal(hoRes.status, 200);
      const { redirectUrl } = await hoRes.json();
      const parsed = new URL(redirectUrl);
      assert.equal(parsed.searchParams.get('state'), state);
      const code = parsed.searchParams.get('code');
      assert.ok(code && code.startsWith('bia_'));

      // Tampered code must fail 401
      const tampered = await fetch(`${srv.baseUrl}/api/app-auth/exchange`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: `${code.slice(0, -4)}AAAA` }),
      });
      assert.equal(tampered.status, 401);

      // First exchange succeeds
      const ex1 = await fetch(`${srv.baseUrl}/api/app-auth/exchange`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code }),
      });
      assert.equal(ex1.status, 200);
      const exJson = await ex1.json();
      assert.equal(exJson.uid, reg.uid);
      assert.equal(exJson.email, 'nativegoogle@example.com');
      assert.equal(exJson.idToken, reg.idToken);
      assert.equal(exJson.refreshToken, 'rt_demo_999');

      // Replay must fail 409
      const ex2 = await fetch(`${srv.baseUrl}/api/app-auth/exchange`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code }),
      });
      assert.equal(ex2.status, 409);
    }
  } finally {
    srv.close();
  }
});

test('password reset endpoint sends branded HTML with rewritten /auth-action URL when custom mailer is configured', async () => {
  const { privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  const pem = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
  const sentMails = [];
  const origFetch = globalThis.fetch;

  const srvNoMailer = await startTestServer();
  try {
    const badEmail = await fetch(`${srvNoMailer.baseUrl}/api/auth/password-reset`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'not-an-email' }),
    });
    assert.equal(badEmail.status, 400);

    const noMailerRes = await fetch(`${srvNoMailer.baseUrl}/api/auth/password-reset`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'user@example.com' }),
    });
    assert.equal(noMailerRes.status, 200);
    assert.equal((await noMailerRes.json()).handledByServer, false);
  } finally {
    srvNoMailer.close();
  }

  const srvWithMailer = await startTestServer({
    FIREBASE_PROJECT_ID: 'bingeit-79b35',
    APP_ORIGIN: 'https://bingeitstore.vercel.app',
    ADMIN_APPROVER_EMAIL: 'mohanrajauria@gmail.com',
    FIREBASE_SERVICE_ACCOUNT_JSON: JSON.stringify({
      client_email: 'test@bingeit-79b35.iam.gserviceaccount.com',
      private_key: pem,
    }),
    sendCustomMail: async (mail) => {
      sentMails.push(mail);
    },
  });

  globalThis.fetch = async (input, init) => {
    const urlStr = String(input);
    if (urlStr === 'https://oauth2.googleapis.com/token') {
      return new Response(JSON.stringify({ access_token: 'mock_sa_token' }), { status: 200 });
    }
    if (urlStr.includes(':sendOobCode')) {
      return new Response(
        JSON.stringify({
          oobLink: 'https://bingeit-79b35.firebaseapp.com/__/auth/action?mode=resetPassword&oobCode=OOB_SECRET_123&apiKey=K&lang=en',
        }),
        { status: 200 }
      );
    }
    return origFetch(input, init);
  };

  try {
    const res = await fetch(`${srvWithMailer.baseUrl}/api/auth/password-reset`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'user@example.com' }),
    });
    assert.equal(res.status, 200);
    const json = await res.json();
    assert.equal(json.sent, true);
    assert.equal(json.handledByServer, true);
    assert.equal(sentMails.length, 1);
    assert.equal(sentMails[0].to, 'user@example.com');
    assert.equal(sentMails[0].replyTo, 'mohanrajauria@gmail.com');
    assert.match(sentMails[0].subject, /BingeIt/i);
    assert.ok(sentMails[0].html.includes('/auth-action?mode=resetPassword&amp;oobCode=OOB_SECRET_123'));
  } finally {
    globalThis.fetch = origFetch;
    srvWithMailer.close();
  }
});

test('Dec 1–31 free 15-day launch offer enforces window, email verification, canonical email dedupe, IP rate limits, and day-16 expiry', async () => {
  // 1. Before Dec 1 -> 403 upcoming
  let fakeNow = Date.parse('2026-11-30T23:59:59+05:30');
  const srvBefore = await startTestServer({ now: () => fakeNow });
  try {
    const reg = await (await fetch(`${srvBefore.baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'early@example.com', password: 'password123' }),
    })).json();
    const resBefore = await fetch(`${srvBefore.baseUrl}/api/offer/claim`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${reg.idToken}` },
      body: JSON.stringify({}),
    });
    assert.equal(resBefore.status, 403);
  } finally {
    srvBefore.close();
  }

  // 2. Extended window through Dec 31 -> Dec 20 remains active & claimable
  const srvExt = await startTestServer({ now: () => Date.parse('2026-12-20T18:00:00+05:30') });
  try {
    const healthExt = await (await fetch(`${srvExt.baseUrl}/api/health`)).json();
    assert.equal(healthExt.offer.active, true);
    assert.equal(healthExt.offer.endsAt, '2026-12-31T23:59:59+05:30');
    const regExt = await (await fetch(`${srvExt.baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'extended@example.com', password: 'password123' }),
    })).json();
    const claimExt = await fetch(`${srvExt.baseUrl}/api/offer/claim`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${regExt.idToken}` },
      body: JSON.stringify({}),
    });
    assert.equal(claimExt.status, 200);
  } finally {
    srvExt.close();
  }

  // 3. After Dec 31 -> 403 ended
  const srvAfter = await startTestServer({ now: () => Date.parse('2027-01-01T00:00:01+05:30') });
  try {
    const reg = await (await fetch(`${srvAfter.baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'late@example.com', password: 'password123' }),
    })).json();
    const resAfter = await fetch(`${srvAfter.baseUrl}/api/offer/claim`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${reg.idToken}` },
      body: JSON.stringify({}),
    });
    assert.equal(resAfter.status, 403);
  } finally {
    srvAfter.close();
  }

  // 4. Inside Dec 1–31 window -> enforces verification, single-claim, Gmail alias dedupe, IP rate cap, & expiry
  let curNow = Date.parse('2026-12-01T18:00:00+05:30');
  const srv = await startTestServer({ now: () => curNow, PROMO_IP_MAX: '3' });
  try {
    const h = await (await fetch(`${srv.baseUrl}/api/health`)).json();
    assert.equal(h.offer.active, true);
    assert.equal(h.offer.durationDays, 15);
    assert.equal(h.offer.priceInr, 0);

    // Unverified signup cannot claim free launch pass
    const unvReg = await (await fetch(`${srv.baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'Alice.User+one@gmail.com', password: 'password123', unverified: true }),
    })).json();
    const claimUnv = await fetch(`${srv.baseUrl}/api/offer/claim`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${unvReg.idToken}` },
      body: JSON.stringify({}),
    });
    assert.equal(claimUnv.status, 403);
    assert.equal((await claimUnv.json()).code, 'EMAIL_NOT_VERIFIED');

    // Verify account -> claim 15-day launch pass succeeds cleanly
    const verRes = await (await fetch(`${srv.baseUrl}/api/auth/sandbox-verify`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${unvReg.idToken}` },
    })).json();
    const claimOk = await fetch(`${srv.baseUrl}/api/offer/claim`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${verRes.idToken}` },
      body: JSON.stringify({}),
    });
    assert.equal(claimOk.status, 200);
    const claimJson = await claimOk.json();
    assert.equal(claimJson.licensed, true);
    assert.equal(claimJson.license.planId, 'launch_15d');
    const daysValid = (Date.parse(claimJson.license.expiresAt) - curNow) / (86400 * 1000);
    assert.ok(daysValid > 14.9 && daysValid <= 15.1, `Expected 15 days, got ${daysValid}`);

    // Re-claim on same account -> 409
    const doubleClaim = await fetch(`${srv.baseUrl}/api/offer/claim`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${verRes.idToken}` },
      body: JSON.stringify({}),
    });
    assert.equal(doubleClaim.status, 409);

    // Gmail dot+plus alias trying to farm second 15-day pass -> 409
    const aliasReg = await (await fetch(`${srv.baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'a.l.i.c.e.user+two@gmail.com', password: 'password123' }),
    })).json();
    const aliasClaim = await fetch(`${srv.baseUrl}/api/offer/claim`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${aliasReg.idToken}` },
      body: JSON.stringify({}),
    });
    assert.equal(aliasClaim.status, 409);

    // Fast-forward 15 days + 1 min and re-authenticate -> 15-day license fails closed automatically
    curNow += 15 * 86400 * 1000 + 60_000;
    const relogin = await (await fetch(`${srv.baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'Alice.User+one@gmail.com', password: 'password123' }),
    })).json();
    const licExpired = await (await fetch(`${srv.baseUrl}/api/license`, {
      headers: { Authorization: `Bearer ${relogin.idToken}` },
    })).json();
    assert.equal(licExpired.licensed, false);
    assert.equal(licExpired.promoClaimed, true);
    assert.equal(licExpired.summary.active, false);
    assert.equal(licExpired.summary.expired, true);
    const dlExpired = await fetch(`${srv.baseUrl}/api/downloads`, {
      headers: { Authorization: `Bearer ${relogin.idToken}` },
    });
    assert.equal(dlExpired.status, 403);
  } finally {
    srv.close();
  }
});

test('referral system blocks free-premium farming loophole, disposable emails, same-IP self-referrals, circular codes, and rewards only after paid upgrade', async () => {
  const curNow = Date.parse('2026-12-03T12:00:00+05:30');
  const srv = await startTestServer({
    now: () => curNow,
    ADMIN_PASS_SECRET: 'ref-test-admin-secret',
    ADMIN_APPROVER_EMAIL: 'admin@example.com',
    REFERRER_BONUS_DAYS: '7',
    REFEREE_BONUS_DAYS: '0',
    MAX_REFERRALS_PER_USER: '1',
    sendAdminEmail: async (p) => { srv._lastAdminMail = p; },
  });

  try {
    // Disposable email blocked on registration & promo claims
    const dispReg = await fetch(`${srv.baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': '203.0.113.9' },
      body: JSON.stringify({ email: 'bot123@mailinator.com', password: 'password123' }),
    });
    assert.equal(dispReg.status, 403);

    // Host A signs up from IP 203.0.113.10 & gets unique referral code via dashboard
    const regA = await (await fetch(`${srv.baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': '203.0.113.10' },
      body: JSON.stringify({ email: 'host.a@gmail.com', password: 'password123' }),
    })).json();
    const dashA0 = await (await fetch(`${srv.baseUrl}/api/dashboard`, {
      headers: { Authorization: `Bearer ${regA.idToken}`, 'X-Forwarded-For': '203.0.113.10' },
    })).json();
    const codeA = dashA0.referrals.code;
    assert.match(codeA, /^BINGE-[A-Z0-9]{6}$/);
    assert.equal(dashA0.referrals.requiresPaidUpgrade, true);
    assert.equal(dashA0.referrals.refereeBonusDays, 0);

    // Self-referral blocked (400)
    const selfRef = await fetch(`${srv.baseUrl}/api/referral/apply`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${regA.idToken}`, 'X-Forwarded-For': '203.0.113.10' },
      body: JSON.stringify({ code: codeA }),
    });
    assert.equal(selfRef.status, 400);

    // Gmail dot+alias self-referral blocked (400)
    const regAAlias = await (await fetch(`${srv.baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': '203.0.113.11' },
      body: JSON.stringify({ email: 'hosta+clone@gmail.com', password: 'password123' }),
    })).json();
    const aliasRef = await fetch(`${srv.baseUrl}/api/referral/apply`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${regAAlias.idToken}`, 'X-Forwarded-For': '203.0.113.11' },
      body: JSON.stringify({ code: codeA }),
    });
    assert.equal(aliasRef.status, 400);

    // Same-IP alt account trying to self-refer Host A's code from 203.0.113.10 blocked (403)
    const regSameIp = await (await fetch(`${srv.baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': '203.0.113.10' },
      body: JSON.stringify({ email: 'samewifi@outlook.com', password: 'password123' }),
    })).json();
    const sameIpRef = await fetch(`${srv.baseUrl}/api/referral/apply`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${regSameIp.idToken}`, 'X-Forwarded-For': '203.0.113.10' },
      body: JSON.stringify({ code: codeA }),
    });
    assert.equal(sameIpRef.status, 403);

    // Friend B on separate IP applies codeA before verification -> stays pending_verification
    const regB = await (await fetch(`${srv.baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': '203.0.113.20' },
      body: JSON.stringify({ email: 'friendb@example.com', password: 'password123', unverified: true }),
    })).json();
    const applyB = await fetch(`${srv.baseUrl}/api/referral/apply`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${regB.idToken}`, 'X-Forwarded-For': '203.0.113.20' },
      body: JSON.stringify({ code: codeA }),
    });
    assert.equal(applyB.status, 200);
    assert.equal((await applyB.json()).settled, false);

    // Circular referral blocked: A cannot apply B's code
    const dashB0 = await (await fetch(`${srv.baseUrl}/api/dashboard`, {
      headers: { Authorization: `Bearer ${regB.idToken}`, 'X-Forwarded-For': '203.0.113.20' },
    })).json();
    const circ = await fetch(`${srv.baseUrl}/api/referral/apply`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${regA.idToken}`, 'X-Forwarded-For': '203.0.113.10' },
      body: JSON.stringify({ code: dashB0.referrals.code }),
    });
    assert.equal(circ.status, 400);

    // Host A claims Dec 1–31 15-day pass (now at 15 days)
    await fetch(`${srv.baseUrl}/api/offer/claim`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${regA.idToken}`, 'X-Forwarded-For': '203.0.113.10' },
      body: JSON.stringify({}),
    });

    // Friend B verifies & claims FREE 15-day launch offer -> LOOPHOLE BLOCKED:
    // B receives STRICTLY 15 days (NOT 18), and Host A receives +0d (status awaiting_upgrade)!
    const verB = await (await fetch(`${srv.baseUrl}/api/auth/sandbox-verify`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${regB.idToken}`, 'X-Forwarded-For': '203.0.113.20' },
    })).json();
    const claimB = await (await fetch(`${srv.baseUrl}/api/offer/claim`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${verB.idToken}`, 'X-Forwarded-For': '203.0.113.20' },
      body: JSON.stringify({}),
    })).json();
    assert.equal(claimB.licensed, true);
    const daysBFree = (Date.parse(claimB.license.expiresAt) - curNow) / (86400 * 1000);
    assert.ok(daysBFree > 14.9 && daysBFree <= 15.1, `Expected strict 15 days for B free claim, got ${daysBFree}`);
    assert.equal(claimB.referralReward?.settled, false);

    const dashAFree = await (await fetch(`${srv.baseUrl}/api/dashboard`, {
      headers: { Authorization: `Bearer ${regA.idToken}`, 'X-Forwarded-For': '203.0.113.10' },
    })).json();
    assert.equal(dashAFree.referrals.count, 0);
    assert.equal(dashAFree.referrals.bonusDaysEarned, 0);
    assert.equal(dashAFree.referrals.entries[0].status, 'awaiting_upgrade');
    const daysAFree = (Date.parse(dashAFree.license.expiresAt) - curNow) / (86400 * 1000);
    assert.ok(daysAFree > 14.9 && daysAFree <= 15.1, `Expected A to remain at 15 days until B pays, got ${daysAFree}`);

    // Now Friend B upgrades via PAID checkout (sandbox paid order) -> Referral unlocks Host A +7d!
    const ordB = await (await fetch(`${srv.baseUrl}/api/checkout/create`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${verB.idToken}`, 'X-Forwarded-For': '203.0.113.20' },
      body: JSON.stringify({ planId: 'personal', provider: 'sandbox' }),
    })).json();
    await fetch(`${srv.baseUrl}/api/checkout/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${verB.idToken}`, 'X-Forwarded-For': '203.0.113.20' },
      body: JSON.stringify({ provider: 'sandbox', orderToken: ordB.orderToken }),
    });

    const dashAEnd = await (await fetch(`${srv.baseUrl}/api/dashboard`, {
      headers: { Authorization: `Bearer ${regA.idToken}`, 'X-Forwarded-For': '203.0.113.10' },
    })).json();
    assert.equal(dashAEnd.referrals.count, 1);
    assert.equal(dashAEnd.referrals.bonusDaysEarned, 7);
    assert.equal(dashAEnd.referrals.entries[0].status, 'rewarded');
    assert.equal(dashAEnd.referrals.entries[0].maskedEmail, 'fr***@example.com');
    const daysAEnd = (Date.parse(dashAEnd.license.expiresAt) - curNow) / (86400 * 1000);
    assert.ok(daysAEnd > 21.9 && daysAEnd <= 22.1, `Expected 22 days (15+7) for Host A after paid B conversion, got ${daysAEnd}`);

    // Friend C capped because MAX_REFERRALS_PER_USER=1 even if C pays
    const regC = await (await fetch(`${srv.baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': '203.0.113.30' },
      body: JSON.stringify({ email: 'friendc@example.com', password: 'password123' }),
    })).json();
    await fetch(`${srv.baseUrl}/api/referral/apply`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${regC.idToken}`, 'X-Forwarded-For': '203.0.113.30' },
      body: JSON.stringify({ code: codeA }),
    });
    const ordC = await (await fetch(`${srv.baseUrl}/api/checkout/create`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${regC.idToken}`, 'X-Forwarded-For': '203.0.113.30' },
      body: JSON.stringify({ planId: 'personal', provider: 'sandbox' }),
    })).json();
    await fetch(`${srv.baseUrl}/api/checkout/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${regC.idToken}`, 'X-Forwarded-For': '203.0.113.30' },
      body: JSON.stringify({ provider: 'sandbox', orderToken: ordC.orderToken }),
    });
    const dashACap = await (await fetch(`${srv.baseUrl}/api/dashboard`, {
      headers: { Authorization: `Bearer ${regA.idToken}`, 'X-Forwarded-For': '203.0.113.10' },
    })).json();
    assert.equal(dashACap.referrals.count, 1);
  } finally {
    srv.close();
  }
});

test('upgraded admin console APIs manage users, live offer config, license extend/revoke, referral block, and audit trail safely', async () => {
  const sentEmails = [];
  const curNow = Date.parse('2026-12-04T10:00:00+05:30');
  const srv = await startTestServer({
    now: () => curNow,
    ADMIN_PASS_SECRET: 'owner-secret-upgrade-123',
    ADMIN_APPROVER_EMAIL: 'mohanrajauria@gmail.com',
    sendAdminEmail: async (p) => sentEmails.push(p),
  });
  const ua = { 'User-Agent': 'OwnerAdminBrowser/2.0', 'Content-Type': 'application/json' };

  try {
    // Seed a user who claimed the 15-day launch pass
    const userReg = await (await fetch(`${srv.baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'member@example.com', password: 'password123' }),
    })).json();
    await fetch(`${srv.baseUrl}/api/offer/claim`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${userReg.idToken}` },
      body: JSON.stringify({}),
    });

    // Cross-origin CSRF attack rejected on admin POST
    const csrfPost = await fetch(`${srv.baseUrl}/api/admin/config`, {
      method: 'POST',
      headers: { ...ua, Origin: 'https://evil.example' },
      body: JSON.stringify({ promoDays: 99 }),
    });
    assert.equal(csrfPost.status, 403);

    // Complete 2FA flow to obtain HttpOnly admin cookie
    const startJson = await (await fetch(`${srv.baseUrl}/api/admin/challenge/start`, {
      method: 'POST',
      headers: ua,
      body: JSON.stringify({ secret: 'owner-secret-upgrade-123' }),
    })).json();
    const nonce = new URL(sentEmails[0].continueUrl).searchParams.get('nonce');
    const ownerReg = await (await fetch(`${srv.baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'mohanrajauria@gmail.com', password: 'password123' }),
    })).json();
    await fetch(`${srv.baseUrl}/api/admin/challenge/approve`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ownerReg.idToken}` },
      body: JSON.stringify({ challengeId: startJson.challengeId, approvalNonce: nonce }),
    });
    const claimRes = await fetch(`${srv.baseUrl}/api/admin/challenge/claim`, {
      method: 'POST',
      headers: ua,
      body: JSON.stringify({ challengeId: startJson.challengeId, pollToken: startJson.pollToken }),
    });
    const adminCookie = (claimRes.headers.get('set-cookie') || '').split(';')[0];

    // Overview metrics reflect 1 promo claim & active license
    const ov = await (await fetch(`${srv.baseUrl}/api/admin/overview`, {
      headers: { ...ua, Cookie: adminCookie },
    })).json();
    assert.ok(ov.metrics.activeLicenses >= 1);
    assert.equal(ov.metrics.promoClaims, 1);

    // Update live config via /api/admin/config
    const cfgSave = await (await fetch(`${srv.baseUrl}/api/admin/config`, {
      method: 'POST',
      headers: { ...ua, Cookie: adminCookie },
      body: JSON.stringify({ referrerBonusDays: 10, refereeBonusDays: 5 }),
    })).json();
    assert.equal(cfgSave.saved, true);
    assert.equal((await (await fetch(`${srv.baseUrl}/api/health`)).json()).referrals.referrerBonusDays, 10);

    // Search users directory
    const dir = await (await fetch(`${srv.baseUrl}/api/admin/users?q=member@example.com`, {
      headers: { ...ua, Cookie: adminCookie },
    })).json();
    assert.equal(dir.users.length, 1);
    assert.equal(dir.users[0].uid, userReg.uid);

    // Extend user license (+15 days -> 30 total)
    const ext = await (await fetch(`${srv.baseUrl}/api/admin/license/extend`, {
      method: 'POST',
      headers: { ...ua, Cookie: adminCookie },
      body: JSON.stringify({ uid: userReg.uid, days: 15 }),
    })).json();
    assert.equal(ext.extended, true);
    assert.ok((Date.parse(ext.license.expiresAt) - curNow) / (86400 * 1000) > 29.9);

    // Revoke user license -> fails closed immediately on /api/license & /api/downloads
    const rev = await (await fetch(`${srv.baseUrl}/api/admin/license/revoke`, {
      method: 'POST',
      headers: { ...ua, Cookie: adminCookie },
      body: JSON.stringify({ uid: userReg.uid, reason: 'Chargeback test' }),
    })).json();
    assert.equal(rev.revoked, true);
    const licAfterRevoke = await (await fetch(`${srv.baseUrl}/api/license`, {
      headers: { Authorization: `Bearer ${userReg.idToken}` },
    })).json();
    assert.equal(licAfterRevoke.licensed, false);
    assert.equal(licAfterRevoke.summary.revoked, true);
    assert.equal((await fetch(`${srv.baseUrl}/api/downloads`, { headers: { Authorization: `Bearer ${userReg.idToken}` } })).status, 403);

    // Referral block flag & Audit logs recorded cleanly
    const refBlk = await (await fetch(`${srv.baseUrl}/api/admin/user/referral-block`, {
      method: 'POST',
      headers: { ...ua, Cookie: adminCookie },
      body: JSON.stringify({ uid: userReg.uid, blocked: true }),
    })).json();
    assert.equal(refBlk.referralBlocked, true);

    const aud = await (await fetch(`${srv.baseUrl}/api/admin/audit`, {
      headers: { ...ua, Cookie: adminCookie },
    })).json();
    assert.ok(aud.logs.some((l) => l.event === 'license_revoked'));
    assert.ok(aud.logs.some((l) => l.event === 'offer_config_updated'));
    assert.ok(aud.logs.some((l) => l.event === 'referral_blocked'));
  } finally {
    srv.close();
  }
});

test('multi-approver admin 2FA supports both mohanrajauria and shubham007ff with 7-day default session limit', async () => {
  const sentEmails = [];
  let curNow = Date.parse('2026-12-05T10:00:00+05:30');
  const srv = await startTestServer({
    now: () => curNow,
    ADMIN_PASS_SECRET: 'dual-owner-secret-77',
    ADMIN_APPROVER_EMAIL: 'mohanrajauria@gmail.com,shubham007ff@gmail.com',
    sendAdminEmail: async (p) => sentEmails.push(p),
  });
  const ua = { 'User-Agent': 'DualAdminBrowser/1.0', 'Content-Type': 'application/json' };

  try {
    // Pre-auth /api/admin/session must NOT disclose approver masks, options, or projectId
    const sess0 = await (await fetch(`${srv.baseUrl}/api/admin/session`)).json();
    assert.equal(sess0.authorized, false);
    assert.equal(sess0.adminConfigured, true);
    assert.equal('approverMasked' in sess0, false);
    assert.equal('approverOptions' in sess0, false);
    assert.equal('projectId' in sess0, false);
    assert.equal('sessionTtlSec' in sess0, false);

    // 1. Default ('all') sends verification links to BOTH admin emails
    const startAll = await (await fetch(`${srv.baseUrl}/api/admin/challenge/start`, {
      method: 'POST',
      headers: ua,
      body: JSON.stringify({ secret: 'dual-owner-secret-77', approver: 'all' }),
    })).json();
    assert.equal(startAll.sessionTtlSec, 604800);
    assert.equal(sentEmails.length, 2);
    assert.deepEqual(
      sentEmails.map((m) => m.email),
      ['mohanrajauria@gmail.com', 'shubham007ff@gmail.com']
    );

    // Inspecting the link generated for shubham007ff resolves exact email
    const shubhamUrl = new URL(sentEmails[1].continueUrl);
    const inspSh = await (await fetch(
      `${srv.baseUrl}/api/admin/challenge/inspect?id=${encodeURIComponent(startAll.challengeId)}&nonce=${encodeURIComponent(shubhamUrl.searchParams.get('nonce') || '')}&approver=${encodeURIComponent(shubhamUrl.searchParams.get('approver') || '')}`
    )).json();
    assert.equal(inspSh.approverEmail, 'shubham007ff@gmail.com');

    // Outsider still rejected 403
    const outsider = await (await fetch(`${srv.baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'randomuser@gmail.com', password: 'password123' }),
    })).json();
    const rejRes = await fetch(`${srv.baseUrl}/api/admin/challenge/approve`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${outsider.idToken}` },
      body: JSON.stringify({ challengeId: startAll.challengeId, approvalNonce: shubhamUrl.searchParams.get('nonce') }),
    });
    assert.equal(rejRes.status, 403);

    // shubham007ff@gmail.com approves cleanly -> claims 7-day admin session
    const shubhamReg = await (await fetch(`${srv.baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'shubham007ff@gmail.com', password: 'password123' }),
    })).json();
    const okApprove = await fetch(`${srv.baseUrl}/api/admin/challenge/approve`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${shubhamReg.idToken}` },
      body: JSON.stringify({ challengeId: startAll.challengeId, approvalNonce: shubhamUrl.searchParams.get('nonce') }),
    });
    assert.equal(okApprove.status, 200);

    const claimRes = await fetch(`${srv.baseUrl}/api/admin/challenge/claim`, {
      method: 'POST',
      headers: ua,
      body: JSON.stringify({ challengeId: startAll.challengeId, pollToken: startAll.pollToken }),
    });
    const setCookie = claimRes.headers.get('set-cookie') || '';
    assert.ok(setCookie.includes('Max-Age=604800'));
    const claimJson = await claimRes.json();
    assert.equal(claimJson.email, 'shubham007ff@gmail.com');
    assert.equal(claimJson.sessionTtlSec, 604800);
    const adminCookie = setCookie.split(';')[0];

    // Admin session remains valid 6 days later and exposes approver details only when authorized
    curNow += 6 * 86400 * 1000;
    const sess6d = await (await fetch(`${srv.baseUrl}/api/admin/session`, {
      headers: { ...ua, Cookie: adminCookie },
    })).json();
    assert.equal(sess6d.authorized, true);
    assert.equal(sess6d.email, 'shubham007ff@gmail.com');
    assert.equal(sess6d.approverOptions.length, 2);

    // Cross-site Sec-Fetch-Site rejected 403 on admin POST
    const csrfFetchSite = await fetch(`${srv.baseUrl}/api/admin/challenge/start`, {
      method: 'POST',
      headers: { ...ua, 'Sec-Fetch-Site': 'cross-site' },
      body: JSON.stringify({ secret: 'dual-owner-secret-77' }),
    });
    assert.equal(csrfFetchSite.status, 403);

    // Revoke all sessions immediately invalidates active admin session
    const revAll = await fetch(`${srv.baseUrl}/api/admin/sessions/revoke-all`, {
      method: 'POST',
      headers: { ...ua, Cookie: adminCookie },
    });
    assert.equal(revAll.status, 200);
    const afterRev = await (await fetch(`${srv.baseUrl}/api/admin/session`, {
      headers: { ...ua, Cookie: adminCookie },
    })).json();
    assert.equal(afterRev.authorized, false);

    // Targeted challenge to only sh***@gmail.com sends strictly 1 email
    sentEmails.length = 0;
    await fetch(`${srv.baseUrl}/api/admin/challenge/start`, {
      method: 'POST',
      headers: ua,
      body: JSON.stringify({ secret: 'dual-owner-secret-77', approver: 'shubham007ff@gmail.com' }),
    });
    assert.equal(sentEmails.length, 1);
    assert.equal(sentEmails[0].email, 'shubham007ff@gmail.com');
  } finally {
    srv.close();
  }
});

test('security hardening: fails closed without ADMIN_APPROVER_EMAIL, blocks X-Forwarded-For spoofing, & throttles inspect brute-force', async () => {
  const unconf = await startTestServer({
    ADMIN_PASS_SECRET: 'strong-secret-999',
    ADMIN_APPROVER_EMAIL: '',
    ADMIN_APPROVER_EMAILS: '',
    ADMIN_EMAILS: '',
  });
  try {
    const sess = await (await fetch(`${unconf.baseUrl}/api/admin/session`)).json();
    assert.equal(sess.adminConfigured, false);
    const startRes = await fetch(`${unconf.baseUrl}/api/admin/challenge/start`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ secret: 'strong-secret-999' }),
    });
    assert.equal(startRes.status, 503);
  } finally {
    unconf.close();
  }

  const srv = await startTestServer({
    ADMIN_PASS_SECRET: 'edge-lockout-secret-88',
    ADMIN_APPROVER_EMAIL: 'owner@example.com',
    sendAdminEmail: async () => {},
  });
  try {
    // Spoofing leftmost X-Forwarded-For IP cannot bypass lockout when rightmost edge hop stays same
    for (let i = 0; i < 5; i++) {
      const bad = await fetch(`${srv.baseUrl}/api/admin/challenge/start`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Forwarded-For': `198.51.100.${i + 10}, 203.0.113.55`,
        },
        body: JSON.stringify({ secret: `wrong-${i}` }),
      });
      assert.equal(bad.status, 403);
    }
    const lockedEvenWithSpoof = await fetch(`${srv.baseUrl}/api/admin/challenge/start`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Forwarded-For': '192.0.2.99, 203.0.113.55',
      },
      body: JSON.stringify({ secret: 'edge-lockout-secret-88' }),
    });
    assert.equal(lockedEvenWithSpoof.status, 429);

    // 5 failed nonce inspect checks lock out attacker IP (429)
    for (let j = 0; j < 5; j++) {
      const badInsp = await fetch(`${srv.baseUrl}/api/admin/challenge/inspect?id=chg_0123456789abcdef012345&nonce=wrong${j}`, {
        headers: { 'X-Real-Ip': '203.0.113.77' },
      });
      assert.equal(badInsp.status, 403);
    }
    const inspLocked = await fetch(`${srv.baseUrl}/api/admin/challenge/inspect?id=chg_0123456789abcdef012345&nonce=another`, {
      headers: { 'X-Real-Ip': '203.0.113.77' },
    });
    assert.equal(inspLocked.status, 429);
  } finally {
    srv.close();
  }
});
