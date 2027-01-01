# Calling Safety Policy & Secret Boundary

Bluebox enforces three explicit outbound calling postures (`LocalSafe`, `Supervised`, and `LiveAutonomous`), an emergency `killSwitch` that blocks all live dialing immediately, a strict destination `allowlist`, a person's own yes before every new allowlist number, before the kill switch is cleared, before calls may go out without asking and, until then, before every live dial, a disclosure requirement toggle, zero-declassification secret storage for provider API keys, and a strictly sequenced append-only audit log of every dial evaluation.

## Story: Isolate provider secrets and govern outbound dialing safety postures

> As a Bluebox operator, I want raw API keys to remain permanently sealed inside a secret keyring, while every outbound dial attempt is evaluated against the active safety posture, kill switch, destination allowlist, and human confirmation requirement, no script, agent, command line flag or local server request can confirm in my place, and I can let calls to the numbers I saved go out without asking me each time.

### Secret API keys never leave the keyring and safety controls update cleanly

`SecretApiKey` values reside exclusively in `SecretKeyring` without any declassification path, while public `configuredSecretIds` tracks configured key identifiers. Operators may switch to `LocalSafe` and `Supervised` at any time and to `LiveAutonomous` only when `humanConfirmed == true`, add a non-empty destination number to `allowlist` only when `humanConfirmed == true`, remove one at any time, engage the emergency `killSwitch` at any time, clear it only when `humanConfirmed == true`, toggle `requireDisclosure`, and advance the monotonic policy clock. One stop holds for the whole computer user: it counts in every Bluebox data folder. `humanConfirmed` is true only for a yes a person gave in the computer's own sign-in window: Touch ID or the password on a Mac, Windows Hello or the Windows password on Windows, the desktop's password window on Linux. The window shows the whole task, and any language model, voice server, voice, phone company, phone account or caller number that was picked for this call; what does not fit is refused. That yes is bound to one action, one number, one text and one kind of call, expires within a minute, is spent on first use, and no longer counts once stop was pressed after it was asked. A system without such a window never confirms.

```quint
type SafetyPosture = LocalSafe | Supervised | LiveAutonomous

type SecretApiKey = str
type SecretKeyring = { keys: List[SecretApiKey] }

type AuditRecord = {
  seq: int,
  actionKind: str,
  destination: str,
  permitted: bool,
  timestamp: int
}

type PolicyState = {
  posture: SafetyPosture,
  allowlist: Set[str],
  killSwitch: bool,
  requireDisclosure: bool,
  configuredSecretIds: Set[str],
  keyring: SecretKeyring,
  clock: int,
  auditLog: List[AuditRecord]
}

pure val emptyKeyring: SecretKeyring = { keys: List() }

pure val initial: PolicyState = {
  posture: LocalSafe,
  allowlist: Set(),
  killSwitch: false,
  requireDisclosure: true,
  configuredSecretIds: Set(),
  keyring: emptyKeyring,
  clock: 1,
  auditLog: List()
}

pure val emptyAuditRecord: AuditRecord = {
  seq: 0,
  actionKind: "",
  destination: "",
  permitted: false,
  timestamp: 0
}

pure val secretIdValues = Set("cartesia-cloud", "openai-brain", "")
pure val apiKeyValues = Set("sk-secret-1", "sk-secret-2")
pure val destinationValues = Set("+14155550101", "+442079460958", "")
pure val allowlistValues = Set(Set(), Set("+14155550101"), Set("+14155550101", "+442079460958"))
pure val nextClockValues = Set(1, 2, 3, 5)

pure def liveDialPermitted(
  posture: SafetyPosture,
  killSwitch: bool,
  allowlist: Set[str],
  destination: str,
  humanConfirmed: bool
): bool =
  destination != "" and
  not(killSwitch) and
  allowlist.contains(destination) and
  posture != LocalSafe and
  (humanConfirmed or posture == LiveAutonomous)

pure def postureSwitchPermitted(posture: SafetyPosture, nextPosture: SafetyPosture, humanConfirmed: bool): bool =
  nextPosture != posture and (nextPosture != LiveAutonomous or humanConfirmed)

pure def canSetPosture(s: PolicyState, nextPosture: SafetyPosture, humanConfirmed: bool): bool =
  postureSwitchPermitted(s.posture, nextPosture, humanConfirmed)

pure def setPosture(s: PolicyState, nextPosture: SafetyPosture, humanConfirmed: bool): PolicyState =
  { ...s, posture: nextPosture }

pure def canStoreSecret(s: PolicyState, secretId: str): bool =
  secretId != "" and not(s.configuredSecretIds.contains(secretId))

pure def storeSecret(s: PolicyState, secretId: str, apiKey: SecretApiKey): PolicyState =
  {
    ...s,
    configuredSecretIds: s.configuredSecretIds.union(Set(secretId)),
    keyring: { keys: s.keyring.keys.append(apiKey) }
  }

pure def canAddAllowlistNumber(s: PolicyState, destination: str, humanConfirmed: bool): bool =
  humanConfirmed and destination != "" and not(s.allowlist.contains(destination))

pure def addAllowlistNumber(s: PolicyState, destination: str, humanConfirmed: bool): PolicyState =
  { ...s, allowlist: s.allowlist.union(Set(destination)) }

pure def canRemoveAllowlistNumber(s: PolicyState, destination: str): bool =
  s.allowlist.contains(destination)

pure def removeAllowlistNumber(s: PolicyState, destination: str): PolicyState =
  { ...s, allowlist: s.allowlist.exclude(Set(destination)) }

pure def canEngageKillSwitch(s: PolicyState): bool =
  not(s.killSwitch)

pure def engageKillSwitch(s: PolicyState): PolicyState =
  { ...s, killSwitch: true }

pure def canClearKillSwitch(s: PolicyState, humanConfirmed: bool): bool =
  humanConfirmed and s.killSwitch

pure def clearKillSwitch(s: PolicyState, humanConfirmed: bool): PolicyState =
  { ...s, killSwitch: false }

pure def canSetRequireDisclosure(s: PolicyState, required: bool): bool =
  required != s.requireDisclosure

pure def setRequireDisclosure(s: PolicyState, required: bool): PolicyState =
  { ...s, requireDisclosure: required }

pure def canAdvanceClock(s: PolicyState, nextClock: int): bool =
  nextClock > s.clock

pure def advanceClock(s: PolicyState, nextClock: int): PolicyState =
  { ...s, clock: nextClock }

pure def alwaysPolicyIdentifiersNonEmpty(s: PolicyState): bool =
  s.clock > 0 and
  s.allowlist.forall(d => d != "") and
  s.configuredSecretIds.forall(id => id != "")

pure def stepClockNeverRegresses(before: PolicyState, after: PolicyState): bool =
  after.clock >= before.clock
```

## Story: Evaluate outbound dial attempts and record an immutable audit trail

> As a Bluebox operator, I want every live dial decision checked strictly against posture, kill switch, allowlist, and human confirmation, and recorded in a strictly sequenced append-only audit log.

### Every dial evaluation enforces safety invariants and appends a strictly sequenced audit record

`evaluateDial` evaluates `liveDialPermitted` and appends an `AuditRecord` with `seq == s.auditLog.length() + 1`, `actionKind == "dial"`, `destination`, `permitted`, and `timestamp == s.clock`. Live dialing is never permitted when `killSwitch == true` or under `LocalSafe`; `Supervised` and `LiveAutonomous` permit live dialing only when `destination` is allowlisted and `killSwitch == false`. `Supervised` also needs `humanConfirmed == true` for each call. `LiveAutonomous` does not: a person said yes once to the number and once to calls without asking, so no window opens for a call. The number, text and kind of call that were allowed are the ones that are dialed and recorded: Bluebox keeps them in memory, and a stored call that no longer matches is refused. The audit log is strictly sequenced (`seq == index + 1`) and append-only.

```quint
pure def canEvaluateDial(s: PolicyState, destination: str, humanConfirmed: bool): bool =
  destination != ""

pure def evaluateDial(s: PolicyState, destination: str, humanConfirmed: bool): PolicyState = {
  val permitted = liveDialPermitted(s.posture, s.killSwitch, s.allowlist, destination, humanConfirmed)
  val entry = {
    seq: s.auditLog.length() + 1,
    actionKind: "dial",
    destination: destination,
    permitted: permitted,
    timestamp: s.clock
  }
  {
    ...s,
    auditLog: s.auditLog.append(entry)
  }
}

pure def alwaysAuditLogStrictlySequenced(s: PolicyState): bool =
  s.auditLog.every(entry =>
    entry.seq >= 1 and
    entry.seq <= s.auditLog.length() and
    entry.actionKind != "" and
    entry.destination != "" and
    entry.timestamp >= 1 and
    entry.timestamp <= s.clock and
    s.auditLog.nthOr(entry.seq - 1, emptyAuditRecord) == entry
  )

pure def dialAuditStepConsistent(before: PolicyState, after: PolicyState): bool = {
  val latest = after.auditLog.nthOr(before.auditLog.length(), emptyAuditRecord)
  after.auditLog.length() == before.auditLog.length() + 1 and
  latest.seq == before.auditLog.length() + 1 and
  latest.timestamp == before.clock and
  (latest.permitted implies (
    not(before.killSwitch) and
    before.posture != LocalSafe and
    before.allowlist.contains(latest.destination)
  ))
}

pure def stepAuditLogIsAppendOnly(before: PolicyState, via: str, after: PolicyState): bool =
  after.auditLog.length() >= before.auditLog.length() and
  before.auditLog.every(entry => after.auditLog.nthOr(entry.seq - 1, emptyAuditRecord) == entry) and
  (via == "evaluateDial" implies dialAuditStepConsistent(before, after))

pure def lawKillSwitchNeverPermitsLiveDial(
  posture: SafetyPosture,
  allowlist: Set[str],
  destination: str,
  humanConfirmed: bool
): bool =
  not(liveDialPermitted(posture, true, allowlist, destination, humanConfirmed))

pure def lawLocalSafeNeverPermitsLiveDial(
  killSwitch: bool,
  allowlist: Set[str],
  destination: str,
  humanConfirmed: bool
): bool =
  not(liveDialPermitted(LocalSafe, killSwitch, allowlist, destination, humanConfirmed))

pure def lawSupervisedRequiresAllowlistAndHumanConfirmation(
  killSwitch: bool,
  allowlist: Set[str],
  destination: str,
  humanConfirmed: bool
): bool =
  liveDialPermitted(Supervised, killSwitch, allowlist, destination, humanConfirmed) implies
    (allowlist.contains(destination) and humanConfirmed and not(killSwitch))

pure def lawLiveAutonomousRequiresAllowlistAndClearKillSwitch(
  killSwitch: bool,
  allowlist: Set[str],
  destination: str,
  humanConfirmed: bool
): bool =
  liveDialPermitted(LiveAutonomous, killSwitch, allowlist, destination, humanConfirmed) implies
    (allowlist.contains(destination) and not(killSwitch))

pure def lawLiveAutonomousAsksNobodyForASavedNumber(
  allowlist: Set[str],
  destination: str,
  humanConfirmed: bool
): bool =
  (destination != "" and allowlist.contains(destination)) implies
    liveDialPermitted(LiveAutonomous, false, allowlist, destination, humanConfirmed)

pure def lawOnlyAPersonTurnsLiveAutonomousOn(posture: SafetyPosture, nextPosture: SafetyPosture): bool =
  postureSwitchPermitted(posture, nextPosture, false) implies nextPosture != LiveAutonomous

pure def sometimesSupervisedDialPermitted(s: PolicyState): bool =
  s.posture == Supervised and s.auditLog.some(entry => entry.permitted)

pure def sometimesKillSwitchBlocksDial(s: PolicyState): bool =
  s.killSwitch and s.auditLog.some(entry => not(entry.permitted))

pure def sometimesLiveAutonomousDialPermitted(s: PolicyState): bool =
  s.posture == LiveAutonomous and s.auditLog.some(entry => entry.permitted)

pure val eval_witness_sometimesSupervisedDialPermitted = (
  ("addAllowlistNumber", "+14155550101", true),
  ("setPosture", Supervised, false),
  ("evaluateDial", "+14155550101", true)
)

pure val eval_witness_sometimesKillSwitchBlocksDial = (
  ("addAllowlistNumber", "+14155550101", true),
  ("setPosture", LiveAutonomous, true),
  ("engageKillSwitch"),
  ("evaluateDial", "+14155550101", true)
)

pure val eval_witness_sometimesLiveAutonomousDialPermitted = (
  ("addAllowlistNumber", "+14155550101", true),
  ("setPosture", LiveAutonomous, true),
  ("evaluateDial", "+14155550101", false)
)
```
