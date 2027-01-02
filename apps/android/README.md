# Bluebox Phone (Native Kotlin + Jetpack Compose Android App)

Native Android (API 26+, Kotlin + Jetpack Compose + Material 3) app for **Bluebox Cloud Phone** (`com.blueboxphone.app`), synced directly with `apps/cloud` (`https://app.blueboxphone.com`).

## Features & Real Server Contract Parity
- **Sign-In (`SignInScreen.kt`):**
  - **Email 8-character Sign-In FIRST** (`POST /api/cloud/codes` + `POST /api/cloud/sessions` with `ABCD-2345` codes and `agreed: 2` matching `CLOUD_WORDS_VERSION = 2`), reading `GET /api/cloud/offer` (`signupsOpen` + `mailGoesTo`), backed by an Android Keystore AES-256-GCM encrypted persistent OkHttp cookie jar (`__Host-bluebox`).
  - Unticked-by-default 18+ / Terms / Privacy Policy confirmation with clickable **Terms** and **Privacy Policy** links opened in Custom Tabs (zero pricing/waitlist sign-in pages inside the app).
  - **API Key Sign-In** (`bbx_key_...` encrypted in Android Keystore, verified against the server even when `cloud_calls == false`, routing `/v1/calls` & `/v1/numbers` via `Authorization: Bearer`).
  - Checks `GET /v1/health` on launch and automatically hides the Phone SMS tab whenever `phone_sms_auth == false`.
  - Automatic session restore on launch (with offline retry), `Lifecycle.Event.ON_RESUME` refresh, clean `401 SIGN_IN` session expiry handling, full Sign Out (`DELETE /api/cloud/sessions` + cookie/key wipe), and a subtle bottom offline UI preview link.
- **Dialer (`DialerScreen.kt`):**
  - Explicit **Third-Party AI Disclosure + Opt-In** dialog before the first live call (naming Cerebras, Cartesia, Cloudflare Workers AI / Deepgram, and Telnyx or Twilio).
  - Single-call `Who · What · Go` US dialer (`1` active call at a time, US 50-state + DC + toll-free NANP allowlist matching `spec/cloud/find.md`, rejecting Canadian/Caribbean/territory/premium/emergency codes, Unicode whitespace/dash cleanup, 500-char task cap, empty default caller name, task-only templates in live mode, smart `maxSeconds` cap for balances under 10 minutes).
  - Real `GET /api/cloud/voices` (user cloned voices first, followed by official ready voices `Skylar`, `Daniel`, `Jacqueline`, `Gemma`, `Archie`, mapping `cartesia:*` IDs back to names).
  - Clean `"Cloud Calls Unavailable"` closed-state card when `cloud_calls == false`.
- **Live Stage & Recent Calls (`LiveCallsScreen.kt`):**
  - Live `2.5s` transcript polling + real-time 1s elapsed call clock, natural opening (never announces AI upfront; honest if asked), `"Not recorded"` badge, inline DTMF keypad, retryable red **Hang Up**, 7-day purged call handling, and expandable Recent Calls with full transcript + native Android **Copy** & **Share**.
- **Numbers & Account (`NumbersAndAccountScreen.kt`):**
  - Lists all active, releasing, and pending dedicated US Bluebox lines with explicit confirmation dialogs before activating or permanently releasing a number.
  - Carrier-aware Verified Caller ID form (automatically hidden when active carrier is Twilio, API key auth, or calls closed).
  - **Google Play Billing compliant:** read-only account plan & remaining minutes status (`GET /api/cloud/wallet`) with neutral online guidance — zero checkout calls, zero dollar prices, and zero external purchase links.
  - **In-App Account Deletion (`DELETE /api/cloud/account`):** 2-step destructive confirmation dialog on the Account tab.
- **Deep Links (`AndroidManifest.xml`):**
  - `blueboxphone://call?to=...&task=...`, `blueboxphone://account`, `blueboxphone://numbers`, and confirmation-gated `blueboxphone://auth?key=...` (never silently overwrites an account).

## Build & Test
Requires OpenJDK 21 (or 17+) and `ANDROID_HOME` with Android SDK Platform 36:

```bash
cd apps/android
./gradlew testDebugUnitTest assembleDebug
```

Debug APK output: `apps/android/app/build/outputs/apk/debug/app-debug.apk`
