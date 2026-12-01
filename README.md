<div align="center">

# bluebox

**Local-first Voice OS & Agent Phone.**

Drop-in Cartesia-compatible local speech synthesis & transcription, macOS Phone Continuity calling, ElizaOS v4 plugin, and OAuth 2.1 MCP — where **agents connect in one click and you hold the safety airgap.**

<p>
  <a href="spec/lock.json"><img src="https://img.shields.io/badge/Dafny_Proofs-186%2F186_Proved-15803d?style=for-the-badge" alt="186/186 Dafny Proved" /></a>
  <a href="https://vibestack.fun"><img src="https://img.shields.io/badge/Built_on-Vibestack-18181b?style=for-the-badge" alt="Built on Vibestack" /></a>
  <a href="https://vibelang.sh"><img src="https://img.shields.io/badge/Written_in-VibeLang-18181b?style=for-the-badge" alt="Written in VibeLang" /></a>
  <a href="https://nodejs.org"><img src="https://img.shields.io/badge/Runtime-Node_26-18181b?style=for-the-badge" alt="Node 26" /></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-100%25_MIT-18181b?style=for-the-badge" alt="MIT License" /></a>
</p>

</div>

---

## Plain-English Mental Model

Bluebox gives every AI agent on your machine or phone a **fast, zero-cold-start local voice** and a **consent-gated personal phone line** without shipping your audio or credentials to a third-party cloud:

1. **Warm Local Voice OS (`127.0.0.1:4290` / `4291`):** Keeps lightweight ONNX & Apple Silicon MLX speech engines warm in memory (`Paradee-8M-v1.3` ~8.5 MB at **25–75 ms** warm / 59x–98x real-time, `Kokoro-82M` at **512 ms** warm, `Phonon-2` MLX STT at **26–33 ms** warm / ~142x real-time, `Faster-Whisper`, optional `FluidAudio` CoreML & `Qwen3-TTS` cloning) behind a **drop-in Cartesia-compatible & OpenAI-compatible HTTP/WebSocket API**.
2. **Consent-Gated Agent Phone:** Agents can rehearse calls locally under `LocalSafe`, draft calls (`call_prepare`), and drive live turns via the **Agent Chat-Relay** or **ElizaOS v4** — while **you** hold the airgap (`LocalSafe` / `Supervised` / `LiveAutonomous` posture dial, E.164 allowlist, instant Kill Switch, exclusive CoreAudio route lease, and explicit recording consent).
3. **One-Click Agent Ecosystem:** Connect Antigravity, Codex, Claude Code, ChatGPT, Claude, Cursor, OpenClaw, Hermes, Nub Stack, or ElizaOS v4 via **`SKILL.md`**, **`stdio` MCP**, **OAuth 2.1 PKCE Streamable HTTP `/mcp`**, or **`@elizaos/plugin-bluebox`**.

---

## Zero-Touch Agent Onboarding

Paste this into **Antigravity, Codex, Claude Code, ChatGPT, Claude, Cursor, OpenClaw, or Hermes** while `bluebox serve` is running (or point your agent at `skills/bluebox/SKILL.md`):

```text
Read http://127.0.0.1:4290/SKILL.md and follow it.
```

<p>
  <a href="https://claude.ai/code/new?q=Read%20http%3A%2F%2F127.0.0.1%3A4290%2FSKILL.md%20and%20follow%20it."><img src="https://img.shields.io/badge/Launch-Claude_Code-D97757?style=for-the-badge" alt="Launch in Claude Code" /></a>
  <a href="https://chatgpt.com/?q=Read%20http%3A%2F%2F127.0.0.1%3A4290%2FSKILL.md%20and%20follow%20it.&disable_auto_send=1&no_universal_links=1"><img src="https://img.shields.io/badge/Launch-ChatGPT-10A37F?style=for-the-badge" alt="Launch in ChatGPT" /></a>
  <a href="https://claude.ai/new?q=Read%20http%3A%2F%2F127.0.0.1%3A4290%2FSKILL.md%20and%20follow%20it."><img src="https://img.shields.io/badge/Launch-Claude-B45309?style=for-the-badge" alt="Launch in Claude" /></a>
  <a href="https://cursor.com/link/prompt?text=Read%20http%3A%2F%2F127.0.0.1%3A4290%2FSKILL.md%20and%20follow%20it."><img src="https://img.shields.io/badge/Launch-Cursor-1D4ED8?style=for-the-badge" alt="Launch in Cursor" /></a>
</p>

> Open **`http://127.0.0.1:4290/`** for the agent-first landing page (native `agent-deeplinks` buttons for all 8 agents — **Antigravity, Codex, Claude Code, ChatGPT, Claude, Cursor, OpenClaw, Hermes** — plus live `Paradee-8M` & `2600 Hz` showcase) and **`http://127.0.0.1:4290/console`** for the local **Human Airgap Console** (voice auditioning, posture/allowlist controls, pairing approvals, and a 1-click emergency Kill Switch).

---

## Quickstart

Requirements: **Node 26+** and **pnpm 10+**.

```sh
pnpm install
pnpm build
pnpm bluebox doctor --json
pnpm bluebox init --posture LocalSafe --json
pnpm bluebox serve --host 127.0.0.1 --port 4290 --spawn-voice
```

Once running, open **`http://127.0.0.1:4290/`** for onboarding & live voice showcase and **`http://127.0.0.1:4290/console`** for the local Human Airgap Console.

To install the unified local Python voice environment (`~/.bluebox/venv` with `Paradee-8M`, `Kokoro-82M`, `Faster-Whisper`, and Apple Silicon `Phonon-2` MLX):

```sh
bash packages/voice/native/setup-voice-env.sh
```

---

## Architecture

```mermaid
flowchart LR
  subgraph Agents["Agents & Clients"]
    A1["Local MCP (stdio): Antigravity, Codex, Claude Code, Cursor, OpenClaw, Hermes"]
    A2["Remote MCP (OAuth 2.1 PKCE HTTP): ChatGPT, Claude, Mobile Agents"]
    A3["ElizaOS v4 (@elizaos/plugin-bluebox): Local ASR/TTS + Actions"]
    A4["Cartesia & OpenAI SDK Drop-In Clients"]
  end

  subgraph Daemon["Bluebox Unified Daemon (127.0.0.1:4290 · Node 26 · VibeLang)"]
    CORE["@bluebox/core\n186/186 Dafny Proved Specs\nVoice · Policy · Call · Pairing"]
    MCP["@bluebox/mcp\n13 Ajv Tools · OAuth 2.1 PKCE\nSHA-256 Hashed Tokens"]
    PHONE["@bluebox/phone\nSQLite WAL · CallBrain · Chat-Relay\nMac Continuity · Cartesia Cloud"]
    UI["apps/console\nHuman Airgap Deck & Voice Lab"]
  end

  subgraph Voice["Warm Local Voice Daemon (127.0.0.1:4291)"]
    TTS["TTS: Paradee-8M · Kokoro-82M · Qwen3-TTS"]
    STT["STT: Phonon-2 MLX · Faster-Whisper · FluidAudio"]
    CA["macOS CoreAudio: BlackHole 2ch · bluebox-audio-tap · bluebox-audio-route"]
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

## Mac Phone Continuity & CoreAudio Duplex Setup

For real outbound calls on macOS via iPhone Continuity (zero telephony carrier lock-in):

1. Install **BlackHole 2ch** (`brew install blackhole-2ch`) and enable **Calls on Other Devices** in iPhone Settings → Phone.
2. Compile the included Swift CoreAudio helpers (`bluebox-audio-tap` & `bluebox-audio-route`) to `~/.bluebox/bin/` (handled automatically by `setup-voice-env.sh` and verified by `bluebox doctor`).
3. Switch posture to `Supervised`, allowlist a destination number, and prepare or rehearse a call:
   ```sh
   pnpm bluebox allowlist add +14155550101 --json
   pnpm bluebox policy posture Supervised --json
   pnpm bluebox call rehearse --to +14155550101 --objective "Confirm business hours" --json
   pnpm bluebox call prepare --to +14155550101 --objective "Confirm appointment" --mode MacContinuity --json
   ```
4. Bluebox acquires an atomic `0o600` CoreAudio route lease (`~/.bluebox/state/audio-route-lease.json`) with stale-PID recovery and a formal `needsHangup` safety guard so your real microphone is never restored prematurely mid-call.

---

## Formal Verification (**186 / 186 Dafny 4.11 Obligations Proved**)

Every core safety, consent, audio-lease, and agent-pairing invariant is modeled in Quint (`spec/*/index.md`) and **100% mathematically proved in Dafny 4.11** (zero unproved obligations, zero trusted skips):

| Formal Spec | Proved Obligations | Key Proved Invariants |
| --- | --- | --- |
| [`spec/voice/index.md`](spec/voice/index.md) | **34 / 34** | Unique voice & job IDs, cloned voices strictly require `speakerConsent == true`, active synthesis jobs block voice deletion, terminal jobs stay terminal, local vs cloud engine separation. |
| [`spec/policy/index.md`](spec/policy/index.md) | **42 / 42** | Zero-declassification `SecretApiKey` / `SecretKeyring`, `LocalSafe` & `killSwitch` unconditionally block live dialing, `Supervised` requires allowlist + human confirmation, strictly sequenced append-only dial audit log. |
| [`spec/call/index.md`](spec/call/index.md) | **65 / 65** | Unique `callId` & `idempotencyKey`, exclusive `MacContinuity` `audioLeaseOwner`, `needsHangup` lease protection, recording persistence strictly gated on `recordRequested && ConsentGranted`, monotonic turns & frozen terminal calls. |
| [`spec/pairing/index.md`](spec/pairing/index.md) | **40 / 40** | Zero-declassification `SecretTokenVault`, agents never self-approve (`humanConfirmed == true` required), single-use pairing collection, monotonic clock expiration, permanent token revocation. |
| [`spec/core/index.md`](spec/core/index.md) | **5 / 5** | Cross-machine laws uniting audio lease ownership, local streaming engines, policy dial gating, recording consent, and pairing token usability. |

---

## Verified CLI & MCP Reference

Every CLI command supports `--json` and `--help`:

```sh
bluebox init [--data-dir <dir>] [--posture LocalSafe|Supervised|LiveAutonomous] [--json]
bluebox serve [--host 127.0.0.1] [--port 4290] [--voice-port 4291] [--data-dir ~/.bluebox] [--spawn-voice] [--smoke] [--json]
bluebox voice <list|health|speak|transcribe|clone> [--json]
bluebox call <rehearse|prepare|dial|status|hangup|kill-all> [--json]
bluebox allowlist <list|add|remove> [<number>] [--json]
bluebox policy <status|posture|kill|resume> [<posture>] [--json]
bluebox pair <start|approve|tokens|revoke> [--json]
bluebox mcp [--stdio|--describe] [--data-dir ~/.bluebox] [--json]
bluebox doctor [--data-dir ~/.bluebox] [--json]
```

**Local `stdio` MCP Client Config** (use `node` directly or `pnpm --silent` — never bare `pnpm bluebox mcp --stdio`, which prints pnpm's 2-line script banner to `stdout` and breaks strict JSON-RPC clients):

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

**13 Strictly Validated MCP Tools (`additionalProperties: false`):**
`voice_list` · `voice_speak` · `voice_transcribe` · `voice_clone` · `call_rehearse` · `call_prepare` · `call_dial` · `call_status` · `call_hangup` · `call_relay_poll` · `call_relay_reply` · `policy_status` · `allowlist_list`

---

## Workspace Layout & Local Verification

| Path | Package | Role |
| --- | --- | --- |
| `spec/` | Formal Specs | Quint + Dafny 4.11 specs (`186/186` proved) for `voice`, `policy`, `call`, `pairing`, `core`, `console` |
| `packages/core` | `@bluebox/core` | Generated Effect 4 / VibeLang state machines & zero-dependency pure utilities |
| `packages/voice` | `@bluebox/voice` | Warm Python voice daemon (`Paradee-8M`, `Kokoro-82M`, `Phonon-2`), Swift CoreAudio helpers, Cartesia/OpenAI HTTP+WS router |
| `packages/phone` | `@bluebox/phone` | Node 26 `node:sqlite` WAL store, encrypted secrets, CallBrain + Chat-Relay, Rehearsal / Mac Continuity / Cartesia Cloud transports |
| `packages/mcp` | `@bluebox/mcp` | Dual-transport (`stdio` + OAuth 2.1 PKCE HTTP) MCP server with 13 Ajv-validated tools wired to `Pairing.Machine` |
| `packages/eliza-bridge` | `@elizaos/plugin-bluebox` | Standalone ElizaOS v4 local ASR/TTS plugin, `ITranscriptionService`, actions, provider, and `CallBrain` |
| `packages/cli` | `@bluebox/cli` | `bluebox` CLI (`--json`), `doctor`, live Console API, and unified `bluebox serve` daemon (`127.0.0.1:4290`) |
| `apps/console` | `@bluebox/console` | React 19 + Tailwind v4 + `agent-deeplinks` landing (`/`) & Human Airgap Console (`/console`) |
| `skills/bluebox/SKILL.md` | Agent Skill | Zero-touch onboarding skill served at `/SKILL.md` and `/.well-known/agent-skills/bluebox/SKILL.md` |

Run verification locally:

```sh
pnpm build
pnpm quick
pnpm check
```

## License

100% MIT — see [LICENSE](LICENSE).
