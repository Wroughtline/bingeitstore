import React, { useCallback, useEffect, useState } from 'react';
import {
  fetchAdminAuditLogs,
  fetchAdminReferrals,
  setAdminReferralBlock,
  type AdminAuditEntry,
  type AdminReferralsData,
} from '../../lib/storeApi';
import { RefreshIcon } from '../Icons';

export const AdminReferralsAuditTab: React.FC = () => {
  const [referrals, setReferrals] = useState<AdminReferralsData | null>(null);
  const [auditLogs, setAuditLogs] = useState<AdminAuditEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');

  const loadData = useCallback(async () => {
    setLoading(true);
    setErr('');
    try {
      const [refRes, audRes] = await Promise.all([fetchAdminReferrals(), fetchAdminAuditLogs()]);
      setReferrals(refRes);
      setAuditLogs(audRes.logs || []);
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Failed to load referrals & security logs.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  async function toggleBlock(uid: string, currentlyBlocked: boolean) {
    try {
      await setAdminReferralBlock(uid, !currentlyBlocked);
      await loadData();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Could not update referral flag.');
    }
  }

  return (
    <div className="passgen-stack">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
        <h2 className="passgen-card-title" style={{ margin: 0 }}>REFERRAL NETWORK &amp; SECURITY AUDIT</h2>
        <button type="button" className="btn btn-glass btn-sm" onClick={loadData} disabled={loading}>
          <RefreshIcon size={14} />
          {loading ? 'LOADING…' : 'REFRESH LOGS'}
        </button>
      </div>

      {err && <div className="alert alert-error" role="alert">{err}</div>}

      <div className="passgen-grid">
        <div className="passgen-card">
          <h3 className="passgen-card-title">TOP REFERRERS LEADERBOARD</h3>
          {!referrals?.leaderboard.length ? (
            <p style={{ margin: 0, color: 'var(--muted)' }}>No referral payouts recorded yet.</p>
          ) : (
            <div className="pass-list">
              {referrals.leaderboard.map((row) => (
                <div className="pass-row" key={row.uid}>
                  <div>
                    <div className="mono" style={{ fontSize: 13, fontWeight: 700 }}>{row.email || row.uid}</div>
                    <div style={{ fontSize: 12, color: 'var(--muted)', marginTop: 2 }}>
                      {row.referralCode} · {row.referralCount} verified · +{row.referralBonusDays}d earned
                    </div>
                  </div>
                  <button
                    type="button"
                    className={`btn btn-sm ${row.referralBlocked ? 'btn-gradient' : 'btn-nav-plain'}`}
                    onClick={() => toggleBlock(row.uid, row.referralBlocked)}
                  >
                    {row.referralBlocked ? 'UNBLOCK' : 'BLOCK'}
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="passgen-card">
          <h3 className="passgen-card-title">RECENT REFERRAL EVENTS</h3>
          {!referrals?.events.length ? (
            <p style={{ margin: 0, color: 'var(--muted)' }}>No referral invite events yet.</p>
          ) : (
            <div className="pass-list">
              {referrals.events.slice(0, 25).map((evt) => (
                <div className="pass-row" key={evt.id}>
                  <div>
                    <div className="mono" style={{ fontSize: 12, fontWeight: 700 }}>
                      {evt.refereeEmail || evt.refereeMaskedEmail} ← {evt.code}
                    </div>
                    <div style={{ fontSize: 12, color: 'var(--muted)', marginTop: 2 }}>
                      {new Date(evt.createdAt).toLocaleString('en-IN')} · Host +{evt.referrerDays}d / Friend +{evt.refereeDays}d
                    </div>
                  </div>
                  <span
                    className={`pill ${
                      evt.status === 'rewarded'
                        ? 'pill-ok'
                        : evt.status === 'awaiting_upgrade'
                          ? 'pill-bronze'
                          : 'pill-warn'
                    }`}
                  >
                    {evt.status === 'rewarded'
                      ? 'CREDITED'
                      : evt.status === 'awaiting_upgrade'
                        ? 'AWAITING PAID UPGRADE'
                        : 'PENDING'}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      <div className="passgen-card">
        <h3 className="passgen-card-title">SECURITY AUDIT TRAIL ({auditLogs.length})</h3>
        {auditLogs.length === 0 ? (
          <p style={{ margin: 0, color: 'var(--muted)' }}>No audit entries recorded yet.</p>
        ) : (
          <div className="pass-list">
            {auditLogs.map((log) => {
              const isAlert = log.event.includes('fail') || log.event.includes('throttl') || log.event.includes('revoke') || log.event.includes('block');
              return (
                <div className="pass-row" key={log.id}>
                  <div>
                    <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                      <span className={`pill ${isAlert ? 'pill-danger' : 'pill-ok'}`}>
                        {log.event.toUpperCase()}
                      </span>
                      <span className="mono" style={{ fontSize: 12 }}>{log.actor}</span>
                    </div>
                    <div style={{ fontSize: 12, color: 'var(--muted)', marginTop: 4 }}>
                      Target: {log.target || '—'} · IP: {log.ipMasked || '—'} · {new Date(log.at).toLocaleString('en-IN')}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
