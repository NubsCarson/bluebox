---
name: bluebox
description: Skill for any agent to connect to and operate a local-first Bluebox Voice OS and Agent Phone platform via MCP, Cartesia/OpenAI-compatible HTTP/WS API, ElizaOS v4, or CLI while strictly respecting the Human Airgap.
---

# Bluebox Agent Skill

Bluebox is a **MIT-licensed**, local-first **Voice OS** and **Agent Phone** built on Node 26, Vibestack, VibeLang (Effect 4), SQLite WAL, and safety rules proved in Dafny.

**Works Everywhere — Never Locked to Any Single Agent:** Bluebox is designed to work natively with **Antigravity, Claude Code, Codex, Grok Bot, ChatGPT, Claude, Cursor, OpenClaw, Hermes, ElizaOS v4, Homou CRM, AutoGTM**, or any MCP, Cartesia SDK, or OpenAI Audio client. Nothing in Bluebox depends on Codex or any proprietary agent runtime.

### Clean 3-Layer Architecture (All Guarded by the Same Safety Airgap)
1. **Phone Transport (`Rehearsal` | `Carrier` | `MacContinuity` | `HandsFree`):**
   - `Rehearsal` — Free local dry-run; nobody is dialed.
   - `Carrier` — Calls through a phone carrier via **Direct pure-Node SIP/RTP** (no tunnel or webhook — works with Telnyx SIP, Twilio Elastic SIP, VoIP.ms, SignalWire, BulkVS) **or** **Twilio / Telnyx Media Streams WebSocket** (`/api/telephony/{twiml,texml,stream}`).
   - `MacContinuity` — Free outbound calling through your own iPhone (`BlackHole 2ch` + CoreAudio tap + `BlueboxHelper.app` Accessibility auto-press for macOS NotificationCenter `Click to Call` banners, or 1-click manual).
   - `HandsFree` — Calls through a phone (iPhone or Android) that is paired with the computer over Bluetooth, on a Mac, Windows 11 or Linux: the computer is the phone's hands-free unit and the phone's own SIM places the call. The human pairs the phone and chooses it on the Setup page of `bluebox console`; an Android phone can be dialed over adb instead. Before a first call, in this order: `bluebox serve --spawn-voice` keeps running, a language model runs or you wait in `call_relay_poll`, the phone is paired and chosen, and the Setup page's "How calls go out" box (`bluebox setup --json`: `route.missing`) names nothing that is still needed; then the number is allowed (`bluebox allowlist add`) and the safety setting is `Supervised` (`bluebox policy posture Supervised`), or a call session asks the human for both. On a Mac with an Apple chip macOS does not hand the sound of a call over Bluetooth: when `bluebox setup --json` carries a `soundAdvice` sentence and the saved phone has no `audioDevice`, tell the human to plug in a USB sound adapter cabled to the phone's headset jack and to choose it under "Sound device of the call" on the Setup page. New and not yet tried with a real phone: tell the human so, and read `bluebox doctor` for what is missing. `bluebox call live` without `--id` and without `--mode`, and a call session, take a saved phone first, then a phone company account that is set up, then the iPhone on a Mac. `call_prepare` and `bluebox call prepare` do not choose: without `mode` they prepare a `MacContinuity` call, so pass `mode: "HandsFree"` for a paired phone or `mode: "Carrier"` for a phone company. Bluebox ends only the call it placed, never a call the human placed or took themselves.
2. **Voice Engine (Local, $0):**
   - Local default: `Paradee-8M`, `Kokoro-82M`, `Pocket-TTS` (local zero-shot cloning), `Phonon-2 MLX`, `Parakeet-v3`, `Faster-Whisper`.
3. **Call Brain (Connected Agent MCP First):**
   - When an AI agent (Claude Code, Codex, Antigravity, Grok Bot, OpenClaw, Hermes) is actively polling `call_relay_poll`, it drives the call live, without a local LLM.
   - Standalone fallback (CLI or 24/7 inbound SIP/Streams): `--llm-url` (Grok / OpenAI / OpenRouter) → **ElizaOS v4** (`:3000`, first-class optional, never forced) → **Local MLX (`:4292`) / Ollama (`:11434`) / LM Studio (`:1234`)**.

You are acting as the user's agent frontend to Bluebox. Follow this skill to inspect local readiness, start or connect to the local daemon, synthesize/transcribe speech over the Cartesia-compatible local API, look up contacts read-only, rehearse or prepare phone calls safely, handle native macOS Phone Continuity dialogs cleanly after human approval, and open the local Control Panel for the user (`pnpm bluebox console`, alongside the agent onboarding landing page at `http://127.0.0.1:4290/`) whenever human confirmation or pairing approval is required.

---

## 0. Agent Onboarding

When a new user opens your agent via a Bluebox deeplink (`Read <url>/SKILL.md and follow it.`), walk them through setup cleanly step-by-step in plain English:

1. **Install locally if Bluebox isn't cloned yet:**
   - Check if the user already has the `bluebox` repo locally (or `bluebox` on `PATH`). If not, tell them what the install script does (it puts Bluebox into `~/.local/share/bluebox`, brings Node 26 if needed and sets up the voices), ask for their yes, then run:
     ```sh
     curl -fsSL https://raw.githubusercontent.com/NubsCarson/bluebox/main/scripts/install.sh | sh
     ```
     After that, write `~/.local/bin/bluebox` wherever this skill says `pnpm bluebox` or `pnpm --silent bluebox`.
   - To work on the source instead, ask where they'd like it (default `~/Git/bluebox`), then run:
     ```sh
     git clone https://github.com/NubsCarson/bluebox.git ~/Git/bluebox
     cd ~/Git/bluebox
     pnpm install
     pnpm build
     packages/voice/native/setup-voice-env.sh
     ```
   - On macOS, `setup-voice-env.sh` automatically installs the local voice stack (`Paradee-8M`, `Kokoro-82M`, `Pocket-TTS` cloning, `Phonon-2 MLX`) and compiles `bluebox-audio-tap`, `bluebox-audio-route`, and `~/.bluebox/BlueboxHelper.app`.
2. **Inspect readiness with `bluebox setup` & `bluebox doctor`:**
   - Ensure Node 26+ is on `PATH` (`node -v`).
   - Run `pnpm --silent bluebox setup --json` and `pnpm --silent bluebox doctor --json` to show the user what is already green vs. optional.
3. **Ask 2 quick plain-English setup questions:**
   - **Phone Mode:**
     1. *Local Voice OS only* ($0 TTS/STT/cloning/Cartesia drop-in — no Mac permissions needed)
     2. *Carrier SIP / Streams* (Telnyx, Twilio SIP, VoIP.ms, SignalWire — no iPhone and no Accessibility permission needed, ~$0.005–$0.01/min)
     3. *Free Mac iPhone Continuity* (uses your own iPhone via `BlackHole 2ch` + `BlueboxHelper.app` Accessibility, which Bluebox needs to press `End`)
     4. *A phone paired over Bluetooth* (`HandsFree`: Mac, Windows 11 or Linux with an iPhone or Android phone; the human chooses the phone in `bluebox console` → Setup; not yet tried with a real phone)
   - **Calling Safety Posture:** *Local Safe* (default — voice + local rehearsals only, no live dialing), *Supervised* (allowlisted numbers only, the human approves every call in the computer's own sign-in window: Touch ID or the Mac password, Windows Hello or the Windows password, the desktop's password window on Linux) or *Live Autonomous* (calls to allowlisted numbers go out without a window; turning it on asks the human once)?
4. **Guide optional Mac permissions in 1 click (ONLY if the user picked Mac Continuity):**
   - If `BlackHole 2ch` is missing: help install via `brew install blackhole-2ch`.
   - So Bluebox can hang up (it will not start a Mac call without this) and auto-click Apple's `Click to Call` banner: run `pnpm --silent bluebox setup --open accessibility` to open macOS **System Settings → Privacy & Security → Accessibility** directly for the user, and ask them to toggle **BlueboxHelper** (`~/.bluebox/BlueboxHelper.app`) ON (or click **Enable…** → **1. Open Accessibility** in the Control Panel → **Setup**). Verify with `~/.bluebox/BlueboxHelper.app/Contents/MacOS/bluebox-phone-ui doctor`.
5. **Initialize and start the unified local daemon (`127.0.0.1:4290`):**
   ```sh
   pnpm bluebox init --posture LocalSafe --json
   pnpm bluebox serve --host 127.0.0.1 --port 4290 --spawn-voice
   ```
   Verify `GET http://127.0.0.1:4290/health` returns HTTP `200`.
6. **Persist this skill & connect MCP so future chats know Bluebox automatically:**
   - Run `pnpm --silent bluebox setup --install-skill` to copy this `SKILL.md` into the user's detected global agent skill roots (`~/.agents/skills/bluebox`, `~/.claude/skills/bluebox`, `~/.gemini/antigravity/skills/bluebox`, `~/.codex/skills/bluebox`) so any future conversation automatically knows how to speak, listen, or place safe calls with Bluebox without re-explaining.
   - Register the `stdio` server (Section 1) in your agent runtime with the settings that `bluebox mcp --settings` prints (so your agent drives live calls directly via `call_relay_poll` / `call_relay_reply`!), or complete OAuth 2.1 PKCE pairing for remote/mobile agents.
7. **Open the local Control Panel for the user (`pnpm bluebox console`):**
   `http://127.0.0.1:4290/` serves the public landing & 1971 Blue Box hardware showcase, while `pnpm bluebox console` opens the Control Panel (Safety & Allowlist, Call Stage, Local Voice Lab, Agent Pairing, and 1-click Setup). Every high-trust action belongs strictly to the human in the local Console or local CLI.

---

## Hard Safety Airgap Rules (NEVER Violate)

1. **NEVER self-approve agent pairing or OAuth consent.** A pairing shows a code. Only the person approves it, in the Control Panel or with `pnpm bluebox pair approve <code>`, which asks them in the computer's own sign-in window (Touch ID or the Mac password, Windows Hello or the Windows password, the desktop's password window on Linux). The `/oauth/authorize` page cannot approve anything; it continues once the person has.
2. **NEVER self-approve live outbound calls or auto-allowlist contacts.** Under `LocalSafe`, live dialing is mathematically blocked. In every other posture, agents may look up contacts read-only (`contacts_search`), call `call_rehearse` and `call_prepare`, then tell the human the exact name, E.164 number and task. Place a call only when the human asked for that call. Under `Supervised` give them the `bluebox call live` command to run: it opens the computer's own sign-in window. Under `LiveAutonomous` no window opens for a saved number, so their request in the chat is the yes: run `bluebox call live` yourself, once, for what they asked. `bluebox allowlist add`, `bluebox policy resume` and `bluebox policy posture LiveAutonomous` always open the window; only the human answers it. If they say no, stop. Never answer it with a script. The window shows the whole objective, so keep it under 300 characters; a longer one is refused. No flag approves anything.
3. **NEVER use Computer Use or UI automation to bypass the Safety Airgap.** Built-in `bluebox-phone-ui`, agent-native Computer Use, `trycua/cua`, `steipete/Peekaboo`, or `amontlabs/lcu` may ONLY click macOS Phone Continuity's native OS dialogs (`Call <number>?` or FaceTime/Phone `End`) **after** the human has already approved the call in Bluebox, or asked you for this call while `LiveAutonomous` is on. Never use them to click Approve/Allowlist/Posture controls inside Bluebox's own Airgap Console or `/oauth/authorize`.
4. **NEVER ask the user to paste API keys, passwords, or secrets into chat.** Keys belong in environment variables on the person's computer (see `.env.example`). Bluebox never prints them; `brain status` and `doctor` only say `hasApiKey`. Never pass raw secrets into call objectives or `call_relay_reply`.
5. **NEVER clone a voice without explicit recorded speaker consent.** `voice_clone` requires `speakerConsent: true` (formally enforced by `Voice.Machine`).
6. **NEVER say that a call was recorded.** Bluebox keeps the written turns of a call and no audio.
7. **Respect the exclusive CoreAudio route lease.** At most one `MacContinuity` call holds `audioLeaseOwner`, and the user's real microphone is never restored until hangup is confirmed (`needsHangup` guard). You cannot vouch for a hang-up: `call_hangup` presses `End` itself, and only the human can say that a call Bluebox cannot see is over.

---

## In-Chat Voice Mode (Control Any Agent by Voice)

Whenever the user asks to **use voice mode**, **talk by voice**, or **control this chat hands-free** in **Antigravity, Claude Code, Codex, Cursor, OpenClaw, Hermes**, or any agent with shell access, run the single-turn `bluebox talk --once` loop:

1. **Speak & listen in one turn:**
   ```sh
   pnpm --silent bluebox talk --once --say "Voice mode is on. What would you like me to do?" --listen --json
   ```
   (Or `node packages/cli/src/main.ts talk --once --say "..." --listen --json`.)
   Bluebox speaks your reply locally via **Kokoro-82M** (default `--model kokoro`, `--voice af_heart`, or switch to `--model paradee-8m` / a consented voice clone), plays a soft open/close chime (omit with `--no-chime`), captures one utterance with speech-band (250–3600 Hz) adaptive VAD (`--wait-timeout 25 --silence-ms 1750`), transcribes locally via **Parakeet-v3**, and prints pure JSON on stdout (`data.heard`, `data.timedOut`, `data.ttsLatencyMs`, `data.sttLatencyMs`, `data.vad`).
2. **Act on `data.heard` with all your agent tools:**
   Execute code edits, searches, tests, git commands, or Bluebox tools directly in the active chat session—keeping full conversation context and tool access.
3. **Speak the result back & keep listening:**
   Summarize what you did in 1–2 short, natural spoken sentences (no markdown, code blocks, or secrets) and run the next `bluebox talk --once --say "<short spoken reply>" --listen --json` turn. If `data.timedOut` is `true`, pause cleanly or check in once.
4. **Stop immediately on voice command:**
   When `data.heard` says *"stop"* or *"exit voice mode"* (or *"end voice mode"* / *"goodbye"*), speak a short closing confirmation without `--listen` (`bluebox talk --once --say "Exiting voice mode." --json`) and stop the loop immediately.

**Continuous Terminal Voice Mode (Outside Chat):**
For standalone terminal duplex voice sessions with a CLI or HTTP LLM brain, run:
```sh
pnpm --silent bluebox talk --cmd "claude -p" --voice af_heart
```
Test configuration silently without opening audio hardware anytime using `--dry-run --json`.

---

## 1. Connect MCP (Local `stdio` or OAuth 2.1 HTTP)

### Local Agents (Any MCP Client: Antigravity, Claude Code, Codex, Cursor, OpenClaw, Hermes, Homou CRM, AutoGTM)

Print the finished settings with the right paths for this computer, then put them into your MCP client:

```sh
~/.local/bin/bluebox mcp --settings    # after the one-line install
pnpm --silent bluebox mcp --settings   # from the source, in its folder
```

After the one-line install they look like this:

```json
{
  "mcpServers": {
    "bluebox": {
      "command": "<your home folder>/.local/bin/bluebox",
      "args": ["mcp", "--stdio"]
    }
  }
}
```

Use whole paths: an MCP client does not start in the folder of Bluebox and does not know `~`. Never use bare `pnpm bluebox mcp --stdio`, which prints pnpm's 2-line script banner to `stdout` and breaks strict JSON-RPC `stdio` clients.

Inspect the 14-tool catalog without starting the stdio loop:

```sh
pnpm --silent bluebox mcp --describe --json
```

### Remote & Mobile Agents (OAuth 2.1 PKCE S256 Streamable HTTP)

Bluebox serves a full OAuth 2.1 PKCE (`S256`) Streamable HTTP MCP server on `http://127.0.0.1:4290` (expose over Tailscale Serve or Cloudflare Tunnel with `--issuer https://<your-host>`):

Through that address the Control Panel stays closed, and the voice API needs the token of a paired agent.

- `POST /mcp` — Streamable HTTP MCP (`Authorization: Bearer <token>`, returns `401` + `WWW-Authenticate` metadata otherwise)
- `GET /.well-known/oauth-protected-resource` — RFC 9728 metadata
- `GET /.well-known/oauth-authorization-server` — RFC 8414 metadata
- `POST /oauth/register` — RFC 7591 dynamic client registration
- `GET / POST /oauth/authorize` — shows the pairing code and continues once the person approved it on the computer Bluebox runs on
- `POST /oauth/token` — PKCE `S256` code exchange + rotating refresh tokens (replay revokes the entire token family)
- `POST /oauth/revoke` — Immediate token revocation
- `GET /SKILL.md` and `GET /.well-known/agent-skills/bluebox/SKILL.md` — This skill

Only SHA-256 hashes of issued tokens are persisted (`0o600` atomic `<dataDir>/oauth-state.json`).

**Hosted links (not open yet):** There is a hosted service, not open yet, that gives a person one web address for the Bluebox on their own computer, so that they need no tunnel. When it is open, the person runs `bluebox connect <code>` with a code from their account page. Do not tell the user that it is open, and never buy, sign up or approve an agent for them. Dialing, copying a voice and reading contacts never pass a link. It sells no phone lines and no caller IDs.

---

## 2. MCP Tool Surface (14 Strictly Validated Tools)

Every tool validates inputs with Ajv (`additionalProperties: false`) and executes through `@bluebox/core`'s formally verified `Voice`, `Policy`, `Call`, and `Pairing` state machines:

### Local Voice OS
- `voice_list` — List active built-in & cloned voices plus daemon readiness (`includeInactive`, `language`).
- `voice_speak` — Synthesize speech audio (`text`, optional `voiceId`, `modelId`, `format`, `sampleRate`, `speed`).
- `voice_transcribe` — Transcribe base64 WAV/PCM audio (`audioBase64`, optional `mimeType`, `language`, `model`).
- `voice_clone` — Clone a custom voice locally via `Pocket-TTS` (`name`, `audioBase64`, `speakerConsent: true`, optional `description`, `language`, `access`). The result carries the new `voiceId`.

### Contacts (Read-Only macOS Lookup)
- `contacts_search` — Search local macOS `Contacts.app` read-only by name, nickname, organization, or note (`query`, optional `limit` `1..25`, default `10`). Returns matched display names and phone numbers normalized to E.164 (`{ label, raw, e164 }`). On non-macOS or when Contacts permission is denied, degrades gracefully (`supported: false` + remediation hint). **Strictly read-only:** NEVER auto-allowlists or auto-dials; always confirm the exact name and E.164 number with the human before preparing a call. Requires `contacts:read` scope on remote OAuth tokens.

### Agent Phone & Rehearsal
- `call_rehearse` — Practise a call without dialing (`destination`, `objective`, optional `voiceId`, `callerTurns`, `maxTurns`, `callId`, `idempotencyKey`). The language model that runs on this computer answers each line in `callerTurns` and the local voice speaks it, so you hear what a real call would sound like. Without a running model or voice it stops and says which one is missing. Works under `LocalSafe` with no CoreAudio lease.
- `call_prepare` — Draft an idempotent `CallPrepared` session without dialing (`destination`, `objective`, optional `voiceId`, `mode`, `callId`, `idempotencyKey`).
- `call_dial` — Start a prepared rehearsal (`callId`). For a real phone line it checks the safety policy and then answers `NOT_AVAILABLE`: only the `bluebox call live` command on the Mac can listen and talk on a real line so far (rule 2 says who runs it).
- `call_status` — Inspect one call (`callId`) or list all calls, transcripts, and `audioLeaseOwner`. Over a hosted link it shows only calls you prepared, without what was said.
- `call_hangup` — Hang up a running call for real (`callId`, optional `kill`, `reason`). `hangupConfirmed` has no effect. If the answer says `STILL ON THE LINE` or `MAY STILL BE ON THE LINE`, tell the human right away to end the call by hand; they clear it with `bluebox call hangup <id> --confirm`.

### Live Agent Chat-Relay
- `call_relay_poll` — Poll the next waiting caller utterance (`callId`, `timeoutMs`).
- `call_relay_reply` — Speak a secret-scrubbed reply back to the live caller (`callId`, `text`, optional `turnId`, `endCall`). Spoken cap: 400 characters. With `endCall: true` the call says your text and then hangs up. The answer says `hangsUpAfterSpeaking: true`.

### Safety Policy & Allowlist
- `policy_status` — Inspect active posture, `killSwitch`, `requireDisclosure`, `configuredSecretIds` (never raw secrets), and recent dial audit records (`auditLimit`).
- `allowlist_list` — List normalized E.164 numbers permitted for outbound calling.

---

## 3. Contacts, Phone Continuity (`bluebox-phone-ui` & Open-Source CU), and Carrier Streams

### Step A: Read-Only Contacts Resolution
When a user asks to call someone by name (for example, *"Call Harbor Dental"* or *"Call Alex Rivera"*):

1. Run `contacts_search` via MCP (or `bluebox contacts search "<name>" --json` via CLI).
2. Inspect the matched contact names and normalized E.164 numbers (`+1...`).
3. Present the exact **name + normalized E.164 number** to the human and ask them to confirm before allowlisting (`bluebox allowlist add <e164>`) or preparing/approving the call.
4. Never auto-allowlist and never dial silently on a contact match.

### Step B: Native macOS Phone Continuity Dialog Handoff (`BlueboxHelper.app` & Open-Source CU Ladder)
When a human-approved `MacContinuity` call launches `open tel:<e164>`, macOS displays a native `NotificationCenter` confirmation banner (`Click to Call`) before dialing and an OS `End` button to conclude the call.

1. **Verify Bluebox Safety Airgap approval FIRST:** Only interact with the macOS Phone Continuity dialog **after** the human has approved the call under Bluebox's Safety Airgap (Touch ID or password window, or `LiveAutonomous` and their request, on an allowlisted number with Kill Switch clear).
2. **Preferred Open-Source Handoff Ladder (public APIs only, never takes over the cursor):**
   1. **Built-in MIT `BlueboxHelper.app` (`bluebox-phone-ui`, `AXPress`)** — Compiled automatically at `~/.bluebox/BlueboxHelper.app` (`packages/voice/native/bluebox-phone-ui.swift`). Strictly scoped to `com.apple.notificationcenterui`, `com.apple.mobilephone`, and `com.apple.FaceTime` (`call` / `end` / `status` / `doctor` / `setup`). Run `bluebox setup --open accessibility` (or click **Enable…** → **1. Open Accessibility** in `/console` → **Setup**) once to toggle `BlueboxHelper` ON in *System Settings → Privacy & Security → Accessibility*. Activated via `--auto-ui`.
   2. **Agent's built-in Computer Use** — If the host agent runtime already provides desktop UI control.
   3. **MIT Open-Source macOS Computer Use:** **[`trycua/cua`](https://github.com/trycua/cua)** (`cua-driver`) or **[`steipete/Peekaboo`](https://github.com/steipete/Peekaboo)**.
   4. **[`amontlabs/lcu`](https://github.com/amontlabs/lcu)** — Local Computer Use MCP fallback when running alongside ChatGPT Desktop's computer-use service.
   5. **1-Click Human Fallback** — Without `--auto-ui`, `bluebox call live` opens the native `tel:` banner and waits for 1 click while Bluebox drives the live audio & conversation loop. Accessibility for `BlueboxHelper` is still needed, because Bluebox must be able to press `End`.
3. End the call with `call_hangup`. A call also ends by itself after 30 minutes, with a goodbye that says why, so finish before that. Bluebox presses `End`, checks that the button is gone, and only then releases the exclusive `BlackHole 2ch` CoreAudio route lease and restores the user's real microphone.

### Step C: `Carrier` Mode (Direct SIP/RTP & Twilio/Telnyx Media Streams)
For calls through a phone carrier, without macOS permissions or an iPhone:

- **Direct SIP/RTP from this computer (no tunnel; tested against a local SIP peer, not yet with a carrier):**
  ```sh
  BLUEBOX_SIP_HOST=sip.telnyx.com BLUEBOX_SIP_USER=... BLUEBOX_SIP_PASSWORD=... \
    pnpm bluebox call live --mode Carrier --to +14155550101
  ```
  Made for **Telnyx SIP, Twilio Elastic SIP, VoIP.ms, SignalWire, BulkVS, LiveKit SIP, and Asterisk** using RFC 3261 Digest auth + UDP G.711 μ-law RTP straight into your local Bluebox voice & brain.
- **Bidirectional Media Streams HTTP+WS (Twilio & Telnyx):**
  - `POST /api/telephony/twiml` (Twilio TwiML) and `POST /api/telephony/texml` (Telnyx TeXML)
  - `WS /api/telephony/stream` — Accepts standard 8 kHz `pcm_mulaw` base64 JSON Media Streams (`start`, `media`, `stop`), runs RMS speech segmentation + Bluebox's local STT (`Phonon-2` / `Faster-Whisper`), routes to any connected MCP agent first (falling back to `--llm-url` / `ElizaOS v4` / local `MLX-LM` / `Ollama`), synthesizes with your local Bluebox voice (`Paradee-8M`, `Kokoro-82M`, or consented `Pocket-TTS` clone), and streams 20 ms μ-law frames back over the WebSocket.
  - To hang up, Bluebox needs `TELNYX_API_KEY` (Telnyx) or `TWILIO_AUTH_TOKEN` (Twilio) in its `.env`. Without it a stop can end as `STILL ON THE LINE`.
- The carrier trunk costs about $0.005–$0.01/min; speech, voice cloning and a local LLM run on your machine.

---

## 4. Cartesia & OpenAI Drop-In Local Voice API

Point any Cartesia SDK or OpenAI Audio client at `http://127.0.0.1:4290`:

```sh
export CARTESIA_BASE_URL="http://127.0.0.1:4290"
curl -s http://127.0.0.1:4290/tts/bytes \
  -H "Content-Type: application/json" \
  -H "Cartesia-Version: 2026-08-14" \
  -d '{"model_id":"paradee-8m","transcript":"Hello from Bluebox.","voice":{"mode":"id","id":"af_heart"},"output_format":{"container":"wav","encoding":"pcm_s16le","sample_rate":24000}}' \
  --output hello.wav
```

Supported routes mounted on `127.0.0.1:4290`:
- `POST /tts/bytes` and `POST /v1/tts/bytes` — Cartesia byte synthesis (`paradee-8m` / `sonic-turbo`, `kokoro-82m` / `sonic-3`, and `pocket-tts` for consented local voice clones)
- `WS /tts/websocket` and `WS /v1/tts/websocket` — Streaming audio chunks + word timestamps + mid-flight barge-in cancel
- `WS /stt/websocket` and `WS /v1/stt/websocket` — Streaming PCM/G.711 transcription (`phonon-2`, `faster-whisper`, `parakeet-v3`)
- `POST /stt/transcribe` — Direct audio transcription endpoint
- `GET /voices`, `GET /voices/:id`, `DELETE /voices/:id`, `POST /voices/clone` (plus `/v1/voices*`)
- `POST /v1/audio/speech` & `POST /v1/audio/transcriptions` — OpenAI-compatible aliases

Reproduce live per-model and per-voice latency benchmarks locally anytime via:

```sh
python3 packages/voice/native/bench_voice.py --markdown
```

See `docs/BENCHMARKS.md` for full verified Apple Silicon speed tables across `Paradee-8M`, `Kokoro-82M`, `Pocket-TTS`, `Phonon-2 MLX`, `Faster-Whisper`, and `FluidAudio Parakeet-v3`.

---

## 5. Live Agent Chat-Relay Protocol

When a call uses the Chat-Relay brain, any agent drives the live phone conversation turn-by-turn without holding raw audio streams:

1. **Via MCP:** keep `bluebox serve` running and wait in `call_relay_poll` (`timeoutMs: 30000`) before the person starts `bluebox call live`. Inspect `turn.heard`, answer with `call_relay_reply` (`{ callId, turnId, text, endCall }`) and poll again. This works over local `stdio` and over `/mcp`. A waiting agent answers before any local model does.
2. **Via HTTP:**
   - `bluebox serve` writes its address and two keys to `~/.bluebox/relay.json` (only your user can read it) and removes the file when it stops.
   - The call side posts `POST /api/relay/caller` with `callerKey` as Bearer token.
   - The agent polls `GET /api/relay/next?waitMs=30000` and replies with `POST /api/relay/reply`, both with `chatKey` as Bearer token.

Keep spoken replies concise, natural, free of markdown/code/secrets, and under 400 characters.

---

## 6. ElizaOS v4 Plugin (`@elizaos/plugin-bluebox`)

The plugin is not on npm. Use it from this repository (`packages/eliza-bridge`, after `pnpm build`) in an ElizaOS v4 (`@elizaos/core >= 4.0.0-alpha.0`) `AgentRuntime`:

```ts
import { blueboxPlugin, createBlueboxElizaPlugin } from "@elizaos/plugin-bluebox";
```

- Automatically registers `TEXT_TO_SPEECH` and `TRANSCRIPTION` at priority `-50` (outranking `plugin-localinference`'s `-100` while yielding to cloud providers at `0+`) with `modelMetadata: { local: true }` so `agent-host` discovers Bluebox as local ASR/TTS automatically. Speech comes back as one clip.
- Registers `BlueboxService` (`"bluebox"`), `BlueboxTranscriptionService` (`"transcription"`, `ITranscriptionService`), `BLUEBOX_STATUS` provider, and 4 actions (`BLUEBOX_SPEAK`, `BLUEBOX_LIST_VOICES`, `BLUEBOX_PREPARE_CALL`, `BLUEBOX_CALL_STATUS`).
- Configure with `BLUEBOX_BASE_URL` (default `http://127.0.0.1:4290`), optional `BLUEBOX_BEARER_TOKEN`, and `BLUEBOX_VOICE_ID` (default `af_heart`).

---

## 7. CLI Quick Reference (All Commands Support `--json`)

```sh
bluebox init [--data-dir <dir>] [--posture LocalSafe|Supervised|LiveAutonomous] [--json]
bluebox serve [--host 127.0.0.1] [--port 4290] [--voice-port 4291] [--data-dir ~/.bluebox] [--issuer <url>] [--console-dir <dir>] [--spawn-voice] [--smoke] [--json]
bluebox console [--port 4290] [--data-dir ~/.bluebox] [--json]
bluebox setup [--open accessibility|contacts|microphone|audio|reveal-helper] [--install-skill] [--data-dir ~/.bluebox] [--json]
bluebox talk [--once] [--say <text>] [--listen] [--model <id>] [--wait-timeout <sec>] [--silence-ms <ms>] [--no-chime] [--cmd "claude -p"|"codex exec"] [--voice <id>] [--llm-url <url>] [--dry-run] [--json]
bluebox brain <status|start> [--model <hf-id>] [--port 4292] [--llm-url <url>] [--json]
bluebox voice <list|health|speak|transcribe|clone> [--json]
bluebox call <rehearse|prepare|dial|live|status|hangup|kill-all> [--mode Rehearsal|Carrier|MacContinuity|HandsFree] [--json]
bluebox contacts search <query> [--limit <n>] [--json]
bluebox allowlist <list|add|remove> [<number>] [--json]
bluebox policy <status|posture|kill|resume> [<posture>] [--json]
bluebox pair <start|approve|tokens|revoke> [--json]
bluebox connect <code|status|off> [--allow calls,relay,safety] [--json]
bluebox mcp [--stdio|--describe] [--data-dir ~/.bluebox] [--json]
bluebox doctor [--data-dir ~/.bluebox] [--json]
```

> **Live conversational calls (`bluebox call live`):** Auto-discovers the active brain in priority order (`--llm-url` / `BLUEBOX_LLM_URL` → **ElizaOS v4** `ELIZA_API_URL`/`:3000` → Local **MLX-LM** `:4292` via `bluebox brain start` → **Ollama** `:11434` → **LM Studio** `:1234` → **Agent Chat-Relay**), resolves a macOS Contacts name (`--to "Alex Rivera"`) when it means exactly one number and otherwise lists the matches, verifies `Policy.Machine` + allowlist + kill switch, opens with a fixed AI disclosure while "Require AI voice disclosure" is on, routes `BlackHole 2ch`, optionally clicks native macOS Phone Continuity via `--auto-ui` (`bluebox-phone-ui`), logs turns to SQLite (`/console`), and always restores CoreAudio on exit.

> For local `stdio` MCP clients, invoke `node packages/cli/src/main.ts mcp --stdio` or `pnpm --silent bluebox mcp --stdio` so stdout remains pure newline-delimited JSON-RPC.
