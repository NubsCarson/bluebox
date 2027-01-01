<div align="center">

# bluebox

**A local voice and a phone for any AI agent.**

Your agent can speak, listen and, after your yes, make a phone call. The voices run on your own computer.

<p>
  <a href="#formal-verification"><img src="https://img.shields.io/badge/Rules-Proved_in_Dafny-15803d?style=for-the-badge" alt="Rules proved in Dafny" /></a>
  <a href="docs/BENCHMARKS.md"><img src="https://img.shields.io/badge/Speed-33--96ms_TTS_%C2%B7_31--47ms_STT-0f766e?style=for-the-badge" alt="Verified Local Speed Benchmarks" /></a>
  <a href="https://vibestack.fun"><img src="https://img.shields.io/badge/Built_on-Vibestack-18181b?style=for-the-badge" alt="Built on Vibestack" /></a>
  <a href="https://vibelang.sh"><img src="https://img.shields.io/badge/Written_in-VibeLang-18181b?style=for-the-badge" alt="Written in VibeLang" /></a>
  <a href="https://nodejs.org"><img src="https://img.shields.io/badge/Runtime-Node_26-18181b?style=for-the-badge" alt="Node 26" /></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-18181b?style=for-the-badge" alt="MIT License" /></a>
</p>

</div>

---

## Start

On a Mac or Linux, in a terminal:

```sh
curl -fsSL https://raw.githubusercontent.com/NubsCarson/bluebox/main/scripts/install.sh | sh
~/.local/bin/bluebox serve --spawn-voice
```

The first line takes a few minutes. It needs no account and never asks for a password. On a Mac it needs Apple's command line tools (`xcode-select --install`), and it says so when they are missing. It needs about 4 GB. The first start takes about a minute longer because it loads more models, and until then listening answers that no engine is ready. After an update, stop Bluebox and start it again.

Leave the second line running, and open the Control Panel from another terminal:

```sh
~/.local/bin/bluebox console
```

Then tell your agent, on the same computer:

```text
Read http://127.0.0.1:4290/SKILL.md and follow it.
```

Bluebox starts in the safe setting: practice calls only, no real phone rings. To make a practice call, start a language model in one terminal and the call in another:

```sh
~/.local/bin/bluebox brain start
~/.local/bin/bluebox call rehearse --objective "Ask when the shop opens" --caller-turn "Hello?"
```

Nobody is called. `--caller-turn` is what the other side says, and Bluebox answers as it would on the phone. The first line downloads a model of about 2 GB the first time and needs a Mac with an Apple chip. On other computers start Ollama or LM Studio instead.

## What Is Free, and What We Host

| | Run it yourself | Hosted by us |
| --- | --- | --- |
| Now | **Open.** Free, complete and MIT licensed | **Not open yet.** Nothing is for sale |
| What it is | Local voices, listening, copying a voice with the speaker's consent (on a Mac with an Apple chip), practice calls, real calls from a Mac or through a paired phone, and a connection for any agent | One web address that lets online agents reach the Bluebox on your own computer, and prepaid hosted speech |
| Account | None. It does not call us | An email address |

**Real calls need a person's yes, and a way out:** a Mac with your iPhone, a [phone paired over Bluetooth](#a-paired-phone-over-bluetooth---mode-handsfree) (new, not yet tried on a real phone), or a phone company account. You say yes once to a number, in the computer's own sign-in window: Touch ID or the password on a Mac, Windows Hello or the Windows password on Windows, the desktop's password window on Linux. Then you choose: Bluebox asks you before each call (`Supervised`), or calls to your saved numbers just go out (`bluebox policy posture LiveAutonomous`, which asks you once). No flag, web page or agent message can answer that window ([what this can and cannot do](#human-airgap-guarantee)). In the container you get voices and practice calls. After 30 minutes Bluebox ends a real call by itself: it says goodbye and hangs up.

## What It Does

1. **Any agent:** Works with **Antigravity, Claude Code, Codex, Grok Bot, ChatGPT, Claude, Cursor, OpenClaw, Hermes, ElizaOS v4, Homou CRM, AutoGTM**, or any MCP, Cartesia SDK, or OpenAI Audio client via **`SKILL.md`**, **`stdio` MCP**, **OAuth 2.1 PKCE Streamable HTTP `/mcp`**, or **`@elizaos/plugin-bluebox`**.
2. **Local voice (`127.0.0.1:4290` / `4291`):** Keeps the speech engines warm in memory: `Paradee-8M` and `Kokoro-82M` speak, `Pocket-TTS` speaks with a voice cloned with consent, and `Phonon-2 MLX`, `Faster-Whisper` and (if `fluidaudiocli` is installed) `FluidAudio Parakeet-v3` listen. All of it sits behind a **Cartesia- and OpenAI-compatible HTTP/WebSocket API**.
3. **A phone that calls only the numbers you allowed:** Calls over your iPhone and Mac (`MacContinuity` with `BlueboxHelper.app`), through a phone paired over Bluetooth (`HandsFree`) or your own phone company account (`Carrier`), and free local **`Rehearsal`** calls that dial nobody. Agents can look up your Mac contacts read-only (`contacts_search`), rehearse, prepare a call (`call_prepare`) and answer live turns. You keep the safety setting (`LocalSafe` / `Supervised` / `LiveAutonomous`), the list of allowed numbers and the Kill Switch. Bluebox does not record calls; it keeps the written turns.

---

## Connect an Agent

While `bluebox serve` is running, this button opens Cursor on your computer with the line from [Start](#start) already typed. [`skills/bluebox/SKILL.md`](skills/bluebox/SKILL.md) is what it reads:

<p>
  <a href="https://cursor.com/link/prompt?text=Read%20http%3A%2F%2F127.0.0.1%3A4290%2FSKILL.md%20and%20follow%20it."><img src="https://img.shields.io/badge/Launch-Cursor-1D4ED8?style=for-the-badge" alt="Launch in Cursor" /></a>
</p>

An agent on a website, such as ChatGPT or Claude in the browser, runs on another computer and cannot read `127.0.0.1` on yours. It needs a public address for your Bluebox (`serve --issuer <url>`), and you pair it there.

> Open **`http://127.0.0.1:4290/`** for the agent-first landing page (buttons that open **Antigravity, Codex, Claude Code, Grok Bot, Claude, Cursor, OpenClaw and Hermes** on this computer and the ChatGPT website, plus live `Paradee-8M` & `2600 Hz` showcase) and run **`pnpm bluebox console`** for the local **Control Panel** (Safety & Allowlist, Call Stage & Relay, Local Voice Lab, Agent Pairing, 1-click Setup, and emergency Kill Switch).

---

## Run It Yourself

The one line from [Start](#start) runs [`scripts/install.sh`](scripts/install.sh). It puts Bluebox into `~/.local/share/bluebox`, brings its own Node 26 when yours is older, and sets up the voices. Run it again to update, then stop Bluebox and start it again. `BLUEBOX_VOICES=no` leaves the voices out.

### As a Mac app

`Bluebox.app` is the same Bluebox in a window: it starts the server and the voices and shows the Control Panel, and it stops them when you quit. It needs a Mac with an Apple chip and macOS 14.4 or later, and no command line tools: Node, uv and the call helpers are inside it, signed. The first time it opens it downloads the voices (about 4 GB). The command is inside the app, at `Bluebox.app/Contents/Resources/bluebox`.

The app opens on **Calls for You**. Press New call and say whom to call and what you want. Bluebox's own agent looks up the number in your contacts, asks when something is missing, and shows the number and the task. Nothing is dialed until you press Call there and say yes in the Mac's Touch ID or password window; then Bluebox calls over your iPhone, or through the paired phone you chose on the Setup page, talks, hangs up and tells you what was said. On a Mac with an Apple chip a paired phone also needs a USB sound adapter for the sound of the call ([why](#a-paired-phone-over-bluetooth---mode-handsfree)). One session makes one call. The agent thinks with a language model in the cloud: sign in with a code from your account page once the hosted service is open, or enter the address and key of your own model.

Build it with `apps/mac/build.sh`, which writes `apps/mac/dist/Bluebox-<version>.dmg`. Set `BLUEBOX_SIGN_ID` to your Developer ID certificate to sign it, and `BLUEBOX_NOTARY_KEY`, `BLUEBOX_NOTARY_KEY_ID` and `BLUEBOX_NOTARY_ISSUER` to have Apple notarize it. It is not for the Mac App Store: a sandboxed app may not hear another app's call or press its buttons.

### On Windows

In PowerShell, from a copy of the source: `powershell -ExecutionPolicy Bypass -File scripts\install.ps1`. [`scripts/install.ps1`](scripts/install.ps1) does what the install line does: Bluebox goes into `%LOCALAPPDATA%\bluebox` with its own Node 26, the voices into `%USERPROFILE%\.bluebox`, and `bluebox.cmd` onto your PATH. When the .NET 8 SDK is installed it also builds the two helper programs for [calls through a paired phone](#a-paired-phone-over-bluetooth---mode-handsfree); without it, it names the SDK and goes on. The program that shows the window for your yes, `bluebox-approve.exe`, goes into `Program Files\Bluebox` on the drive Windows itself is on (`C:\Program Files\Bluebox` on most computers), where only an administrator can change it: the script says so and then Windows asks you once for an administrator. If you say no there, everything else is still installed, and real calls are refused until you run the script again. This script has not been run on a Windows computer yet.

### In a container

```sh
git clone https://github.com/NubsCarson/bluebox
cd bluebox
docker compose up -d
```

The port is open to your own computer only ([`compose.yaml`](compose.yaml)). Leave the `127.0.0.1` in front of it. `docker compose exec bluebox bluebox console` prints the link to the Control Panel. The container cannot make real calls, use the voices that need an Apple chip, copy a voice, use your microphone or loudspeaker, or look up Mac contacts.

### From the source

You need **Node 26+**, **pnpm 10+** and, for the voices, [uv](https://docs.astral.sh/uv/).

```sh
git clone https://github.com/NubsCarson/bluebox
cd bluebox
pnpm install
pnpm build
bash packages/voice/native/setup-voice-env.sh
pnpm bluebox serve --spawn-voice
```

`setup-voice-env.sh` installs the Python voice worker into `~/.bluebox/venv` and downloads the speech models. You can skip it: the server then starts without a voice and says how to add it.

### Then

Run **`pnpm bluebox console`** to open the Control Panel with your voices, safety settings and calls. The command hands your browser a key that is saved in `~/.bluebox/console-key` (only your user can read it). Without that key, and from any other computer, the Control Panel stays locked. Bluebox starts in the safe setting: practice calls only, no real phone rings.

Settings such as a carrier login or another language model go into a `.env` file in the folder of Bluebox (`~/.local/share/bluebox/current` after the one-line install, and an update keeps it). Copy [`.env.example`](.env.example) and fill in what you need.

In this README `pnpm bluebox` means the copy from the source. With the one-line install, write `~/.local/bin/bluebox` instead, on Windows after `install.ps1` write `bluebox`, and in the container `docker compose exec bluebox bluebox`.

### If You Already Use Bluebox

Your data and your paired agents carry over. These things changed for scripts:

- The Control Panel API (`/api/console/...`) answers only with the header `X-Bluebox-Console` and the content of `~/.bluebox/console-key`. Without it the answer is 401.
- `allowlist add`, `policy resume`, `pair approve` and turning on `LiveAutonomous` wait for a person's yes in the computer's own sign-in window (Touch ID or the password on a Mac, Windows Hello or the Windows password on Windows, the desktop's password window on Linux). `call live` waits for it under `Supervised` only.
- Calls through a paired phone need a small program that an older install does not have. Run the install line again (on Windows `scripts\install.ps1`, which needs the .NET 8 SDK; on a Mac without `BLUEBOX_VOICES=no`, and with Apple's command line tools). `bluebox doctor` says whether it is there.
- If `LiveAutonomous` was on, it is `Supervised` again after the update, because it now calls your saved numbers without asking. To turn it on again: `bluebox policy posture LiveAutonomous`.
- `call ... --record` is gone. Calls are not recorded.
- The MCP field `recordRequested` is gone too.

If you make calls from your Mac, your `BlueboxHelper` may be too old to close the Call banner when you press stop. `bluebox setup` says so and shows the command that builds it again (`setup-voice-env.sh --rebuild-helper`). After that, switch BlueboxHelper on under Accessibility. The first call also asks whether Bluebox may record audio from other apps: that is how it hears the call. Until then Bluebox starts no call from the Mac.

---

## In-Chat Voice Mode (Control Any Agent by Voice)

Control **any AI agent directly inside its own chat session** (**Antigravity, Claude Code, Codex, Cursor, OpenClaw, Hermes**, or any shell-capable agent) by voice while your agent keeps its tools, memory, and workspace context:

```sh
pnpm --silent bluebox talk --once --say "Voice mode is on. What would you like me to do?" --listen --json
```

**How the In-Chat Voice Loop works:**
1. Ask your agent in chat to **use voice mode** (once [`SKILL.md`](skills/bluebox/SKILL.md) is installed via `bluebox setup --install-skill`, it knows the loop automatically).
2. Your agent runs `bluebox talk --once --say "<short spoken reply>" --listen --json` — speaking locally via **Kokoro-82M** (or Paradee-8M when Kokoro is not installed or with `--model paradee-8m`, or a consented voice clone via `--voice <id>`; `data.ttsEngine` names the engine that spoke), listening with speech-band (250–3600 Hz) adaptive VAD (`--wait-timeout 25 --silence-ms 1750`, soft chimes unless `--no-chime`), transcribing locally with **Parakeet-v3** when it is installed and Phonon-2 or Faster-Whisper otherwise (`data.sttEngine`), and returning pure JSON (`data.heard`, `data.timedOut`, `data.ttsLatencyMs`, `data.sttLatencyMs`, `data.vad`).
3. Your agent acts on `data.heard` using all of its native tools, then speaks the short result back via `--say` and keeps listening.
4. Say **"stop"** or **"exit voice mode"** at any time — the agent confirms (`bluebox talk --once --say "Exiting voice mode." --json` without `--listen`) and exits voice mode immediately.

**Continuous Terminal Voice Mode (`--cmd` / Local LLM):**
To talk hands-free with any external CLI or local LLM directly in a terminal window (outside an active chat session):

```sh
pnpm bluebox talk --cmd "claude -p" --voice af_heart
```

Inspect resolved voice, model, script, and audio devices silently anytime with `--dry-run --json`.

---

## Speed

On an Apple M5 Pro, Paradee-8M answers a five-second sentence in 33 to 96 ms and Phonon-2 transcribes one in 31 to 47 ms (medians of 5 warm runs). Every engine, voice and number is in **[`docs/BENCHMARKS.md`](docs/BENCHMARKS.md)**; measure your own computer with `python3 packages/voice/native/bench_voice.py --markdown`.

---

## Architecture

```mermaid
flowchart LR
  subgraph Agents["Any Agent"]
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
    "transcript": "Local speech synthesis on your own computer.",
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

Consented zero-shot custom voice clones (`POST /voices/clone` with `speaker_consent=true` or MCP `voice_clone`) synthesize locally via **`Pocket-TTS`** (loaded on first use; the speaker cache is readable only by you).

### 3. OpenAI-Compatible Drop-In

```sh
curl -s http://127.0.0.1:4290/v1/audio/speech \
  -H "Content-Type: application/json" \
  -d '{"model":"paradee-8m","voice":"af_heart","input":"Drop-in OpenAI audio compatibility."}' \
  --output openai-sample.wav
```

---

## ElizaOS v4 Plugin (`@elizaos/plugin-bluebox`)

`@elizaos/plugin-bluebox` implements the structural **ElizaOS v4 (`@elizaos/core >= 4.0.0-alpha.0`)** plugin contract. It is not published on npm yet: clone this repository, run `pnpm build`, and add `packages/eliza-bridge` to your workspace. Then:

```ts
import { createBlueboxElizaPlugin } from "@elizaos/plugin-bluebox";

export const agentPlugins = [
  createBlueboxElizaPlugin({
    baseUrl: process.env.BLUEBOX_BASE_URL ?? "http://127.0.0.1:4290",
    defaultVoiceId: "af_heart",
  }),
];
```

- **Automatic Local ASR/TTS Discovery:** Registers `TEXT_TO_SPEECH` and `TRANSCRIPTION` at priority `-50` (beating `plugin-localinference`'s `-100` while yielding to cloud API keys at `0+`) with `modelMetadata: { local: true }`, matching ElizaOS v4 `agent-host` discovery. Speech comes back as one clip.
- **Services:** `BlueboxService` (`serviceType = "bluebox"`) and `BlueboxTranscriptionService` (`serviceType = "transcription"`, implementing `ITranscriptionService`).
- **Actions & Provider:** `BLUEBOX_SPEAK`, `BLUEBOX_LIST_VOICES`, `BLUEBOX_PREPARE_CALL`, `BLUEBOX_CALL_STATUS`, and `BLUEBOX_STATUS`.
- **ElizaOS on a call:** when ElizaOS runs on this computer, `bluebox call live` finds it by itself (`ELIZA_API_URL`, default `http://127.0.0.1:3000`). `createElizaCallBrain` wraps an `AgentRuntime` for your own code, with secret scrubbing and a 400-character limit; it fails with a clear error instead of speaking a stock line, and Bluebox's own calls do not use it.

---

## Read-Only Contacts Lookup, Carrier SIP/Streams & Mac Phone Continuity

### Read-Only macOS Contacts Search (`contacts_search` / `bluebox contacts search`)

Any agent can look up a contact by name, nickname, organization, or note on macOS without ever modifying your allowlist or dialing silently:

```sh
pnpm bluebox contacts search "Harbor Dental" --limit 5 --json
```

- Invokes macOS `Contacts.app` via JXA (`osascript -l JavaScript`) passing the query safely through `argv` and normalizes matched numbers via `@bluebox/core`'s `normalizePhoneNumber` to E.164 (`{ label, raw, e164 }`).
- **Strictly read-only:** NEVER auto-allowlists or auto-dials. Agents must present the matched display name + E.164 number to the human for explicit confirmation before allowlisting or preparing a call.
- Degrades gracefully on non-macOS hosts or when macOS Contacts permission is denied (`supported: false` + clear remediation hint).

### Carrier SIP & Media Streams (`--mode Carrier`)

For calls through a phone carrier, without any macOS permission:

```sh
BLUEBOX_SIP_HOST=sip.telnyx.com BLUEBOX_SIP_USER=... BLUEBOX_SIP_PASSWORD=... \
  pnpm bluebox call live --mode Carrier --to +14155550101
```

- **Direct pure-Node SIP/RTP:** RFC 3261 Digest auth + UDP G.711 μ-law RTP directly into Bluebox's local STT/TTS & Call Brain (made for Telnyx SIP, Twilio Elastic SIP, VoIP.ms, SignalWire, BulkVS, LiveKit SIP and Asterisk, no tunnel needed). It is tested against a local SIP peer and has not been tried with a real carrier yet.
- **Your agent on the line:** keep `bluebox serve` running and let your agent wait in `call_relay_poll`. It then hears the caller and its replies are spoken, over `stdio` MCP as well as `/mcp`. Without a waiting agent a local model answers, and without either the call is not placed.
- **AI disclosure:** while "Require AI voice disclosure" is on, Bluebox speaks a fixed line itself before anything else on every real call, whoever answers.
- **Bidirectional Media Streams:** need a public address (`serve --issuer`) and one of `TWILIO_AUTH_TOKEN`, `TELNYX_PUBLIC_KEY` or `BLUEBOX_TELEPHONY_SECRET`, so that nobody else can start one. To hang up, Bluebox also needs `TELNYX_API_KEY` for Telnyx and `TWILIO_AUTH_TOKEN` for Twilio. Without the right one it may only be able to switch the voice off, and then it says `STILL ON THE LINE`. `POST /api/telephony/twiml`, `POST /api/telephony/texml`, and `WS /api/telephony/stream` connect Twilio and Telnyx Media Streams directly to Bluebox's local speech stack and connected MCP agent or local LLM brain (`bluebox brain start`).

### A Paired Phone over Bluetooth (`--mode HandsFree`)

The computer acts as a Bluetooth hands-free unit, like a car kit, for a phone that is paired with it. The phone's own SIM places the call, and the sound of the call runs through Bluebox. It is meant for a Mac, Windows 11 or Linux with an iPhone or an Android phone. **No part of it has been tried with a real phone yet**: it is tested against stand-ins for the phone, and the list below says what is open.

1. **Get the computer ready**, once:
   - **Mac with an Apple chip:** plug in a USB sound adapter and cable it to the phone's headset jack (or to the phone's own headset adapter). macOS does not hand the sound of a call over Bluetooth to programs on these Macs, so without the adapter Bluebox would dial, hear nothing and hang up. A Mac with an Intel chip needs nothing here.
   - **Linux:** run `sh ~/.local/share/bluebox/current/scripts/install-linux-approval.sh`, then `python3 ~/.local/share/bluebox/current/packages/voice/native/bluebox_handsfree_linux.py setup`. The Linux point below says what each does and which programs must be installed.
   - **Windows 11:** install the .NET 8 SDK (`winget install Microsoft.DotNet.SDK.8`), switch on Developer Mode, and run `scripts\install.ps1`, again if the SDK came later.
2. **Keep Bluebox running** with `pnpm bluebox serve --spawn-voice`; on a first start the voices take a few minutes to download. Somebody must also answer on the call: a language model (`pnpm bluebox brain start` on a Mac with an Apple chip, Ollama or LM Studio elsewhere) or an agent that waits in `call_relay_poll`. Without either no call is placed.
3. **Pair the phone** in the computer's Bluetooth settings and allow phone calls for it.
4. **Choose it:** `pnpm bluebox console`, then Setup, then "Use this phone". The page lists the paired phones that offer their calls and "Forget this phone" undoes it. Under "Sound device of the call" it offers the sound devices the computer has: on a Mac with an Apple chip choose the USB sound adapter there, elsewhere leave "None" and Bluebox finds the phone's own sound. On Windows each choice is one adapter with its microphone and its speakers, and on Linux there is nothing to choose, because the sound of a call comes over Bluetooth only. Read the box "How calls go out" and press Refresh until it names nothing that is still needed. `pnpm bluebox doctor` shows the same checks. The choice is kept in `phone.json` in the data folder.
5. **Allow the call.** Bluebox starts in the safe setting, in which no real phone rings, and it calls only numbers you allowed. Either press New call under Calls for You in the Control Panel: that call session asks for both in one yes. Or do it yourself:
   ```sh
   pnpm bluebox allowlist add +14155550101
   pnpm bluebox policy posture Supervised
   ```
6. **Call:** `pnpm bluebox call live --to +14155550101 --mode HandsFree`, and say yes in the window the computer shows. Without `--mode`, and in a call session, the way out is chosen in one order: a saved phone first; if none is saved, a phone company account that is set up (`BLUEBOX_SIP_HOST` and `BLUEBOX_SIP_USER`); if there is none, your iPhone on a Mac; otherwise Bluebox says that this computer cannot place a call yet. The AI disclosure, stop and the 30 minutes are the same as for every real call. With `--dry-run --json` nothing is dialed, and the answer says which way the call would go out, or that no real call could go out from this computer yet.

- **Android over adb:** when the phone will not let the computer dial over Bluetooth, choose "adb" on the Setup page. Connect the phone by USB, switch on USB debugging and accept the question on the phone. adb then dials, watches and ends the call, and Bluetooth carries only the sound. `BLUEBOX_ADB` names the adb program when it is not on your PATH.
- **The window for your yes:** Touch ID or the password on a Mac. On Windows, Windows Hello or your Windows password, shown by `bluebox-approve.exe`. `install.ps1` builds it and, after one administrator question from Windows, puts it into `Program Files\Bluebox` on the drive Windows itself is on (`C:\Program Files\Bluebox` on most computers); Bluebox runs it only from there, never from the data folder, your home folder or a folder that a variable names, and hands it none of the caller's settings that could load other code into it, so that no program running as you can put its own answer in its place. On Linux, your desktop's password window (polkit): run `sh ~/.local/share/bluebox/current/scripts/install-linux-approval.sh` once yourself (from the source: `sh scripts/install-linux-approval.sh`). It asks for an administrator's password and installs two small files, and without it every real call from Linux is refused. On Linux Bluebox does not ask and does not call over SSH or from a remote session, and on Windows not in a Remote Desktop session. A shared screen of the computer's own session counts as sitting at it, and a Mac has no such check.
- **Linux:** needs PipeWire 1.4 or later with WirePlumber 0.5 or later to dial; with older ones only adb control works. It also needs `python3`, `bluetoothctl` (BlueZ), `busctl` (systemd), `pw-dump`, `pw-record` and `pw-play` (PipeWire), and `pkexec` with a polkit agent, which a desktop such as GNOME or KDE brings. After the install line, in this order:
  1. `sh ~/.local/share/bluebox/current/scripts/install-linux-approval.sh` installs the window for your yes.
  2. `python3 ~/.local/share/bluebox/current/packages/voice/native/bluebox_handsfree_linux.py setup` lets the computer offer itself to phones as a hands-free unit, and stops the sound of the phone's calls from playing by itself on this computer's speakers and microphone. It changes only your own WirePlumber settings. The second part holds for every call of that phone: a call you take yourself no longer plays through this computer either.
  3. Pair the phone, choose it on the Setup page, and read `bluebox doctor`.
- **Windows:** needs Windows 11, and Developer Mode for the program's identity; `bluebox doctor` and the Setup page say when one is missing. Windows may refuse to hand the phone's calls to Bluebox, for example while Phone Link holds the phone; Bluebox then says why and calls nobody. An Android phone can still be used with adb control, which needs neither. With adb control the sound still comes over Bluetooth, and Windows shows the phone's hands-free sound devices only while Phone Link (or another app) is linked to the phone for calls; and only adb can end the call then.
- **When the call is answered:** a helper that reports the state of the call says so. Where none does (adb control whose list of calls cannot be read), Bluebox takes the moment the call's sound comes up after the dial as the answer, which is a guess: the AI may start to speak a little early.
- **Mac:** on a Mac with an Apple chip the Bluetooth chip is known not to hand the sound of a call to programs. Without a sound device chosen, Bluebox dials, says so and hangs up, and the Setup page warns about it before the call. A USB sound adapter cabled to the phone's headset jack, chosen as the sound device of the call on the Setup page, carries the sound instead. In `phone.json` it may be named by part of its name only when that part fits one device name. When the chosen sound device is unplugged, the Setup page and `bluebox doctor` say so, and a call session calls nobody.
- **What the Setup page counts as missing:** the program that connects to the phone tells Bluebox which of its findings stop a call for the way the phone is controlled. Those appear under "How calls go out", `bluebox doctor` fails on them, and a call session calls nobody while one is open. Its other findings are shown beside Bluetooth and do not stop a call.
- **Bluebox ends only the call it placed.** It never ends a call that you placed or took yourself on the phone, also not when it stops, is closed or loses the phone.
- **When a hang-up is not confirmed** Bluebox says `STILL ON THE LINE` and asks you to end the call on the phone itself.

What has not been tried on a real phone yet:

- **Everywhere:** connecting, dialing, noticing the answer and hanging up with an iPhone and with an Android phone; how the call sounds and whether the other side hears an echo; whether the waiting times fit real phones; adb on a real Android phone, above all reading from the phone when the call was answered.
- **Mac:** whether the hands-free connection comes up at all, the sound over a USB adapter, the Bluetooth and microphone questions of macOS, and the signed and notarized app.
- **Windows:** everything. The two programs were built but never run: whether Windows gives Bluebox the phone, where the sound of the call appears, the Windows Hello and password windows, and the installer.
- **Linux:** everything on a real computer: the answers of PipeWire, WirePlumber and BlueZ, dialing with an iPhone, and the password window on GNOME, KDE and others.
- A hands-free program that is killed outright cannot hang up. The call then stays up until you end it on the phone.

### Mac Phone Continuity, CoreAudio Duplex & `BlueboxHelper.app`

For real outbound calls on macOS via iPhone Continuity (no extra carrier fees):

1. Install **BlackHole 2ch** separately (`brew install blackhole-2ch` — optional external GPL-3.0 virtual audio driver, never bundled or vendored by Bluebox) and enable **Calls on Other Devices** in iPhone Settings → Phone.
2. Compile the included Swift helpers (`bluebox-audio-tap`, `bluebox-audio-route`, and `~/.bluebox/BlueboxHelper.app`) and install `sounddevice` for `packages/voice/native/bluebox_mac_duplex.py` (handled automatically by `setup-voice-env.sh` and verified by `bluebox setup` / `bluebox doctor`).
3. Switch posture to `Supervised`, allowlist a destination number, and prepare, rehearse, or place a live call:
   ```sh
   pnpm bluebox allowlist add +14155550101 --json
   pnpm bluebox policy posture Supervised --json
   pnpm bluebox call rehearse --to +14155550101 --objective "Confirm business hours" --json
   pnpm bluebox call prepare --to +14155550101 --objective "Confirm appointment" --mode MacContinuity --json
   pnpm bluebox call live --mode MacContinuity --to +14155550101 --auto-ui
   ```
4. **Native macOS Continuity Dialogs (`BlueboxHelper.app` or Open-Source Computer Use):** When `open tel:<e164>` triggers macOS Phone Continuity's native OS banner (`Click to Call`) or FaceTime/Phone `End` button:
   - Use Bluebox's built-in MIT **`BlueboxHelper.app`** (`bluebox-phone-ui`, strictly scoped to NotificationCenter/Phone/FaceTime; toggle once in `bluebox setup --open accessibility` or `/console → Setup → Enable…`) via `--auto-ui`. Bluebox also uses it to press `End`, so without it no call from the Mac is started. For the `Click to Call` banner you can also use your agent's built-in Computer Use / [`trycua/cua`](https://github.com/trycua/cua) / [`steipete/Peekaboo`](https://github.com/steipete/Peekaboo) / [`amontlabs/lcu`](https://github.com/amontlabs/lcu).
   - Only **after** the human approved the call in Bluebox, or asked for it while `LiveAutonomous` is on. Never use UI automation to get around pairing consent, the allowlist or the Kill Switch.
5. Bluebox acquires an atomic `0o600` CoreAudio route lease (`~/.bluebox/state/audio-route-lease.json`) with stale-PID recovery and a formal `needsHangup` safety guard so your real microphone is never restored prematurely mid-call.

---

## Human-Airgap Guarantee

Bluebox enforces a strict, formally verified boundary between what an AI agent or connected CRM can request and what only the human operator can authorize locally:

- **`LocalSafe` Default:** Live outbound PSTN / Continuity dialing is blocked by a proved rule (`call_rehearse` and local speech still work, because they dial nobody).
- **A person decides who can be called:** Agents and external apps can search macOS Contacts read-only (`contacts_search`), rehearse (`call_rehearse`) and draft calls (`call_prepare`), but only `bluebox call live` places a real call. The Control Panel (`pnpm bluebox console`, answered only on this computer and only with its key) shows the task and the whole command for a prepared call: `pnpm bluebox call live --id <call>` takes the number, task, voice and kind from it. Under `Supervised` it opens the computer's own sign-in window (Touch ID or the password on a Mac, Windows Hello or the Windows password on Windows, the desktop's password window on Linux) with the number and the agent's whole task (up to 300 characters; a longer task is refused), and with any language model, voice server, voice, phone company, phone account or caller number picked for that call. The yes counts once, for that number and that task, for 30 seconds, and Bluebox dials only what the window showed. Pressing stop cancels every question asked before it. Under `LiveAutonomous` calls to saved numbers go out without that window, so any program or agent on this computer can call the numbers you saved, and only those. Switching to it, a new allowlist number and turning the stop switch off always need the same yes. No flag, console request or MCP message can give it. On a system without that window real calls stay off; rehearsals still work.
- **What this cannot do:** It keeps an agent from approving itself through Bluebox's commands, MCP tools and Control Panel. It is not a wall against other programs on your computer. Any program that runs as you, for example a script written by an agent with a terminal, can get around the question: it can change Bluebox's code or files, load parts of it and answer in your place, or use your phone app directly. Give a terminal only to agents you trust with your phone.
- **Stop really hangs up:** The Kill Switch, `bluebox call kill-all` and the stop button on one call cut the voice and hang up, on SIP, Twilio streams (with `TWILIO_AUTH_TOKEN`), Telnyx streams (with `TELNYX_API_KEY`), Mac calls and calls through a paired phone. The first two also block new calls, in every Bluebox data folder of your Mac user, until you turn that off in the computer's own sign-in window. A Mac call counts as over only when Bluebox saw its End button and the button is gone, or when it closed a Call banner that nobody pressed. If it cannot tell, or a hang-up fails, Bluebox says `STILL ON THE LINE`, keeps your microphone away from the call and tries again, until you say that the call is over. A call that may still be on the line, because the hang-up was never confirmed or its program was killed, stays listed as `MAY STILL BE ON THE LINE` until you check it and clear it with `bluebox call hangup <id> --confirm`. An agent cannot clear it for you. A call also ends by itself after 30 minutes, whichever way it was placed: Bluebox says why, hangs up, and only then counts it as over in the same way. Only one Mac call runs at a time for your Mac user, and your real microphone comes back only after the line is closed (`needsHangup` guard). If that microphone is gone by then, the Mac gets its built-in one, never the virtual one.
- **Explicit Consent for Voice Cloning:** `voice_clone` requires `speakerConsent: true`. Calls are not recorded. The proved rules already say that a recording would need a request and a given consent.
- **No Self-Approval, No Leaked Secrets:** Pairing and OAuth 2.1 PKCE consent show a code that a person approves in the Control Panel or with `pnpm bluebox pair approve <code>`, which opens the same sign-in window with the agent's name and everything it may do. The Control Panel shows the same list. An agent from outside can never delete a voice; the consent page cannot approve itself, and it opens only on this computer. Bluebox stores only SHA-256 token hashes (`0o600`), and keeps sealed provider keys out of snapshots, transcripts, and tool outputs (`scrubSecrets`).

---

## Connecting Bluebox (`:4290` / `:4291` / MCP) to Homou CRM & AutoGTM Skills

Bluebox exposes two loopback services plus local `stdio` MCP so external CRMs and agent skill packs can add local voice and consent-gated calling without bypassing the Human Airgap:

| Surface | Default Endpoint / Command | Role |
| --- | --- | --- |
| **Unified Daemon** | `http://127.0.0.1:4290` (`bluebox serve --spawn-voice`) | Health (`/health`), Cartesia/OpenAI voice API (`/tts/bytes`, `/stt/transcribe`, `/v1/audio/*`, WS `/tts/websocket`, `/stt/websocket`), Live Console API (`/api/console/{snapshot,action,setup,setup/open}`), Chat-Relay (`/api/relay/{caller,next,reply}`), Telephony Media Streams (`/api/telephony/{twiml,texml,stream}`), OAuth 2.1 PKCE HTTP MCP (`/mcp`), and `/SKILL.md`. |
| **Warm Voice Worker** | `http://127.0.0.1:4291` (loopback-only, supervised by `:4290`) | Dedicated Python FastAPI worker keeping `Paradee-8M`, `Kokoro-82M`, `Pocket-TTS`, `Phonon-2 MLX`, `Faster-Whisper`, and `Parakeet-v3` warm in memory. External clients should talk to `:4290` rather than `:4291` directly. |
| **Local `stdio` MCP** | `bluebox mcp --settings` prints the settings to paste | 14 Ajv-validated tools (`additionalProperties: false`) for local MCP runtimes. |

### Homou CRM Integration
- Point Homou's local Bluebox calling provider at `BLUEBOX_BASE_URL=http://127.0.0.1:4290` (verified via `GET /health`).
- **Call lifecycle & airgap:** Homou prepares calls and checks call/policy state (`call_prepare`, `call_status`, `policy_status`, `allowlist_list` via MCP or `/api/console/snapshot` + `POST /api/console/action` for actions the person takes in Homou on the same computer; both need the header `X-Bluebox-Console` with the content of `~/.bluebox/console-key`). Bluebox remains the source of truth for posture, allowlist, Kill Switch, CoreAudio lease, and human approval.
- **Local transcripts & voice:** Homou can sync completed Bluebox call turns into its call log, and optionally point local transcription at `POST /stt/transcribe` (or OpenAI-compatible `POST /v1/audio/transcriptions`) and voice synthesis at `POST /tts/bytes` (or `POST /v1/audio/speech`).

### AutoGTM & Agent Skills Integration
- Serve Bluebox locally (`pnpm bluebox serve --host 127.0.0.1 --port 4290 --spawn-voice`) and install the Bluebox skill across agent skill roots with `pnpm --silent bluebox setup --install-skill`, or hand any agent `Read http://127.0.0.1:4290/SKILL.md and follow it.`
- Register Bluebox's `stdio` MCP server (or pair over OAuth 2.1 PKCE `POST /mcp`) alongside AutoGTM / Homou MCP so agents can look up contacts read-only (`contacts_search`), rehearse without dialing (`call_rehearse`), prepare calls (`call_prepare`), and answer in live calls with `call_relay_poll` / `call_relay_reply`.

---

## Formal Verification

The rules about safety, consent, money and links are written in `spec/` and proved in Dafny by `pnpm check`. On this version that is **467 proofs**, none left out and none taken on trust. They cover the rules, not the audio, phone or Python code around them.

| Rules | Proofs | What is proved |
| --- | ---: | --- |
| [`spec/voice/index.md`](spec/voice/index.md) | 34 | A copied voice needs the speaker's consent. A voice in use cannot be deleted |
| [`spec/policy/index.md`](spec/policy/index.md) | 44 | `LocalSafe` and the kill switch block every real call. A real call needs an allowed number and, unless the person turned `LiveAutonomous` on, a person's yes. A new allowed number, clearing the kill switch and turning `LiveAutonomous` on need that yes too. Every dial attempt is logged |
| [`spec/call/index.md`](spec/call/index.md) | 67 | One call at a time holds the Mac's sound. A recording is kept only when it was asked for and agreed to. Every real call has the same longest length |
| [`spec/pairing/index.md`](spec/pairing/index.md) | 40 | An agent can never approve itself. A pairing works once, and a removed token stays removed |
| [`spec/core/index.md`](spec/core/index.md) | 5 | The four above agree with each other |
| [`spec/core/plans.md`](spec/core/plans.md) | 9 | Each price is above what it costs. Nothing is sold while it is switched off |
| [`spec/core/link.md`](spec/core/link.md) | 87 | Dialing, copying a voice and reading contacts never pass a link, and an agent on it never sees your own calls |
| [`spec/cloud/money.md`](spec/cloud/money.md) | 107 | Nobody spends more than they paid. Each payment counts once |
| [`spec/cloud/desk.md`](spec/cloud/desk.md) | 37 | One switch stops all paid work |
| [`spec/cloud/access.md`](spec/cloud/access.md) | 33 | A sign-in code works once. A removed key never works again |
| [`spec/console/index.md`](spec/console/index.md) | 4 | A copy on your own computer sells nothing and never asks the hosted service |

---

## Verified CLI & MCP Reference

Every CLI command supports `--json` and `--help`:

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
bluebox mcp [--stdio|--describe|--settings] [--data-dir ~/.bluebox] [--json]
bluebox connect <code|status|off> [--allow calls,relay,safety] [--json]
bluebox billing plans [--json]
bluebox doctor [--data-dir ~/.bluebox] [--json]
```

**MCP settings for any agent on this computer:** this prints them with the right paths, ready to paste. It works after each way of installing.

```sh
~/.local/bin/bluebox mcp --settings                  # after the one-line install
pnpm --silent bluebox mcp --settings                 # from the source
docker compose exec bluebox bluebox mcp --settings   # in the container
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

Write whole paths. An agent does not start in the folder of Bluebox and does not know `~`. Never use bare `pnpm bluebox mcp --stdio`: pnpm prints two lines of its own first, and strict clients stop there.

**14 Strictly Validated MCP Tools (`additionalProperties: false`):**
`voice_list` · `voice_speak` · `voice_transcribe` · `voice_clone` · `call_rehearse` · `call_prepare` · `call_dial` · `call_status` · `call_hangup` · `call_relay_poll` · `call_relay_reply` · `policy_status` · `allowlist_list` · `contacts_search`

---

## Workspace Layout & Local Verification

| Path | Package | Role |
| --- | --- | --- |
| `spec/` | Rules | Written in Quint and proved in Dafny: voice, policy, call, pairing, core, console and the hosted service |
| `packages/core` | `@bluebox/core` | Generated Effect 4 / VibeLang state machines & shared pure functions |
| `packages/voice` | `@bluebox/voice` | Warm Python voice daemon (`Paradee-8M`, `Kokoro-82M`, `Pocket-TTS`, `Phonon-2 MLX`, `Faster-Whisper`, `FluidAudio Parakeet-v3`), Swift CoreAudio helpers + `bluebox_mac_duplex.py`, Cartesia/OpenAI HTTP+WS router |
| `packages/phone` | `@bluebox/phone` | Node 26 `node:sqlite` WAL store, encrypted secrets, CallBrain + Chat-Relay, Rehearsal / Carrier / Mac Continuity transports |
| `packages/mcp` | `@bluebox/mcp` | Dual-transport (`stdio` + OAuth 2.1 PKCE HTTP) MCP server with 14 Ajv-validated tools (including read-only `contacts_search`) wired to `Pairing.Machine` |
| `packages/eliza-bridge` | `@elizaos/plugin-bluebox` | Standalone ElizaOS v4 local ASR/TTS plugin, `ITranscriptionService`, actions, provider, and `CallBrain` |
| `packages/cli` | `@bluebox/cli` | `bluebox` CLI (`--json`), `setup`, `talk`, `brain`, `contacts`, `doctor`, direct SIP/RTP & Media Streams, live Console API, and unified `bluebox serve` daemon (`127.0.0.1:4290`) |
| `apps/console` | `@bluebox/console` | The pages: the site (`/`), prices, the guide, accounts for the hosted service, and the local console (`/console`) |
| `apps/cloud` | `@bluebox/cloud` | The hosted service, off unless its owner switches it on. Running Bluebox yourself does not need it |
| `Dockerfile`, `compose.yaml`, `scripts/install.sh` | Run it yourself | The container and the one-line install |
| `skills/bluebox/SKILL.md` | Agent Skill | Onboarding skill for any agent, served at `/SKILL.md` and `/.well-known/agent-skills/bluebox/SKILL.md` |
| `docs/BENCHMARKS.md` | Speed Evidence | Verified `python3 packages/voice/native/bench_voice.py --markdown` per-model & per-voice latency tables + `BlackHole 2ch` hardware loopback proof |
| `docs/HOSTING_AND_TIERS.md` | Hosting | What is free, what hosting sells, how it is built and how the site is published |
| `.env.example` | Settings | Every setting with an empty value |
| `scripts/deploy-cloud.mjs` | Publishing | Shows what publishing the hosted service would make and cost. Sends nothing without `--publish` and a typed yes |
| `scripts/setup-stripe.mjs` | Shop | Makes the products, prices and webhook of the hosted service in Stripe, without showing the key |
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
pnpm lint
pnpm check
python3 packages/voice/native/bench_voice.py --markdown
```

The tests of the Python voice worker and voice scripts need a Python with the worker's packages, for example `BLUEBOX_VOICE_PYTHON=~/.bluebox/venv/bin/python`. Without one they are skipped, except in CI, where that counts as a failure.

## License, External Dependencies & Model Attribution

Bluebox source code is MIT licensed — see [LICENSE](LICENSE).

The built pages contain other people's code and fonts. `pnpm build` writes all their notices into `apps/console/dist/licenses.txt`, and the site serves them at `/licenses.txt`. The files in [`patches/`](patches) change three MIT-licensed packages (VibeLang, its Vite plugin and Vibestack), and [`.agents/skills`](.agents/skills) comes with Vibestack ([notice](.agents/skills/LICENSE.pstack)).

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
