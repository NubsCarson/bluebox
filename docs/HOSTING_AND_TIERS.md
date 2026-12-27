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

Two ways to start, both in the [README](../README.md#run-it-yourself): the one-line install in [`scripts/install.sh`](../scripts/install.sh) for a Mac or Linux, and a container with [`compose.yaml`](../compose.yaml). The container publishes its port to `127.0.0.1` only. It has no iPhone calls, no voices that need an Apple chip, no voice copying, no microphone or loudspeaker and no Mac contacts.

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

### The pages

[`apps/console`](../apps/console) is built once and served in three places: by `bluebox serve`, on the public site and by the hosted service. A page finds out where it is by asking its own address, following [`spec/console/index.md`](../spec/console/index.md):

- A Bluebox answers: it is a person's own copy. It sells nothing, links to no service and does not ask what is for sale.
- A complete offer answers: it is the hosted service. Only here are there accounts and buying buttons, and only for what is for sale at that moment.
- Neither answers: on our known public addresses it is the public site, with prices and at most one link to the hosted service. Any other address counts as a person's own copy.

| Page | For |
| --- | --- |
| `/prices` | Prices, what hosting does not do, and the comparison with running it yourself |
| `/run` | The guide to running it yourself |
| `/sign-in` | Signing in or signing up, with an emailed code or a passkey |
| `/account` | Money left, the stop button, links, agents, keys, charges, passkeys, deleting the account |
| `/billing` | The plan, buying, Stripe's own page for cards and cancelling, and the daily limit. Stripe sends people back to `/billing?session=…` |
| `/approve/<ask>` | Allowing or refusing one agent on one link |
| `/desk` | The owner's switches, limits, accounts on hold and things that need a look |
| `/terms`, `/privacy` | Drafts. A lawyer has to read both, and the legal name and support address are missing |

To see all of them without a service, a database or Stripe, run `pnpm --filter @bluebox/console exec vite --mode stand-in`. It uses a small stand-in with invented data. The sign-in code is `123456`.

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

## 3. Publishing the public site

- **Address:** `https://blueboxphone.com`
- **Preview:** `https://bluebox-voice.pages.dev`

> Steps 1 and 2 only build and check on your own machine. Do not run the publishing commands before you have decided to publish.

`apps/console/dist/` holds only files: `index.html`, `/assets/*`, `SKILL.md` in two places, and [`_headers`](../apps/console/public/_headers) with the security headers. The other pages (`/prices`, `/console` and so on) are the same `index.html`.

Set `VITE_BLUEBOX_HOSTED_URL` to the address of the hosted service when you build, and the prices page shows one link to it. It must start with `https://`. Leave it empty while the service is closed.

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
- `http://127.0.0.1:4173/` shows the start page, and `/prices` shows no buying button.
- `http://127.0.0.1:4173/SKILL.md` and `http://127.0.0.1:4173/.well-known/agent-skills/bluebox/SKILL.md` return `text/markdown`.
- `http://127.0.0.1:4173/console` gracefully reports disconnected/offline when no local `bluebox serve` daemon is attached.

### Step 2: Cloudflare Workers Static Assets & Pages (Canonical `blueboxphone.com` · `$0` Staging `bluebox-voice.pages.dev`)

Both read `apps/console/dist/_headers` and serve `index.html` for the other pages (`not_found_handling = "single-page-application"` on Workers, or automatic on Pages when there is no `404.html`).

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
