import { initializeApp, type FirebaseApp } from 'firebase/app';
import { getAnalytics, isSupported as isAnalyticsSupported, type Analytics } from 'firebase/analytics';
import {
  getAuth,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  signInWithPopup,
  GoogleAuthProvider,
  sendPasswordResetEmail,
  signOut,
  type Auth,
} from 'firebase/auth';

export interface AuthSession {
  uid: string;
  email: string;
  mode: 'firebase' | 'sandbox';
  getToken: () => Promise<string>;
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

function readSandboxStored(): { uid: string; email: string; idToken: string } | null {
  try {
    const raw = localStorage.getItem(SANDBOX_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed?.uid && parsed?.idToken) return parsed;
  } catch {
    // ignore invalid storage
  }
  return null;
}

function toSandboxSession(stored: { uid: string; email: string; idToken: string } | null): AuthSession | null {
  if (!stored) return null;
  return {
    uid: stored.uid,
    email: stored.email,
    mode: 'sandbox',
    getToken: async () => stored.idToken,
  };
}

function notifySandboxListeners(session: AuthSession | null) {
  for (const cb of listeners) cb(session);
}

export function subscribeAuth(cb: (session: AuthSession | null) => void): () => void {
  if (isFirebaseConfigured && fbAuth) {
    return onAuthStateChanged(fbAuth, (user) => {
      if (!user) {
        cb(null);
        return;
      }
      cb({
        uid: user.uid,
        email: user.email || '',
        mode: 'firebase',
        getToken: () => user.getIdToken(),
      });
    });
  }

  listeners.add(cb);
  cb(toSandboxSession(readSandboxStored()));
  return () => {
    listeners.delete(cb);
  };
}

export async function signInAccount(email: string, password: string): Promise<void> {
  if (isFirebaseConfigured && fbAuth) {
    await signInWithEmailAndPassword(fbAuth, email.trim(), password);
    return;
  }
  const res = await fetch('/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Sign in failed.');
  const stored = { uid: data.uid, email: data.email, idToken: data.idToken };
  localStorage.setItem(SANDBOX_STORAGE_KEY, JSON.stringify(stored));
  notifySandboxListeners(toSandboxSession(stored));
}

export async function createAccount(email: string, password: string): Promise<void> {
  if (isFirebaseConfigured && fbAuth) {
    await createUserWithEmailAndPassword(fbAuth, email.trim(), password);
    return;
  }
  const res = await fetch('/api/auth/register', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Account registration failed.');
  const stored = { uid: data.uid, email: data.email, idToken: data.idToken };
  localStorage.setItem(SANDBOX_STORAGE_KEY, JSON.stringify(stored));
  notifySandboxListeners(toSandboxSession(stored));
}

export async function signInWithGoogle(): Promise<void> {
  if (!isFirebaseConfigured || !fbAuth) {
    throw new Error('Configure VITE_FIREBASE_* keys to enable Google Sign-In.');
  }
  const provider = new GoogleAuthProvider();
  await signInWithPopup(fbAuth, provider);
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
