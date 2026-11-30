# BingeIt Distribution Storefront

Minimal React + TypeScript storefront and Vercel serverless backend for **BingeIt** (macOS, Windows, and Android) at **₹69 / 1 year**.

## Core Features
- **₹69 / 1-Year License**: Grants 365-day access across up to 3 personal devices (macOS Universal, Windows x64/x86, Android APK).
- **Firebase Authentication (`bingeit-79b35`)**: Email/Password sign-up/sign-in, password reset, and Google Sign-In. Server routes verify Firebase ID tokens before issuing checkout orders or download URLs.
- **Razorpay Integration**: Creates INR `₹69` orders (`6900` paise), verifies `HMAC-SHA256` checkout signatures + `GET /v1/orders` & `GET /v1/payments` REST checks (auto-capturing authorized payments), prevents cross-user order replay via Firestore `processedOrders`, and verifies `X-Razorpay-Signature` webhooks (`payment.captured` & `order.paid`).
- **Strict Privacy & Security**:
  - `Content-Security-Policy`, `Strict-Transport-Security`, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`, and `Permissions-Policy` enforced in [vercel.json](vercel.json) and API responses.
  - Strict CORS allowlist, no third-party ad tracking cookies, owner-read-only `firestore.rules` (`allow write: if false` on `licenses/{uid}`), and 15-minute HMAC-signed `/api/download/<id>?dt=...` URLs so `GITHUB_TOKEN` stays strictly server-side.

## Local Development
```bash
cp .env.example .env
npm install
npm run test          # Runs Node backend, Razorpay & GitHub proxy tests
npm run dev:api       # Terminal 1: Local API on http://127.0.0.1:8787
npm run dev           # Terminal 2: React UI on http://localhost:5173
```

## Live Production Setup (Vercel + Firebase + Razorpay)

### 1. Firebase Console (`bingeit-79b35`)
1. Open **Authentication → Sign-in method**: enable **Email/Password** and **Google**.
2. Open **Authentication → Settings → Authorized domains**: add your production Vercel domain (e.g. `bingeitstore.vercel.app` and any custom domain).
3. Open **Firestore Database** and create the database, then deploy `firestore.rules`:
   ```bash
   npx firebase-tools deploy --only firestore:rules --project bingeit-79b35
   ```
4. Open **Project Settings → Service accounts → Generate new private key**, minify the JSON to one line (`jq -c . serviceAccount.json`), and save it for `FIREBASE_SERVICE_ACCOUNT_JSON`.

### 2. Razorpay Dashboard
1. Complete KYC & switch from **Test Mode** to **Live Mode** in Razorpay Dashboard.
2. Under **Account & Settings → API Keys**, generate your live `RAZORPAY_KEY_ID` (`rzp_live_...`) and `RAZORPAY_KEY_SECRET`.
3. Under **Account & Settings → Webhooks**, add webhook URL:
   `https://<your-vercel-domain>/api/webhooks/razorpay`
   Enable events `payment.captured` and `order.paid`, and copy the signing secret into `RAZORPAY_WEBHOOK_SECRET`.

### 3. GitHub Private Release Access (`Wroughtline/bingeIt`)
1. Generate a fine-grained PAT owned by resource owner **`Wroughtline`** (or classic PAT with `repo` scope) granted **Contents: Read** on `Wroughtline/bingeIt`.
2. Store it strictly as a server-only Secret `GITHUB_TOKEN` in Vercel Environment Variables (`GITHUB_REPO=Wroughtline/bingeIt`, `GITHUB_RELEASE_TAG=latest`).

### 4. Deploy & Configure Vercel
1. Link & deploy the repository (or import `Wroughtline/bingeitstore` in the Vercel Dashboard):
   ```bash
   npx vercel login
   npx vercel link
   ```
2. Set these Environment Variables in **Vercel → Settings → Environment Variables** (`Production`):
   - Client config: `VITE_FIREBASE_API_KEY`, `VITE_FIREBASE_AUTH_DOMAIN`, `VITE_FIREBASE_PROJECT_ID`, `VITE_FIREBASE_STORAGE_BUCKET`, `VITE_FIREBASE_MESSAGING_SENDER_ID`, `VITE_FIREBASE_APP_ID`, `VITE_PAYMENT_PROVIDER=razorpay`, `VITE_RAZORPAY_KEY_ID`
   - Server Secrets (Secret type): `FIREBASE_SERVICE_ACCOUNT_JSON`, `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`, `GITHUB_TOKEN`, `STORE_TOKEN_SECRET` (`openssl rand -hex 32`)
   - Config: `GITHUB_REPO=Wroughtline/bingeIt`, `GITHUB_RELEASE_TAG=latest`, `APP_ORIGIN=https://<your-vercel-domain>`, `ALLOW_SANDBOX_MODE=false`
3. Deploy production:
   ```bash
   npx vercel --prod
   ```
4. Update `"storeURL": "https://<your-vercel-domain>"` in the BingeIt app repo `shared/web/app-config.json` and run `./scripts/sync-web.sh` before tagging the next desktop/Android update.

## Compliance & Razorpay Verification Routes

The storefront exposes dedicated, directly routable compliance pages (supported in both Vercel SPA rewrites and the standalone Node server):

- `/privacy` — Privacy Policy (Firebase Auth, Firestore, Razorpay processing, data deletion)
- `/terms` — Terms & Conditions (₹69 Annual Pass, 3-device license, manual renewal)
- `/refund-policy` — Cancellation & Refund Policy (7-day technical/duplicate eligibility, 5–7 business day reversal window)
- `/shipping-policy` — Shipping & Digital Delivery Policy (instant digital entitlement, ₹0 physical shipping)
- `/contact` — Merchant & Support Desk (populated from `VITE_MERCHANT_NAME`, `VITE_SUPPORT_EMAIL`, optional `VITE_SUPPORT_PHONE` and `VITE_BUSINESS_ADDRESS`)
