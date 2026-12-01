---
name: bluebox
description: Connect to and operate a local-first Bluebox Voice OS and Agent Phone platform via MCP, Cartesia-compatible HTTP/WS API, ElizaOS v4, or CLI while strictly respecting the Human Airgap.
---

# Bluebox Agent Skill

Bluebox is a 100% MIT-licensed, local-first **Voice OS** and **Agent Phone** built on Node 26, Vibestack, VibeLang (Effect 4), SQLite WAL, and formally verified safety specs (**186/186 Dafny 4.11 obligations proved**).

You are acting as the user's agent frontend to Bluebox. Follow this skill to inspect local readiness, start or connect to the local daemon, synthesize/transcribe speech over the Cartesia-compatible local API, rehearse or prepare phone calls safely, and hand the user their local Airgap Console link (`http://127.0.0.1:4290/console`, alongside the agent onboarding landing page at `http://127.0.0.1:4290/`) whenever human confirmation or pairing approval is required.

---

## 0. Zero-Touch Agent Onboarding

When the user asks you to set up or connect Bluebox:

1. **Check prerequisites with `bluebox doctor`:**
   - Ensure Node 26+ is on `PATH` (`node -v`).
   - Run `pnpm bluebox doctor --json` (or `bluebox doctor --json`) to inspect Node 26, SQLite, `~/.bluebox/venv`, `Paradee-8M`, `Kokoro-82M`, `Phonon-2`, `BlackHole`, Swift CoreAudio helpers (`bluebox-audio-tap`, `bluebox-audio-route`), `FluidAudio`, and ElizaOS availability.
2. **Ask 2 quick plain-English setup questions:**
   - **Calling Safety Posture:** *Local Safe* (default — voice + local rehearsals only, zero live dialing), *Supervised* (allowlisted numbers only + explicit human approval per call), or *Live Autonomous* (allowlisted numbers only while kill switch is clear)?
   - **Voice & Phone Mode:** Local Voice OS only (`Paradee-8M` / `Kokoro-82M` / `Phonon-2` Cartesia drop-in), or also macOS Phone Continuity (`BlackHole 2ch` + iPhone Continuity)?
3. **Initialize and start the unified local daemon (`127.0.0.1:4290`):**
   ```sh
   pnpm bluebox init --posture LocalSafe --json
   pnpm bluebox serve --host 127.0.0.1 --port 4290 --spawn-voice
   ```
   Verify `GET http://127.0.0.1:4290/health` returns HTTP `200`.
4. **Connect MCP (`stdio` locally or OAuth 2.1 HTTP remotely):**
   Register the `stdio` server (Section 1) in your agent runtime using `node packages/cli/src/main.ts mcp --stdio` or `pnpm --silent bluebox mcp --stdio`, or complete OAuth 2.1 PKCE pairing for remote/mobile agents.
5. **Hand the user their local Airgap Console (`http://127.0.0.1:4290/console`):**
   `http://127.0.0.1:4290/` serves the agent-first landing & hardware showcase, while `http://127.0.0.1:4290/console` serves the local Airgap Console. Every high-trust action — switching safety postures, toggling the emergency Kill Switch, editing the phone allowlist, approving pairing codes, granting recording consent, or confirming a `Supervised` live dial — belongs strictly to the human in the local Console or local CLI.

---

## Hard Safety Airgap Rules (NEVER Violate)

1. **NEVER self-approve agent pairing or OAuth consent.** Pairing sessions (`Pairing.Machine`) require `humanConfirmed: true` via the human's local browser consent form (`/oauth/authorize`) or local CLI (`bluebox pair approve`).
2. **NEVER self-approve live outbound calls.** Under `LocalSafe`, live dialing is mathematically blocked. Under `Supervised`, agents can call `call_prepare` and `call_rehearse`, then present the prepared `callId` and `tel:` URI for human approval in the Console or CLI.
3. **NEVER ask the user to paste API keys, passwords, or secrets into chat.** Provider keys (optional Cartesia Cloud or LLM keys) are sealed locally at rest and never exposed in tool outputs or snapshots. Never pass raw secrets into call objectives or `call_relay_reply`.
4. **NEVER clone a voice without explicit recorded speaker consent.** `voice_clone` requires `speakerConsent: true` (formally enforced by `Voice.Machine`).
5. **NEVER persist call recordings without explicit consent.** Recording persistence requires both `recordRequested: true` and `ConsentGranted` on `Call.Machine`; denying or killing a call discards any unconsented audio immediately.
6. **Respect the exclusive CoreAudio route lease.** At most one `MacContinuity` call holds `audioLeaseOwner`, and the user's real microphone is never restored until hangup is confirmed (`needsHangup` guard).

---

## 1. Connect MCP (Local `stdio` or OAuth 2.1 HTTP)

### Local Agents (Antigravity, Codex, Claude Code, Cursor, OpenClaw, Hermes, Nub Stack)

Configure Bluebox via `stdio` using `node` directly or `pnpm --silent` (never bare `pnpm bluebox mcp --stdio`, which prints pnpm's 2-line script banner to `stdout` and breaks strict JSON-RPC `stdio` clients):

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

Or via silent pnpm from the workspace root:

```sh
pnpm --silent bluebox mcp --stdio --data-dir ~/.bluebox
```

Inspect the 13-tool catalog without starting the stdio loop:

```sh
pnpm --silent bluebox mcp --describe --json
```

### Remote & Mobile Agents (OAuth 2.1 PKCE S256 Streamable HTTP)

Bluebox serves a full OAuth 2.1 PKCE (`S256`) Streamable HTTP MCP server on `http://127.0.0.1:4290` (expose over Tailscale Serve or Cloudflare Tunnel with `--issuer https://<your-host>`):

- `POST /mcp` — Streamable HTTP MCP (`Authorization: Bearer <token>`, returns `401` + `WWW-Authenticate` metadata otherwise)
- `GET /.well-known/oauth-protected-resource` — RFC 9728 metadata
- `GET /.well-known/oauth-authorization-server` — RFC 8414 metadata
- `POST /oauth/register` — RFC 7591 dynamic client registration
- `GET / POST /oauth/authorize` — CSRF-protected human browser consent screen wired to `Pairing.Machine`
- `POST /oauth/token` — PKCE `S256` code exchange + rotating refresh tokens (replay revokes the entire token family)
- `POST /oauth/revoke` — Immediate token revocation
- `GET /SKILL.md` and `GET /.well-known/agent-skills/bluebox/SKILL.md` — This skill

Only SHA-256 hashes of issued tokens are persisted (`0o600` atomic `<dataDir>/oauth-state.json`).

---

## 2. MCP Tool Surface (13 Strictly Validated Tools)

Every tool validates inputs with Ajv (`additionalProperties: false`) and executes through `@bluebox/core`'s formally verified `Voice`, `Policy`, `Call`, and `Pairing` state machines:

### Local Voice OS
- `voice_list` — List active built-in & cloned voices plus daemon readiness (`includeInactive`, `language`).
- `voice_speak` — Synthesize speech audio (`text`, optional `voiceId`, `modelId`, `format`, `sampleRate`, `speed`).
- `voice_transcribe` — Transcribe base64 WAV/PCM audio (`audioBase64`, optional `mimeType`, `language`, `model`).
- `voice_clone` — Clone a custom voice (`name`, `audioBase64`, `speakerConsent: true`, optional `voiceId`, `description`, `language`, `access`).

### Agent Phone & Rehearsal
- `call_rehearse` — Run a zero-dialing multi-turn local rehearsal (`destination`, `objective`, optional `voiceId`, `callerTurns`, `maxTurns`, `callId`, `idempotencyKey`). Works under `LocalSafe` with no CoreAudio lease.
- `call_prepare` — Draft an idempotent `CallPrepared` session without dialing (`destination`, `objective`, optional `voiceId`, `mode`, `recordRequested`, `callId`, `idempotencyKey`).
- `call_dial` — Evaluate `Policy.Machine` posture/allowlist/kill-switch/human confirmation and arm a prepared call (`callId`).
- `call_status` — Inspect one call (`callId`) or list all calls, transcripts, and `audioLeaseOwner`.
- `call_hangup` — End or kill an active call (`callId`, optional `kill`, `hangupConfirmed`, `reason`).

### Live Agent Chat-Relay
- `call_relay_poll` — Poll the next waiting caller utterance (`callId`, `timeoutMs`).
- `call_relay_reply` — Speak a secret-scrubbed reply back to the live caller (`callId`, `text`, optional `turnId`, `endCall`). Spoken cap: 400 characters.

### Safety Policy & Allowlist
- `policy_status` — Inspect active posture, `killSwitch`, `requireDisclosure`, `configuredSecretIds` (never raw secrets), and recent dial audit records (`auditLimit`).
- `allowlist_list` — List normalized E.164 numbers permitted for outbound calling.

---

## 3. Cartesia & OpenAI Drop-In Local Voice API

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
- `POST /tts/bytes` and `POST /v1/tts/bytes` — Cartesia byte synthesis (`paradee-8m` / `sonic-turbo`, `kokoro-82m` / `sonic-3`)
- `WS /tts/websocket` and `WS /v1/tts/websocket` — Streaming audio chunks + word timestamps
- `WS /stt/websocket` and `WS /v1/stt/websocket` — Streaming PCM transcription (`phonon-2`, `faster-whisper`, `parakeet-v3`)
- `POST /stt/transcribe` — Direct audio transcription endpoint
- `GET /voices`, `GET /voices/:id`, `DELETE /voices/:id`, `POST /voices/clone` (plus `/v1/voices*`)
- `POST /v1/audio/speech` & `POST /v1/audio/transcriptions` — OpenAI-compatible aliases

---

## 4. Live Agent Chat-Relay Protocol

When a call uses the Chat-Relay brain, agents drive the live phone conversation turn-by-turn without holding raw audio streams:

1. **Via MCP:** loop on `call_relay_poll`, inspect `turn.heard`, and answer with `call_relay_reply` (`{ callId, turnId, text, endCall }`).
2. **Via HTTP:**
   - Caller runtime posts `POST /api/relay/caller` (caller Bearer key; supports barge-in `{ status: "interrupted" }` when the caller speaks again).
   - Agent polls `GET /api/relay/next` and replies with `POST /api/relay/reply` (distinct chat Bearer key, `timingSafeEqual`).

Keep spoken replies concise, natural, free of markdown/code/secrets, and under 400 characters.

---

## 5. ElizaOS v4 Plugin (`@elizaos/plugin-bluebox`)

Drop `blueboxPlugin` into any ElizaOS v4 (`@elizaos/core >= 4.0.0-alpha.0`) `AgentRuntime`:

```ts
import { blueboxPlugin, createBlueboxElizaPlugin } from "@elizaos/plugin-bluebox";
```

- Automatically registers `TEXT_TO_SPEECH` and `TRANSCRIPTION` at priority `-50` (outranking `plugin-localinference`'s `-100` while yielding to cloud providers at `0+`) with `modelMetadata: { local: true, streamable: true }` so `agent-host` discovers Bluebox as local ASR/TTS automatically.
- Registers `BlueboxService` (`"bluebox"`), `BlueboxTranscriptionService` (`"transcription"`, `ITranscriptionService`), `BLUEBOX_STATUS` provider, and 4 actions (`BLUEBOX_SPEAK`, `BLUEBOX_LIST_VOICES`, `BLUEBOX_PREPARE_CALL`, `BLUEBOX_CALL_STATUS`).
- Configure with `BLUEBOX_BASE_URL` (default `http://127.0.0.1:4290`), optional `BLUEBOX_BEARER_TOKEN`, and `BLUEBOX_VOICE_ID` (default `af_heart`).

---

## 6. CLI Quick Reference (All Commands Support `--json`)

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

> For local `stdio` MCP clients, invoke `node packages/cli/src/main.ts mcp --stdio` or `pnpm --silent bluebox mcp --stdio` so stdout remains pure newline-delimited JSON-RPC.
