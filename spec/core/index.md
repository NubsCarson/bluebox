# Bluebox Core

Bluebox Core composes the four formally verified domain models—[Voice](../voice/), [Policy](../policy/), [Call](../call/), and [Pairing](../pairing/)—and owns the generated core adapters mirrored into `packages/core/gen/`.

It also holds what the Mac program, the website and the hosted service share: [Plans and prices](./plans.md), [Links](./link.md) and [Call sessions](./session.md).

## Story: Align audio lease, local voice streaming, dialing policy, recording consent, and pairing tokens across core subsystems

> As a Bluebox package integrator, I want canonical cross-domain alignment rules over Voice engines, Policy postures, Call modes and consent, and Pairing token status so every workspace package enforces one formally verified vocabulary.

### Cross-domain lease, streaming, policy, recording, and token laws hold unconditionally

Only `MacContinuity` calls require the CoreAudio route lease. Local streaming synthesis is provided by `EngineParadee`, `EngineKokoro`, and `EngineFluidAudio` (never `EngineCartesiaCloud`). Live outbound modes (`MacContinuity`, `Carrier` and `HandsFree`) are permitted if and only if `Policy::liveDialPermitted` allows them, while `Rehearsal` never requires live outbound policy authorization beyond a non-empty destination. Recording persistence requires both `recordRequested == true` and `ConsentGranted`. Only `TokenActive` pairing tokens with `expiresAt > clock` are usable.

```quint
import voice as V from "../voice"
import policy as P from "../policy"
import call as C from "../call"
import pairing as Pa from "../pairing"

pure val allowlistValues = Set(Set(), Set("+14155550101"))
pure val destinationValues = Set("+14155550101", "")
pure val expiresAtValues = Set(1, 3, 5)
pure val clockValues = Set(1, 3, 5)

pure def modeRequiresAudioLease(mode: C::CallMode): bool =
  C::modeUsesAudioLease(mode)

pure def voiceSupportsLocalStreaming(engine: V::VoiceEngineKind): bool =
  engine == V::EngineParadee or engine == V::EngineKokoro or engine == V::EngineFluidAudio

pure def liveDialAllowedByPolicy(
  posture: P::SafetyPosture,
  killSwitch: bool,
  allowlist: Set[str],
  destination: str,
  humanConfirmed: bool,
  mode: C::CallMode
): bool =
  if (mode == C::Rehearsal) destination != ""
  else P::liveDialPermitted(posture, killSwitch, allowlist, destination, humanConfirmed)

pure def recordingAllowed(recordRequested: bool, consent: C::ConsentStatus): bool =
  C::recordingPermitted(recordRequested, consent)

pure def pairingTokenUsable(status: Pa::TokenStatus, expiresAt: int, clock: int): bool =
  status == Pa::TokenActive and expiresAt > clock

pure def lawOnlyMacContinuityRequiresAudioLease(mode: C::CallMode): bool =
  modeRequiresAudioLease(mode) iff (mode == C::MacContinuity)

pure def lawCloudVoiceNeverSupportsLocalStreaming(engine: V::VoiceEngineKind): bool =
  engine == V::EngineCartesiaCloud implies not(voiceSupportsLocalStreaming(engine))

pure def lawLocalSafeAndKillSwitchBlockLiveDialModes(
  posture: P::SafetyPosture,
  killSwitch: bool,
  allowlist: Set[str],
  destination: str,
  humanConfirmed: bool,
  mode: C::CallMode
): bool =
  (mode != C::Rehearsal and (posture == P::LocalSafe or killSwitch)) implies
    not(liveDialAllowedByPolicy(posture, killSwitch, allowlist, destination, humanConfirmed, mode))

pure def lawRecordingAllowedOnlyWithRequestAndConsent(recordRequested: bool, consent: C::ConsentStatus): bool =
  recordingAllowed(recordRequested, consent) iff (recordRequested and consent == C::ConsentGranted)

pure def lawRevokedOrExpiredPairingTokenNeverUsable(status: Pa::TokenStatus, expiresAt: int, clock: int): bool =
  (status != Pa::TokenActive or expiresAt <= clock) implies not(pairingTokenUsable(status, expiresAt, clock))
```
