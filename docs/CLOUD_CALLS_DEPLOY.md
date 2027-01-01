# Bluebox Cloud Phone V2 — Deploy & Enablement Runbook

This runbook covers deploying and enabling **Cloud Phone V2** (`feat/cloud-calls`, D1 migrations `0020–0029`) safely on top of **Bluebox V1** (`feat/one-bluebox`, `app.blueboxphone.com`, D1 migrations `0001–0017`).

## Safety Guarantees Built In

- **Zero V1 Migration Overlap:** V1 owns `0001–0019` (`0001..0017` currently in `feat/one-bluebox`); Cloud Phone V2 strictly owns `0020–0029` (`0020_cloud_calls.sql`, `0021_phone_auth_and_caller_id.sql`). Every statement is strictly forward-only (`ONLY_ADDS`).
- **Dark-Launch Default (`CLOUD_CALLS_ENABLED="0"`):** Deploying the V2 Worker code leaves all Cloud Phone calling routes gated (`503 NOT_OPEN`) and `desk.calls_open = 0` until explicitly enabled, so V1 Mac + iPhone calling stays 100% unaffected.
- **Per-Call Isolation:** Each active inbound or outbound call runs in its own SQLite-backed Durable Object (`CALLROOM` -> `CallRoom`, migration tag `v2`), allowing 10+ simultaneous inbound and 10+ simultaneous outbound calls with zero audio or state bleed.
- **Product Guarantees:**
  - **No audio recording** stored anywhere (zero recording columns in D1; carrier media streams are live-only).
  - **No AI-first opening** (opens naturally with who it is calling for; discloses truthfully if asked).
  - **`$0` charge on our-side failure** (atomic `cloud_call_ledger` reserve/settle/rollback triggers).
  - **Verified Caller ID + optional `$1/mo` dedicated Bluebox number** (Network-style SMS sign-in auto-verifies personal Caller ID on first login; optional `$1/mo` dedicated Telnyx number enables multi-call inbound answering).

## 1. Local Pre-Flight Dry-Run (Zero Live Deploy, Zero External Spend)

Run the automated dry-run check before touching Cloudflare:

```bash
node scripts/deploy-cloud-calls-dryrun.mjs
```

Pass `--json` for machine-readable CI output. The script strictly runs locally (never invokes `wrangler deploy` or `--remote`) and verifies:

1. `apps/cloud/wrangler.jsonc` bindings (`DB`, `PLACES`, `BOX`, `CALLROOM`, Durable Object migrations `v1` + `v2`, `/carrier/*` worker-first route, `CLOUD_CALLS_ENABLED="0"`, `CLOUD_CARRIER_PRIMARY="telnyx"`).
2. `apps/cloud/src/worker.vibe` exports `CallRoom`.
3. `apps/cloud/migrations/` has contiguous V1 migrations (`0001..0017`) and contiguous `ONLY_ADDS` V2 migrations (`0020`, `0021`) with zero collisions.
4. Real local Wrangler D1 `migrations apply DB` applies all 19 migrations cleanly on an empty database, re-applies idempotently (`No migrations to apply`), passes `PRAGMA foreign_key_check`, leaves `desk.calls_open = 0`, creates all 9 V2 tables, and contains **0** audio recording columns.
5. Client surfaces exist (`apps/console/public/manifest.webmanifest` at `/phone`, `apps/console/src/cloud-phone/`, and `apps/ios/`).

## 2. One-Command Staging / Production Enablement (After V1 `app.blueboxphone.com` Is Live)

Run these steps only after the service owner gives explicit approval to flip Cloud Phone V2 live:

### Step A — Configure Carrier Secrets (Telnyx Primary, Optional Twilio Fallback)

```bash
cd apps/cloud
npx wrangler secret put TELNYX_API_KEY
npx wrangler secret put TELNYX_CONNECTION_ID
npx wrangler secret put TELNYX_PUBLIC_KEY
npx wrangler secret put TELNYX_FROM_NUMBER
```

Optional Twilio fallback secrets (only needed if enabling `twilio` spare carrier):

```bash
npx wrangler secret put TWILIO_ACCOUNT_SID
npx wrangler secret put TWILIO_AUTH_TOKEN
npx wrangler secret put TWILIO_FROM_NUMBER
```

### Step B — Apply Forward-Only D1 Migrations (`0020` & `0021`)

```bash
cd apps/cloud
npx wrangler d1 migrations apply bluebox-cloud --remote
```

### Step C — Dark-Launch Deploy (`CLOUD_CALLS_ENABLED="0"`)

Build the console (includes `/phone` PWA + `manifest.webmanifest`) and Worker, then deploy while keeping `CLOUD_CALLS_ENABLED="0"`:

```bash
pnpm --filter @bluebox/console build
pnpm --filter @bluebox/cloud build
cd apps/cloud && npx wrangler deploy
```

Verify dark-launch safety:
- `GET https://app.blueboxphone.com/phone` renders the gated Cloud Phone V2 preview screen cleanly.
- `GET https://app.blueboxphone.com/api/cloud/calls` returns `503 NOT_OPEN` (gated).
- Existing V1 Mac + iPhone routes continue working identically.

### Step D — Flip Cloud Phone V2 Live

```bash
cd apps/cloud && npx wrangler deploy --var CLOUD_CALLS_ENABLED:1
```

Then configure the Telnyx webhook URL to `https://app.blueboxphone.com/carrier/inbound/telnyx` (and status callbacks automatically target `/carrier/status/telnyx/:id` + Media Streams WS `/carrier/stream/:id`), and open `desk.calls_open = 1` on `https://app.blueboxphone.com/desk`.

## 3. Instant Rollback / Kill Switch

Any of the following immediately halts new Cloud Phone calls without affecting V1 data or migrations:

1. **Instant soft stop (zero redeploy):** Flip `desk.calls_open = 0` or `desk.stopped = 1` in `/desk`.
2. **Feature-flag stop:** Redeploy with `CLOUD_CALLS_ENABLED="0"`:
   ```bash
   cd apps/cloud && npx wrangler deploy --var CLOUD_CALLS_ENABLED:0
   ```
3. Because `0020` and `0021` are strictly `ONLY_ADDS`, rolling the Worker back to V1 (`feat/one-bluebox`) continues running cleanly against the same D1 database with zero schema rollback required.
