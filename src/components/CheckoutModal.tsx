import React, { useEffect, useState } from 'react';
import type { AuthSession } from '../lib/firebase';
import {
  createCheckoutOrder,
  loadRazorpayScript,
  verifyCheckoutPayment,
  type HealthStatus,
  type LicenseRecord,
  type Plan,
} from '../lib/storeApi';
import { CloseIcon } from './Icons';

interface CheckoutModalProps {
  plan: Plan | null;
  session: AuthSession | null;
  health: HealthStatus | null;
  onClose: () => void;
  onActivated: (license: LicenseRecord) => void;
}

type ProviderOption = 'razorpay' | 'stripe' | 'sandbox';

export const CheckoutModal: React.FC<CheckoutModalProps> = ({
  plan,
  session,
  health,
  onClose,
  onActivated,
}) => {
  const defaultProvider: ProviderOption = health?.razorpayConfigured
    ? 'razorpay'
    : health?.stripeConfigured
      ? 'stripe'
      : health?.sandboxMode
        ? 'sandbox'
        : 'razorpay';

  const [provider, setProvider] = useState<ProviderOption>(defaultProvider);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    setProvider(defaultProvider);
    setError('');
  }, [defaultProvider, plan]);

  useEffect(() => {
    if (!plan) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [plan, busy, onClose]);

  if (!plan || !session) return null;

  async function startPayment() {
    if (!plan || !session) return;
    setError('');
    setBusy(true);
    try {
      const order = await createCheckoutOrder(session, plan.id, provider);

      if (order.provider === 'stripe' && order.checkoutUrl) {
        window.location.assign(order.checkoutUrl);
        return;
      }

      if (order.provider === 'razorpay' && order.orderId && order.keyId) {
        await loadRazorpayScript();
        type RzpInstance = {
          open: () => void;
          on: (event: string, cb: (resp: { error?: { description?: string } }) => void) => void;
        };
        const RazorpayCtor = (
          window as unknown as { Razorpay: new (opts: Record<string, unknown>) => RzpInstance }
        ).Razorpay;
        const rzp = new RazorpayCtor({
          key: order.keyId,
          amount: order.amount,
          currency: order.currency,
          name: 'NetMirror',
          description: `${plan.name} (1 Year · ₹${plan.priceInr})`,
          order_id: order.orderId,
          prefill: { email: session.email },
          notes: { planId: plan.id },
          retry: { enabled: true, max_count: 2 },
          theme: { color: '#E50914' },
          handler: async (resp: Record<string, string>) => {
            try {
              const verified = await verifyCheckoutPayment(session, {
                provider: 'razorpay',
                planId: plan.id,
                razorpay_order_id: resp.razorpay_order_id,
                razorpay_payment_id: resp.razorpay_payment_id,
                razorpay_signature: resp.razorpay_signature,
              });
              onActivated(verified.license);
              onClose();
            } catch (err) {
              setError(err instanceof Error ? err.message : 'Payment verification failed.');
            } finally {
              setBusy(false);
            }
          },
          modal: {
            ondismiss: () => setBusy(false),
          },
        });
        rzp.on('payment.failed', (resp) => {
          setError(resp?.error?.description || 'Razorpay payment failed. Try again.');
          setBusy(false);
        });
        rzp.open();
        return;
      }

      if (order.provider === 'sandbox' && order.orderToken) {
        const verified = await verifyCheckoutPayment(session, {
          provider: 'sandbox',
          planId: plan.id,
          orderToken: order.orderToken,
        });
        onActivated(verified.license);
        onClose();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not initiate checkout.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="checkout-title"
      onClick={(e) => {
        if (e.target === e.currentTarget && !busy) onClose();
      }}
    >
      <div className="modal-panel">
        <div className="modal-head">
          <h2 id="checkout-title" className="modal-title">
            Complete purchase
          </h2>
          <button
            type="button"
            className="icon-btn"
            aria-label="Close checkout dialog"
            onClick={() => !busy && onClose()}
          >
            <CloseIcon />
          </button>
        </div>

        <div className="release-row" style={{ marginBottom: 16 }}>
          <div>
            <div className="release-platform">{plan.name} · 1 Year</div>
            <div className="release-arch">
              Up to {plan.maxDevices} devices · {session.email}
            </div>
          </div>
          <div className="tabular-nums" style={{ fontWeight: 800, fontSize: 18 }}>
            ₹{plan.priceInr}/yr
          </div>
        </div>

        <div className="field">
          <label>Payment gateway</label>
          <div className="gateway-grid">
            <button
              type="button"
              className={`gateway-opt ${provider === 'razorpay' ? 'gateway-opt-active' : ''}`}
              onClick={() => setProvider('razorpay')}
              disabled={!health?.razorpayConfigured}
            >
              <div style={{ fontSize: 14, fontWeight: 700 }}>Razorpay (Recommended)</div>
              <div style={{ fontSize: 12, color: 'var(--muted)' }}>
                {health?.razorpayConfigured ? `UPI, Cards & NetBanking (₹${plan.priceInr}/yr)` : 'Add RAZORPAY_KEY_ID & SECRET'}
              </div>
            </button>
            <button
              type="button"
              className={`gateway-opt ${provider === 'stripe' ? 'gateway-opt-active' : ''}`}
              onClick={() => setProvider('stripe')}
              disabled={!health?.stripeConfigured}
            >
              <div style={{ fontSize: 14, fontWeight: 700 }}>Stripe</div>
              <div style={{ fontSize: 12, color: 'var(--muted)' }}>
                {health?.stripeConfigured ? `Global Cards ($${plan.priceUsd}/yr)` : 'Optional global fallback'}
              </div>
            </button>
          </div>
          {health?.sandboxMode && !health.razorpayConfigured && !health.stripeConfigured && (
            <button
              type="button"
              className={`gateway-opt ${provider === 'sandbox' ? 'gateway-opt-active' : ''}`}
              onClick={() => setProvider('sandbox')}
              style={{ width: '100%' }}
            >
              <div style={{ fontSize: 14, fontWeight: 700 }}>Local Dev Sandbox Checkout</div>
              <div style={{ fontSize: 12, color: 'var(--muted)' }}>
                Simulates ₹{plan.priceInr} / 1-year unlock in local development only
              </div>
            </button>
          )}
          {health && !health.razorpayConfigured && !health.stripeConfigured && !health.sandboxMode && (
            <div className="alert alert-error" style={{ marginTop: 10, marginBottom: 0 }}>
              Payment gateway not yet configured. Add <code>RAZORPAY_KEY_ID</code>, <code>RAZORPAY_KEY_SECRET</code>, and <code>FIREBASE_SERVICE_ACCOUNT_JSON</code> in Vercel Environment Variables.
            </div>
          )}
        </div>

        {error && (
          <div className="alert alert-error" role="alert">
            {error}
          </div>
        )}

        <button
          type="button"
          className="btn btn-primary btn-lg"
          style={{ width: '100%' }}
          onClick={startPayment}
          disabled={
            busy ||
            Boolean(health && !health.razorpayConfigured && !health.stripeConfigured && !health.sandboxMode)
          }
        >
          {busy
            ? 'Processing payment…'
            : provider === 'razorpay'
              ? `Pay ₹${plan.priceInr} for 1 Year (Razorpay)`
              : provider === 'stripe'
                ? `Continue to Stripe ($${plan.priceUsd})`
                : `Pay ₹${plan.priceInr} (Test Checkout)`}
        </button>
      </div>
    </div>
  );
};
