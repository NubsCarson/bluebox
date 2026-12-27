# Bluebox Hosting, Deployment & Editions

Bluebox separates its **100% MIT Self-Hosted Edition** (this repository) from any optional **Managed Hosted Tier** so open-source operators never inherit proprietary billing code, telemetry, or hidden cloud dependencies.

---

## 1. Clean MIT Self-Hosted Edition (This Repository)

Everything in this repository is **100% MIT-licensed** and designed to run locally on your own hardware with **zero telemetry** and **zero mandatory cloud accounts**:

- **Zero Telemetry & Zero Phone-Home:** No analytics beacons, no crash reporters, no license checks, and no outbound network requests unless you explicitly download open model weights (`setup-voice-env.sh`) or configure an optional Carrier SIP trunk / cloud voice fallback.
- **Warm Local Voice OS (`127.0.0.1:4290` / `4291`):** Runs `Paradee-8M`, `Kokoro-82M`, consented `Pocket-TTS` zero-shot cloning, `Phonon-2 MLX`, `Faster-Whisper`, and `FluidAudio Parakeet-v3` behind drop-in Cartesia and OpenAI Audio HTTP/WebSocket APIs.
- **Consent-Gated Agent Phone (`Rehearsal` · `Carrier` · `MacContinuity`):** Zero-dial rehearsals under `LocalSafe`, direct pure-Node RFC 3261 SIP/RTP + Twilio/Telnyx Media Streams under `Carrier`, and zero-fee iPhone Continuity under `MacContinuity` with an atomic `0o600` CoreAudio route lease.
- **Formally Proved Human Airgap (`186 / 186` Dafny 4.11 obligations):** Posture dial (`LocalSafe` / `Supervised` / `LiveAutonomous`), E.164 allowlist, instant Kill Switch, explicit recording & cloning consent, SHA-256-only token storage, and zero secret declassification.
- **Homou CRM & AutoGTM MCP Bridge:** Connects via local `stdio` MCP (`node packages/cli/src/main.ts mcp --stdio` or `pnpm --silent bluebox mcp --stdio`), OAuth 2.1 PKCE `S256` Streamable HTTP (`/mcp`), and the local Console API (`/api/console/*`) while keeping Bluebox as the single source of truth for policy and human confirmation.
- **Static Web Console (`apps/console/dist/`):** Built as a self-contained static SPA with `/SKILL.md` and `/.well-known/agent-skills/bluebox/SKILL.md` emitted directly into `dist/`. Served automatically by `bluebox serve` on `http://127.0.0.1:4290/` (landing + agent deeplinks) and `/console` (Human Airgap Console), and also directly hostable on any static CDN as a public agent-onboarding portal.

---

## 2. Clean Hosted (Stripe-Paid) Tier Architecture

An optional managed **Hosted Edition** is architected strictly as a **separate private overlay/service** deployed outside this MIT repository:

- **Zero Stripe Keys or Billing Code in the MIT Repo:** This repository contains zero Stripe SDKs, zero checkout/webhook handlers, zero license-gating switches, and zero hosted-tenant secrets. Self-hosted users run the exact same MIT core (`@bluebox/core`, `@bluebox/voice`, `@bluebox/phone`, `@bluebox/mcp`, `@bluebox/cli`, `@bluebox/console`).
- **Prepaid Usage Cap + Dispute-Reversal Reserve:**
  - **Prepaid Credit Ledger:** Tenant balances are funded upfront via Stripe Checkout / PaymentIntents in the private billing service, with an atomic per-minute / per-character reservation before carrier SIP or managed GPU synthesis executes. Calls and synthesis hard-stop cleanly at a `$0` available balance so runaway agent loops cannot generate uncapped telephony bills.
  - **Dispute-Reversal Reserve:** A rolling reserve window / percentage holdback separates settled prepaid funds from newly deposited funds (and caps unverified-account PSTN concurrency and destination allowlists) to absorb Stripe chargebacks, carrier fraud, and dispute reversals without exposing the operator.
- **Managed Webhooks, SIP & Telephony Relay:**
  - Dedicated HTTPS webhook ingress for Twilio TwiML, Telnyx TeXML, and bidirectional Media Streams (`WS /api/telephony/stream`) so mobile or serverless agents do not need to maintain local tunnels.
  - Managed Carrier SIP trunk termination & verified caller-ID / A2P compliance isolation per tenant, bridging into either a tenant's self-hosted local Bluebox daemon (over authenticated outbound WebSocket/OAuth 2.1 PKCE) or managed GPU voice workers.
  - Preserves the same `@bluebox/core` formal invariants: E.164 allowlist enforcement, Kill Switch priority, explicit recording/cloning consent, and secret scrubbing.

---

## 3. Dry-Run Static Hosting Recipe for `apps/console/dist/`

> **Dry-run reference only:** Commands below prepare and validate the static build locally. Do **not** execute deploy commands until you intentionally choose to publish.

The built `apps/console/dist/` directory is a pure static bundle containing:
- `index.html` + code-split `/assets/*` (React 19, Effect 4, `agent-deeplinks`, hardware showcase, and `/console` SPA route)
- `SKILL.md` and `.well-known/agent-skills/bluebox/SKILL.md` (emitted by `apps/console/vite.config.ts`)
- `_headers` (copied from `apps/console/public/_headers` for Cloudflare Pages security, immutable asset caching, and `text/markdown` CORS headers on `SKILL.md`)

### Step 1: Build & Verify Locally

```sh
pnpm install --frozen-lockfile
pnpm build
ls -la apps/console/dist apps/console/dist/.well-known/agent-skills/bluebox/SKILL.md
```

Preview locally without deploying:

```sh
pnpm --filter @bluebox/console exec vite preview --host 127.0.0.1 --port 4173
```

Verify that:
- `http://127.0.0.1:4173/` renders the 9 agent deeplinks and hardware showcase.
- `http://127.0.0.1:4173/SKILL.md` and `http://127.0.0.1:4173/.well-known/agent-skills/bluebox/SKILL.md` return `text/markdown`.
- `http://127.0.0.1:4173/console` gracefully reports disconnected/offline when no local `bluebox serve` daemon is attached.

### Step 2: Cloudflare Pages (Recommended — `bluebox-voice.pages.dev` / `bluebox.nubs.site`)

Cloudflare Pages automatically honors `apps/console/dist/_headers` and serves `index.html` for `/console` SPA routes when no `404.html` is present.

**Option A — Direct CLI deploy (run manually when ready to publish):**

```sh
# 1. Create the Pages project once (skip if already created)
npx wrangler pages project create bluebox-voice --production-branch=main

# 2. Deploy the prebuilt static bundle to https://bluebox-voice.pages.dev
npx wrangler pages deploy apps/console/dist \
  --project-name=bluebox-voice \
  --branch=main
```

Then attach custom domain `bluebox.nubs.site` in **Cloudflare Dashboard → Workers & Pages → `bluebox-voice` → Custom domains** (CNAME `bluebox.nubs.site` → `bluebox-voice.pages.dev`).

**Option B — Cloudflare Pages Git Integration:**
- **Production branch:** `main`
- **Build command:** `pnpm install --frozen-lockfile && pnpm build`
- **Build output directory:** `apps/console/dist`
- **Environment variable:** `NODE_VERSION=26.13.0` (or match `.nvmrc`)

### Step 3: GitHub Pages Fallback

If hosting the static onboarding site on GitHub Pages (`*.github.io`) instead of Cloudflare Pages:

1. Because GitHub Pages does not perform SPA fallback automatically for `/console`, copy `apps/console/dist/index.html` to `apps/console/dist/404.html` inside the publish workflow artifact step (and add an empty `.nojekyll` file so `.well-known/agent-skills/bluebox/SKILL.md` is not ignored by Jekyll):
   ```sh
   cp apps/console/dist/index.html apps/console/dist/404.html
   touch apps/console/dist/.nojekyll
   ```
2. Publish `apps/console/dist/` using `actions/upload-pages-artifact` + `actions/deploy-pages` (note: `apps/console/src/App.tsx` automatically detects `*.github.io` via `isStaticPublicHost()` and skips probing `/api/console/snapshot`).
3. If serving under a repository subpath (for example `/bluebox/`), build with `--base=/bluebox/`; if serving at a custom apex/subdomain (for example `bluebox.nubs.site` with a `CNAME` file), keep the default `/` base path.
