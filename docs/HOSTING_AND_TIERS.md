# Running Bluebox Yourself, and Hosting It

Bluebox is MIT-licensed, all of it, including the hosted service. Running it yourself is free and complete. It needs no account and never calls us.

**Where hosting stands:** the hosted service is being built in `apps/cloud`. It is not open. Nothing is for sale, nothing is deployed and no payment has been taken.

---

## 1. Run it yourself

| | Run it yourself | Let us run it (when it opens) |
| --- | --- | --- |
| Price | Free | From $5 a month, or top up from $10 |
| Account | None | An email address |
| Where sound goes | Stays on your computer, unless you set up a cloud voice | Passes through our service and Cloudflare. We do not store it |
| Fast local voices and copying your own voice | Yes, on an Apple Silicon Mac | No. Hosted speech uses a different English voice |
| Practice calls | Yes | Through a link to your own Bluebox |
| Real calls | Yes, after your yes, on your own computer | No |
| An address your online agents can reach | You set up your own tunnel | Yes, a link |
| Has to be awake | Your computer | Your computer for a link. Not for hosted speech |

`bluebox serve` is for one person on their own computer. It has no login for its console, so do not put it on a public address. It has no hosted mode and refuses to start with `BLUEBOX_MODE=hosted`.

---

## 2. The hosted service

### What it sells

Prices are written once, in [`spec/core/plans.md`](../spec/core/plans.md). An item is for sale only when its Stripe price is set and the owner has switched on what it buys.

| Item | Price | What you get |
| --- | ---: | --- |
| Link | $5 a month | One address that lets online agents use the Bluebox on your own computer. 100,000 requests and 10,000 connected minutes a month, then it pauses |
| Pro | $20 a month | One link, plus $20 to spend each month |
| Top-up | $10 or $25 | Money to spend. No plan needed |
| Scale | $60 a month | Five links, plus $60 to spend. Not for sale yet |
| Top-up | $100 | Not for sale yet |

| Use | Price |
| --- | ---: |
| Speaking | $0.03 for 1,000 letters |
| Listening to a file | $0.006 a minute, counted by the second |

Money to spend does not expire. $20 paid shows as $20.

### Rules that are proved

Each of these is written in `spec/` and proved by `pnpm check`.

- **Pay first.** A job that the wallet cannot cover is refused before any work starts. Used money can never pass paid money.
- **Count once.** A payment is known by its Stripe payment id. A message that comes twice, late or in the wrong order changes nothing.
- **Charge only finished work.** The highest price is set aside, the real price is charged after the work succeeds, and the rest goes back.
- **Refunds and disputes come back out.** An open dispute takes the whole payment out and refuses new work.
- **Limits.** $25 a day for each account, $10 a day in its first seven days, two jobs at the same time, and $50 a day for all customers together until the owner changes it.
- **One switch stops everything.** The next job after it is refused.
- **Dialing, copying a voice and reading contacts never pass a link.** A real call still needs your yes on your own computer.
- **Sign-ups start closed.** Only the owner can sign in until sign-ups are opened.

### How it is built

One Cloudflare Worker in `apps/cloud`, meant for `cloud.blueboxphone.com`. The public site stays separate, so a fault in the service cannot take the site down.

| Part | Where | What it keeps |
| --- | --- | --- |
| Accounts, keys, projects, wallet lines, orders | D1, [`apps/cloud/migrations`](../apps/cloud/migrations) | Hashes of keys and sessions, never the keys |
| One object for each link | Durable Object `Box` | The connection, approved agents, this month's counters. No text, no sound |
| Cards, invoices, tax, cancelling | Stripe | We never see card numbers |
| Speech | Cloudflare Workers AI | Nothing after the answer |

The Mac program, the website and the service share one contract, [`packages/core/src/cloud.vibe`](../packages/core/src/cloud.vibe): prices, limits, every browser request with its answer, link messages, and the words for every refusal.

| Address | Who may use it |
| --- | --- |
| `/api/cloud/offer`, `/codes`, `/sessions`, `/passkeys/challenge`, `/passkeys/sign-in` | Anyone |
| `/api/cloud/account`, `/projects`, `/keys`, `/links`, `/asks`, `/wallet`, `/checkout`, `/portal` | A signed-in person, from our own pages only |
| `/api/cloud/desk` | The owner |
| `/api/cloud/links/claim`, `/link/<link>` | A person's own Bluebox |
| `/mcp/<link>` and its sign-in pages under `/oauth/<link>` | An agent the person approved |
| `/v1/voices`, `/v1/audio/speech`, `/v1/audio/transcriptions` | A key |
| `/stripe/webhook` | Stripe, checked by signature |

A payment message from Stripe is only a doorbell. The service checks its signature, reads the payment back from Stripe and stores that answer. The credit comes from our price list, never from the amount in the message, so tax and other currencies cannot become money to spend.

### Settings

All of them are in [`.env.example`](../.env.example) with empty values. The two Stripe secrets are set with `wrangler secret put` by the owner and never written to a file. `CLOUD_STRIPE_API`, `CLOUD_MAIL_API` and `CLOUD_SPEECH_API` are for tests and accept only an address on `127.0.0.1`.

### Run it on your own machine

```sh
pnpm install --frozen-lockfile
pnpm build
pnpm --filter @bluebox/cloud run migrate:local
pnpm --filter @bluebox/cloud run dev:cloud
```

This runs the Worker, the database and the link objects locally. Nothing is deployed and nothing can be charged: [`wrangler.jsonc`](../apps/cloud/wrangler.jsonc) is for local use only and has no speech model in it. Put a stand-in on `127.0.0.1` in `CLOUD_SPEECH_API` to try speech.

---

## 3. Domain Strategy & Dry-Run Static Hosting Recipe (`apps/console/dist/`)

- **Canonical domain:** `https://blueboxphone.com`
- **Staging/preview fallback (`$0` Cloudflare Pages):** `https://bluebox-voice.pages.dev`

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

Cloudflare Workers Static Assets and Cloudflare Pages both honor `apps/console/dist/_headers`, serve `index.html` for `/console` SPA routes (`not_found_handling = "single-page-application"` on Workers, or automatic when no `404.html` is present on Pages), and `apps/console/src/App.tsx` automatically detects `blueboxphone.com`, `*.blueboxphone.com`, `*.pages.dev`, `*.workers.dev`, and `*.github.io` via `isStaticPublicHost()` so static hosts skip probing `/api/console/snapshot`.

**Option A — Direct CLI deploy (run manually only when ready to publish):**

```sh
# 1. Create the Pages project once (skip if already created)
npx wrangler pages project create bluebox-voice --production-branch=main

# 2. Deploy the verified static bundle to the $0 staging host https://bluebox-voice.pages.dev
npx wrangler pages deploy apps/console/dist \
  --project-name=bluebox-voice \
  --branch=main
```

Attach `blueboxphone.com` and `www.blueboxphone.com` via Workers Static Assets custom domains (`routes = [{ pattern = "blueboxphone.com", custom_domain = true }, { pattern = "www.blueboxphone.com", custom_domain = true }]`) or in **Cloudflare Dashboard → Workers & Pages → `bluebox-voice` → Custom domains**.

**Option B — Cloudflare Pages Git Integration:**
- **Production branch:** `main`
- **Build command:** `pnpm install --frozen-lockfile && pnpm build && pnpm console:check`
- **Build output directory:** `apps/console/dist`
- **Environment variables:** `NODE_VERSION=26.13.0` (match `.nvmrc`)

### Step 3: GitHub Pages Fallback

If hosting the static onboarding site on GitHub Pages (`*.github.io`) instead of Cloudflare Pages:

1. Because GitHub Pages does not perform SPA fallback automatically for `/console`, copy `apps/console/dist/index.html` to `apps/console/dist/404.html` inside the publish workflow artifact step (and add an empty `.nojekyll` file so `.well-known/agent-skills/bluebox/SKILL.md` is not ignored by Jekyll):
   ```sh
   cp apps/console/dist/index.html apps/console/dist/404.html
   touch apps/console/dist/.nojekyll
   ```
2. Publish `apps/console/dist/` using `actions/upload-pages-artifact` + `actions/deploy-pages`.
3. If serving under a repository subpath (for example `/bluebox/`), build with `--base=/bluebox/`; if serving at the canonical apex domain (`blueboxphone.com` with a `CNAME` file), keep the default `/` base path.
