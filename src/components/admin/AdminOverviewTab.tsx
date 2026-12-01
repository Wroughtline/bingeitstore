import React, { useEffect, useState } from 'react';
import {
  saveAdminConfig,
  type AdminEditableConfig,
  type AdminOverviewData,
} from '../../lib/storeApi';
import { CheckIcon, RefreshIcon } from '../Icons';

interface AdminOverviewTabProps {
  overview: AdminOverviewData | null;
  loading: boolean;
  onRefresh: () => void;
}

export const AdminOverviewTab: React.FC<AdminOverviewTabProps> = ({
  overview,
  loading,
  onRefresh,
}) => {
  const [draft, setDraft] = useState<AdminEditableConfig | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveMsg, setSaveMsg] = useState('');
  const [saveErr, setSaveErr] = useState('');

  useEffect(() => {
    if (overview?.config) {
      setDraft({ ...overview.config });
    }
  }, [overview]);

  async function handleSaveConfig(e: React.FormEvent) {
    e.preventDefault();
    if (!draft) return;
    setSaving(true);
    setSaveMsg('');
    setSaveErr('');
    try {
      const res = await saveAdminConfig(draft);
      setDraft(res.config);
      setSaveMsg(`Saved cleanly — Launch Offer currently ${res.offer.active ? 'LIVE' : res.offer.enabled ? 'SCHEDULED/ENDED' : 'PAUSED'}.`);
      onRefresh();
    } catch (err) {
      setSaveErr(err instanceof Error ? err.message : 'Could not save campaign settings.');
    } finally {
      setSaving(false);
    }
  }

  const m = overview?.metrics;

  return (
    <div className="passgen-stack">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
        <h2 className="passgen-card-title" style={{ margin: 0 }}>PLATFORM TELEMETRY</h2>
        <button type="button" className="btn btn-glass btn-sm" onClick={onRefresh} disabled={loading}>
          <RefreshIcon size={14} />
          {loading ? 'SYNCING…' : 'REFRESH METRICS'}
        </button>
      </div>

      {m && (
        <div className="dash-kpi-grid tabular-nums">
          <div className="dash-kpi-box">
            <span>ACTIVE LICENSES</span>
            <strong>{m.activeLicenses}</strong>
          </div>
          <div className="dash-kpi-box">
            <span>TOTAL USERS</span>
            <strong>{m.totalUsers}</strong>
          </div>
          <div className="dash-kpi-box">
            <span>DEC LAUNCH CLAIMS</span>
            <strong>{m.promoClaims}</strong>
          </div>
          <div className="dash-kpi-box">
            <span>EXPIRING &lt;3D</span>
            <strong>{m.expiringSoon}</strong>
          </div>
          <div className="dash-kpi-box">
            <span>REFERRAL CONVERSIONS</span>
            <strong>{m.totalReferrals}</strong>
          </div>
          <div className="dash-kpi-box">
            <span>BONUS DAYS AWARDED</span>
            <strong>+{m.totalBonusDays}D</strong>
          </div>
          <div className="dash-kpi-box">
            <span>PASS KEYS (UNUSED / USED)</span>
            <strong>{m.unusedPasses} / {m.redeemedPasses}</strong>
          </div>
          <div className="dash-kpi-box">
            <span>SECURITY ALERTS</span>
            <strong>{m.securityAlerts}</strong>
          </div>
        </div>
      )}

      {draft && (
        <form className="passgen-card" onSubmit={handleSaveConfig}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10, marginBottom: 14 }}>
            <div>
              <h2 className="passgen-card-title" style={{ margin: 0 }}>
                LAUNCH OFFER &amp; REFERRAL CONTROLS
              </h2>
              <p className="passgen-card-desc" style={{ margin: '4px 0 0' }}>
                Adjust the Dec 1–15 free pass duration, claim window, and referral rewards live in Firestore without redeploying.
              </p>
            </div>
            <span className={`pill ${overview?.offer?.active ? 'pill-ok' : 'pill-warn'}`}>
              {overview?.offer?.active ? 'OFFER LIVE' : overview?.offer?.upcoming ? 'UPCOMING' : 'PAUSED / ENDED'}
            </span>
          </div>

          <div className="admin-toggle-row">
            <label className="admin-check-label">
              <input
                type="checkbox"
                checked={draft.promoEnabled}
                onChange={(e) => setDraft({ ...draft, promoEnabled: e.target.checked })}
              />
              <span>Enable Free Launch Offer Claiming</span>
            </label>
            <label className="admin-check-label">
              <input
                type="checkbox"
                checked={draft.referralEnabled}
                onChange={(e) => setDraft({ ...draft, referralEnabled: e.target.checked })}
              />
              <span>Enable Referral Program</span>
            </label>
            <label className="admin-check-label">
              <input
                type="checkbox"
                checked={draft.referralRequiresPaid !== false}
                onChange={(e) => setDraft({ ...draft, referralRequiresPaid: e.target.checked })}
              />
              <span>Require Paid Upgrade / Pass Key for Referral Reward (anti-farming)</span>
            </label>
          </div>

          <div className="passgen-grid" style={{ marginTop: 14 }}>
            <div className="field">
              <label htmlFor="cfg-promo-start">Offer Start (ISO +05:30 / Z)</label>
              <input
                id="cfg-promo-start"
                className="input mono"
                value={draft.promoStartIso}
                onChange={(e) => setDraft({ ...draft, promoStartIso: e.target.value })}
              />
            </div>
            <div className="field">
              <label htmlFor="cfg-promo-end">Offer End (ISO +05:30 / Z)</label>
              <input
                id="cfg-promo-end"
                className="input mono"
                value={draft.promoEndIso}
                onChange={(e) => setDraft({ ...draft, promoEndIso: e.target.value })}
              />
            </div>
            <div className="field">
              <label htmlFor="cfg-promo-days">Free Offer Days (1–60)</label>
              <input
                id="cfg-promo-days"
                className="input mono tabular-nums"
                type="number"
                min={1}
                max={60}
                value={draft.promoDays}
                onChange={(e) => setDraft({ ...draft, promoDays: Number(e.target.value) })}
              />
            </div>
            <div className="field">
              <label htmlFor="cfg-max-dev">Devices per Pass</label>
              <input
                id="cfg-max-dev"
                className="input mono tabular-nums"
                type="number"
                min={1}
                max={10}
                value={draft.promoMaxDevices}
                onChange={(e) => setDraft({ ...draft, promoMaxDevices: Number(e.target.value) })}
              />
            </div>
            <div className="field">
              <label htmlFor="cfg-ref-host">Referrer Reward Days</label>
              <input
                id="cfg-ref-host"
                className="input mono tabular-nums"
                type="number"
                min={0}
                max={30}
                value={draft.referrerBonusDays}
                onChange={(e) => setDraft({ ...draft, referrerBonusDays: Number(e.target.value) })}
              />
            </div>
            <div className="field">
              <label htmlFor="cfg-ref-guest">Invited Friend Bonus Days</label>
              <input
                id="cfg-ref-guest"
                className="input mono tabular-nums"
                type="number"
                min={0}
                max={30}
                value={draft.refereeBonusDays}
                onChange={(e) => setDraft({ ...draft, refereeBonusDays: Number(e.target.value) })}
              />
            </div>
            <div className="field">
              <label htmlFor="cfg-ref-cap">Max Rewarded Referrals / User</label>
              <input
                id="cfg-ref-cap"
                className="input mono tabular-nums"
                type="number"
                min={1}
                max={100}
                value={draft.maxReferralsPerUser}
                onChange={(e) => setDraft({ ...draft, maxReferralsPerUser: Number(e.target.value) })}
              />
            </div>
          </div>

          {saveErr && <div className="alert alert-error" role="alert">{saveErr}</div>}
          {saveMsg && (
            <div className="alert alert-ok" role="status" style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              <CheckIcon size={15} />
              <span>{saveMsg}</span>
            </div>
          )}

          <button type="submit" className="btn btn-bronze btn-wrap" disabled={saving}>
            {saving ? 'SAVING CONFIGURATION…' : 'SAVE LIVE OFFER & REFERRAL SETTINGS'}
          </button>
        </form>
      )}
    </div>
  );
};
