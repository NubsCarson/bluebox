# Running Bluebox Yourself, and Hosting It

Bluebox is MIT-licensed, all of it, including the hosted service. Running it yourself is free and complete. It needs no account and never calls us.

**Where hosting stands:** the hosted service is in `apps/cloud`. It makes phone calls for a person from the browser, copies their voice, sells links, speech and a language model, and takes money for it. All of that works on one computer, with stand-ins for every company behind it. None of it has run against the real ones: see [What has run for real, and what has not](#what-has-run-for-real-and-what-has-not). It is not open and nothing is for sale.

---

## 1. Run it yourself

| | Run it yourself | Let us run it (when it opens) |
| --- | --- | --- |
| Price | Free | 15 minutes of calls free, then $0.09 a minute. Links from $5 a month, top-ups from $10 |
| Account | None | An email address |
| Where sound goes | Stays on your computer, unless you set up a cloud voice | Passes through our service and Cloudflare. A call also goes through Twilio, which keeps its recording, and a copied voice through Cartesia. Speech you send with a key is not stored |
| What is kept of a call | The written turns, on your computer | The number, the task, the written turns and the recording, until you delete the account |
| Fast local voices | Yes, on an Apple Silicon Mac | No. Hosted speech uses a different English voice |
| Copying your own voice | Yes, with consent | Yes, one copy, from your recorded yes |
| Practice calls | Yes | Through a link to your own Bluebox |
| Real calls | Yes, after your yes in your Mac's own window | Yes |
| An address your online agents can reach | You set up your own tunnel | Yes, a link |
| Has to be awake | Your computer | Your computer for a link. Not for calls, hosted speech or thinking |

`bluebox serve` is for one person on their own computer. `bluebox console` opens the Control Panel and hands your browser its key. The Control Panel, the relay and the page that approves an agent answer only that computer, also when a tunnel is in front of it. From outside, an agent reaches `/mcp` and the speech addresses, and only with the token of an agent you approved. A plain TCP tunnel can hide where a visitor comes from, so do not use one. It has no hosted mode and refuses to start with `BLUEBOX_MODE=hosted`.

Two ways to start, both in the [README](../README.md#run-it-yourself): the one-line install in [`scripts/install.sh`](../scripts/install.sh) for a Mac or Linux, and a container with [`compose.yaml`](../compose.yaml). The container publishes its port to `127.0.0.1` only. Real calls through an iPhone need a Mac: on Linux and in the container there are voices and practice calls. The container also has no voices that need an Apple chip, no voice copying, no microphone or loudspeaker and no Mac contacts.

On a Mac with an Apple chip there is also [`Bluebox.app`](../README.md#as-a-mac-app), built from [`apps/mac`](../apps/mac). It is the same Bluebox in a window. It uses the hosted service only if you connect a link or sign in to its language model: see [A key for a program](#a-key-for-a-program-without-copying-one).

---

## 2. The hosted service

### What it sells

Prices are written once, in [`spec/core/plans.md`](../spec/core/plans.md). An item is for sale only when its Stripe price is set and the owner has switched on what it buys.

| Item | Price | What you get |
| --- | ---: | --- |
| Link | $5 a month | One address that lets online agents use the Bluebox on your own computer. 100,000 requests and 10,000 minutes in use a month, then it pauses. A minute counts when an agent uses the link in it |
| Pro | $20 a month | One link, plus $20 to spend each month |
| Top-up | $10 or $25 | Money to spend. No plan needed |
| Scale | $60 a month | Five links, plus $60 to spend. Not for sale yet |
| Top-up | $100 | Not for sale yet |

| Use | Price |
| --- | ---: |
| Speaking | $0.03 for 1,000 letters |
| Listening to a file | $0.006 a minute, counted by the second |
| A phone call | 15 minutes free once, then $0.09 a minute, counted by the second from the moment somebody answers |
| Thinking, tokens the language model reads | $0.40 for a million, counted by the token |
| Thinking, tokens the language model writes | $3.00 for a million, counted by the token |

The two prices for thinking are **a proposal. The owner has not accepted them yet**, and neither the rule that sets aside at most 4 cents for a request. Do not open thinking before that.

Money to spend does not expire. $20 paid shows as $20.

### Rules that are proved

Each of these is written in `spec/` and proved by `pnpm check`.

- **Pay first.** A job that the wallet cannot cover is refused before any work starts. Used money can never pass paid money.
- **Count once.** A payment is known by its Stripe payment id. A message that comes twice, late or in the wrong order changes nothing.
- **Charge only finished work.** The highest price is set aside, the real price is charged after the work succeeds, and the rest goes back.
- **Thinking has a ceiling.** A request sets aside at most 4 cents: one token for each byte it sends, plus the longest answer it allows. It is charged for the tokens the model counted, and never more than was set aside.
- **Refunds and disputes come back out.** An open dispute takes the whole payment out and refuses new work.
- **Limits.** $25 a day for each account, $10 a day until seven days after its first payment, two jobs at the same time, and $50 a day for all customers together until the owner changes it. A job that failed costs the customer nothing, but it counts in those $50, because Cloudflare may bill it. An account with 100 failed jobs on one day waits until the next day. What a link used in a month stays with the account when the link is removed.
- **One switch stops everything.** The next job after it is refused, and nobody new can open an account.
- **A hold stays.** Somebody who deletes an account that is on hold or owes money finds the hold again under the same email.
- **A private voice stays at home.** An agent on a link does not see it and cannot speak with it.
- **Your calls stay at home.** An agent on a link sees only the calls it prepared itself, and never what was said in them. It hears a call only while it runs, when you allowed that.
- **A removed key does nothing any more.** That is also true for a request that began before the key was removed and ended after it.
- **Dialing, copying a voice and reading contacts never pass a link.** A real call still needs your yes in your Mac's own window.
- **Sign-ups start closed.** Only the owner can sign in until sign-ups are opened.
- **A hosted call says what it is.** Its first words say that an AI is calling and that the call is recorded. A recording is kept only when those words were spoken, and only the account that made the call can play it.
- **A hosted call is paid before it starts.** At least one minute must be covered, one call runs at a time, and it ends when its time is used, after 30 minutes at the latest. Free time is given once.
- **Only ordinary numbers in the US and Canada are dialed.** Never an emergency, premium or foreign number.
- **No voice is copied without a recorded yes.** An account holds one copy, and it speaks only for its owner. A visitor's trial copy talks for two minutes, never calls and is then deleted.

`pnpm check` proves these rules about the decisions. It does not prove what Twilio, Cartesia, Anthropic, Stripe or Cloudflare do with them.

### How it is built

One Cloudflare Worker in `apps/cloud`, meant for `cloud.blueboxphone.com`. The public site stays separate, so a fault in the service cannot take the site down.

| Part | Where | What it keeps |
| --- | --- | --- |
| Accounts, keys, projects, wallet lines, orders | D1, [`apps/cloud/migrations`](../apps/cloud/migrations) | Hashes of keys and sessions, never the keys |
| Calls, what was said, copied voices, trials | The same D1 | Number, task, written turns, and the names Twilio and Cartesia gave to a recording and a voice. No sound |
| One object for each link | Durable Object `Box` | The connection, approved agents, this month's counters. No text, no sound |
| One object for each call | Durable Object `CallRoom` | The sound of the call while it runs |
| The phone line and the recordings | Twilio | The recording of each call, until the account is deleted |
| Copied voices | Cartesia | The copy, until its owner deletes it, or two minutes for a trial |
| What Bluebox says next in a call | Anthropic, Claude | It gets the task and the words of the call |
| Cards, invoices, tax, cancelling | Stripe | We never see card numbers |
| Speech and thinking | Cloudflare Workers AI | Nothing after the answer |

The Mac program, the website and the service share one contract, [`packages/core/src/cloud.vibe`](../packages/core/src/cloud.vibe): prices, limits, every browser request with its answer, link messages, and the words for every refusal.

| Address | Who may use it |
| --- | --- |
| `/api/cloud/offer`, `/codes`, `/sessions`, `/passkeys/challenge`, `/passkeys/sign-in` | Anyone |
| `/api/cloud/account`, `/projects`, `/keys`, `/links`, `/asks`, `/wallet`, `/checkout`, `/portal` | A signed-in person, from our own pages only |
| `/api/cloud/calls`, `/calls/<call>/end`, `/calls/<call>/recording`, `/voice` | A signed-in person, for their own calls and voice |
| `/api/cloud/demo`, `/demo/<trial>/say` | Anyone, from our own pages only: the voice trial |
| `/api/cloud/desk` | The owner |
| `/api/cloud/links/claim`, `/link/<link>` | A person's own Bluebox |
| `/api/cloud/keys/code` | A signed-in person, from our own pages only. It gives a code for a program |
| `/api/cloud/keys/claim` | A program on the person's own computer, with that code |
| `/mcp/<link>` and its sign-in pages under `/oauth/<link>` | An agent the person approved |
| `/v1/voices`, `/v1/audio/speech`, `/v1/audio/transcriptions` | A key, see "Hosted speech" below |
| `/v1/models`, `/v1/chat/completions` | A key, see "Hosted thinking" below |
| `/stripe/webhook` | Stripe, checked by signature |
| `/carrier/status/<call>`, `/carrier/recording/<call>` | Twilio, checked by signature |
| `/carrier/stream/<call>` | Twilio, with the secret made for that call |

A payment message from Stripe is only a doorbell. The service checks its signature, reads the payment back from Stripe and stores that answer. The credit comes from our price list, never from the amount in the message, so tax and other currencies cannot become money to spend.

### The database, in order

The files in [`apps/cloud/migrations`](../apps/cloud/migrations) run in the order of their numbers. A published file is never changed or renumbered: a change gets the next number.

| File | What it adds |
| --- | --- |
| `0001_start.sql` | Accounts, sign-in, passkeys, projects, keys, links, the owner's desk, wallets, orders, payments |
| `0002_money.sql` | What is known from Stripe, and notes for the owner |
| `0003_limits.sql` | What a link used in a month, and the mark that recognizes a mailbox again |
| `0004_failed_jobs.sql` | A failed job counts in the day's limit |
| `0005_calls.sql` | Calls, what was said in them, free time, copied voices, and the switch for calls |
| `0006_recordings_demos.sql` | Recordings, and voice trials |
| `0007_thinking.sql` | The switch for thinking, and its lines in the wallet |
| `0008_key_codes.sql` | The codes that give a program its key |
| `0009_safe_calls.sql` | How a call ended, free time for each mailbox, and the day's limit for free calls |
| `0010_notice_played.sql` | Whether the opening words of a call were played |

While the Mac app and the website were on two branches, some of these files had other numbers. A database made from the Mac app branch, or from an early merge, has to be made again.

### Hosted speech

A key is made on `/account`. Send it with each request:

```sh
curl https://cloud.blueboxphone.com/v1/audio/speech -H "Authorization: Bearer YOUR_KEY" \
  -d '{"voice": "luna", "input": "Hello"}' -o hello.wav
curl https://cloud.blueboxphone.com/v1/audio/transcriptions -H "Authorization: Bearer YOUR_KEY" -F file=@hello.wav
```

- **Voices:** asteria, luna, stella, athena, hera, orion, arcas, perseus, angus, orpheus, helios, zeus. All speak English. Names from other services, such as "alloy", do not work.
- **Limits:** up to 2,000 letters in one request, and sound files up to 10 MB.
- **Sound:** WAV only. A file you send must have 16 bits, one or two channels and 8,000 to 48,000 samples a second.

A refusal says which part is wrong.

### Hosted calls

A signed-in person writes a number and a task on `/calls`, and the service makes the call. The rules are in [`spec/core/plans.md`](../spec/core/plans.md), "Story: Call as myself with fifteen minutes free".

- **Time:** each mailbox gets 15 free minutes once, however its address is written. After that a call costs $0.09 a minute from the money paid in. A call needs one minute covered, lasts at most 30 minutes, and one runs at a time. A call that breaks on our side costs nothing.
- **Limits:** one account starts at most ten calls an hour and thirty a day, and rings one number five times a day. All accounts together ring one number twenty times a day. Free calls and voice trials count in the daily limit on `/desk`, at what they cost to buy.
- **Numbers:** ordinary numbers in the United States and Canada. Emergency, premium and short numbers are refused.
- **What it says first:** "Hello, this is an AI assistant calling for a customer. This call is recorded." Every call opens with these words, also in a copied voice. After them it does only the task. It is told never to say that it is a person and never to give card numbers, passwords or codes. It cannot press keys in a phone menu, wait on hold or answer incoming calls.
- **Recordings:** Twilio records each call. Bluebox keeps the recording only for a call whose opening was spoken, and deletes any other at Twilio. Only the person who asked for the call can play it, at `GET /api/cloud/calls/:id/recording`, and deleting the account deletes the recordings at Twilio.
- **Trying a voice without an account:** `/clone-your-voice` copies a visitor's voice from a recording with the same spoken sentence, lets them talk with the copy for two minutes (`POST /api/cloud/demo`, `POST /api/cloud/demo/:id/say`), then deletes the copy at Cartesia. It works only while both calls and sign-ups are open on `/desk`, so opening calls to try them yourself does not open it to visitors. A visitor gets three tries a day and the service two hundred, and it listens to at most a thousand recordings of visitors a day, with a yes in them or not. A copy gives at most twenty answers and never makes a call. It also needs the Cartesia and Anthropic keys.
- **Voices:** the ready-made voices, or a copy of the person's own voice. A copy is made only from a recording that begins with "I agree that Bluebox may copy my voice." and then holds only the words the page gives to read. The person can delete it, and deleting the account deletes it too.
- **How it is built:** Twilio carries the call and sends the sound to a Durable Object for that call. Cloudflare's speech model turns what the other side says into text, Claude chooses the answer, and Cloudflare's voices or Cartesia (for a copied voice) speak it. Twilio's own time limit ends a call when the covered time is used. When Twilio's message about the end is lost, the service asks Twilio for the call's length every five minutes until it knows. "Stop everything" and a hold end running calls.
- **Settings:** `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_FROM_NUMBER`, `ANTHROPIC_API_KEY` and, for copied voices, `CARTESIA_API_KEY`, all as secrets: see [Settings](#settings). Publish with `--speech`, because calls hear and speak through Cloudflare's models. Then open "Calls" on `/desk`, which names what is missing and refuses to open without the first four and the models.

None of this has run against real Twilio, Cartesia, Anthropic or Cloudflare yet. The tests use stand-ins at those addresses.

### Hosted thinking

**The owner has not accepted this service, its two prices or its rules yet.** It is written and tested, and it stays closed.

The language model that plans and speaks a call can run here, paid from the same wallet. The owner switches it on by itself, as `thinkingOpen`. The request and the answer have the shape of OpenAI's chat completions, so a program that speaks to OpenAI needs only another address and key:

```sh
curl https://cloud.blueboxphone.com/v1/chat/completions -H "Authorization: Bearer YOUR_KEY" \
  -d '{"messages": [{"role": "user", "content": "Hello"}], "max_tokens": 200}'
```

- **Model:** one, `@cf/meta/llama-3.3-70b-instruct-fp8-fast` on Cloudflare Workers AI. `GET /v1/models` lists it. Whatever `model` a request names, this one answers. Its name is in one place, [`apps/cloud/src/speech/model.ts`](../apps/cloud/src/speech/model.ts).
- **Takes:** `messages` with the roles system, user, assistant and tool, `max_tokens`, `temperature` from 0 to 2, `tools` of the type function, and `tool_choice` as "auto" or "none". An answer comes whole: there is no streaming.
- **Gives:** `choices[0].message.content`, `choices[0].message.tool_calls` when the model calls a tool, and `usage.prompt_tokens` and `usage.completion_tokens`, which are what is charged.
- **Limits:** a request of up to 64,000 bytes, and an answer of up to 4,096 tokens, or 1,024 when the request does not say.
- **A refusal** is `{"error": "A_CODE", "message": "A sentence"}` with the codes in [`cloud.vibe`](../packages/core/src/cloud.vibe), like every other address here. It is not OpenAI's error shape.

Cloudflare lists this model at $0.293 for a million tokens read and $2.253 for a million written. Our prices are at least 1.32 times that, as for speech.

### A key for a program, without copying one

A program on the person's own computer, such as a Mac app, gets its key this way:

1. A page of ours, where the person is signed in, sends `POST /api/cloud/keys/code` with `{}`, or with a `name` for the key and the `projectId` it belongs to. It needs a sign-in from the last hour. The answer is `{"code": "ABCDE-23456", "expiresAt": 1700000000}`. The page shows the code.
2. The person types the code into the program. The program sends `POST /api/cloud/keys/claim` with `{"code": "ABCDE-23456"}` and gets `{"key": "bbx_key_…"}`.

The code works once, for ten minutes, and a new code ends the one before it. Signing out on every device ends it too. One visitor can try 30 codes an hour. The key is in the list on `/account` like every other and can be removed there at once. No page shows such a code yet: see [What has run for real, and what has not](#what-has-run-for-real-and-what-has-not).

The Mac app takes the code on its tab "Calls for You". It asks `https://cloud.blueboxphone.com`, or the address in `BLUEBOX_CLOUD` when you run a service of your own.

### The pages

[`apps/console`](../apps/console) is built once and served in three places: by `bluebox serve`, on the public site and by the hosted service. A page finds out where it is by asking its own address, following [`spec/console/index.md`](../spec/console/index.md):

- A Bluebox answers: it is a person's own copy. It sells nothing, links to no service and does not ask what is for sale.
- A complete offer answers: it is the hosted service. Only here are there accounts and buying buttons, and only for what is for sale at that moment.
- Neither answers: on our known public addresses it is the public site, with prices and at most one link to the hosted service. Any other address counts as a person's own copy.

| Page | For |
| --- | --- |
| `/#pricing` | The prices, on the front page. The old `/prices` address leads there |
| `/run` | The guide to running it yourself |
| `/sign-in` | Signing in or signing up, with an emailed code or a passkey |
| `/account` | Money left, the stop button, links, agents, keys, charges, passkeys, deleting the account |
| `/calls` | Free and paid minutes left, a new call, the copy of your voice, and past calls with what was said and their recording |
| `/clone-your-voice` | Trying a copy of your own voice for two minutes, without an account |
| `/billing` | The plan, buying, Stripe's own page for cards and cancelling, and the daily limit. Stripe sends people back to `/billing?session=…` |
| `/approve/<ask>` | Allowing or refusing one agent on one link |
| `/desk` | The owner's switches, limits, accounts on hold and notes about things that need a person |
| `/terms`, `/privacy` | Drafts. A lawyer has to read both, and the legal name and support address are missing |

To see all of them without a service, a database or Stripe, run `pnpm --filter @bluebox/console exec vite --mode stand-in`. It uses a small stand-in with invented data. The sign-in code is `ABCD-2345`.

### Settings

All of them are in [`.env.example`](../.env.example). "Secret" means: give it to Cloudflare with `npx wrangler secret put NAME --name bluebox-cloud` after the first publish, never in a file of the project. "Variable" means: add it to the Worker in the Cloudflare dashboard. On your own computer both go into `apps/cloud/.dev.vars`.

| Setting | Kind | Needed for |
| --- | --- | --- |
| `CLOUD_PUBLIC_URL`, `CLOUD_OWNER_EMAIL`, `CLOUD_MAIL_FROM` | Set by the publishing script | Everything |
| `CLOUD_SUPPORT_EMAIL` | Variable | The address customers write to |
| `TURNSTILE_SITE_KEY` | Variable | The robot check. Sign-ups cannot open without both keys |
| `TURNSTILE_SECRET_KEY` | Secret | The robot check |
| `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_FROM_NUMBER` | Secret | Calls. The number must be one of your own Twilio numbers, like +14155550100 |
| `ANTHROPIC_API_KEY` | Secret | Calls and the voice trial |
| `CLOUD_BRAIN_MODEL` | In `wrangler.jsonc`, `claude-haiku-5-5` | Calls and the voice trial. Each publish sets the value from that file |
| `CARTESIA_API_KEY` | Secret | Copied voices and the voice trial. Without it calls use the ready-made voices |
| `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` | Secret | Selling anything |
| `STRIPE_PRICE_LINK_MONTHLY`, `STRIPE_PRICE_PRO_MONTHLY`, `STRIPE_PRICE_TOPUP_10`, `STRIPE_PRICE_TOPUP_25` | Variable | Selling that one thing |
| `STRIPE_PRICE_SCALE_MONTHLY`, `STRIPE_PRICE_TOPUP_100` | Variable | Nothing yet. Both are not for sale |
| `STRIPE_MANAGED_PAYMENTS` | Variable, "yes" or empty | Letting Stripe handle tax and disputes. Stripe must approve it first |
| `CLOUD_STRIPE_API`, `CLOUD_MAIL_API`, `CLOUD_ROBOT_API`, `CLOUD_SPEECH_API`, `CLOUD_CARRIER_API`, `CLOUD_VOICE_API`, `CLOUD_BRAIN_API` | Leave empty | Stand-ins for tests: Stripe, email, the robot check, Cloudflare's models, Twilio, Cartesia and Anthropic |

Speech, listening, thinking and calls also need Cloudflare's models. They are a connection, not a setting: `--speech` adds it, and every publish needs it again. The site itself has three settings when it is built, all optional: `VITE_BLUEBOX_HOSTED_URL`, `VITE_GA_MEASUREMENT_ID` and `VITE_GOOGLE_SITE_VERIFICATION`.

To try real Stripe pages on your own computer, `node scripts/setup-stripe.mjs --local` saves a test key and the price ids in `apps/cloud/.dev.vars`, which git ignores. It never saves a live key there. The stand-in settings accept only an address on `127.0.0.1`. `CLOUD_SPEECH_API` plays the language model too.

### Try all of it on your own computer

```sh
pnpm install --frozen-lockfile
pnpm build
pnpm --filter @bluebox/cloud run try
```

This starts the real service at `http://localhost:5340` and a second page at `http://127.0.0.1:5341` that plays the world outside: the letters with sign-in codes, a Stripe page without a card, refunds and disputes, a pretend computer with its own Bluebox, and an online agent. It has no pretend phone company, so calls and voice copies stay closed there: `pnpm --filter @bluebox/cloud test` tries those. It uses the ports 5340 to 5348. The sign-in page loads Cloudflare's robot check with its published test key, so your browser asks Cloudflare for that script. Nothing else leaves your computer, and everything is deleted when you stop it.

`pnpm --filter @bluebox/cloud run walk` goes the whole way by itself in a browser: sign up, buy, connect a computer, let an agent in, speak, reach the limit, a refund, a dispute, delete the account, come back. It needs a test browser. Get it once with `pnpm --filter @bluebox/cloud exec playwright install chromium`. With `--pictures /full/path/to/a/folder` at the end it saves a picture of every screen, in two sizes, light and dark.

To run only the Worker, with your own settings in `apps/cloud/.dev.vars`:

```sh
pnpm --filter @bluebox/cloud run migrate:local
pnpm --filter @bluebox/cloud run dev:cloud
```

[`wrangler.jsonc`](../apps/cloud/wrangler.jsonc) is for local use only and has no speech or language model in it.

### Put it online

```sh
node scripts/deploy-cloud.mjs --owner you@example.com
```

[This script](../scripts/deploy-cloud.mjs) is a dry run. It builds, checks the pages for private data, lists what it would make, and lets wrangler pack the service without sending it. `--publish` does it, only from the Cloudflare sign-in that you name with `--owner`, and only after you type "publish". That address also becomes the owner of the service. It opens nothing and sets no secret. Calls, voice trials, hosted speech and thinking need `--speech` at every publish. When the service online has the speech and language models, a publish without it is refused, because it would take them away. To run the service for yourself, change the names in `TARGET` at the top.

| What it makes | Cost when nobody uses it |
| --- | ---: |
| Worker `bluebox-cloud` with the pages, and a timer every five minutes | $0 |
| Database `bluebox-cloud` (D1) | $0 |
| Object class `Box` (Durable Objects), one object for each link | $0 |
| Object class `CallRoom` (Durable Objects), one object for each call | $0 |
| With `--speech`: a connection to Workers AI for calls, voice trials, speech and thinking, paid only when used | $0 |
| Address `cloud.blueboxphone.com` with its DNS record and certificate | $0 |

All of it fits in Cloudflare's free plan while only the owner uses it. The owner has one link without a plan, so you need no Stripe to use your own service: open links on `/desk`, then make a link on `/account`. The free plan has two limits that matter: it sends email only to addresses you verified yourself, and it stops a request after 10 milliseconds of computing. We have not measured if that is enough. **Before other people can sign in, the account needs the Workers Paid plan, $5 a month.** It includes 3,000 emails a month. Set a spending limit there too.

**Before the first publish**, in the Cloudflare dashboard: Email Service, Email Sending, Onboard Domain, `blueboxphone.com`. This adds DNS records under `cf-bounce` and, if there is none yet, a DMARC record that tells others to refuse mail that only pretends to come from you. Add your own address as a verified destination.

Then add one rate limiting rule for the zone: Security, Security rules, Rate limiting rules. On the free plan of a zone such a rule can look only at the path, not at the hostname, and there is one rule. Choose "Edit expression" and paste this:

```text
starts_with(http.request.uri.path, "/api/") or starts_with(http.request.uri.path, "/v1/") or starts_with(http.request.uri.path, "/mcp/") or starts_with(http.request.uri.path, "/oauth/") or starts_with(http.request.uri.path, "/link/") or starts_with(http.request.uri.path, "/.well-known/oauth-")
```

When one address sends more than 100 requests in 10 seconds, block it for 10 seconds. The public site has none of these paths. `/stripe/` and `/carrier/` are left out on purpose, because Stripe and Twilio send many messages from few addresses. The service has its own limits, but each request that it refuses still costs a little. This rule stops a flood before it reaches the service.

**After the first publish**, sign in on `/desk` and add a passkey on `/account`. One visitor gets at most 15 codes a day for one address, and all visitors together 45. A browser that signed in before has its own 15, and all such browsers of one mailbox together 45, so strangers cannot use those up. On a new computer, many strangers together could still keep you out for a day. A passkey works then too. A new key, passkey, link, connect command or approved agent, and deleting the account, need a sign-in from the last hour.

**Before you open sign-ups**, make a Turnstile widget in the Cloudflare dashboard for the hostname `cloud.blueboxphone.com`. Add its site key to the Worker as the variable `TURNSTILE_SITE_KEY`, and its secret key as the secret `TURNSTILE_SECRET_KEY`. Without both, `/desk` refuses to open sign-ups, and you can still sign in yourself. From then on everybody who asks for a code passes the check, you too. If Cloudflare does not answer, no code is sent. A passkey still works.

**To sell.** Try it with Stripe's test keys first. While a test key is in, only you can buy and sign-ups cannot open, so nobody gets real speech for a test card. The owner page says "Payments are tests". Before you change to the live keys, delete the test database with `npx wrangler d1 delete bluebox-cloud` and publish again, which makes an empty one. Stripe's test customers do not exist with live keys.

1. Run this and paste your Stripe test key. The key stays hidden:

   ```sh
   node scripts/setup-stripe.mjs --webhook https://cloud.blueboxphone.com --put
   ```

   [This script](../scripts/setup-stripe.mjs) makes what is missing in Stripe: one product with one price for each thing you sell (Link $5 a month, Pro $20 a month, top-ups $10 and $25 once) and the webhook with the messages the service listens to. Run it again and it changes nothing. `--put` hands the two secrets to Cloudflare. It takes only a test key, until you add `--live`.
2. It prints the price ids. The prices must stay the same as in [`spec/core/plans.md`](../spec/core/plans.md), or nobody can buy them.
3. Stripe shows the secret of a webhook only once. If you lost it, delete the webhook in Stripe and run the script again.
4. In the Cloudflare dashboard, add the price ids as variables of the Worker: `STRIPE_PRICE_LINK_MONTHLY`, `STRIPE_PRICE_PRO_MONTHLY`, `STRIPE_PRICE_TOPUP_10`, `STRIPE_PRICE_TOPUP_25`. Leave one out and that thing is not sold. People who already have that plan keep it. To change a price id, write the new one first and keep the old one after a comma. Add `CLOUD_SUPPORT_EMAIL` with the address customers can write to. A later publish keeps all of them.
5. Buy a Link with your own card and give the money back in Stripe. That is the first real proof. For this, open links on `/desk`.
6. In Stripe, open Radar, Rules, and add this rule to block a card that was disputed before. Stripe may ask for its paid Radar plan for a rule of your own:

   ```text
   Block if :dispute_count_on_card_number_all_time: >= 1
   ```

   The service puts an account on hold when Stripe blocks one of its payments. Stripe can be wrong about a card, so look at the note on `/desk` and lift the hold for an honest customer.
7. On `/desk`, open links, calls, speech or thinking, then sign-ups. Calls, hosted speech and thinking also need `--speech` at every publish, which connects Cloudflare's models. For calls, set the Twilio and Anthropic secrets first and call your own phone before anybody else can sign in. `/desk` names what is missing and refuses to open a service that cannot work.
8. Change the texts that say hosting is not open: "What Is Free, and What We Host" and "Hosting" in the [README](../README.md) and "The hosted service" in [`SKILL.md`](../skills/bluebox/SKILL.md).

**When something is wrong:** press "Stop everything" on `/desk`. It refuses all paid work, hangs up all links and lets nobody new in. Money, cards and plans stay as they are. An account on hold can still be charged by Stripe each month, so cancel its plan in Stripe if you do not want it back. `npx wrangler delete --name bluebox-cloud` takes the service offline and keeps the database.

### What has run for real, and what has not

A stand-in is a small program in the tests that answers like the company would, as far as its documents say. Passing with one proves our side, not theirs.

| Part | For real | With stand-ins only |
| --- | --- | --- |
| Local voices and listening | Yes, on Macs with an Apple chip. The times are in [`BENCHMARKS.md`](BENCHMARKS.md) | |
| Sound in and out through BlackHole 2ch | Yes, on a Mac, with nobody called | |
| A real call from a Mac through an iPhone | Not shown. The history of the code tells of fixes to the sound of Mac calls, but the repository holds no record of a whole call | Dialing, talking, hanging up and every way to stop |
| The Mac app | It is built, signed and starts on the Mac that built it. It is not notarized, and there is no download | Call sessions, up to and after the call |
| Calls through your own phone company account | No | SIP against a local peer, and Twilio and Telnyx streams |
| The service on Cloudflare | No. The publishing script did only dry runs | The Worker and its database in workerd, on one computer |
| Hosted calls, recordings and their deletion | No call was ever placed, and nothing recorded, at Twilio | Yes |
| Copied voices and the voice trial | No voice was ever made or deleted at Cartesia | Yes |
| What Bluebox says in a hosted call | Claude was never asked | Yes, with fixed answers |
| Hosted speech, listening and thinking | No model at Cloudflare was ever asked | Yes |
| Payments, refunds, disputes | Nothing was bought at Stripe, also not with test cards | Yes |
| The robot check at sign-up | Only with Cloudflare's published test keys, never with a real widget | Yes |
| Sign-in codes by email | No letter was ever sent | Yes |

So nobody knows yet how fast a hosted call answers, how it sounds, whether it copes with an answering machine, or what a minute really costs. The cost behind the price of a call is an estimate from price lists.

**Still open:**

- How that model takes earlier tool calls and tool results, and whether it always counts its tokens, is not tried. An answer without a token count is treated as failed and costs nothing.
- The pages do not know thinking yet. `/desk` has no switch for it, so the owner opens it with `POST /api/cloud/desk/switch` and `{"name": "thinkingOpen", "on": true}`. The prices on the front page have no row for it, `/account` writes a thinking charge as listening, and no page shows the code for a program.
- The robot check was tried with Cloudflare's published test keys only, never with a real widget. Behind it are limits: for each visitor, for each mailbox (a plus sign or dots in the address do not make a new one), 200 letters a day to new people and 1,000 a day in all. The owner page tells you when a limit for the day is reached.
- A person on hold can still come back with another email address. The Radar rule above catches a card that was disputed. You have to switch it on.
- The passkey check is our own code. Somebody else should review it.
- Link to Pro is the only change of plan that works at once. For any other, people cancel and wait until the paid month ends.
- The terms and the privacy page are drafts.

---

## 3. Publishing the public site

- **Address:** `https://blueboxphone.com`
- **Preview:** `https://bluebox-voice.pages.dev`

> Steps 1 and 2 only build and check on your own machine. Do not run the publishing commands before you have decided to publish.

`apps/console/dist/` holds only files: `index.html`, `/assets/*`, `SKILL.md` in two places, `licenses.txt` with the notices of everything built into the pages, and [`_headers`](../apps/console/public/_headers) with the security headers. `404.html` answers every address that has no page, and [`_redirects`](../apps/console/public/_redirects) sends `/prices` to the prices and opens `/approve/…` addresses.

Set `VITE_BLUEBOX_HOSTED_URL` to the address of the hosted service when you build, and every start button on the public site leads to its sign-in page. It must start with `https://`. Leave it empty while the service is closed: the start buttons then lead to the prices.

The build writes one HTML file for every public page (the front page, a page for each kind of caller under `/for/`, `/clone-your-voice`, the blog and each post), each with its own title, description, canonical address, share picture and structured data, plus `sitemap.xml`, `rss.xml`, `robots.txt` and `llms.txt`. The words live in `apps/console/src/site/content/`. After adding a market or a post, run `node og-images.ts` in `apps/console` to draw its share picture. The same command draws `logo.png`, the logo that search engines show.

To be found and to count visits:

1. Set `VITE_GA_MEASUREMENT_ID` to the Google Analytics 4 id (`G-…`) when you build. Visits are counted only on pages anyone may read, never on account pages, a person's own copy, or a browser that asks not to be tracked. Clicks on a start button arrive as the event `start_click`, and on "Clone your voice" as `clone_click`: mark `start_click` as a key event.
2. In Google Search Console add `blueboxphone.com`, choose the HTML tag, and set its token as `VITE_GOOGLE_SITE_VERIFICATION`. After the site is published, submit `https://blueboxphone.com/sitemap.xml` there, and do the same in Bing Webmaster Tools.
3. Link the Search Console property to the Analytics property, so searches and visits show together.

### Step 1: Build & Dry-Run Verify Locally (`pnpm console:check`)

```sh
pnpm install --frozen-lockfile
pnpm build
pnpm console:check
```

`pnpm console:check` runs [`scripts/verify-console-dist.mjs`](../scripts/verify-console-dist.mjs) (also supports `--json` and `--dir <path>`) to verify `apps/console/dist/` contains `index.html`, `404.html`, `_headers`, `SKILL.md`, `.well-known/agent-skills/bluebox/SKILL.md`, `licenses.txt`, built JS/CSS assets, security/markdown headers, and **0 personal or secret leaks**: no email address (except of the authors in `licenses.txt`), home folder or key. Put your own words, such as a private handle, into `BLUEBOX_PRIVATE_WORDS`, with commas between them, and it looks for those too.

Preview locally without deploying:

```sh
pnpm --filter @bluebox/console exec vite preview --host 127.0.0.1 --port 4173
```

Verify that:
- `http://127.0.0.1:4173/` shows the start page, and its prices show no buying button.
- `http://127.0.0.1:4173/SKILL.md` and `http://127.0.0.1:4173/.well-known/agent-skills/bluebox/SKILL.md` return `text/markdown`.
- `http://127.0.0.1:4173/console` gracefully reports disconnected/offline when no local `bluebox serve` daemon is attached.

### Step 2: Cloudflare Workers Static Assets & Pages (Canonical `blueboxphone.com` · `$0` Staging `bluebox-voice.pages.dev`)

Both read `apps/console/dist/_headers` and `_redirects`. An address without a page gets `404.html` with the status 404: Pages does this because the file is there, and Workers need `not_found_handling = "404-page"`.

**Option A — Direct CLI deploy (run manually only when ready to publish):**

```sh
# 1. Create the Pages project once (skip if already created)
npx wrangler pages project create bluebox-voice --production-branch=main

# 2. Deploy the verified static bundle to the $0 staging host https://bluebox-voice.pages.dev
npx wrangler pages deploy apps/console/dist \
  --project-name=bluebox-voice \
  --branch=main
```

Attach `blueboxphone.com` via a Workers Static Assets custom domain (`routes = [{ pattern = "blueboxphone.com", custom_domain = true }]`) or in **Cloudflare Dashboard → Workers & Pages → `bluebox-voice` → Custom domains**.

Send `www.blueboxphone.com` to `https://blueboxphone.com` with one redirect in the Cloudflare dashboard, because a `_redirects` file cannot redirect one domain to another: **Bulk Redirects**, source `www.blueboxphone.com`, target `https://blueboxphone.com`, status 301, with the query string, subpath matching and the path suffix kept. `www` needs a proxied DNS record and no custom domain of its own. Until then every page still names its `https://blueboxphone.com` address as canonical. Check with `curl -I https://www.blueboxphone.com/blog` (301) and `curl -I https://blueboxphone.com/nope` (404).

**Option B — Cloudflare Pages Git Integration:**
- **Production branch:** `main`
- **Build command:** `pnpm install --frozen-lockfile && pnpm build && pnpm console:check`
- **Build output directory:** `apps/console/dist`
- **Environment variables:** `NODE_VERSION=26.13.0` (match `.nvmrc`)

### Step 3: GitHub Pages Fallback

If hosting the static onboarding site on GitHub Pages (`*.github.io`) instead of Cloudflare Pages:

1. Add an empty `.nojekyll` file inside the publish workflow artifact step so `.well-known/agent-skills/bluebox/SKILL.md` is not ignored by Jekyll. `404.html` is already in the build. GitHub Pages reads neither `_headers` nor `_redirects`:
   ```sh
   touch apps/console/dist/.nojekyll
   ```
2. Publish `apps/console/dist/` using `actions/upload-pages-artifact` + `actions/deploy-pages`.
3. If serving under a repository subpath (for example `/bluebox/`), build with `--base=/bluebox/`; if serving at the canonical apex domain (`blueboxphone.com` with a `CNAME` file), keep the default `/` base path.
