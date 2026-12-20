import crypto from 'node:crypto';
import { FETCH_TIMEOUT_MS, PLANS } from '../lib/config.mjs';
import {
  VALID_HEX64_RE,
  VALID_RZP_ORDER_RE,
  VALID_RZP_PAY_RE,
  clientIp,
  issueSandboxToken,
  parseJsonSafe,
  readRawBody,
  sendJson,
  signHmac,
  timingSafeHexEqual,
  verifySandboxToken,
} from '../lib/security.mjs';

export function handleBillingRoute(ctx) {
  const { cfg, repo, licensing, authenticateRequest } = ctx;

  async function razorpayRequest(method, apiPath, bodyObj = null) {
    const authHeader = Buffer.from(`${cfg.razorpayKeyId}:${cfg.razorpayKeySecret}`).toString('base64');
    const res = await fetch(`${cfg.razorpayApiBase}${apiPath}`, {
      method,
      headers: {
        Authorization: `Basic ${authHeader}`,
        ...(bodyObj ? { 'Content-Type': 'application/json' } : {}),
      },
      ...(bodyObj ? { body: JSON.stringify(bodyObj) } : {}),
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
    const data = await res.json().catch(() => ({}));
    return { ok: res.ok, status: res.status, data };
  }

  return async function routeBilling(req, res, pathname) {
    if (pathname === '/api/checkout/create' && req.method === 'POST') {
      const user = await authenticateRequest(req);
      if (!user) return sendJson(res, 401, { error: 'Sign in before purchasing.' });
      const body = parseJsonSafe(await readRawBody(req));
      const plan = PLANS[body?.planId] || PLANS.personal;
      const provider = String(body?.provider || (cfg.razorpayKeyId ? 'razorpay' : cfg.stripeSecretKey ? 'stripe' : 'sandbox'));

      if (!cfg.sandboxMode && !repo.useFirestore()) {
        return sendJson(res, 503, { error: 'FIREBASE_SERVICE_ACCOUNT_JSON must be configured before accepting live payments.' });
      }

      if (provider === 'razorpay' && cfg.razorpayKeyId && cfg.razorpayKeySecret) {
        const rzpOrder = await razorpayRequest('POST', '/v1/orders', {
          amount: plan.priceInr * 100,
          currency: 'INR',
          receipt: `bi_${user.uid.slice(0, 12)}_${Date.now()}`,
          notes: { uid: user.uid, planId: plan.id },
        });
        if (!rzpOrder.ok) {
          return sendJson(res, 502, { error: rzpOrder.data?.error?.description || 'Razorpay order error' });
        }
        return sendJson(res, 200, {
          provider: 'razorpay',
          orderId: rzpOrder.data.id,
          amount: rzpOrder.data.amount,
          currency: rzpOrder.data.currency,
          keyId: cfg.razorpayKeyId,
          plan,
        });
      }

      if (provider === 'stripe' && cfg.stripeSecretKey) {
        const origin = cfg.appOrigin;
        const params = new URLSearchParams({
          mode: 'payment',
          success_url: `${origin}/?checkout=success&provider=stripe&session_id={CHECKOUT_SESSION_ID}&plan=${plan.id}`,
          cancel_url: `${origin}/?checkout=cancelled`,
          'line_items[0][price_data][currency]': 'usd',
          'line_items[0][price_data][product_data][name]': `BingeIt — ${plan.name}`,
          'line_items[0][price_data][unit_amount]': String(plan.priceUsd * 100),
          'line_items[0][quantity]': '1',
          customer_email: user.email || '',
          'metadata[uid]': user.uid,
          'metadata[planId]': plan.id,
        });
        const stripeRes = await fetch('https://api.stripe.com/v1/checkout/sessions', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${cfg.stripeSecretKey}`,
            'Content-Type': 'application/x-www-form-urlencoded',
          },
          body: params,
          signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
        });
        const session = await stripeRes.json();
        if (!stripeRes.ok) return sendJson(res, 502, { error: session?.error?.message || 'Stripe session error' });
        return sendJson(res, 200, {
          provider: 'stripe',
          sessionId: session.id,
          checkoutUrl: session.url,
          plan,
        });
      }

      if (!cfg.sandboxMode) {
        return sendJson(res, 503, { error: 'Payment gateway keys are not configured on server.' });
      }

      const orderId = `ord_sbx_${crypto.randomBytes(6).toString('hex')}`;
      const orderToken = issueSandboxToken(cfg.tokenSecret, {
        kind: 'sandbox_order',
        uid: user.uid,
        email: user.email,
        planId: plan.id,
        orderId,
        exp: cfg.nowFn() + 15 * 60 * 1000,
      });
      return sendJson(res, 200, {
        provider: 'sandbox',
        orderId,
        orderToken,
        amount: plan.priceInr,
        currency: 'INR',
        plan,
      });
    }

    if (pathname === '/api/checkout/verify' && req.method === 'POST') {
      const user = await authenticateRequest(req);
      if (!user) return sendJson(res, 401, { error: 'Sign in required.' });
      const body = parseJsonSafe(await readRawBody(req));
      if (!body) return sendJson(res, 400, { error: 'Invalid JSON request body.' });
      const provider = String(body.provider || '');

      if (provider === 'razorpay') {
        if (!cfg.razorpayKeyId || !cfg.razorpayKeySecret) {
          return sendJson(res, 503, { error: 'Razorpay credentials missing.' });
        }
        const orderId = String(body.razorpay_order_id || '').trim();
        const paymentId = String(body.razorpay_payment_id || '').trim();
        const sig = String(body.razorpay_signature || '').trim().toLowerCase();
        if (!VALID_RZP_ORDER_RE.test(orderId) || !VALID_RZP_PAY_RE.test(paymentId) || !VALID_HEX64_RE.test(sig)) {
          return sendJson(res, 400, { error: 'Malformed Razorpay verification parameters.' });
        }
        const expected = signHmac(cfg.razorpayKeySecret, `${orderId}|${paymentId}`);
        if (!timingSafeHexEqual(sig, expected)) {
          return sendJson(res, 400, { error: 'Invalid Razorpay payment signature.' });
        }

        const orderRes = await razorpayRequest('GET', `/v1/orders/${encodeURIComponent(orderId)}`);
        if (!orderRes.ok || !orderRes.data?.id) {
          return sendJson(res, 502, { error: 'Could not verify Razorpay order with gateway.' });
        }
        if (orderRes.data.notes?.uid !== user.uid) {
          return sendJson(res, 403, { error: 'Razorpay order belongs to a different account.' });
        }

        const plan = PLANS[orderRes.data.notes?.planId] || PLANS.personal;
        const minPaise = plan.priceInr * 100;
        const payRes = await razorpayRequest('GET', `/v1/payments/${encodeURIComponent(paymentId)}`);
        if (!payRes.ok || !payRes.data?.id) {
          return sendJson(res, 502, { error: 'Could not retrieve Razorpay payment status.' });
        }
        const payment = payRes.data;
        if (payment.order_id !== orderId) {
          return sendJson(res, 400, { error: 'Razorpay payment does not match order.' });
        }
        if (String(payment.currency || '').toUpperCase() !== 'INR' || Number(payment.amount) < minPaise) {
          return sendJson(res, 400, { error: 'Razorpay payment currency or amount mismatch.' });
        }
        if (payment.status === 'authorized') {
          const capRes = await razorpayRequest('POST', `/v1/payments/${encodeURIComponent(paymentId)}/capture`, {
            amount: Number(payment.amount),
            currency: 'INR',
          });
          if (!capRes.ok || capRes.data?.status !== 'captured') {
            return sendJson(res, 402, { error: 'Authorized Razorpay payment could not be captured.' });
          }
        } else if (payment.status !== 'captured') {
          return sendJson(res, 402, { error: `Razorpay payment is ${payment.status || 'incomplete'}.` });
        }

        const rec = await licensing.activateLicense({
          uid: user.uid,
          email: user.email,
          planId: plan.id,
          provider: 'razorpay',
          orderId,
          paymentId,
          eventKind: 'payment',
          eventLabel: `${plan.name} purchased`,
        });
        await licensing.settleReferralRewardIfEligible(user.uid, clientIp(req)).catch(() => null);
        return sendJson(res, 200, { licensed: true, license: rec });
      }

      if (provider === 'stripe') {
        if (!cfg.stripeSecretKey) return sendJson(res, 503, { error: 'Stripe secret missing.' });
        const sessionId = String(body?.sessionId || '');
        const sRes = await fetch(`https://api.stripe.com/v1/checkout/sessions/${encodeURIComponent(sessionId)}`, {
          headers: { Authorization: `Bearer ${cfg.stripeSecretKey}` },
          signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
        });
        const session = await sRes.json();
        if (!sRes.ok || session?.payment_status !== 'paid') {
          return sendJson(res, 402, { error: 'Stripe payment has not settled yet.' });
        }
        if (session?.metadata?.uid && session.metadata.uid !== user.uid) {
          return sendJson(res, 403, { error: 'Stripe session does not match signed-in account.' });
        }
        const rec = await licensing.activateLicense({
          uid: user.uid,
          email: user.email,
          planId: session?.metadata?.planId || body?.planId || 'personal',
          provider: 'stripe',
          orderId: session.id,
          paymentId: session.payment_intent || session.id,
          eventKind: 'payment',
          eventLabel: 'Stripe license purchased',
        });
        await licensing.settleReferralRewardIfEligible(user.uid, clientIp(req)).catch(() => null);
        return sendJson(res, 200, { licensed: true, license: rec });
      }

      if (provider === 'sandbox' && cfg.sandboxMode) {
        const decoded = verifySandboxToken(cfg.tokenSecret, String(body?.orderToken || ''), cfg.nowFn());
        if (!decoded || decoded.kind !== 'sandbox_order' || decoded.uid !== user.uid) {
          return sendJson(res, 400, { error: 'Invalid or expired sandbox checkout token.' });
        }
        const rec = await licensing.activateLicense({
          uid: user.uid,
          email: user.email,
          planId: decoded.planId,
          provider: 'sandbox',
          orderId: decoded.orderId,
          paymentId: `pay_sbx_${crypto.randomBytes(5).toString('hex')}`,
          eventKind: 'payment',
          eventLabel: 'Sandbox license activated',
        });
        await licensing.settleReferralRewardIfEligible(user.uid, clientIp(req)).catch(() => null);
        return sendJson(res, 200, { licensed: true, license: rec });
      }

      return sendJson(res, 400, { error: 'Unsupported payment provider.' });
    }

    if (pathname === '/api/webhooks/razorpay' && req.method === 'POST') {
      const raw = await readRawBody(req);
      const sig = String(req.headers['x-razorpay-signature'] || '').trim().toLowerCase();
      if (!cfg.razorpayWebhookSecret) return sendJson(res, 503, { error: 'Webhook secret not configured.' });
      const expected = crypto.createHmac('sha256', cfg.razorpayWebhookSecret).update(raw).digest('hex');
      if (!timingSafeHexEqual(sig, expected)) return sendJson(res, 400, { error: 'Invalid webhook signature.' });
      const event = parseJsonSafe(raw);
      if (event?.event === 'payment.captured' || event?.event === 'order.paid') {
        const payment = event.payload?.payment?.entity;
        const order = event.payload?.order?.entity;
        const uid = payment?.notes?.uid || order?.notes?.uid;
        const plan = PLANS[payment?.notes?.planId || order?.notes?.planId] || PLANS.personal;
        const minPaise = plan.priceInr * 100;
        const paidCurrency = String(payment?.currency || order?.currency || 'INR').toUpperCase();
        const paidAmount = Number(
          payment?.amount ?? order?.amount_paid ?? (order?.status === 'paid' ? order?.amount : 0) ?? 0
        );
        const resolvedOrderId = payment?.order_id || order?.id || '';
        const resolvedPaymentId = payment?.id || '';
        const isPaidState = payment
          ? (!payment.status || payment.status === 'captured')
          : order?.status === 'paid';
        if (uid && isPaidState && paidCurrency === 'INR' && paidAmount >= minPaise && resolvedOrderId) {
          await licensing.activateLicense({
            uid,
            email: payment?.notes?.email || order?.notes?.email || '',
            planId: plan.id,
            provider: 'razorpay',
            orderId: resolvedOrderId,
            paymentId: resolvedPaymentId,
            eventKind: 'payment',
            eventLabel: `${plan.name} webhook settled`,
          });
          await licensing.settleReferralRewardIfEligible(uid, clientIp(req)).catch(() => null);
        }
      }
      return sendJson(res, 200, { received: true });
    }

    if (pathname === '/api/webhooks/stripe' && req.method === 'POST') {
      const raw = await readRawBody(req);
      if (!cfg.stripeWebhookSecret) return sendJson(res, 503, { error: 'Stripe webhook secret not configured.' });
      const header = String(req.headers['stripe-signature'] || '');
      const parts = Object.fromEntries(header.split(',').map((s) => s.split('=')));
      if (!parts.t || !parts.v1) return sendJson(res, 400, { error: 'Malformed stripe-signature header.' });
      const expected = crypto.createHmac('sha256', cfg.stripeWebhookSecret).update(`${parts.t}.${raw.toString('utf8')}`).digest('hex');
      if (!timingSafeHexEqual(parts.v1, expected)) return sendJson(res, 400, { error: 'Invalid Stripe webhook signature.' });
      const event = parseJsonSafe(raw);
      if (event?.type === 'checkout.session.completed') {
        const s = event.data?.object;
        if (s?.payment_status === 'paid' && s?.metadata?.uid) {
          await licensing.activateLicense({
            uid: s.metadata.uid,
            email: s.customer_details?.email || s.customer_email || '',
            planId: s.metadata?.planId || 'personal',
            provider: 'stripe',
            orderId: s.id,
            paymentId: s.payment_intent || s.id,
            eventKind: 'payment',
            eventLabel: 'Stripe webhook settled',
          });
          await licensing.settleReferralRewardIfEligible(s.metadata.uid, clientIp(req)).catch(() => null);
        }
      }
      return sendJson(res, 200, { received: true });
    }

    return false;
  };
}
