import React, { useCallback, useEffect, useState } from 'react';
import {
  extendAdminUserLicense,
  listAdminUsers,
  revokeAdminUserLicense,
  setAdminReferralBlock,
  type AdminUserRow,
} from '../../lib/storeApi';
import { RefreshIcon } from '../Icons';

interface AdminUsersTabProps {
  onMutated: () => void;
}

const FILTER_OPTIONS = [
  { id: 'all', label: 'ALL' },
  { id: 'active', label: 'ACTIVE' },
  { id: 'promo', label: 'LAUNCH OFFER' },
  { id: 'expired', label: 'EXPIRED' },
  { id: 'revoked', label: 'SUSPENDED' },
  { id: 'flagged', label: 'REF BLOCKED' },
];

export const AdminUsersTab: React.FC<AdminUsersTabProps> = ({ onMutated }) => {
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState('all');
  const [users, setUsers] = useState<AdminUserRow[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [busyUid, setBusyUid] = useState('');
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  const loadUsers = useCallback(async () => {
    setLoading(true);
    setErr('');
    try {
      const res = await listAdminUsers(query, filter);
      setUsers(res.users || []);
      setTotal(res.total || 0);
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Failed to load users.');
    } finally {
      setLoading(false);
    }
  }, [query, filter]);

  useEffect(() => {
    const t = setTimeout(loadUsers, 180);
    return () => clearTimeout(t);
  }, [loadUsers]);

  async function handleExtend(uid: string, days: number) {
    setBusyUid(uid);
    setMsg('');
    setErr('');
    try {
      await extendAdminUserLicense({ uid, days });
      setMsg(`Extended subscription by +${days} days.`);
      await loadUsers();
      onMutated();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Could not extend license.');
    } finally {
      setBusyUid('');
    }
  }

  async function handleRevoke(uid: string) {
    setBusyUid(uid);
    setMsg('');
    setErr('');
    try {
      await revokeAdminUserLicense({ uid, reason: 'Suspended via Admin Console' });
      setMsg('License suspended immediately across web & native apps.');
      await loadUsers();
      onMutated();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Could not revoke license.');
    } finally {
      setBusyUid('');
    }
  }

  async function handleToggleRefBlock(uid: string, currentlyBlocked: boolean) {
    setBusyUid(uid);
    setMsg('');
    setErr('');
    try {
      await setAdminReferralBlock(uid, !currentlyBlocked);
      setMsg(currentlyBlocked ? 'Referral payouts re-enabled for account.' : 'Referral payouts blocked for account.');
      await loadUsers();
      onMutated();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Could not update referral flag.');
    } finally {
      setBusyUid('');
    }
  }

  return (
    <div className="passgen-card">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap', marginBottom: 14 }}>
        <h2 className="passgen-card-title" style={{ margin: 0 }}>
          USER &amp; LICENSE DIRECTORY ({total})
        </h2>
        <button type="button" className="btn btn-glass btn-sm" onClick={loadUsers} disabled={loading}>
          <RefreshIcon size={14} />
          {loading ? 'LOADING…' : 'REFRESH'}
        </button>
      </div>

      <div className="admin-search-bar">
        <input
          type="search"
          className="input"
          aria-label="Search users by email, UID, referral code, or license key"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search email, UID, referral code, or BI-XXXX key…"
        />
        <div className="passgen-pills">
          {FILTER_OPTIONS.map((opt) => (
            <button
              key={opt.id}
              type="button"
              className={`tab-btn ${filter === opt.id ? 'tab-btn-active' : ''}`}
              onClick={() => setFilter(opt.id)}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      {err && <div className="alert alert-error" role="alert">{err}</div>}
      {msg && <div className="alert alert-ok" role="status">{msg}</div>}

      {users.length === 0 && !loading ? (
        <p style={{ margin: 0, color: 'var(--muted)' }}>No users matched the current search or filter.</p>
      ) : (
        <div className="pass-list">
          {users.map((u) => {
            const busy = busyUid === u.uid;
            const lic = u.license;
            return (
              <div className="pass-row admin-user-row" key={u.uid}>
                <div style={{ minWidth: 0, flex: '1 1 260px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <span className="mono" style={{ fontWeight: 700, fontSize: 13 }}>
                      {u.email || u.uid}
                    </span>
                    <span className={`pill ${lic?.licensed ? 'pill-ok' : lic?.status === 'revoked' ? 'pill-danger' : ''}`}>
                      {lic ? `${lic.status.toUpperCase()}${lic.licensed ? ` · ${lic.daysRemaining}D` : ''}` : 'NO LICENSE'}
                    </span>
                    {u.referralBlocked && <span className="pill pill-danger">REF BLOCKED</span>}
                  </div>
                  <div style={{ fontSize: 12, color: 'var(--muted)', marginTop: 4 }}>
                    Ref: <span className="mono">{u.referralCode || '—'}</span> ({u.referralCount} refs · +{u.referralBonusDays}d)
                    {u.referredByCode ? ` · By ${u.referredByCode}` : ''}
                    {lic?.licenseKey ? ` · Key ${lic.licenseKey}` : ''}
                  </div>
                </div>

                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                  <button type="button" className="btn btn-glass btn-sm" disabled={busy} onClick={() => handleExtend(u.uid, 7)}>
                    +7D
                  </button>
                  <button type="button" className="btn btn-glass btn-sm" disabled={busy} onClick={() => handleExtend(u.uid, 15)}>
                    +15D
                  </button>
                  <button type="button" className="btn btn-glass btn-sm" disabled={busy} onClick={() => handleExtend(u.uid, 365)}>
                    +1YR
                  </button>
                  {lic?.licensed && (
                    <button type="button" className="btn btn-nav-plain btn-sm" disabled={busy} onClick={() => handleRevoke(u.uid)}>
                      SUSPEND
                    </button>
                  )}
                  <button
                    type="button"
                    className="btn btn-glass btn-sm"
                    disabled={busy}
                    onClick={() => handleToggleRefBlock(u.uid, u.referralBlocked)}
                  >
                    {u.referralBlocked ? 'UNBLOCK REF' : 'BLOCK REF'}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
