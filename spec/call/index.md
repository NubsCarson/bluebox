# Call Session, Audio Route Lease & Recording Consent

Bluebox manages outbound and rehearsal voice calls across `Rehearsal`, `MacContinuity`, `Carrier`, and `HandsFree` modes. In `HandsFree` the computer is a Bluetooth hands-free unit of a paired phone, and the phone's own SIM places the call. Every call has a unique `callId` and `idempotencyKey`, at most one `MacContinuity` call may hold the exclusive CoreAudio route lease (`audioLeaseOwner`) at any time, in all data folders of the computer user together, recordings can be persisted only when requested and explicitly granted consent, live turns increase monotonically, and terminal calls remain terminal forever with no audio lease held.

## Story: Prepare calls idempotently and enforce an exclusive CoreAudio route lease

> As a Bluebox operator, I want calls deduplicated by call ID and idempotency key, and I want macOS Continuity calls to acquire an exclusive CoreAudio route lease while preventing two calls from colliding on the virtual microphone.

### Calls are uniquely indexed and at most one MacContinuity call holds the audio route lease

Preparing a call requires a fresh non-empty `callId` and `idempotencyKey`, initializes `recordingConsent` to `ConsentPending` when `recordRequested` is true or `ConsentNone` otherwise, and holds no audio route lease. Arming a `MacContinuity` call acquires `audioLeaseOwner` only when `audioLeaseOwner == ""`; `Rehearsal`, `Carrier` and `HandsFree` calls never acquire the CoreAudio lease. A call does not start while the microphone in use already is the virtual one, and what comes back after a call is a real microphone: the earlier one or, when that is gone, the built-in or any other real one. Starting a live `MacContinuity` call sets `needsHangup == true` so the lease cannot be released until hangup is confirmed. A call is running, and counts as active, only while it is `CallArming`, `CallArmed` or `CallLive`; a prepared call is a plan and never counts as active.

```quint
type CallMode = Rehearsal | MacContinuity | Carrier | HandsFree
type CallStatus = CallPrepared | CallArming | CallArmed | CallLive | CallCompleted | CallEnded | CallFailed | CallKilled
type ConsentStatus = ConsentNone | ConsentPending | ConsentGranted | ConsentDenied
type TurnSpeaker = TurnCaller | TurnAgent | TurnSystem

type CallSession = {
  callId: str,
  idempotencyKey: str,
  destination: str,
  voiceId: str,
  mode: CallMode,
  status: CallStatus,
  recordRequested: bool,
  recordingConsent: ConsentStatus,
  recordingSaved: bool,
  audioRouteLeased: bool,
  needsHangup: bool,
  turnCount: int
}

type CallState = {
  audioLeaseOwner: str,
  callIds: Set[str],
  idempotencyKeys: Set[str],
  calls: List[CallSession]
}

pure val initial: CallState = {
  audioLeaseOwner: "",
  callIds: Set(),
  idempotencyKeys: Set(),
  calls: List()
}

pure val emptyCall: CallSession = {
  callId: "",
  idempotencyKey: "",
  destination: "",
  voiceId: "",
  mode: Rehearsal,
  status: CallEnded,
  recordRequested: false,
  recordingConsent: ConsentNone,
  recordingSaved: false,
  audioRouteLeased: false,
  needsHangup: false,
  turnCount: 0
}

pure val callIdValues = Set("call-1", "call-2", "")
pure val idempotencyKeyValues = Set("idem-1", "idem-2", "")
pure val destinationValues = Set("+14155550101", "+442079460958", "")
pure val voiceIdValues = Set("af_heart", "am_puck", "")

pure def findCall(calls: List[CallSession], callId: str): CallSession =
  calls.select(c => c.callId == callId).nthOr(0, emptyCall)

pure def isTerminalCall(status: CallStatus): bool =
  status == CallCompleted or status == CallEnded or status == CallFailed or status == CallKilled

pure def isRunningCall(status: CallStatus): bool =
  status == CallArming or status == CallArmed or status == CallLive

pure def modeUsesAudioLease(mode: CallMode): bool =
  mode == MacContinuity

pure def recordingPermitted(recordRequested: bool, consent: ConsentStatus): bool =
  recordRequested and consent == ConsentGranted

pure def canPrepareCall(
  s: CallState,
  callId: str,
  idempotencyKey: str,
  destination: str,
  voiceId: str,
  mode: CallMode,
  recordRequested: bool
): bool =
  callId != "" and
  idempotencyKey != "" and
  destination != "" and
  voiceId != "" and
  not(s.callIds.contains(callId)) and
  not(s.idempotencyKeys.contains(idempotencyKey))

pure def prepareCall(
  s: CallState,
  callId: str,
  idempotencyKey: str,
  destination: str,
  voiceId: str,
  mode: CallMode,
  recordRequested: bool
): CallState =
  {
    ...s,
    callIds: s.callIds.union(Set(callId)),
    idempotencyKeys: s.idempotencyKeys.union(Set(idempotencyKey)),
    calls: s.calls.append({
      callId: callId,
      idempotencyKey: idempotencyKey,
      destination: destination,
      voiceId: voiceId,
      mode: mode,
      status: CallPrepared,
      recordRequested: recordRequested,
      recordingConsent: if (recordRequested) ConsentPending else ConsentNone,
      recordingSaved: false,
      audioRouteLeased: false,
      needsHangup: false,
      turnCount: 0
    })
  }

pure def canArmCall(s: CallState, callId: str): bool = {
  val c = findCall(s.calls, callId)
  s.callIds.contains(callId) and
  c.status == CallPrepared and
  (not(modeUsesAudioLease(c.mode)) or s.audioLeaseOwner == "")
}

pure def armCall(s: CallState, callId: str): CallState = {
  val c = findCall(s.calls, callId)
  val needsLease = modeUsesAudioLease(c.mode)
  {
    ...s,
    audioLeaseOwner: if (needsLease) callId else s.audioLeaseOwner,
    calls: s.calls.listMap(row =>
      if (row.callId == callId) {
        ...row,
        status: CallArming,
        audioRouteLeased: needsLease
      } else row
    )
  }
}

pure def canMarkArmed(s: CallState, callId: str): bool =
  s.callIds.contains(callId) and findCall(s.calls, callId).status == CallArming

pure def markArmed(s: CallState, callId: str): CallState =
  {
    ...s,
    calls: s.calls.listMap(row => if (row.callId == callId) { ...row, status: CallArmed } else row)
  }

pure def canStartLive(s: CallState, callId: str): bool =
  s.callIds.contains(callId) and findCall(s.calls, callId).status == CallArmed

pure def startLive(s: CallState, callId: str): CallState =
  {
    ...s,
    calls: s.calls.listMap(row =>
      if (row.callId == callId) {
        ...row,
        status: CallLive,
        needsHangup: modeUsesAudioLease(row.mode)
      } else row
    )
  }

pure def alwaysCallIdsAreUnique(s: CallState): bool =
  s.calls.every(c =>
    c.callId != "" and
    c.destination != "" and
    c.voiceId != "" and
    c.turnCount >= 0 and
    s.callIds.contains(c.callId) and
    s.calls.select(other => other.callId == c.callId).length() == 1
  ) and
  s.callIds.forall(id => s.calls.some(c => c.callId == id))

pure def alwaysIdempotencyKeysAreUnique(s: CallState): bool =
  s.calls.every(c =>
    c.idempotencyKey != "" and
    s.idempotencyKeys.contains(c.idempotencyKey) and
    s.calls.select(other => other.idempotencyKey == c.idempotencyKey).length() == 1
  )

pure def alwaysAudioLeaseExclusiveAndConsistent(s: CallState): bool =
  (s.audioLeaseOwner == "" or s.callIds.contains(s.audioLeaseOwner)) and
  s.calls.every(c =>
    (c.audioRouteLeased iff (s.audioLeaseOwner != "" and s.audioLeaseOwner == c.callId)) and
    (c.audioRouteLeased implies (c.mode == MacContinuity and not(isTerminalCall(c.status)) and c.status != CallPrepared)) and
    ((c.mode == MacContinuity and (c.status == CallArming or c.status == CallArmed or c.status == CallLive)) implies c.audioRouteLeased) and
    (c.needsHangup implies (c.mode == MacContinuity and c.status == CallLive and c.audioRouteLeased))
  )

pure def lawOnlyMacContinuityUsesAudioLease(mode: CallMode): bool =
  modeUsesAudioLease(mode) iff (mode == MacContinuity)
```

## Story: Gate recording persistence on consent and terminate or kill calls safely

> As a Bluebox operator, I want live turns counted monotonically, recordings persisted only after explicit recording consent is granted, and emergency stop (`killCall`) or normal termination to end every running phone call within one second, stop the voice, really hang up, and only then release audio leases, while keeping terminal calls frozen forever.

### Recording requires explicit consent, turns never decrease, and terminal calls stay terminal without an audio lease

Turns append only to `CallLive` calls and increment `turnCount` strictly. Recording consent can be granted during a live call when pending, or denied/revoked on any non-terminal call (immediately clearing `recordingSaved`). `persistRecording` is enabled only when `recordRequested` is true and `recordingConsent == ConsentGranted`. Terminating a call (`completeCall`, `endCall`, `failCall`, `killCall`) requires `hangupConfirmed == true` whenever `needsHangup == true`, releases `audioLeaseOwner`, clears `audioRouteLeased` and `needsHangup`, and for `killCall` clears any unconsented recording and forces `CallKilled`. When a model or an agent ends a call with its answer, the other person hears the whole answer first, then Bluebox hangs up. `hangupConfirmed` is true only once the phone line is seen to be closed: on a Mac call that means that its End button was seen and is gone, or that Bluebox closed a Call banner that nobody had pressed. A missing End button alone never means that the line is closed. On a call through a paired phone it means that the phone reported the end of that call, or, when an Android phone is controlled over adb, that adb shows the phone idle. Bluebox ends only a call it placed itself on that phone: a call the person placed or took there is never ended, and while one is up the phone counts as busy and nothing is dialed. Bluebox always tries to hang up first; that a person closed the line by hand counts only when the person says so on this computer and Bluebox cannot see the line itself, and never when an agent claims it. Until then the call stays live, the microphone and sound stay away from it, and Bluebox says so and tries again. A call whose hang-up was never confirmed, or whose program is gone, stays on the list of calls that may still be on the line, and stop-all names it and reports no success, until a person clears it. Terminal calls never change status, turn count, or lease ownership.

```quint
pure def canAppendTurn(s: CallState, callId: str, speaker: TurnSpeaker): bool =
  s.callIds.contains(callId) and findCall(s.calls, callId).status == CallLive

pure def appendTurn(s: CallState, callId: str, speaker: TurnSpeaker): CallState =
  {
    ...s,
    calls: s.calls.listMap(row => if (row.callId == callId) { ...row, turnCount: row.turnCount + 1 } else row)
  }

pure def canGrantRecordingConsent(s: CallState, callId: str): bool = {
  val c = findCall(s.calls, callId)
  s.callIds.contains(callId) and
  c.status == CallLive and
  c.recordRequested and
  c.recordingConsent == ConsentPending
}

pure def grantRecordingConsent(s: CallState, callId: str): CallState =
  {
    ...s,
    calls: s.calls.listMap(row => if (row.callId == callId) { ...row, recordingConsent: ConsentGranted } else row)
  }

pure def canDenyRecordingConsent(s: CallState, callId: str): bool = {
  val c = findCall(s.calls, callId)
  s.callIds.contains(callId) and
  not(isTerminalCall(c.status)) and
  c.recordRequested and
  (c.recordingConsent == ConsentPending or c.recordingConsent == ConsentGranted)
}

pure def denyRecordingConsent(s: CallState, callId: str): CallState =
  {
    ...s,
    calls: s.calls.listMap(row =>
      if (row.callId == callId) { ...row, recordingConsent: ConsentDenied, recordingSaved: false } else row
    )
  }

pure def canPersistRecording(s: CallState, callId: str): bool = {
  val c = findCall(s.calls, callId)
  s.callIds.contains(callId) and
  c.status == CallLive and
  recordingPermitted(c.recordRequested, c.recordingConsent) and
  not(c.recordingSaved)
}

pure def persistRecording(s: CallState, callId: str): CallState =
  {
    ...s,
    calls: s.calls.listMap(row => if (row.callId == callId) { ...row, recordingSaved: true } else row)
  }

pure def canCompleteCall(s: CallState, callId: str, hangupConfirmed: bool): bool = {
  val c = findCall(s.calls, callId)
  s.callIds.contains(callId) and
  c.status == CallLive and
  (not(c.needsHangup) or hangupConfirmed)
}

pure def completeCall(s: CallState, callId: str, hangupConfirmed: bool): CallState =
  {
    ...s,
    audioLeaseOwner: if (s.audioLeaseOwner == callId) "" else s.audioLeaseOwner,
    calls: s.calls.listMap(row =>
      if (row.callId == callId) {
        ...row,
        status: CallCompleted,
        audioRouteLeased: false,
        needsHangup: false
      } else row
    )
  }

pure def canEndCall(s: CallState, callId: str, hangupConfirmed: bool): bool = {
  val c = findCall(s.calls, callId)
  s.callIds.contains(callId) and
  not(isTerminalCall(c.status)) and
  (not(c.needsHangup) or hangupConfirmed)
}

pure def endCall(s: CallState, callId: str, hangupConfirmed: bool): CallState =
  {
    ...s,
    audioLeaseOwner: if (s.audioLeaseOwner == callId) "" else s.audioLeaseOwner,
    calls: s.calls.listMap(row =>
      if (row.callId == callId) {
        ...row,
        status: CallEnded,
        audioRouteLeased: false,
        needsHangup: false
      } else row
    )
  }

pure def canFailCall(s: CallState, callId: str, hangupConfirmed: bool): bool = {
  val c = findCall(s.calls, callId)
  s.callIds.contains(callId) and
  (c.status == CallArming or c.status == CallArmed or c.status == CallLive) and
  (not(c.needsHangup) or hangupConfirmed)
}

pure def failCall(s: CallState, callId: str, hangupConfirmed: bool): CallState =
  {
    ...s,
    audioLeaseOwner: if (s.audioLeaseOwner == callId) "" else s.audioLeaseOwner,
    calls: s.calls.listMap(row =>
      if (row.callId == callId) {
        ...row,
        status: CallFailed,
        audioRouteLeased: false,
        needsHangup: false
      } else row
    )
  }

pure def canKillCall(s: CallState, callId: str, hangupConfirmed: bool): bool = {
  val c = findCall(s.calls, callId)
  s.callIds.contains(callId) and
  not(isTerminalCall(c.status)) and
  (not(c.needsHangup) or hangupConfirmed)
}

pure def killCall(s: CallState, callId: str, hangupConfirmed: bool): CallState =
  {
    ...s,
    audioLeaseOwner: if (s.audioLeaseOwner == callId) "" else s.audioLeaseOwner,
    calls: s.calls.listMap(row =>
      if (row.callId == callId) {
        ...row,
        status: CallKilled,
        audioRouteLeased: false,
        needsHangup: false,
        recordingConsent: if (row.recordRequested and row.recordingConsent == ConsentPending) ConsentDenied else row.recordingConsent,
        recordingSaved: if (recordingPermitted(row.recordRequested, row.recordingConsent)) row.recordingSaved else false
      } else row
    )
  }

pure def alwaysRecordingRequiresExplicitConsent(s: CallState): bool =
  s.calls.every(c =>
    (not(c.recordRequested) implies (c.recordingConsent == ConsentNone and not(c.recordingSaved))) and
    (c.recordingSaved implies recordingPermitted(c.recordRequested, c.recordingConsent))
  )

pure def callTransitionMonotonic(beforeCall: CallSession, afterCall: CallSession): bool =
  afterCall.turnCount >= beforeCall.turnCount and
  (isTerminalCall(beforeCall.status) implies (
    afterCall.status == beforeCall.status and
    not(afterCall.audioRouteLeased) and
    afterCall.turnCount == beforeCall.turnCount
  ))

pure def stepTerminalCallsFrozenAndTurnsMonotonic(before: CallState, after: CallState): bool =
  before.calls.every(b => callTransitionMonotonic(b, findCall(after.calls, b.callId)))

pure def lawRecordingRequiresRequestAndGrantedConsent(recordRequested: bool, consent: ConsentStatus): bool =
  recordingPermitted(recordRequested, consent) iff (recordRequested and consent == ConsentGranted)

pure def lawUnconsentedRecordingNeverPermitted(recordRequested: bool): bool =
  not(recordingPermitted(recordRequested, ConsentNone)) and
  not(recordingPermitted(recordRequested, ConsentPending)) and
  not(recordingPermitted(recordRequested, ConsentDenied))

pure def sometimesMacContinuityCompletedWithConsentedRecording(s: CallState): bool =
  s.audioLeaseOwner == "" and
  s.calls.some(c => c.mode == MacContinuity and c.status == CallCompleted and c.recordingSaved and c.turnCount >= 1)

pure def sometimesKillCallReleasesLease(s: CallState): bool =
  s.audioLeaseOwner == "" and
  s.calls.some(c => c.mode == MacContinuity and c.status == CallKilled and not(c.recordingSaved) and not(c.audioRouteLeased))

pure def sometimesRehearsalCompletedWithoutLease(s: CallState): bool =
  s.calls.some(c => c.mode == Rehearsal and c.status == CallCompleted and not(c.audioRouteLeased))

pure def sometimesHandsFreeLiveWithoutLease(s: CallState): bool =
  s.audioLeaseOwner == "" and
  s.calls.some(c => c.mode == HandsFree and c.status == CallLive and not(c.audioRouteLeased) and not(c.needsHangup) and c.turnCount >= 1)

pure val eval_witness_sometimesMacContinuityCompletedWithConsentedRecording = (
  ("prepareCall", "call-1", "idem-1", "+14155550101", "af_heart", MacContinuity, true),
  ("armCall", "call-1"),
  ("markArmed", "call-1"),
  ("startLive", "call-1"),
  ("appendTurn", "call-1", TurnSystem),
  ("grantRecordingConsent", "call-1"),
  ("persistRecording", "call-1"),
  ("completeCall", "call-1", true)
)

pure val eval_witness_sometimesKillCallReleasesLease = (
  ("prepareCall", "call-1", "idem-1", "+14155550101", "af_heart", MacContinuity, true),
  ("armCall", "call-1"),
  ("markArmed", "call-1"),
  ("startLive", "call-1"),
  ("killCall", "call-1", true)
)

pure val eval_witness_sometimesRehearsalCompletedWithoutLease = (
  ("prepareCall", "call-1", "idem-1", "+14155550101", "af_heart", Rehearsal, false),
  ("armCall", "call-1"),
  ("markArmed", "call-1"),
  ("startLive", "call-1"),
  ("completeCall", "call-1", false)
)

pure val eval_witness_sometimesHandsFreeLiveWithoutLease = (
  ("prepareCall", "call-1", "idem-1", "+14155550101", "af_heart", HandsFree, false),
  ("armCall", "call-1"),
  ("markArmed", "call-1"),
  ("startLive", "call-1"),
  ("appendTurn", "call-1", TurnAgent)
)
```

### No call on a real line lasts longer than 30 minutes, whichever way it was placed

Every call that can reach a real phone has the same longest length: over this Mac, over a phone account, over the media stream of a phone company and over a paired phone that has this computer as its hands-free unit. The time counts from the moment Bluebox starts to call or the phone company connects. When it is over, Bluebox says a goodbye that names the reason, or nothing when nobody has spoken yet, and hangs up as soon as that was heard, at most 45 seconds later. The call counts as over only when the hang-up is confirmed, like every other call. A stop still works during the goodbye.

```quint
pure val longestCallMinutes = 30

pure val callSecondsValues = Set(0, 1, 1799, 1800, 1801, 86400)
pure val laterSecondsValues = Set(0, 1799, 1800, 86400)

pure def callIsTooLong(callSeconds: int): bool =
  callSeconds >= longestCallMinutes * 60

pure def lawACallThatIsTooLongStaysTooLong(callSeconds: int, laterSeconds: int): bool =
  (callIsTooLong(callSeconds) and laterSeconds >= callSeconds) implies callIsTooLong(laterSeconds)

pure def lawACallHasItsWholeTime(callSeconds: int): bool =
  callSeconds < longestCallMinutes * 60 implies not(callIsTooLong(callSeconds))
```
