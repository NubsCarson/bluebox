# Bluebox Hosting, Domains & Env-Gated Billing

Bluebox is **100% MIT-licensed** and ships **local-first by default** (`BLUEBOX_MODE=local`) with an optional, strictly environment-gated hosted billing & cost-safety layer (`BLUEBOX_MODE=hosted`) right inside the open-source codebase — with **zero secrets in git**, **zero mandatory cloud accounts**, and **zero Stripe keys required in local mode**.

---

## 1. Local-First Default (`BLUEBOX_MODE=local`)

When `BLUEBOX_MODE` is unset or set to `local` (the default):

- **Zero Stripe Keys & Zero Cloud Calls:** No Stripe keys are required, no outbound billing calls are made, `POST /api/billing/webhooks/stripe` returns `404` (`hosted_mode_disabled`), and hosted-only metered operations are refused fail-closed.
- **Zero Telemetry & Zero Phone-Home:** No analytics beacons, no crash reporters, no license checks, and no outbound network requests unless you explicitly download open model weights (`setup-voice-env.sh`) or configure an optional BYO Carrier SIP trunk / cloud voice fallback.
- **Warm Local Voice OS (`127.0.0.1:4290` / `4291`):** Runs `Paradee-8M`, `Kokoro-82M`, consented `Pocket-TTS` zero-shot cloning, `Phonon-2 MLX`, `Faster-Whisper`, and `FluidAudio Parakeet-v3` behind drop-in Cartesia and OpenAI Audio HTTP/WebSocket APIs.
- **Consent-Gated Agent Phone (`Rehearsal` · `Carrier` · `MacContinuity`):** Zero-dial rehearsals under `LocalSafe`, direct pure-Node RFC 3261 SIP/RTP + Twilio/Telnyx Media Streams under `Carrier`, and zero-fee iPhone Continuity under `MacContinuity` with an atomic `0o600` CoreAudio route lease.
- **Formally Proved Human Airgap (`186 / 186` Dafny 4.11 obligations):** Posture dial (`LocalSafe` / `Supervised` / `LiveAutonomous`), E.164 allowlist, instant Kill Switch, explicit recording & cloning consent, SHA-256-only token storage, and zero secret declassification.
- **Homou CRM & AutoGTM MCP Bridge:** Connects via local `stdio` MCP (`node packages/cli/src/main.ts mcp --stdio` or `pnpm --silent bluebox mcp --stdio`), OAuth 2.1 PKCE `S256` Streamable HTTP (`/mcp`), and the local Console API (`/api/console/*`) while keeping Bluebox as the single source of truth for policy and human confirmation.
- **Static Web Console (`apps/console/dist/`):** Built as a self-contained static SPA with `/SKILL.md` and `/.well-known/agent-skills/bluebox/SKILL.md` emitted directly into `dist/`. Served automatically by `bluebox serve` on `http://127.0.0.1:4290/` and `/console` (opened with `bluebox console`), and directly hostable on any static CDN.

---

## 2. Opt-In Env-Gated Hosted Billing (`BLUEBOX_MODE=hosted`)

Operators running a managed hosted deployment can opt in strictly via private environment variables (documented with empty values in [`.env.example`](../.env.example); never commit `.env` or live keys):

### Transparent Dollars-Only Plans & Rollover Top-Ups

| Tier / Pack | Price (USD) | Billing Model | Included Usage / Behavior |
| --- | ---: | --- | --- |
| **Free Local** (`free-local`) | `$0` | Local-first (`BLUEBOX_MODE=local`) | Unlimited local Voice OS, Rehearsal, MacContinuity, BYO Carrier SIP; zero Stripe keys |
| **Pro** (`pro`) | `$20/mo` | Hosted (`STRIPE_PRICE_PRO_MONTHLY`) | `$20.00` included hosted voice/telephony usage, managed HTTPS webhooks/relay, up to 2 concurrent hosted calls |
| **Scale** (`scale`) | `$60/mo` | Hosted (`STRIPE_PRICE_SCALE_MONTHLY`) | `$60.00` included hosted voice/telephony usage, dedicated caller-ID/A2P isolation, up to 10 concurrent hosted calls |
| **Top-Up `$10`** (`topup-10`) | `$10` | One-time (`STRIPE_PRICE_TOPUP_10`) | Non-expiring rollover voice & telephony balance |
| **Top-Up `$25`** (`topup-25`) | `$25` | One-time (`STRIPE_PRICE_TOPUP_25`) | Non-expiring rollover voice & telephony balance |
| **Top-Up `$100`** (`topup-100`) | `$100` | One-time (`STRIPE_PRICE_TOPUP_100`) | Non-expiring rollover voice & telephony balance |

Inspect plans and offline readiness anytime with zero network calls:

```sh
pnpm bluebox billing plans --json
pnpm bluebox billing status --json
pnpm bluebox billing check --json
```

### Hard Cost-Safety & Abuse Guardrails

Implemented in `@bluebox/core` (`packages/core/src/billing.vibe`) and enforced at runtime in `@bluebox/cli` (`packages/cli/src/billing.ts`):

- **`ENFORCE_NET_INFLOW_POOL` (fail-closed default: `true`):** Hosted TTS, STT, telephony, and relay operations require positive prepaid net-inflow funding (`settledInflow - refundedAndDisputed - disputeReserve - spent`). When spendable balance is `<= 0` or below estimated cost, new hosted spend is rejected cleanly.
- **Dispute-Reversal Reserve Buffer (`BLUEBOX_DISPUTE_RESERVE_BPS=1500`, `BLUEBOX_DISPUTE_RESERVE_MIN_CENTS=0`):** Holds a configurable percentage reserve (default `15%`, rounded up to the nearest cent) and optional flat floor out of settled inflows to absorb Stripe chargebacks, refunds, and dispute reversals. When a dispute or refund pushes net balance after reserve to `<= 0`, hosted spend stops immediately (`DISPUTE_RESERVE_BREACHED` / `NET_INFLOW_POOL_EXHAUSTED`).
- **`PROJECT_DAILY_SPEND_CAP_CENTS` (fail-closed default: `2500` = `$25.00/day`):** Hard per-project UTC-day spend ceiling preventing runaway agent loops from draining balances. Zero or malformed values fail closed.
- **`GLOBAL_AI_KILL_SWITCH` (default: `false`):** Emergency master switch that immediately halts all hosted AI and telephony spend (`GLOBAL_AI_KILL_SWITCH_ACTIVE`) without disrupting local-only operations.
- **Fail-Closed Credentials Check:** Enabling `BLUEBOX_MODE=hosted` without both `STRIPE_SECRET_KEY` and `STRIPE_WEBHOOK_SECRET` refuses hosted spend (`HOSTED_BILLING_MISCONFIGURED`) and returns HTTP `503` on the webhook ingress.
- **Strict Offline Stripe Webhook Verification (`POST /api/billing/webhooks/stripe`):** Verifies `Stripe-Signature` (`t=<unix>,v1=<hex>`) using pure Node 26 `node:crypto` HMAC-SHA256 + `crypto.timingSafeEqual` with configurable timestamp replay tolerance (`STRIPE_WEBHOOK_TOLERANCE_SECONDS=300`), 256 KiB payload limit, and strict event-ID idempotency — with zero Stripe SDK dependency and zero live HTTP calls in tests.
- **Preserved Formal Airgap:** Hosted deployments preserve the exact same `@bluebox/core` formal invariants: E.164 allowlist enforcement, Kill Switch priority, explicit recording/cloning consent, and secret scrubbing (`scrubSecrets` also redacts Stripe API and webhook secrets).

---

## 3. Domain Strategy & Dry-Run Static Hosting Recipe (`apps/console/dist/`)

- **Canonical domain:** `https://blueboxphone.com` (configurable via `BLUEBOX_PUBLIC_URL`)
- **Staging/preview fallback (`$0` Cloudflare Pages):** `https://bluebox-voice.pages.dev` (`BLUEBOX_STAGING_URL`)

> **Dry-run reference only:** Commands below build and verify the static bundle locally. Do **not** execute deploy commands until you intentionally choose to publish.

The built `apps/console/dist/` directory is a pure static bundle containing:
- `index.html` (with canonical `https://blueboxphone.com/` metadata) + code-split `/assets/*` (React 19, Effect 4, `agent-deeplinks`, hardware showcase, and `/console` SPA route)
- `SKILL.md` and `.well-known/agent-skills/bluebox/SKILL.md` (emitted by `apps/console/vite.config.ts`)
- `_headers` (copied from `apps/console/public/_headers` for Cloudflare Pages security, immutable asset caching, and `text/markdown` CORS headers on `SKILL.md`)

### Step 1: Build & Dry-Run Verify Locally (`pnpm console:check`)

```sh
pnpm install --frozen-lockfile
pnpm build
pnpm console:check
```

`pnpm console:check` runs [`scripts/verify-console-dist.mjs`](../scripts/verify-console-dist.mjs) (also supports `--json` and `--dir <path>`) to verify `apps/console/dist/` contains `index.html`, `_headers`, `SKILL.md`, `.well-known/agent-skills/bluebox/SKILL.md`, built JS/CSS assets, security/markdown headers, and **0 personal or secret leaks**.

Preview locally without deploying:

```sh
pnpm --filter @bluebox/console exec vite preview --host 127.0.0.1 --port 4173
```

Verify that:
- `http://127.0.0.1:4173/` renders the 9 agent deeplinks and hardware showcase.
- `http://127.0.0.1:4173/SKILL.md` and `http://127.0.0.1:4173/.well-known/agent-skills/bluebox/SKILL.md` return `text/markdown`.
- `http://127.0.0.1:4173/console` gracefully reports disconnected/offline when no local `bluebox serve` daemon is attached.

### Step 2: Cloudflare Workers Static Assets & Pages (Canonical `blueboxphone.com` · `$0` Staging `bluebox-voice.pages.dev`)

Cloudflare Workers Static Assets and Cloudflare Pages both honor `apps/console/dist/_headers`, serve `index.html` for `/console` SPA routes (`not_found_handling = "single-page-application"` on Workers, or automatic when no `404.html` is present on Pages), and `apps/console/src/App.tsx` automatically detects `blueboxphone.com`, `*.blueboxphone.com`, `*.pages.dev`, `*.workers.dev`, and `*.github.io` via `isStaticPublicHost()` so static hosts skip probing `/health`.

**Option A — Direct CLI deploy (run manually only when ready to publish):**

```sh
# 1. Create the Pages project once (skip if already created)
npx wrangler pages project create bluebox-voice --production-branch=main

# 2. Deploy the verified static bundle to the $0 staging host https://bluebox-voice.pages.dev
npx wrangler pages deploy apps/console/dist \
  --project-name=bluebox-voice \
  --branch=main
```

Attach `blueboxphone.com` and `www.blueboxphone.com` via Workers Static Assets custom domains (`routes = [{ pattern = "blueboxphone.com", custom_domain = true }, { pattern = "www.blueboxphone.com", custom_domain = true }]`) or in **Cloudflare Dashboard → Workers & Pages → `bluebox-voice` → Custom domains**, and set `BLUEBOX_PUBLIC_URL=https://blueboxphone.com` in your private deployment environment.

**Option B — Cloudflare Pages Git Integration:**
- **Production branch:** `main`
- **Build command:** `pnpm install --frozen-lockfile && pnpm build && pnpm console:check`
- **Build output directory:** `apps/console/dist`
- **Environment variables:** `NODE_VERSION=26.13.0` (match `.nvmrc`), `BLUEBOX_PUBLIC_URL=https://blueboxphone.com`

### Step 3: GitHub Pages Fallback

If hosting the static onboarding site on GitHub Pages (`*.github.io`) instead of Cloudflare Pages:

1. Because GitHub Pages does not perform SPA fallback automatically for `/console`, copy `apps/console/dist/index.html` to `apps/console/dist/404.html` inside the publish workflow artifact step (and add an empty `.nojekyll` file so `.well-known/agent-skills/bluebox/SKILL.md` is not ignored by Jekyll):
   ```sh
   cp apps/console/dist/index.html apps/console/dist/404.html
   touch apps/console/dist/.nojekyll
   ```
2. Publish `apps/console/dist/` using `actions/upload-pages-artifact` + `actions/deploy-pages`.
3. If serving under a repository subpath (for example `/bluebox/`), build with `--base=/bluebox/`; if serving at the canonical apex domain (`blueboxphone.com` with a `CNAME` file), keep the default `/` base path.
