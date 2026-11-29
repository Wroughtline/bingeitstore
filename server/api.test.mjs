import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createStoreHandler } from './api.mjs';

function startTestServer(overrides = {}) {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nm-store-test-'));
  const storeFile = path.join(tmpDir, 'store.json');
  const handler = createStoreHandler({
    STORE_FILE: storeFile,
    ALLOW_SANDBOX_MODE: 'true',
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
        baseUrl: `http://127.0.0.1:${addr.port}`,
        close: () => {
          server.close();
          fs.rmSync(tmpDir, { recursive: true, force: true });
        },
      });
    });
  });
}

test('unpaid user cannot download, sandbox checkout unlocks license & downloads', async () => {
  const srv = await startTestServer();
  try {
    // 1. Register user
    const reg = await fetch(`${srv.baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'buyer@example.com', password: 'password123' }),
    });
    assert.equal(reg.status, 201);
    const { idToken } = await reg.json();
    assert.ok(idToken);

    // 2. Downloads must reject before purchase
    const dlBefore = await fetch(`${srv.baseUrl}/api/downloads`, {
      headers: { Authorization: `Bearer ${idToken}` },
    });
    assert.equal(dlBefore.status, 403);

    // 3. Create checkout order
    const ord = await fetch(`${srv.baseUrl}/api/checkout/create`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${idToken}` },
      body: JSON.stringify({ planId: 'personal', provider: 'sandbox' }),
    });
    assert.equal(ord.status, 200);
    const ordJson = await ord.json();
    assert.ok(ordJson.orderToken);

    // 4. Verify checkout activates license
    const ver = await fetch(`${srv.baseUrl}/api/checkout/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${idToken}` },
      body: JSON.stringify({ provider: 'sandbox', orderToken: ordJson.orderToken }),
    });
    assert.equal(ver.status, 200);
    const verJson = await ver.json();
    assert.equal(verJson.licensed, true);
    assert.match(verJson.license.licenseKey, /^NM-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}$/);

    // 5. Downloads unlock and return platform installers
    const dlAfter = await fetch(`${srv.baseUrl}/api/downloads`, {
      headers: { Authorization: `Bearer ${idToken}` },
    });
    assert.equal(dlAfter.status, 200);
    const dlJson = await dlAfter.json();
    assert.equal(dlJson.artifacts.length, 5);
  } finally {
    srv.close();
  }
});

test('razorpay HMAC signature verification rejects tampering and accepts valid payment', async () => {
  const secret = 'rzp_test_secret_123';
  const srv = await startTestServer({
    RAZORPAY_KEY_ID: 'rzp_test_1',
    RAZORPAY_KEY_SECRET: secret,
  });
  try {
    const reg = await fetch(`${srv.baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'rzp@example.com', password: 'password123' }),
    });
    const { idToken } = await reg.json();

    // Tampered signature -> 400
    const bad = await fetch(`${srv.baseUrl}/api/checkout/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${idToken}` },
      body: JSON.stringify({
        provider: 'razorpay',
        planId: 'pro',
        razorpay_order_id: 'order_123',
        razorpay_payment_id: 'pay_456',
        razorpay_signature: 'deadbeef'.repeat(8),
      }),
    });
    assert.equal(bad.status, 400);

    // Valid HMAC signature -> 200 & Pro plan unlocked
    const sig = crypto.createHmac('sha256', secret).update('order_123|pay_456').digest('hex');
    const good = await fetch(`${srv.baseUrl}/api/checkout/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${idToken}` },
      body: JSON.stringify({
        provider: 'razorpay',
        planId: 'pro',
        razorpay_order_id: 'order_123',
        razorpay_payment_id: 'pay_456',
        razorpay_signature: sig,
      }),
    });
    assert.equal(good.status, 200);
    const goodJson = await good.json();
    assert.equal(goodJson.licensed, true);
    assert.equal(goodJson.license.planId, 'pro');
    assert.equal(goodJson.license.maxDevices, 5);
  } finally {
    srv.close();
  }
});

test('private GitHub release proxy issues signed download URLs and streams APK without exposing PAT', async () => {
  const fakePat = 'github_pat_test_secret_token_value';
  const apkBytes = Buffer.from('PK\x03\x04FAKE_APK_PAYLOAD_BINARY');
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
        assets: [{
          name: 'NetMirror-android.apk',
          url: `http://127.0.0.1:${addr.port}/repos/Wroughtline/netmirror/releases/assets/99`,
        }],
      }));
      return;
    }
    if (req.url === '/repos/Wroughtline/netmirror/releases/assets/99') {
      if (req.headers.authorization !== `Bearer ${fakePat}`) {
        res.writeHead(404);
        res.end();
        return;
      }
      res.writeHead(302, { Location: `http://127.0.0.1:${addr.port}/cdn/NetMirror-android.apk` });
      res.end();
      return;
    }
    if (req.url === '/cdn/NetMirror-android.apk') {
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
    assert.equal(binRes.headers.get('content-disposition'), 'attachment; filename="NetMirror-android.apk"');
    const downloaded = Buffer.from(await binRes.arrayBuffer());
    assert.deepEqual(downloaded, apkBytes);
    assert.equal(sawPatOnRelease, true);
    assert.equal(sawAssetRedirectTarget, true);
    assert.equal(leakedPatOnRedirect, false);
  } finally {
    srv.close();
    mockGithub.close();
  }
});
