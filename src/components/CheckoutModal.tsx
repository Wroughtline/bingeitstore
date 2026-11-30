import React, { useEffect, useRef, useState } from 'react';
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
  onNavigatePolicy?: (path: string) => void;
}

type ProviderOption = 'razorpay' | 'stripe' | 'sandbox';

export const CheckoutModal: React.FC<CheckoutModalProps> = ({
  plan,
  session,
  health,
  onClose,
  onActivated,
  onNavigatePolicy,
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
  const closeBtnRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    setProvider(defaultProvider);
    setError('');
  }, [defaultProvider, plan]);

  useEffect(() => {
    if (!plan) return;
    closeBtnRef.current?.focus();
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
          name: 'BingeIt',
          description: `${plan.name} (1 Year · ₹${plan.priceInr})`,
          order_id: order.orderId,
          prefill: { email: session.email },
          notes: { planId: plan.id },
          retry: { enabled: true, max_count: 2 },
          theme: { color: '#18181B' },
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
            COMPLETE PURCHASE
          </h2>
          <button
            ref={closeBtnRef}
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
          <div className="tabular-nums" style={{ fontWeight: 900, fontSize: 20 }}>
            ₹{plan.priceInr}/yr
          </div>
        </div>

        <div className="field">
          <label>Payment gateway</label>
          <div
            className={`gateway-grid ${
              !health?.stripeConfigured && (!health || health.razorpayConfigured) ? 'gateway-grid--single' : ''
            }`}
          >
            {(!health || health.razorpayConfigured) && (
              <button
                type="button"
                className={`gateway-opt ${provider === 'razorpay' ? 'gateway-opt-active' : ''}`}
                onClick={() => setProvider('razorpay')}
                disabled={busy || Boolean(health && !health.razorpayConfigured)}
              >
                <div style={{ fontSize: 13, fontWeight: 700, letterSpacing: '0.08em' }}>RAZORPAY CHECKOUT</div>
                <div style={{ fontSize: 12, color: 'var(--muted)' }}>
                  UPI, RuPay / Visa / Mastercard &amp; NetBanking (₹{plan.priceInr}/yr)
                </div>
              </button>
            )}
            {health?.stripeConfigured && (
              <button
                type="button"
                className={`gateway-opt ${provider === 'stripe' ? 'gateway-opt-active' : ''}`}
                onClick={() => setProvider('stripe')}
                disabled={busy}
              >
                <div style={{ fontSize: 13, fontWeight: 700, letterSpacing: '0.08em' }}>STRIPE</div>
                <div style={{ fontSize: 12, color: 'var(--muted)' }}>
                  Global Cards (${plan.priceUsd}/yr)
                </div>
              </button>
            )}
          </div>
          {health?.sandboxMode && !health.razorpayConfigured && !health.stripeConfigured && (
            <button
              type="button"
              className={`gateway-opt ${provider === 'sandbox' ? 'gateway-opt-active' : ''}`}
              onClick={() => setProvider('sandbox')}
              disabled={busy}
              style={{ width: '100%' }}
            >
              <div style={{ fontSize: 13, fontWeight: 700, letterSpacing: '0.08em' }}>LOCAL DEV SANDBOX</div>
              <div style={{ fontSize: 12, color: 'var(--muted)' }}>
                Simulates ₹{plan.priceInr} / 1-year unlock in local development only
              </div>
            </button>
          )}
          {health && !health.razorpayConfigured && !health.stripeConfigured && !health.sandboxMode && (
            <div className="alert alert-error" style={{ marginTop: 10, marginBottom: 0 }}>
              Payment gateway is temporarily unavailable. Contact support or retry shortly.
            </div>
          )}
        </div>

        <p className="checkout-legal-note">
          One-time ₹{plan.priceInr} INR annual payment · No auto-debit ·{' '}
          <a
            href="/terms"
            onClick={(e) => {
              e.preventDefault();
              if (!busy) {
                onClose();
                onNavigatePolicy?.('/terms');
              }
            }}
          >
            Terms
          </a>
          ,{' '}
          <a
            href="/refund-policy"
            onClick={(e) => {
              e.preventDefault();
              if (!busy) {
                onClose();
                onNavigatePolicy?.('/refund-policy');
              }
            }}
          >
            Refund Policy
          </a>
          {' & '}
          <a
            href="/privacy"
            onClick={(e) => {
              e.preventDefault();
              if (!busy) {
                onClose();
                onNavigatePolicy?.('/privacy');
              }
            }}
          >
            Privacy Policy
          </a>
          .
        </p>

        {error && (
          <div className="alert alert-error" role="alert">
            {error}
          </div>
        )}

        <button
          type="button"
          className="btn btn-gradient btn-lg"
          style={{ width: '100%' }}
          onClick={startPayment}
          disabled={
            busy ||
            Boolean(health && !health.razorpayConfigured && !health.stripeConfigured && !health.sandboxMode)
          }
        >
          {busy
            ? 'PROCESSING PAYMENT…'
            : provider === 'razorpay'
              ? `PAY ₹${plan.priceInr} FOR 1 YEAR`
              : provider === 'stripe'
                ? `CONTINUE TO STRIPE ($${plan.priceUsd})`
                : `PAY ₹${plan.priceInr} (TEST CHECKOUT)`}
        </button>
      </div>
    </div>
  );
};
