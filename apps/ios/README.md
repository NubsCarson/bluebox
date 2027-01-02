# Bluebox Phone (Native SwiftUI iOS App)

Native iOS 17+ SwiftUI app for **Bluebox Cloud Phone**, synced with `apps/cloud` (`GET /v1/health`, Email 6-digit Sign-In, Keychain API Key `/v1/*` auth, real account voices via `GET /api/cloud/voices`, and Apple App Review Guideline 3.1.1 / 3.1.3(b) compliance).

## Screens
- **Sign-In (`PhoneSignInView.swift`):** Email 6-digit code sign-in FIRST (`/api/cloud/codes` + `/api/cloud/sessions`), Keychain-backed API key sign-in + Passkey/Web sign-in sheet (`SFSafariViewController`), optional Phone SMS sign-in shown only when `GET /v1/health` reports `phone_sms_auth: true`, automatic session restore on launch, and a quiet offline preview link.
- **Dialer (`CallComposerView.swift`):** Single-call `Who · What · Go` US dialer (1 active call at a time, US-only validation + full emergency code exclusions), real account cloned voices + ready voices (`Skylar`, `Daniel`, `Jacqueline`, `Gemma`, `Archie`), and clean status handling when Cloud Calls is closed or needs a dedicated line.
- **Live Stage (`LiveCallsView.swift`):** Live call card with real-time transcript polling (`2.5s`), natural opening (never announces AI upfront; honest if asked), `"Not recorded"` badge, human-friendly voice names (resolving provider IDs), inline DTMF keypad, instant red **Hang Up**, and expandable Recent Call transcripts with Copy & Share.
- **Numbers & Account (`NumbersAndPlanView.swift`):** Dedicated US Bluebox line activation/release (including `releasing` status support), carrier-aware Caller ID verification (hidden on Twilio-only accounts), read-only account plan & remaining minutes status (Apple Guideline 3.1.3(b) compliant — no in-app Stripe checkout or pricing CTAs), configurable API Base URL (`https://app.blueboxphone.com` default), and full session Sign Out (`DELETE /api/cloud/sessions` + Keychain/cookie cleanup).

## Build & Test
- SwiftPM unit tests: `swift test`
- iOS Simulator build & unit tests:
  ```bash
  xcodebuild test -project BlueboxPhone.xcodeproj -scheme BlueboxPhone -destination "platform=iOS Simulator,name=iPhone 18 Pro"
  ```
- Release Archive for TestFlight:
  ```bash
  xcodebuild -project BlueboxPhone.xcodeproj -scheme BlueboxPhone -configuration Release -destination "generic/platform=iOS" DEVELOPMENT_TEAM=<TEAM_ID> -allowProvisioningUpdates -archivePath out/BlueboxPhone.xcarchive archive
  ```
