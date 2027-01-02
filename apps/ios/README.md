# Bluebox Phone (Native iOS · SwiftUI)

Native iOS 17+ SwiftUI client for **Bluebox Cloud Phone** (`com.blueboxphone.app`, v1.0 Build 3).

## Architecture

- **`Sources/BlueboxPhoneCore/`** — Cross-platform Swift core (`BlueboxPhoneCore` SwiftPM library):
  - `PhoneNumberNormalizer.swift`: Exact US-only (50 states + DC + toll-free) area code allowlist mirroring `spec/cloud/find.md:mayBeOffered` & `apps/cloud/src/calls/number.vibe` (rejects emergency short codes `911/988/933/112/999/000/110/118/119`, premium `900`/`976`, Canada, Caribbean, and non-covered US territories; strips Unicode whitespace/NBSP/dashes/direction marks).
  - `BlueboxModels.swift`: Server contract constants (`BlueboxCloudContract.cloudWordsVersion = 2`, `maxTaskLetters = 500`, `1_500` micros/sec reserve), 8-character email sign-in code formatter (`ABCD-2345`), `CloudOfferResponse`, `CloudHealthResponse`, `VoicesView`, `PhoneNumberStatus` (`releasing` + unknown fallback), positional `CallTurn` IDs, 7-day purged `"Older call"` display, dynamic `WalletView.recommendedMaxCallSeconds`, and dual camelCase/snake_case `/v1/calls` decoding.
  - `KeychainTokenStore.swift`: iOS Keychain storage (`kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly`) with fresh-install sentinel wipe so reinstalling clears stale keys.
  - `BlueboxAPIClient.swift`: Strict backend client for `/v1/health`, `/api/cloud/offer`, `/api/cloud/codes`, `/api/cloud/sessions`, `/api/cloud/account`, `DELETE /api/cloud/account`, `DELETE /api/cloud/sessions`, `/api/cloud/voices`, `/api/cloud/wallet` (read-only), `/api/cloud/calls*`, `/v1/calls*`, `/api/cloud/numbers*`, `/v1/numbers*` (65s carrier timeouts).
  - `MultiCallReducer.swift` & `BlueboxStore.swift`: Deterministic state reducer + `@Observable` store supporting session restoration, offline retry, centralized `401 SIGN_IN` sign-out, quiet transient connection indicators, live call clock tracking, retryable Hang Up, Apple Guideline 5.1.2(i) third-party AI disclosure + opt-in, and Apple Guideline 5.1.1(v) permanent account deletion.
- **`Sources/BlueboxPhoneApp/`** — Native iOS SwiftUI app target (`BlueboxPhone`):
  - `PrivacyInfo.xcprivacy`: Apple Required-Reason Privacy Manifest (`UserDefaults` reason `CA92.1` + declared collected data types; `NSPrivacyTracking = false`).
  - `Info.plist`: `blueboxphone://` URL scheme (`call` prefill + `account`/`numbers` navigation only — never imports keys) and `ITSAppUsesNonExemptEncryption = false`.
  - `Views/`: Email 8-character code sign-in (`MUST_AGREE` unticked consent step + clickable Terms & Privacy links + optional Turnstile widget when enabled), Keychain API Key sign-in, single-call US Dialer (`Who · What · Go` with 500-char limit & explicit 5.1.2(i) AI consent sheet), Live Stage (ticking clock, retryable Hang Up, DTMF keypad, expandable transcripts w/ Copy & Share), and Numbers & Account (confirmation-gated dedicated line activation/release supporting up to 2 lines, factual Guideline 3.1.3(f) status, and 2-step permanent Delete Account).
- **`Tests/BlueboxPhoneTests/`** — Unit test suite (`swift test` & Xcode test target) using real `apps/cloud` server response shapes.

## App Store Compliance Summary

- **Guideline 3.1.1 / 3.1.3(f):** Zero in-app checkout endpoints, zero dollar prices, zero external purchase links or CTAs — factual current-state account status only.
- **Guideline 5.1.1(i):** Clickable Privacy Policy and Terms links on both Sign-In and Account screens.
- **Guideline 5.1.1(v):** Two-step permanent **Delete Account** flow in the Account tab calling `DELETE /api/cloud/account`.
- **Guideline 5.1.2(i):** Explicit plain-English Third-Party AI Disclosure & Opt-In modal (naming Cerebras, Cartesia, Cloudflare Workers AI / Deepgram, and Telnyx / Twilio) before placing the first live call.
- **Privacy Manifest:** `PrivacyInfo.xcprivacy` bundled in `BlueboxPhone.app` resources declaring `UserDefaults` (`CA92.1`) and non-tracking data collection.

## Building & Testing

```bash
# Core unit tests (SwiftPM)
swift test --package-path apps/ios

# iOS Simulator build (no simulator launch required)
xcodebuild -project apps/ios/BlueboxPhone.xcodeproj \
  -scheme BlueboxPhone \
  -configuration Debug \
  -destination "generic/platform=iOS Simulator" \
  CODE_SIGNING_ALLOWED=NO \
  build
```

> Note: `DEVELOPMENT_TEAM` is intentionally empty (`""`) in the committed Xcode project. Pass `DEVELOPMENT_TEAM=<YOUR_TEAM_ID>` on the `xcodebuild` command line when archiving for TestFlight or App Store distribution.
