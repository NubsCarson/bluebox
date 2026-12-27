<div align="center">

# bluebox

**100% agent-agnostic, local-first Voice OS & Agent Phone.**

Drop-in Cartesia-compatible local speech synthesis & transcription, consented local `Pocket-TTS` voice cloning, read-only macOS Contacts lookup, macOS Phone Continuity calling, ElizaOS v4 plugin, and OAuth 2.1 MCP — **works with every AI agent, never locked to any single runtime, while you hold the safety airgap.**

<p>
  <a href="#formal-verification"><img src="https://img.shields.io/badge/Rules-Proved_in_Dafny-15803d?style=for-the-badge" alt="Rules proved in Dafny" /></a>
  <a href="docs/BENCHMARKS.md"><img src="https://img.shields.io/badge/Speed-33--96ms_TTS_%C2%B7_31--47ms_STT-0f766e?style=for-the-badge" alt="Verified Local Speed Benchmarks" /></a>
  <a href="https://vibestack.fun"><img src="https://img.shields.io/badge/Built_on-Vibestack-18181b?style=for-the-badge" alt="Built on Vibestack" /></a>
  <a href="https://vibelang.sh"><img src="https://img.shields.io/badge/Written_in-VibeLang-18181b?style=for-the-badge" alt="Written in VibeLang" /></a>
  <a href="https://nodejs.org"><img src="https://img.shields.io/badge/Runtime-Node_26-18181b?style=for-the-badge" alt="Node 26" /></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-100%25_MIT-18181b?style=for-the-badge" alt="MIT License" /></a>
</p>

</div>

---

## Plain-English Mental Model

Bluebox gives **any AI agent** on your machine or phone a **fast, zero-cold-start local voice** and a **consent-gated personal phone line** without shipping your audio or credentials to a third-party cloud:

1. **100% Agent-Agnostic — Works Everywhere, Never Locked to Codex:** Works natively with **Antigravity, Claude Code, Codex, Grok Bot, ChatGPT, Claude, Cursor, OpenClaw, Hermes, ElizaOS v4, Homou CRM, AutoGTM**, or any MCP, Cartesia SDK, or OpenAI Audio client via **`SKILL.md`**, **`stdio` MCP**, **OAuth 2.1 PKCE Streamable HTTP `/mcp`**, or **`@elizaos/plugin-bluebox`**.
2. **Warm Local Voice OS (`127.0.0.1:4290` / `4291`):** Keeps lightweight ONNX, Apple Silicon MLX, and CoreML speech engines warm in memory — **`Paradee-8M`** (**33–96 ms** / **54x–94x RT**), **`Kokoro-82M`** (**709–944 ms** / **5.0x–6.5x RT**), consented local zero-shot **`Pocket-TTS`** voice cloning (**413 ms** / **10.5x RT**), **`Phonon-2 MLX`** STT (**31–47 ms** / **112x–139x RT**), **`Faster-Whisper`** (**319 ms** / **16.6x RT**), and **`FluidAudio Parakeet-v3`** CoreML (**276 ms** / **19.2x RT**) — behind a **drop-in Cartesia-compatible & OpenAI-compatible HTTP/WebSocket API**.
3. **Consent-Gated Agent Phone + Read-Only Contacts:** Supports **Zero-Click Carrier SIP / Media Streams** (`Carrier`), free **Mac Phone Continuity** (`MacContinuity` with `BlueboxHelper.app`), and free local **`Rehearsal`** dry-runs — plus `bluebox talk` live voice mode for any CLI agent. Agents can search macOS `Contacts.app` read-only (`contacts_search` / `bluebox contacts search`), normalize numbers to E.164, confirm the exact contact + number with you, rehearse calls locally under `LocalSafe`, draft calls (`call_prepare`), and drive live turns via the **Agent Chat-Relay** or **ElizaOS v4** — while **you** hold the airgap (`LocalSafe` / `Supervised` / `LiveAutonomous` posture dial, E.164 allowlist, instant Kill Switch, exclusive CoreAudio route lease, and explicit recording consent).

---

## Zero-Touch Agent Onboarding (Any Agent)

Paste this into **Antigravity, Claude Code, Codex, Grok Bot, ChatGPT, Claude, Cursor, OpenClaw, Hermes**, or any other agent while `bluebox serve` is running (or point your agent at [`skills/bluebox/SKILL.md`](skills/bluebox/SKILL.md)):

```text
Read http://127.0.0.1:4290/SKILL.md and follow it.
```

<p>
  <a href="https://claude.ai/code/new?q=Read%20http%3A%2F%2F127.0.0.1%3A4290%2FSKILL.md%20and%20follow%20it."><img src="https://img.shields.io/badge/Launch-Claude_Code-D97757?style=for-the-badge" alt="Launch in Claude Code" /></a>
  <a href="https://chatgpt.com/?q=Read%20http%3A%2F%2F127.0.0.1%3A4290%2FSKILL.md%20and%20follow%20it.&disable_auto_send=1&no_universal_links=1"><img src="https://img.shields.io/badge/Launch-ChatGPT-10A37F?style=for-the-badge" alt="Launch in ChatGPT" /></a>
  <a href="https://claude.ai/new?q=Read%20http%3A%2F%2F127.0.0.1%3A4290%2FSKILL.md%20and%20follow%20it."><img src="https://img.shields.io/badge/Launch-Claude-B45309?style=for-the-badge" alt="Launch in Claude" /></a>
  <a href="https://cursor.com/link/prompt?text=Read%20http%3A%2F%2F127.0.0.1%3A4290%2FSKILL.md%20and%20follow%20it."><img src="https://img.shields.io/badge/Launch-Cursor-1D4ED8?style=for-the-badge" alt="Launch in Cursor" /></a>
</p>

> Open **`http://127.0.0.1:4290/`** for the agent-first landing page (9 native `agent-deeplinks` buttons for **Antigravity, Codex, Claude Code, Grok Bot, ChatGPT, Claude, Cursor, OpenClaw, and Hermes** plus live `Paradee-8M` & `2600 Hz` showcase) and **`http://127.0.0.1:4290/console`** for the local **Human Airgap Console** (Safety & Allowlist, Call Stage & Relay, Local Voice Lab, Agent Pairing, 1-click Setup, and emergency Kill Switch).

---

## Run It Yourself

Free and complete. No account, and it does not call us. Pick one way.

### One line, on a Mac or Linux

```sh
curl -fsSL https://raw.githubusercontent.com/NubsCarson/bluebox/main/scripts/install.sh | sh
~/.local/bin/bluebox serve --spawn-voice
```

[`scripts/install.sh`](scripts/install.sh) puts Bluebox into `~/.local/share/bluebox`, brings its own Node 26 when yours is older, and sets up the voices. It never asks for a password. Run it again to update. `BLUEBOX_VOICES=no` leaves the voices out.

### In a container

```sh
git clone https://github.com/NubsCarson/bluebox
cd bluebox
docker compose up -d
```

The port is open to your own computer only ([`compose.yaml`](compose.yaml)). Leave the `127.0.0.1` in front of it, because the console has no password. The container cannot make calls through your iPhone, use the voices that need an Apple chip, copy a voice, use your microphone or loudspeaker, or look up Mac contacts.

### From the source

You need **Node 26+**, **pnpm 10+** and, for the voices, [uv](https://docs.astral.sh/uv/).

```sh
pnpm install
pnpm build
bash packages/voice/native/setup-voice-env.sh
pnpm bluebox serve --spawn-voice
```

### Then

Open **`http://127.0.0.1:4290/console`** for your voices, safety settings and calls. It starts in the safe setting: practice calls only, no real phone rings. In this README `pnpm bluebox` means the copy from the source. With the one-line install, write `~/.local/bin/bluebox` instead, and in the container `docker compose exec bluebox bluebox`.

---

## In-Chat Voice Mode (Control Any Agent by Voice)

Control **any AI agent directly inside its own chat session** (**Antigravity, Claude Code, Codex, Cursor, OpenClaw, Hermes**, or any shell-capable agent) by voice while keeping 100% of your agent's tools, memory, and workspace context:

```sh
pnpm --silent bluebox talk --once --say "Voice mode is on. What would you like me to do?" --listen --json
```

**How the In-Chat Voice Loop works:**
1. Ask your agent in chat to **use voice mode** (once [`SKILL.md`](skills/bluebox/SKILL.md) is installed via `bluebox setup --install-skill`, it knows the loop automatically).
2. Your agent runs `bluebox talk --once --say "<short spoken reply>" --listen --json` — speaking locally via **Kokoro-82M** (or `--model paradee-8m` / a consented voice clone via `--voice <id>`), listening with speech-band (250–3600 Hz) adaptive VAD (`--wait-timeout 25 --silence-ms 1750`, soft chimes unless `--no-chime`), transcribing locally with **Parakeet-v3**, and returning pure JSON (`data.heard`, `data.timedOut`, `data.ttsLatencyMs`, `data.sttLatencyMs`, `data.vad`).
3. Your agent acts on `data.heard` using all of its native tools, then speaks the short result back via `--say` and keeps listening.
4. Say **"stop"** or **"exit voice mode"** at any time — the agent confirms (`bluebox talk --once --say "Exiting voice mode." --json` without `--listen`) and exits voice mode immediately.

**Continuous Terminal Voice Mode (`--cmd` / Local LLM):**
To talk hands-free with any external CLI or local LLM directly in a terminal window (outside an active chat session):

```sh
pnpm bluebox talk --cmd "claude -p" --voice af_heart
```

Inspect resolved voice, model, script, and audio devices silently anytime with `--dry-run --json`.

---

## Verified Speed Benchmarks (`bench_voice.py`)

Measured live against `http://127.0.0.1:4290` on **Apple M5 Pro (arm64 · 48 GB RAM · macOS 26.6.2)** across `5` warm runs per row after warmup — full report, hardware loopback proof, and tuning notes in **[`docs/BENCHMARKS.md`](docs/BENCHMARKS.md)**. Reproduce locally anytime with `python3 packages/voice/native/bench_voice.py --markdown` (and attach fresh output when opening PRs via [`.github/PULL_REQUEST_TEMPLATE.md`](.github/PULL_REQUEST_TEMPLATE.md)).

### Text-to-Speech (TTS)
| Model | Voice | Audio | Median | Min / Max | Client RTT | Speed |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| `paradee-8m` | `af_heart` | 5.30s | **84.0 ms** | 82.0 / 94.0 ms | 85.2 ms | **63.1x RT** |
| `paradee-8m` | `bf_isabella` | 5.35s | **84.0 ms** | 83.0 / 86.0 ms | 85.4 ms | **63.7x RT** |
| `paradee-8m` | `am_puck` | 5.15s | **96.0 ms** | 85.0 / 125.0 ms | 97.2 ms | **53.6x RT** |
| `paradee-8m` | `bm_fable` | 5.40s | **94.0 ms** | 91.0 / 98.0 ms | 94.7 ms | **57.4x RT** |
| `paradee-8m` | `ff_siwis` | 4.17s | **71.0 ms** | 69.0 / 74.0 ms | 72.1 ms | **58.8x RT** |
| `paradee-8m` | `em_alex` | 3.10s | **33.0 ms** | 32.0 / 34.0 ms | 34.2 ms | **93.9x RT** |
| `kokoro-82m` | `af_heart` | 4.59s | **709.0 ms** | 688.0 / 732.0 ms | 710.7 ms | **6.5x RT** |
| `kokoro-82m` | `bf_isabella` | 4.44s | **826.0 ms** | 804.0 / 833.0 ms | 827.4 ms | **5.4x RT** |
| `kokoro-82m` | `am_puck` | 4.69s | **944.0 ms** | 805.0 / 1009.0 ms | 945.1 ms | **5.0x RT** |
| `pocket-tts (clone)` | `ephemeral zero-shot` *(first encode 1533.0 ms)* | 4.32s | **413.0 ms** | 405.0 / 476.0 ms | 414.4 ms | **10.5x RT** |

### Speech-to-Text (STT)
| Model | Input | Audio | Median | Min / Max | Client RTT | Speed |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| `phonon-2` | paradee-8m wav | 5.30s | **47.4 ms** | 46.5 / 55.6 ms | 53.7 ms | **111.7x RT** |
| `faster-whisper` | paradee-8m wav | 5.30s | **318.8 ms** | 276.4 / 401.0 ms | 323.3 ms | **16.6x RT** |
| `parakeet-v3` *(FluidAudio CoreML)* | paradee-8m wav | 5.30s | **275.6 ms** | 267.4 / 285.9 ms | 281.7 ms | **19.2x RT** |
| `phonon-2` | pocket-tts clone wav | 4.32s | **31.1 ms** | 30.0 / 34.4 ms | 34.5 ms | **139.0x RT** |

---

## Architecture

```mermaid
flowchart LR
  subgraph Agents["100% Agent-Agnostic Clients"]
    A1["Local MCP (stdio): Antigravity, Claude Code, Codex, Grok Bot, Cursor, OpenClaw, Hermes, Homou CRM, AutoGTM"]
    A2["Remote MCP (OAuth 2.1 PKCE HTTP): ChatGPT, Claude, Mobile Agents"]
    A3["ElizaOS v4 (@elizaos/plugin-bluebox): Local ASR/TTS + Actions"]
    A4["Cartesia & OpenAI SDK Drop-In Clients"]
  end

  subgraph Daemon["Bluebox Unified Daemon (127.0.0.1:4290 · Node 26 · VibeLang)"]
    CORE["@bluebox/core\nRules proved in Dafny\nVoice · Policy · Call · Pairing"]
    MCP["@bluebox/mcp\n14 Ajv Tools · OAuth 2.1 PKCE\nRead-Only Contacts · SHA-256 Tokens"]
    PHONE["@bluebox/phone\nSQLite WAL · CallBrain · Chat-Relay\nCarrier SIP/Streams · Mac Continuity"]
    UI["apps/console\nHuman Airgap Deck, Voice Lab & Setup"]
  end

  subgraph Voice["Warm Local Voice Daemon (127.0.0.1:4291)"]
    TTS["TTS: Paradee-8M · Kokoro-82M · Pocket-TTS Clone"]
    STT["STT: Phonon-2 MLX · Faster-Whisper · FluidAudio Parakeet-v3"]
    CA["macOS CoreAudio: BlackHole 2ch · bluebox-audio-tap · bluebox-audio-route · bluebox_mac_duplex"]
  end

  A1 <--> MCP
  A2 <--> MCP
  A3 <--> MCP
  A4 <--> Voice
  MCP <--> CORE
  PHONE <--> CORE
  UI <--> CORE
  PHONE <--> Voice
  PHONE <--> CA
```

---

## Cartesia & OpenAI API Drop-In

Bluebox speaks Cartesia's HTTP & WebSocket wire formats directly on `http://127.0.0.1:4290` (plus OpenAI `/v1/audio/speech` & `/v1/audio/transcriptions`):

### 1. `curl` Local Speech Synthesis (`POST /tts/bytes`)

```sh
curl -s http://127.0.0.1:4290/tts/bytes \
  -H "Content-Type: application/json" \
  -H "Cartesia-Version: 2026-08-14" \
  -d '{
    "model_id": "paradee-8m",
    "transcript": "Local speech synthesis with zero cloud latency.",
    "voice": { "mode": "id", "id": "af_heart" },
    "output_format": { "container": "wav", "encoding": "pcm_s16le", "sample_rate": 24000 }
  }' \
  --output sample.wav
```

### 2. Built-in Multilingual Voices (`DEFAULT_LOCAL_VOICES`)

| Voice ID | Name | Language | Engine |
| --- | --- | --- | --- |
| `af_heart` | Heart | `en-US` | `Paradee-8M` / `Kokoro-82M` |
| `bf_isabella` | Isabella | `en-GB` | `Paradee-8M` / `Kokoro-82M` |
| `am_puck` | Puck | `en-US` | `Paradee-8M` / `Kokoro-82M` |
| `bm_fable` | Fable | `en-GB` | `Paradee-8M` / `Kokoro-82M` |
| `hf_alpha` | Alpha | `hi-IN` | `Paradee-8M` / `Kokoro-82M` |
| `hm_omega` | Omega | `hi-IN` | `Paradee-8M` / `Kokoro-82M` |
| `ff_siwis` | Siwis | `fr-FR` | `Paradee-8M` / `Kokoro-82M` |
| `em_alex` | Alex | `es-ES` | `Paradee-8M` / `Kokoro-82M` |

Consented zero-shot custom voice clones (`POST /voices/clone` with `speaker_consent=true` or MCP `voice_clone`) synthesize locally via **`Pocket-TTS`** (`0 ms` boot overhead, `0o600` Mimi speaker cache).

### 3. OpenAI-Compatible Drop-In

```sh
curl -s http://127.0.0.1:4290/v1/audio/speech \
  -H "Content-Type: application/json" \
  -d '{"model":"paradee-8m","voice":"af_heart","input":"Drop-in OpenAI audio compatibility."}' \
  --output openai-sample.wav
```

---

## ElizaOS v4 Plugin (`@elizaos/plugin-bluebox`)

`@elizaos/plugin-bluebox` implements the structural **ElizaOS v4 (`@elizaos/core >= 4.0.0-alpha.0`)** plugin contract with optional peer dependency and zero local path coupling:

```ts
import {
  blueboxPlugin,
  createBlueboxElizaPlugin,
  createElizaCallBrain,
} from "@elizaos/plugin-bluebox";

export const agentPlugins = [
  createBlueboxElizaPlugin({
    baseUrl: process.env.BLUEBOX_BASE_URL ?? "http://127.0.0.1:4290",
    defaultVoiceId: "af_heart",
  }),
];
```

- **Automatic Local ASR/TTS Discovery:** Registers `TEXT_TO_SPEECH` and `TRANSCRIPTION` at priority `-50` (beating `plugin-localinference`'s `-100` while yielding to cloud API keys at `0+`) with `modelMetadata: { local: true, streamable: true }`, matching ElizaOS v4 `agent-host` discovery.
- **Services:** `BlueboxService` (`serviceType = "bluebox"`) and `BlueboxTranscriptionService` (`serviceType = "transcription"`, implementing `ITranscriptionService`).
- **Actions & Provider:** `BLUEBOX_SPEAK`, `BLUEBOX_LIST_VOICES`, `BLUEBOX_PREPARE_CALL`, `BLUEBOX_CALL_STATUS`, and `BLUEBOX_STATUS`.
- **Call Brain:** `createElizaCallBrain` connects an embedded ElizaOS v4 `AgentRuntime` (`useModel("RESPONSE_HANDLER", ...)`) or HTTP endpoint directly to Bluebox phone calls with automatic secret scrubbing and a 400-character spoken cap.

---

## Read-Only Contacts Lookup, Carrier SIP/Streams & Mac Phone Continuity

### Read-Only macOS Contacts Search (`contacts_search` / `bluebox contacts search`)

Any agent can look up a contact by name, nickname, organization, or note on macOS without ever modifying your allowlist or dialing silently:

```sh
pnpm bluebox contacts search "Harbor Dental" --limit 5 --json
```

- Invokes macOS `Contacts.app` via JXA (`osascript -l JavaScript`) passing the query safely through `argv` (zero string-interpolation injection) and normalizes matched numbers via `@bluebox/core`'s `normalizePhoneNumber` to E.164 (`{ label, raw, e164 }`).
- **Strictly read-only:** NEVER auto-allowlists or auto-dials. Agents must present the matched display name + E.164 number to the human for explicit confirmation before allowlisting or preparing a call.
- Degrades gracefully on non-macOS hosts or when macOS Contacts permission is denied (`supported: false` + clear remediation hint).

### Zero-Click Carrier SIP & Media Streams (`--mode Carrier`)

For headless, zero-click PSTN calling with zero macOS permissions:

```sh
BLUEBOX_SIP_HOST=sip.telnyx.com BLUEBOX_SIP_USER=... BLUEBOX_SIP_PASSWORD=... \
  pnpm bluebox call live --mode Carrier --to +14155550101 --confirm
```

- **Direct pure-Node SIP/RTP:** RFC 3261 Digest auth + UDP G.711 μ-law RTP directly into Bluebox's local STT/TTS & Call Brain (works with Telnyx SIP, Twilio Elastic SIP, VoIP.ms, SignalWire, BulkVS, LiveKit SIP, and Asterisk — zero tunnels required).
- **Bidirectional Media Streams:** `POST /api/telephony/twiml`, `POST /api/telephony/texml`, and `WS /api/telephony/stream` connect Twilio and Telnyx Media Streams directly to Bluebox's local speech stack and connected MCP agent or local LLM brain (`bluebox brain start`).

### Mac Phone Continuity, CoreAudio Duplex & `BlueboxHelper.app`

For real outbound calls on macOS via iPhone Continuity (zero telephony carrier fees):

1. Install **BlackHole 2ch** separately (`brew install blackhole-2ch` — optional external GPL-3.0 virtual audio driver, never bundled or vendored by Bluebox) and enable **Calls on Other Devices** in iPhone Settings → Phone.
2. Compile the included Swift helpers (`bluebox-audio-tap`, `bluebox-audio-route`, and `~/.bluebox/BlueboxHelper.app`) and install `sounddevice` for `packages/voice/native/bluebox_mac_duplex.py` (handled automatically by `setup-voice-env.sh` and verified by `bluebox setup` / `bluebox doctor`).
3. Switch posture to `Supervised`, allowlist a destination number, and prepare, rehearse, or place a live call:
   ```sh
   pnpm bluebox allowlist add +14155550101 --json
   pnpm bluebox policy posture Supervised --json
   pnpm bluebox call rehearse --to +14155550101 --objective "Confirm business hours" --json
   pnpm bluebox call prepare --to +14155550101 --objective "Confirm appointment" --mode MacContinuity --json
   pnpm bluebox call live --mode MacContinuity --to +14155550101 --confirm --auto-ui
   ```
4. **Native macOS Continuity Dialogs (`BlueboxHelper.app` or Open-Source Computer Use):** When `open tel:<e164>` triggers macOS Phone Continuity's native OS banner (`Click to Call`) or FaceTime/Phone `End` button:
   - Use Bluebox's built-in MIT **`BlueboxHelper.app`** (`bluebox-phone-ui`, strictly scoped to NotificationCenter/Phone/FaceTime; toggle once in `bluebox setup --open accessibility` or `/console → Setup → Enable…`) via `--auto-ui`, OR your agent's built-in Computer Use / [`trycua/cua`](https://github.com/trycua/cua) / [`steipete/Peekaboo`](https://github.com/steipete/Peekaboo) / [`amontlabs/lcu`](https://github.com/amontlabs/lcu).
   - Strictly **after** the human approved the call under Bluebox's Safety Airgap — never use UI automation to bypass Bluebox's Human Airgap, pairing consent, allowlist, or Kill Switch.
5. Bluebox acquires an atomic `0o600` CoreAudio route lease (`~/.bluebox/state/audio-route-lease.json`) with stale-PID recovery and a formal `needsHangup` safety guard so your real microphone is never restored prematurely mid-call.

---

## Human-Airgap Guarantee

Bluebox enforces a strict, formally verified boundary between what an AI agent or connected CRM can request and what only the human operator can authorize locally:

- **`LocalSafe` Default:** Live outbound PSTN / Continuity dialing is mathematically blocked (`call_rehearse` dry-runs and local TTS/STT remain available with zero dialing and zero CoreAudio lease).
- **Explicit Local Human Confirmation (`Supervised`):** Agents and external apps can search macOS Contacts read-only (`contacts_search`), rehearse (`call_rehearse`), and draft calls (`call_prepare`), but cannot dial until the destination is on the E.164 allowlist and the human confirms in the local Airgap Console (`http://127.0.0.1:4290/console`, guarded by `Host`/`Origin`/`Sec-Fetch-Site` + `X-Bluebox-Console: 1`) or local CLI (`bluebox call live --confirm`).
- **Kill Switch & Exclusive Audio Lease:** Engaging the Kill Switch blocks all live dialing immediately and terminates active calls. At most one `MacContinuity` call may hold `audioLeaseOwner`, and the user's real microphone is never restored prematurely (`needsHangup` guard).
- **Explicit Consent for Voice Cloning & Recordings:** `voice_clone` requires `speakerConsent: true`; call recording persistence requires both `recordRequested: true` and `ConsentGranted` (denying or killing a call discards unconsented audio immediately).
- **Zero Self-Approval & Zero Secret Declassification:** Pairing and OAuth 2.1 PKCE consent require `humanConfirmed: true` via `/oauth/authorize` or `bluebox pair approve`, store only SHA-256 token hashes (`0o600`), and keep sealed provider keys out of snapshots, transcripts, and tool outputs (`scrubSecrets`).

---

## Connecting Bluebox (`:4290` / `:4291` / MCP) to Homou CRM & AutoGTM Skills

Bluebox exposes two loopback services plus local `stdio` MCP so external CRMs and agent skill packs can add local voice and consent-gated calling without bypassing the Human Airgap:

| Surface | Default Endpoint / Command | Role |
| --- | --- | --- |
| **Unified Daemon** | `http://127.0.0.1:4290` (`bluebox serve --spawn-voice`) | Health (`/health`), Cartesia/OpenAI voice API (`/tts/bytes`, `/stt/transcribe`, `/v1/audio/*`, WS `/tts/websocket`, `/stt/websocket`), Live Console API (`/api/console/{snapshot,action,setup,setup/open}`), Chat-Relay (`/api/relay/{caller,next,reply}`), Telephony Media Streams (`/api/telephony/{twiml,texml,stream}`), OAuth 2.1 PKCE HTTP MCP (`/mcp`), and `/SKILL.md`. |
| **Warm Voice Worker** | `http://127.0.0.1:4291` (loopback-only, supervised by `:4290`) | Dedicated Python FastAPI worker keeping `Paradee-8M`, `Kokoro-82M`, `Pocket-TTS`, `Phonon-2 MLX`, `Faster-Whisper`, and `Parakeet-v3` warm in memory. External clients should talk to `:4290` rather than `:4291` directly. |
| **Local `stdio` MCP** | `node packages/cli/src/main.ts mcp --stdio --data-dir ~/.bluebox` | 14 Ajv-validated tools (`additionalProperties: false`) for local MCP runtimes (or `pnpm --silent bluebox mcp --stdio`). |

### Homou CRM Integration
- Point Homou's local Bluebox calling provider at `BLUEBOX_BASE_URL=http://127.0.0.1:4290` (verified via `GET /health`).
- **Call lifecycle & airgap:** Homou prepares calls and checks call/policy state (`call_prepare`, `call_status`, `policy_status`, `allowlist_list` via MCP or `/api/console/snapshot` + `POST /api/console/action` with `X-Bluebox-Console: 1` for local operator-initiated actions). Bluebox remains the source of truth for posture, allowlist, Kill Switch, CoreAudio lease, and human approval.
- **Zero-cloud-cost transcripts & voice:** Homou can sync completed Bluebox call turns and consented recordings into its call log, and optionally point local transcription at `POST /stt/transcribe` (or OpenAI-compatible `POST /v1/audio/transcriptions`) and voice synthesis at `POST /tts/bytes` (or `POST /v1/audio/speech`).

### AutoGTM & Agent Skills Integration
- Serve Bluebox locally (`pnpm bluebox serve --host 127.0.0.1 --port 4290 --spawn-voice`) and install the Bluebox skill across agent skill roots with `pnpm --silent bluebox setup --install-skill`, or hand any agent `Read http://127.0.0.1:4290/SKILL.md and follow it.`
- Register Bluebox's `stdio` MCP server (or pair over OAuth 2.1 PKCE `POST /mcp`) alongside AutoGTM / Homou MCP so agents can look up contacts read-only (`contacts_search`), run zero-dial rehearsals (`call_rehearse`), draft consent-gated calls (`call_prepare`), and drive live human-approved turns via `call_relay_poll` / `call_relay_reply` — with zero autonomous cold dialing.

---

## Formal Verification

Every rule about safety, consent, money and links is written in `spec/` and proved in Dafny by `pnpm check`. On this version that is **435 proofs**, none left out and none taken on trust.

| Rules | Proofs | What is proved |
| --- | ---: | --- |
| [`spec/voice/index.md`](spec/voice/index.md) | 34 | A copied voice needs the speaker's consent. A voice in use cannot be deleted |
| [`spec/policy/index.md`](spec/policy/index.md) | 42 | `LocalSafe` and the kill switch block every real call. `Supervised` needs an allowed number and a person's yes. Every dial attempt is logged |
| [`spec/call/index.md`](spec/call/index.md) | 65 | One call at a time holds the Mac's sound. A recording is kept only when it was asked for and agreed to |
| [`spec/pairing/index.md`](spec/pairing/index.md) | 40 | An agent can never approve itself. A pairing works once, and a removed token stays removed |
| [`spec/core/index.md`](spec/core/index.md) | 5 | The four above agree with each other |
| [`spec/core/plans.md`](spec/core/plans.md) | 9 | Each price is above what it costs. Nothing is sold while it is switched off |
| [`spec/core/link.md`](spec/core/link.md) | 67 | Dialing, copying a voice and reading contacts never pass a link |
| [`spec/cloud/money.md`](spec/cloud/money.md) | 102 | Nobody spends more than they paid. Each payment counts once |
| [`spec/cloud/desk.md`](spec/cloud/desk.md) | 35 | One switch stops all paid work |
| [`spec/cloud/access.md`](spec/cloud/access.md) | 32 | A sign-in code works once. A removed key never works again |
| [`spec/console/index.md`](spec/console/index.md) | 4 | A copy on your own computer sells nothing and never asks the hosted service |

---

## Verified CLI & MCP Reference

Every CLI command supports `--json` and `--help`:

```sh
bluebox init [--data-dir <dir>] [--posture LocalSafe|Supervised|LiveAutonomous] [--json]
bluebox serve [--host 127.0.0.1] [--port 4290] [--voice-port 4291] [--data-dir ~/.bluebox] [--issuer <url>] [--console-dir <dir>] [--spawn-voice] [--smoke] [--json]
bluebox setup [--open accessibility|contacts|microphone|audio|reveal-helper] [--install-skill] [--data-dir ~/.bluebox] [--json]
bluebox talk [--once] [--say <text>] [--listen] [--model <id>] [--wait-timeout <sec>] [--silence-ms <ms>] [--no-chime] [--cmd "claude -p"|"codex exec"] [--voice <id>] [--llm-url <url>] [--dry-run] [--json]
bluebox brain <status|start> [--model <hf-id>] [--port 4292] [--llm-url <url>] [--json]
bluebox voice <list|health|speak|transcribe|clone> [--json]
bluebox call <rehearse|prepare|dial|live|status|hangup|kill-all> [--mode Rehearsal|Carrier|MacContinuity] [--json]
bluebox contacts search <query> [--limit <n>] [--json]
bluebox allowlist <list|add|remove> [<number>] [--json]
bluebox policy <status|posture|kill|resume> [<posture>] [--json]
bluebox pair <start|approve|tokens|revoke> [--json]
bluebox mcp [--stdio|--describe] [--data-dir ~/.bluebox] [--json]
bluebox connect <code|status|off> [--allow calls,relay,safety] [--json]
bluebox billing plans [--json]
bluebox doctor [--data-dir ~/.bluebox] [--json]
```

**Local `stdio` MCP Client Config** (works in any MCP client — use `node` directly or `pnpm --silent`; never bare `pnpm bluebox mcp --stdio`, which prints pnpm's 2-line script banner to `stdout` and breaks strict JSON-RPC clients):

```json
{
  "mcpServers": {
    "bluebox": {
      "command": "node",
      "args": ["packages/cli/src/main.ts", "mcp", "--stdio", "--data-dir", "~/.bluebox"]
    }
  }
}
```

```sh
pnpm --silent bluebox mcp --stdio --data-dir ~/.bluebox
```

**14 Strictly Validated MCP Tools (`additionalProperties: false`):**
`voice_list` · `voice_speak` · `voice_transcribe` · `voice_clone` · `call_rehearse` · `call_prepare` · `call_dial` · `call_status` · `call_hangup` · `call_relay_poll` · `call_relay_reply` · `policy_status` · `allowlist_list` · `contacts_search`

---

## Workspace Layout & Local Verification

| Path | Package | Role |
| --- | --- | --- |
| `spec/` | Rules | Written in Quint and proved in Dafny: voice, policy, call, pairing, core, console and the hosted service |
| `packages/core` | `@bluebox/core` | Generated Effect 4 / VibeLang state machines & zero-dependency pure utilities |
| `packages/voice` | `@bluebox/voice` | Warm Python voice daemon (`Paradee-8M`, `Kokoro-82M`, `Pocket-TTS`, `Phonon-2 MLX`, `Faster-Whisper`, `FluidAudio Parakeet-v3`), Swift CoreAudio helpers + `bluebox_mac_duplex.py`, Cartesia/OpenAI HTTP+WS router |
| `packages/phone` | `@bluebox/phone` | Node 26 `node:sqlite` WAL store, encrypted secrets, CallBrain + Chat-Relay, Rehearsal / Carrier / Mac Continuity transports |
| `packages/mcp` | `@bluebox/mcp` | Dual-transport (`stdio` + OAuth 2.1 PKCE HTTP) MCP server with 14 Ajv-validated tools (including read-only `contacts_search`) wired to `Pairing.Machine` |
| `packages/eliza-bridge` | `@elizaos/plugin-bluebox` | Standalone ElizaOS v4 local ASR/TTS plugin, `ITranscriptionService`, actions, provider, and `CallBrain` |
| `packages/cli` | `@bluebox/cli` | `bluebox` CLI (`--json`), `setup`, `talk`, `brain`, `contacts`, `doctor`, direct SIP/RTP & Media Streams, live Console API, and unified `bluebox serve` daemon (`127.0.0.1:4290`) |
| `apps/console` | `@bluebox/console` | The pages: the site (`/`), prices, the guide, accounts for the hosted service, and the local console (`/console`) |
| `apps/cloud` | `@bluebox/cloud` | The hosted service, off unless its owner switches it on. Running Bluebox yourself does not need it |
| `Dockerfile`, `compose.yaml`, `scripts/install.sh` | Run it yourself | The container and the one-line install |
| `skills/bluebox/SKILL.md` | Agent Skill | 100% agent-agnostic onboarding skill served at `/SKILL.md` and `/.well-known/agent-skills/bluebox/SKILL.md` |
| `docs/BENCHMARKS.md` | Speed Evidence | Verified `python3 packages/voice/native/bench_voice.py --markdown` per-model & per-voice latency tables + `BlackHole 2ch` hardware loopback proof |
| `docs/HOSTING_AND_TIERS.md` | Hosting | What is free, what hosting sells, how it is built and how the site is published |
| `.env.example` | Settings | Every setting with an empty value |
| `scripts/deploy-cloud.mjs` | Publishing | Shows what publishing the hosted service would make and cost. Sends nothing without `--publish` and a typed yes |
| `scripts/verify-console-dist.mjs` | Site check | `pnpm console:check` looks for missing files and for private data in the built pages |

## Hosting

Nothing here is needed to run Bluebox yourself.

There is also a hosted service, in [`apps/cloud`](apps/cloud). **It is not open, and nothing is for sale.** When it opens it will sell two things: a *link*, one web address that lets online agents use the Bluebox on your own computer, and prepaid hosted speech. It makes no real phone calls and does not copy voices, and a link works only while your computer is awake.

You can try all of it on your own computer, with a pretend Stripe and pretend email. Nothing leaves your computer:

```sh
pnpm build
pnpm --filter @bluebox/cloud run try
```

Prices, limits and how it works are in [`docs/HOSTING_AND_TIERS.md`](docs/HOSTING_AND_TIERS.md). `pnpm bluebox billing plans` prints the prices without going online.

To check your copy of the source:

```sh
pnpm build
pnpm console:check
pnpm quick
pnpm check
python3 packages/voice/native/bench_voice.py --markdown
```

## License, External Dependencies & Model Attribution

Bluebox source code is **100% MIT** — see [LICENSE](LICENSE).

### Optional External System Tools (Not Bundled)
- **[BlackHole 2ch](https://github.com/ExistentialAudio/BlackHole) (GPL-3.0):** Optional macOS virtual CoreAudio loopback driver used only for `MacContinuity` calling. BlackHole is **never vendored or redistributed** by Bluebox; users who want Mac Phone Continuity install it separately (for example via `brew install blackhole-2ch`).

### External Local Model Weights (Downloaded On Demand / User-Cached)
Bluebox does not bundle model weights in this repository. Running `packages/voice/native/setup-voice-env.sh` or starting local speech/LLM engines downloads or reads cached third-party models under their respective upstream licenses:

| Engine / Role | Upstream Model / Repo | License |
| --- | --- | --- |
| `paradee-8m` (default streaming TTS) | [`sahilmahendrakar/paradee`](https://github.com/sahilmahendrakar/paradee) | Apache-2.0 |
| `kokoro-82m` (high-fidelity local TTS) | [`hexgrad/Kokoro-82M`](https://huggingface.co/hexgrad/Kokoro-82M) (`kokoro-onnx`) | Apache-2.0 |
| `pocket-tts` (optional zero-shot voice cloning) | [`mlx-community/pocket-tts`](https://huggingface.co/mlx-community/pocket-tts) (from [`kyutai/pocket-tts`](https://huggingface.co/kyutai/pocket-tts)) | CC-BY-4.0 (attribution required) |
| `phonon-2` (Apple Silicon MLX STT) | [`FermionResearch/Phonon-2`](https://huggingface.co/FermionResearch/Phonon-2) (`fermion-research`) | CC-BY-4.0 (attribution required) |
| `faster-whisper` (CPU int8 STT) | [`Systran/faster-whisper-tiny.en`](https://huggingface.co/Systran/faster-whisper-tiny.en) | MIT |
| `parakeet-v3` (Apple Neural Engine CoreML STT) | [`FluidInference/parakeet-tdt-0.6b-v3-coreml`](https://huggingface.co/FluidInference/parakeet-tdt-0.6b-v3-coreml) (NVIDIA Parakeet TDT 0.6B v3) | CC-BY-4.0 (attribution required) |
| Local standalone LLM brain default (`bluebox brain start`) | [`mlx-community/Llama-3.2-3B-Instruct-4bit`](https://huggingface.co/mlx-community/Llama-3.2-3B-Instruct-4bit) (overridable via `--model`) | Llama 3.2 Community License |
