export interface Plan {
  id: string;
  name: string;
  priceUsd: number;
  priceInr: number;
  durationDays?: number;
  billingCycle?: string;
  maxDevices: number;
  summary: string;
  features: string[];
}

export interface OfferConfigState {
  id: string;
  name: string;
  enabled: boolean;
  active: boolean;
  upcoming: boolean;
  ended: boolean;
  durationDays: number;
  maxDevices: number;
  priceInr: number;
  startsAt: string;
  endsAt: string;
  startsAtMs: number;
  endsAtMs: number;
  msRemaining: number;
  paymentPaused?: boolean;
  eligibleToClaim?: boolean;
  reason?: string;
}

export interface ReferralProgramSummary {
  enabled: boolean;
  requiresPaidUpgrade?: boolean;
  referrerBonusDays: number;
  refereeBonusDays: number;
  maxReferralsPerUser: number;
}

export interface LicenseRecord {
  uid: string;
  email: string;
  planId: string;
  planName: string;
  status: string;
  licensed: boolean;
  maxDevices: number;
  licenseKey: string;
  provider: string;
  expiresAt?: string;
  expiresAtMs?: number;
  updatedAt: string;
  purchasedAt?: string;
  revokedReason?: string;
}

export interface LicenseSummary {
  status: 'active' | 'expired' | 'revoked' | 'none' | string;
  active: boolean;
  expired: boolean;
  revoked: boolean;
  daysRemaining: number;
  hoursRemaining: number;
  msRemaining: number;
  percentRemaining: number;
}

export interface DownloadArtifact {
  id: string;
  platform: string;
  arch: string;
  format: string;
  filename: string;
  url: string;
}

export interface HealthStatus {
  ok: boolean;
  firebaseConfigured: boolean;
  firestoreAdminConfigured?: boolean;
  razorpayConfigured: boolean;
  stripeConfigured: boolean;
  githubProxyConfigured?: boolean;
  tokenSecretConfigured?: boolean;
  customMailerConfigured?: boolean;
  latestVersion?: string | null;
  sandboxMode: boolean;
  plans: Plan[];
  offer?: OfferConfigState;
  referrals?: ReferralProgramSummary;
}

export interface DashboardReferralEntry {
  id: string;
  maskedEmail: string;
  status: 'rewarded' | 'awaiting_upgrade' | 'pending_verification' | string;
  rewardDays: number;
  createdAt: string;
  verifiedAt?: string;
}

export interface DashboardTimelineEntry {
  id: string;
  kind: string;
  label: string;
  deltaDays: number;
  expiresAt?: string;
  createdAt: string;
}

export interface DashboardData {
  user: {
    uid: string;
    email: string;
    displayName: string;
    emailVerified: boolean;
    referralCode: string;
    referredByCode: string;
    referralCount: number;
    referralBonusDays: number;
    maxReferrals: number;
    referralBlocked: boolean;
    promoClaimed: boolean;
    promoClaimedAt: string;
    createdAt: string;
  };
  license: LicenseRecord | null;
  summary: LicenseSummary;
  offer: OfferConfigState;
  referrals: {
    enabled: boolean;
    requiresPaidUpgrade?: boolean;
    code: string;
    shareUrl: string;
    referrerBonusDays: number;
    refereeBonusDays: number;
    maxReferrals: number;
    count: number;
    bonusDaysEarned: number;
    blocked: boolean;
    entries: DashboardReferralEntry[];
  };
  timeline: DashboardTimelineEntry[];
  releaseTag?: string;
  artifacts: DownloadArtifact[];
}

export interface PassCodeRecord {
  code: string;
  status: 'unused' | 'redeemed' | 'revoked' | string;
  planId: string;
  planName: string;
  durationDays: number;
  maxDevices: number;
  note?: string;
  createdBy?: string;
  createdAt: string;
  redeemedByEmail?: string;
  redeemedAt?: string;
  redeemUrl?: string;
}

export interface AdminSessionStatus {
  authorized: boolean;
  method: '2fa_email' | null;
  twoFactorRequired?: boolean;
  approverMasked?: string;
  approverOptions?: { id: string; masked: string }[];
  sessionTtlSec?: number;
  adminConfigured: boolean;
  secretConfigured: boolean;
  firestoreAdminConfigured: boolean;
  projectId: string;
  email: string;
  expiresAtMs?: number;
}

export interface AdminChallengeStart {
  challengeId: string;
  pollToken: string;
  expiresAtMs: number;
  approverMasked: string;
  sessionTtlSec?: number;
}

export interface AdminChallengeInspect {
  challengeId: string;
  status: 'pending' | 'approved' | 'claimed' | string;
  expiresAtMs: number;
  createdAtMs: number;
  requesterUaSummary: string;
  requesterIpMasked: string;
  approverEmail: string;
  sessionTtlSec?: number;
}

export interface AdminEditableConfig {
  promoEnabled: boolean;
  promoStartIso: string;
  promoEndIso: string;
  promoDays: number;
  promoMaxDevices: number;
  referralEnabled: boolean;
  referralRequiresPaid: boolean;
  referrerBonusDays: number;
  refereeBonusDays: number;
  maxReferralsPerUser: number;
  updatedAt?: string;
  updatedBy?: string;
}

export interface AdminOverviewData {
  metrics: {
    totalUsers: number;
    activeLicenses: number;
    expiringSoon: number;
    expiredOrRevoked: number;
    promoClaims: number;
    totalReferrals: number;
    pendingReferrals: number;
    totalBonusDays: number;
    unusedPasses: number;
    redeemedPasses: number;
    revokedPasses: number;
    securityAlerts: number;
  };
  config: AdminEditableConfig;
  offer: OfferConfigState;
}

export interface AdminUserRow {
  uid: string;
  email: string;
  emailVerified: boolean;
  referralCode: string;
  referredByCode: string;
  referralCount: number;
  referralBonusDays: number;
  referralBlocked: boolean;
  promoClaimed: boolean;
  promoClaimedAt: string;
  createdAt: string;
  license: {
    planId: string;
    planName: string;
    status: string;
    licensed: boolean;
    licenseKey: string;
    provider: string;
    maxDevices: number;
    expiresAt: string;
    daysRemaining: number;
    hoursRemaining: number;
    revokedReason?: string;
  } | null;
}

export interface AdminReferralsData {
  leaderboard: Array<{
    uid: string;
    email: string;
    referralCode: string;
    referralCount: number;
    referralBonusDays: number;
    referralBlocked: boolean;
  }>;
  events: Array<{
    id: string;
    referrerUid: string;
    refereeUid: string;
    refereeEmail: string;
    refereeMaskedEmail: string;
    code: string;
    status: string;
    referrerDays: number;
    refereeDays: number;
    ipHash?: string;
    createdAt: string;
    verifiedAt?: string;
  }>;
}

export interface AdminAuditEntry {
  id: string;
  event: string;
  actor: string;
  target: string;
  ipMasked: string;
  detail?: string;
  at: string;
}
