import { initializeApp, type FirebaseApp } from 'firebase/app';
import { getAnalytics, isSupported as isAnalyticsSupported, type Analytics } from 'firebase/analytics';
import {
  getAuth,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  sendEmailVerification,
  signInWithPopup,
  signInWithRedirect,
  getRedirectResult,
  isSignInWithEmailLink,
  signInWithEmailLink,
  GoogleAuthProvider,
  sendPasswordResetEmail,
  verifyPasswordResetCode,
  confirmPasswordReset,
  applyActionCode,
  checkActionCode,
  signOut,
  type Auth,
} from 'firebase/auth';

export interface AuthSession {
  uid: string;
  email: string;
  emailVerified: boolean;
  mode: 'firebase' | 'sandbox';
  getToken: (forceRefresh?: boolean) => Promise<string>;
}

export interface FirebaseCredentials {
  uid: string;
  email: string;
  idToken: string;
  refreshToken: string;
}

const SANDBOX_STORAGE_KEY = 'nm_store_sandbox_session_v1';

const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY?.trim() || '',
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN?.trim() || '',
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID?.trim() || '',
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET?.trim() || '',
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID?.trim() || '',
  appId: import.meta.env.VITE_FIREBASE_APP_ID?.trim() || '',
  measurementId: import.meta.env.VITE_FIREBASE_MEASUREMENT_ID?.trim() || '',
};

export const isFirebaseConfigured = Boolean(
  firebaseConfig.apiKey && firebaseConfig.projectId && firebaseConfig.authDomain
);

let fbApp: FirebaseApp | null = null;
let fbAuth: Auth | null = null;
export let fbAnalytics: Analytics | null = null;

if (isFirebaseConfigured) {
  fbApp = initializeApp(firebaseConfig);
  fbAuth = getAuth(fbApp);
  getRedirectResult(fbAuth).catch(() => {});
  if (firebaseConfig.measurementId && typeof window !== 'undefined') {
    isAnalyticsSupported()
      .then((supported) => {
        if (supported && fbApp) {
          fbAnalytics = getAnalytics(fbApp);
        }
      })
      .catch(() => {});
  }
}

const listeners = new Set<(session: AuthSession | null) => void>();

function isSandboxTokenExpired(token: string): boolean {
  try {
    const parts = String(token || '').split('.');
    if (parts.length !== 3) return false;
    const b64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const json = JSON.parse(atob(b64));
    return Boolean(json?.exp && Date.now() > Number(json.exp));
  } catch {
    return false;
  }
}

function readSandboxStored(): { uid: string; email: string; emailVerified?: boolean; idToken: string } | null {
  try {
    const raw = localStorage.getItem(SANDBOX_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed?.uid && parsed?.idToken) {
      if (isSandboxTokenExpired(parsed.idToken)) {
        localStorage.removeItem(SANDBOX_STORAGE_KEY);
        return null;
      }
      return parsed;
    }
  } catch {
    // ignore invalid storage
  }
  return null;
}

function toSandboxSession(stored: { uid: string; email: string; emailVerified?: boolean; idToken: string } | null): AuthSession | null {
  if (!stored) return null;
  return {
    uid: stored.uid,
    email: stored.email,
    emailVerified: stored.emailVerified !== false,
    mode: 'sandbox',
    getToken: async () => stored.idToken,
  };
}

function notifySandboxListeners(session: AuthSession | null) {
  for (const cb of listeners) cb(session);
}

export function subscribeAuth(cb: (session: AuthSession | null) => void): () => void {
  listeners.add(cb);
  if (isFirebaseConfigured && fbAuth) {
    const unsub = onAuthStateChanged(fbAuth, (user) => {
      if (!user) {
        cb(null);
        return;
      }
      cb({
        uid: user.uid,
        email: user.email || '',
        emailVerified: Boolean(user.emailVerified),
        mode: 'firebase',
        getToken: (forceRefresh = false) => user.getIdToken(forceRefresh),
      });
    });
    return () => {
      listeners.delete(cb);
      unsub();
    };
  }

  cb(toSandboxSession(readSandboxStored()));
  return () => {
    listeners.delete(cb);
  };
}

function formatFirebaseAuthError(err: unknown): string {
  const code = (err as { code?: string })?.code || '';
  switch (code) {
    case 'auth/unauthorized-domain':
      return 'This domain is not authorized in Firebase Authentication > Settings > Authorized domains.';
    case 'auth/operation-not-allowed':
      return 'This sign-in provider is not enabled in Firebase Authentication > Sign-in method.';
    case 'auth/popup-closed-by-user':
    case 'auth/cancelled-popup-request':
      return 'Sign-in popup was closed before completing.';
    case 'auth/account-exists-with-different-credential':
      return 'An account already exists with this email using password sign-in.';
    case 'auth/wrong-password':
    case 'auth/invalid-credential':
    case 'auth/user-not-found':
      return 'Invalid email or password.';
    case 'auth/email-already-in-use':
      return 'An account already exists for this email. Try Sign In instead.';
    case 'auth/invalid-action-code':
    case 'auth/expired-action-code':
      return 'This action link is invalid or has already expired. Please request a new link.';
    case 'auth/weak-password':
      return 'Choose a stronger password (at least 6 characters).';
    default:
      return err instanceof Error ? err.message : 'Authentication failed.';
  }
}

export async function signInAccount(email: string, password: string): Promise<void> {
  if (isFirebaseConfigured && fbAuth) {
    try {
      await signInWithEmailAndPassword(fbAuth, email.trim(), password);
      return;
    } catch (err) {
      throw new Error(formatFirebaseAuthError(err));
    }
  }
  const res = await fetch('/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Sign in failed.');
  const stored = {
    uid: data.uid,
    email: data.email,
    emailVerified: data.emailVerified !== false,
    idToken: data.idToken,
  };
  localStorage.setItem(SANDBOX_STORAGE_KEY, JSON.stringify(stored));
  notifySandboxListeners(toSandboxSession(stored));
}

export async function createAccount(email: string, password: string): Promise<void> {
  if (isFirebaseConfigured && fbAuth) {
    try {
      const cred = await createUserWithEmailAndPassword(fbAuth, email.trim(), password);
      sendEmailVerification(cred.user).catch(() => {});
      return;
    } catch (err) {
      throw new Error(formatFirebaseAuthError(err));
    }
  }
  const res = await fetch('/api/auth/register', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Account registration failed.');
  const stored = { uid: data.uid, email: data.email, emailVerified: data.emailVerified !== false, idToken: data.idToken };
  localStorage.setItem(SANDBOX_STORAGE_KEY, JSON.stringify(stored));
  notifySandboxListeners(toSandboxSession(stored));
}

export async function sendVerificationEmailToUser(): Promise<void> {
  if (isFirebaseConfigured && fbAuth?.currentUser) {
    try {
      await sendEmailVerification(fbAuth.currentUser);
      return;
    } catch (err) {
      throw new Error(formatFirebaseAuthError(err));
    }
  }
  const stored = readSandboxStored();
  if (!stored) throw new Error('Sign in first to verify email.');
  const res = await fetch('/api/auth/sandbox-verify', {
    method: 'POST',
    headers: { Authorization: `Bearer ${stored.idToken}` },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Could not verify email.');
  const updated = { ...stored, emailVerified: true, idToken: data.idToken || stored.idToken };
  localStorage.setItem(SANDBOX_STORAGE_KEY, JSON.stringify(updated));
  notifySandboxListeners(toSandboxSession(updated));
}

export async function reloadAuthSession(): Promise<{ emailVerified: boolean }> {
  if (isFirebaseConfigured && fbAuth?.currentUser) {
    const user = fbAuth.currentUser;
    await user.reload();
    await user.getIdToken(true);
    const updated: AuthSession = {
      uid: user.uid,
      email: user.email || '',
      emailVerified: Boolean(user.emailVerified),
      mode: 'firebase',
      getToken: (forceRefresh = false) => user.getIdToken(forceRefresh),
    };
    notifySandboxListeners(updated);
    return { emailVerified: updated.emailVerified };
  }
  const stored = readSandboxStored();
  return { emailVerified: Boolean(stored && stored.emailVerified !== false) };
}

export async function signInWithGoogle(): Promise<void> {
  if (!isFirebaseConfigured || !fbAuth) {
    throw new Error('Configure VITE_FIREBASE_* keys to enable Google Sign-In.');
  }
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  try {
    await signInWithPopup(fbAuth, provider);
  } catch (err) {
    const code = (err as { code?: string })?.code;
    if (code === 'auth/popup-blocked') {
      await signInWithRedirect(fbAuth, provider);
      return;
    }
    throw new Error(formatFirebaseAuthError(err));
  }
}

export function isAdminApprovalEmailLink(href: string): boolean {
  if (!isFirebaseConfigured || !fbAuth) return false;
  return isSignInWithEmailLink(fbAuth, href);
}

export async function completeAdminEmailLinkSignIn(email: string, href: string): Promise<string> {
  if (!isFirebaseConfigured || !fbAuth) {
    throw new Error('Firebase Auth is required for email verification.');
  }
  try {
    const cred = await signInWithEmailLink(fbAuth, email.trim(), href);
    return await cred.user.getIdToken(true);
  } catch (err) {
    throw new Error(formatFirebaseAuthError(err));
  }
}

export async function getCurrentFirebaseToken(forceRefresh = true): Promise<string> {
  if (!isFirebaseConfigured || !fbAuth?.currentUser) {
    throw new Error('No active Firebase sign-in session found.');
  }
  return await fbAuth.currentUser.getIdToken(forceRefresh);
}

export async function getCurrentFirebaseCredentials(forceRefresh = true): Promise<FirebaseCredentials> {
  if (isFirebaseConfigured && fbAuth?.currentUser) {
    const user = fbAuth.currentUser;
    const idToken = await user.getIdToken(forceRefresh);
    return {
      uid: user.uid,
      email: user.email || '',
      idToken,
      refreshToken: user.refreshToken || '',
    };
  }
  const sandbox = readSandboxStored();
  if (sandbox) {
    return {
      uid: sandbox.uid,
      email: sandbox.email,
      idToken: sandbox.idToken,
      refreshToken: '',
    };
  }
  throw new Error('No active sign-in session found.');
}

export async function verifyResetCode(oobCode: string): Promise<string> {
  if (!isFirebaseConfigured || !fbAuth) {
    throw new Error('Password reset requires live Firebase Auth keys.');
  }
  try {
    return await verifyPasswordResetCode(fbAuth, oobCode);
  } catch (err) {
    throw new Error(formatFirebaseAuthError(err));
  }
}

export async function confirmResetPassword(oobCode: string, newPassword: string): Promise<void> {
  if (!isFirebaseConfigured || !fbAuth) {
    throw new Error('Password reset requires live Firebase Auth keys.');
  }
  try {
    await confirmPasswordReset(fbAuth, oobCode, newPassword);
  } catch (err) {
    throw new Error(formatFirebaseAuthError(err));
  }
}

export async function applyAuthActionCode(oobCode: string): Promise<{ operation?: string; email?: string }> {
  if (!isFirebaseConfigured || !fbAuth) {
    throw new Error('Action verification requires live Firebase Auth keys.');
  }
  try {
    const info = await checkActionCode(fbAuth, oobCode);
    await applyActionCode(fbAuth, oobCode);
    return {
      operation: info.operation,
      email: info.data?.email || undefined,
    };
  } catch (err) {
    throw new Error(formatFirebaseAuthError(err));
  }
}

export async function resetPassword(email: string): Promise<void> {
  if (!isFirebaseConfigured || !fbAuth) {
    throw new Error('Password reset requires live Firebase Auth keys.');
  }
  await sendPasswordResetEmail(fbAuth, email.trim());
}

export async function signOutAccount(): Promise<void> {
  if (isFirebaseConfigured && fbAuth) {
    await signOut(fbAuth);
    return;
  }
  localStorage.removeItem(SANDBOX_STORAGE_KEY);
  notifySandboxListeners(null);
}
