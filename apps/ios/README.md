# Bluebox Phone (`apps/ios` — Native SwiftUI iOS App)

Native iOS 17+ SwiftUI app for **Bluebox Cloud Phone V2**, matching the verified `0020` & `0021` Cloud Phone backend endpoints in `apps/cloud/`.

## Backend Endpoints (`0020` & `0021`)

- **Phone-Number SMS Sign-In & Auto-Verified Caller ID (`0021` — `apps/cloud/src/access/phone-auth.vibe`):**
  - `POST /api/cloud/auth/phone/start` — send 6-digit SMS code to US/Canada number
  - `POST /api/cloud/auth/phone/verify` — verify 6-digit code, issue session cookie, and automatically activate `verified_caller_id` (`verifiedCallerIdReady`) + single free call eligibility
- **Multi-Call Cloud Phone Engine (`0020` — `apps/cloud/src/calls/calls.vibe`):**
  - `GET /api/cloud/calls` — live multi-call snapshot (simultaneous inbound + outbound calls and wallet summary)
  - `POST /api/cloud/calls` — place outbound call (supports launching multiple parallel calls concurrently)
  - `POST /api/cloud/calls/:id/end` — hang up active call immediately
  - `POST /api/cloud/calls/:id/dtmf` — send in-call DTMF keypresses (`0-9`, `*`, `#`)
  - `GET /api/cloud/numbers` — list verified personal Caller IDs and dedicated `$1/mo` Bluebox numbers
  - `POST /api/cloud/numbers/dedicated` — provision dedicated `$1/mo` Bluebox number for 10+ simultaneous inbound callers
  - `DELETE /api/cloud/numbers/:id` — release dedicated number
- **Single Plan & Optional Auto-Refill (`apps/cloud/src/money/calls.vibe`):**
  - `GET /api/cloud/wallet` — `$9.99/mo` single plan + balance + auto-refill status
  - `POST /api/cloud/wallet/keep-going` — toggle OFF-by-default `$10` auto-refill + monthly cap

## Screens

- **`PhoneSignInView.swift`:** Network-style SMS sign-in unlocking Verified Caller ID, plus an offline **Demo Mode** toggle/preview so every screen works immediately before live DNS cutover.
- **`CallComposerView.swift`:** `Who · What · Go` dialer with quick presets (including 3 parallel calls), voice picker (`Skylar`, `Jacqueline`, `Gemma`, `Daniel`, `Archie`, or `Your Voice`), and multi-number parallel batching.
- **`LiveCallsView.swift`:** Simultaneous inbound + outbound multi-call stage, live transcript bubbles with natural openings (NO AI-first opening), explicit `"Not recorded"` badge, inline DTMF keypad, and instant `#d3271a` Hang Up controls.
- **`NumbersAndPlanView.swift`:** Verified Caller ID badge, optional `$1/mo` dedicated Bluebox number toggle, `$9.99/mo` single plan + `$10/$25/$100` top-ups, OFF-by-default `$10` Auto-Refill switch, and configurable API Base URL (`https://app.blueboxphone.com` default).

## Build, Test & Ad Hoc OTA Deploy

Run Xcode/Swift commands on macOS from `apps/ios/`:

```bash
# SwiftPM unit tests (15/15)
swift test

# iOS Simulator build & unit tests
xcodebuild test \
  -project BlueboxPhone.xcodeproj \
  -scheme BlueboxPhone \
  -destination "platform=iOS Simulator,name=iPhone 18 Pro"

# Optional Ad Hoc sign & publish via local OTA build script
"${IOS_OTA_SCRIPT:-./scripts/ota-build.sh}" \
  --bootstrap \
  --project BlueboxPhone.xcodeproj \
  --scheme BlueboxPhone \
  --slug bluebox \
  --title "Bluebox Phone" \
  --bundle-id "${APP_BUNDLE_ID:-com.blueboxphone.app}" \
  --team-id "${APPLE_TEAM_ID}"
```
