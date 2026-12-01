import React from 'react';
import type { DashboardTimelineEntry } from '../../lib/storeTypes';
import { ClockIcon } from '../Icons';

interface ActivityTimelineProps {
  entries: DashboardTimelineEntry[];
}

export const ActivityTimeline: React.FC<ActivityTimelineProps> = ({ entries }) => {
  return (
    <div className="dash-card">
      <div className="dash-card-head">
        <div>
          <span className="dash-kicker">SUBSCRIPTION LEDGER</span>
          <h2 className="dash-card-title">ACTIVITY &amp; REWARD HISTORY</h2>
        </div>
        <span className="pill tabular-nums">
          <ClockIcon size={12} />
          {entries.length} EVENTS
        </span>
      </div>

      {entries.length === 0 ? (
        <p className="dash-muted-copy">
          No subscription events recorded yet. Claim the launch pass or redeem an invite code to get started.
        </p>
      ) : (
        <div className="pass-list">
          {entries.map((item) => (
            <div className="pass-row" key={item.id}>
              <div>
                <div style={{ fontSize: 14, fontWeight: 600, color: '#fff' }}>
                  {item.label}
                </div>
                <div style={{ fontSize: 12, color: 'var(--muted)', marginTop: 3 }}>
                  {new Date(item.createdAt).toLocaleString('en-IN')}
                  {item.expiresAt
                    ? ` · New expiry ${new Date(item.expiresAt).toLocaleDateString('en-IN', {
                        day: 'numeric',
                        month: 'short',
                        year: 'numeric',
                      })}`
                    : ''}
                </div>
              </div>
              <span
                className={`pill tabular-nums ${
                  item.deltaDays > 0 ? 'pill-ok' : item.kind === 'admin_revoke' ? 'pill-danger' : ''
                }`}
              >
                {item.deltaDays > 0 ? `+${item.deltaDays}D` : item.kind.toUpperCase()}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
