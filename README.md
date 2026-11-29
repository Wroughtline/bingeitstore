# NetMirror Distribution Storefront

Minimal React + TypeScript distribution storefront and license portal for **NetMirror** (macOS, Windows, and Android).

## Features
- **Firebase Authentication**: Email/Password sign-up, sign-in, password reset, and Google Sign-In.
- **Payment Gateway Verification**: Server-side Razorpay (HMAC-SHA256) and Stripe Checkout session + webhook verification, plus explicit local sandbox checkout when gateway keys are absent in dev.
- **Firestore License Entitlements**: Writes verified `licenses/{uid}` documents with strict `firestore.rules` (`allow write: if false` from clients).
- **Gated Downloads & NetMirror App Login**: Only signed-in buyers with `status == "active"` can download platform binaries or unlock the macOS, Windows, and Android NetMirror apps.
- **Private GitHub Release Proxy**: When `GITHUB_TOKEN` and `GITHUB_REPO` are set in `.env`, the backend issues short-lived HMAC-signed `/api/download/<id>?dt=...` links and streams private GitHub Release assets server-side so your GitHub PAT is never exposed to clients.

## Quick Start (Local Dev)
```bash
cp .env.example .env
npm install
npm run test          # API & payment verification tests
npm run dev:api       # Terminal 1: API & license verifier on http://127.0.0.1:8787
npm run dev           # Terminal 2: React UI on http://localhost:5173
```

## Production Firebase + Payment Setup
1. Create a Firebase project, enable **Email/Password** and **Google** in Firebase Authentication, and enable **Cloud Firestore**.
2. Deploy `firestore.rules`: `firebase deploy --only firestore:rules`.
3. Fill `VITE_FIREBASE_*` and `FIREBASE_SERVICE_ACCOUNT_JSON` plus either `RAZORPAY_*` or `STRIPE_*` credentials in `.env`, set `ALLOW_SANDBOX_MODE=false`.
4. Copy `firebaseApiKey` and `firebaseProjectId` into `/Users/mohan/patch/shared/web/app-config.json` and run `./scripts/sync-web.sh` so the native macOS, Windows, and Android apps verify the exact same Firebase accounts & licenses.
