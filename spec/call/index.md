# Call Session, Audio Route Lease & Recording Consent

Bluebox manages outbound and rehearsal voice calls across `Rehearsal`, `MacContinuity`, and `Carrier` modes. Every call has a unique `callId` and `idempotencyKey`, at most one `MacContinuity` call may hold the exclusive CoreAudio route lease (`audioLeaseOwner`) at any time, in all data folders of the computer user together, recordings can be persisted only when requested and explicitly granted consent, live turns increase monotonically, and terminal calls remain terminal forever with no audio lease held.

## Story: Prepare calls idempotently and enforce an exclusive CoreAudio route lease

> As a Bluebox operator, I want calls deduplicated by call ID and idempotency key, and I want macOS Continuity calls to acquire an exclusive CoreAudio route lease while preventing two calls from colliding on the virtual microphone.

### Calls are uniquely indexed and at most one MacContinuity call holds the audio route lease

Preparing a call requires a fresh non-empty `callId` and `idempotencyKey`, initializes `recordingConsent` to `ConsentPending` when `recordRequested` is true or `ConsentNone` otherwise, and holds no audio route lease. Arming a `MacContinuity` call acquires `audioLeaseOwner` only when `audioLeaseOwner == ""`; `Rehearsal` and `Carrier` calls never acquire the CoreAudio lease. A call does not start while the microphone in use already is the virtual one, and what comes back after a call is a real microphone: the earlier one or, when that is gone, the built-in or any other real one. Starting a live `MacContinuity` call sets `needsHangup == true` so the lease cannot be released until hangup is confirmed. A call is running, and counts as active, only while it is `CallArming`, `CallArmed` or `CallLive`; a prepared call is a plan and never counts as active.

```quint
type CallMode = Rehearsal | MacContinuity | Carrier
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

> As a Bluebox operator, I want live turns counted monotonically, recordings persisted only after explicit recording consent is granted, and emergency stop (`killCall`) or normal termination to end every running phone call within one second, stop the voice, really hang up, and only then release audio leases, while keeping terminal calls frozen until I delete them.

### Recording requires explicit consent, turns never decrease, and terminal calls stay terminal without an audio lease

Turns append only to `CallLive` calls and increment `turnCount` strictly. Recording consent can be granted during a live call when pending, or denied/revoked on any non-terminal call (immediately clearing `recordingSaved`). `persistRecording` is enabled only when `recordRequested` is true and `recordingConsent == ConsentGranted`. Terminating a call (`completeCall`, `endCall`, `failCall`, `killCall`) requires `hangupConfirmed == true` whenever `needsHangup == true`, releases `audioLeaseOwner`, clears `audioRouteLeased` and `needsHangup`, and for `killCall` clears any unconsented recording and forces `CallKilled`. When a model or an agent ends a call with its answer, the other person hears the whole answer first, then Bluebox hangs up. `hangupConfirmed` is true only once the phone line is seen to be closed: on a Mac call that means that its End button was seen and is gone, or that Bluebox closed a Call banner that nobody had pressed. A missing End button alone never means that the line is closed. Bluebox always tries to hang up first; that a person closed the line by hand counts only when the person says so on this computer and Bluebox cannot see the line itself, and never when an agent claims it. Until then the call stays live, the microphone and sound stay away from it, and Bluebox says so and tries again. A call whose hang-up was never confirmed, or whose program is gone, stays on the list of calls that may still be on the line, and stop-all names it and reports no success, until a person clears it. Terminal calls never change status, turn count, or lease ownership. The one thing that can still happen to a call that has ended is that a person deletes it. Then its number, its task, its note and every word of it are gone from this computer. A call that is running, or that may still be on the line, cannot be deleted. The key that keeps one request from becoming two calls stays, so deleting a call never lets it be placed again.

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

pure def canForgetCall(s: CallState, callId: str): bool =
  s.callIds.contains(callId) and isTerminalCall(findCall(s.calls, callId).status)

pure def forgetCall(s: CallState, callId: str): CallState =
  {
    ...s,
    callIds: s.callIds.exclude(Set(callId)),
    calls: s.calls.select(row => row.callId != callId)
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

pure def wasForgotten(via: str, beforeCall: CallSession, after: CallState): bool =
  via == "forgetCall" and isTerminalCall(beforeCall.status) and not(after.callIds.contains(beforeCall.callId))

pure def stepTerminalCallsFrozenAndTurnsMonotonic(before: CallState, via: str, after: CallState): bool =
  before.calls.every(b => wasForgotten(via, b, after) or callTransitionMonotonic(b, findCall(after.calls, b.callId)))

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

pure def sometimesAnEndedCallIsForgotten(s: CallState): bool =
  s.calls.length() == 0 and s.idempotencyKeys.contains("idem-1")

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

pure val eval_witness_sometimesAnEndedCallIsForgotten = (
  ("prepareCall", "call-1", "idem-1", "+14155550101", "af_heart", Rehearsal, false),
  ("endCall", "call-1", false),
  ("forgetCall", "call-1")
)
```

### No call on a real line lasts longer than 30 minutes, whichever way it was placed

Every call that can reach a real phone has the same longest length: over this Mac, over a phone account and over the media stream of a phone company. The time counts from the moment Bluebox starts to call or the phone company connects. When it is over, Bluebox says a goodbye that names the reason, or nothing when the first sentence was never said, and hangs up as soon as that was heard, at most 45 seconds later. The call counts as over only when the hang-up is confirmed, like every other call. A stop still works during the goodbye.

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

### Nobody on a real line is left in silence when the hosted service stops answering

Before a call goes out, Bluebox has its opening and its goodbye ready as sound in the voice of the call, and has checked that the voice, the ears and the brain answer. What fails in passing is asked for once more. When one of these fails twice, or the hosted service refuses, nobody is called. The other goodbyes and the short answers are fetched before the call as well, but when one of them does not come, the call goes out all the same, and it is fetched while the call runs. When a turn fails in passing, the other person hears a short request to say it again. When it fails twice in a row, or the hosted service refuses because the money has run out, the key was removed or the service is closed, the other person hears a short goodbye, and Bluebox hangs up and writes down why. Words that come while an answer is still being made belong to the next answer, see [Who talks when](./talk.md), and only that one counts then. When the brain breaks off in the middle of a sentence, the whole sentences before it count and the half one is not spoken. During a call Bluebox waits three and a half seconds for a sign of the service, not longer. These words were fetched before the call, so they need no money and no connection, and they do not tell the other person the reason.

When nothing was heard for two seconds after their last word, Bluebox says "One moment, please", and after four where the live ears [answer at once](./quick.md). The two seconds end with a sound, not with a sentence that still waits for its sound. It is not said while they talk, and not a second time before the next answer. After "Sure, I'll wait" Bluebox waits, and a lone "Thank you for watching", which the ears make up in silence and music, is not an answer to anything: nothing is said to it, and it never ends a call.

```quint
type TurnEnd = TurnAnswered | TurnFailed | TurnRefused
type NextWords = OwnWords | AskAgain | SayGoodbye

pure val secondsUntilAMoment = 2
pure val failedBeforeValues = Set(0, 1, 2)
pure val silentSecondsValues = Set(0, 1, 2, 3)

pure def saysOneMoment(silentSeconds: int, theyTalk: bool, saidBeforeThisAnswer: bool): bool =
  silentSeconds >= secondsUntilAMoment and not(theyTalk) and not(saidBeforeThisAnswer)

pure def lawOneMomentIsNeverSaidIntoTheirWords(silentSeconds: int, saidBeforeThisAnswer: bool): bool =
  not(saysOneMoment(silentSeconds, true, saidBeforeThisAnswer))

pure def lawOneMomentIsSaidOnceForAnAnswer(silentSeconds: int, theyTalk: bool): bool =
  not(saysOneMoment(silentSeconds, theyTalk, true))

pure def lawNobodyHearsNothingForLong(silentSeconds: int): bool =
  silentSeconds >= secondsUntilAMoment implies saysOneMoment(silentSeconds, false, false)

pure def wordsAfterTurn(end: TurnEnd, failedBefore: int): NextWords =
  if (end == TurnAnswered) OwnWords
  else if (end == TurnRefused or failedBefore >= 1) SayGoodbye
  else AskAgain

pure def lawNobodyIsLeftInSilence(end: TurnEnd, failedBefore: int): bool =
  (wordsAfterTurn(end, failedBefore) == OwnWords) iff (end == TurnAnswered)

pure def lawARefusalEndsTheCallAtOnce(failedBefore: int): bool =
  wordsAfterTurn(TurnRefused, failedBefore) == SayGoodbye

pure def lawASecondFailureInARowEndsTheCall(failedBefore: int): bool =
  failedBefore >= 1 implies (wordsAfterTurn(TurnFailed, failedBefore) == SayGoodbye)
```

## Story: Hear at once who calls and why, and read in one sentence what came out

> As somebody who lets Bluebox call for me, I want the other side to hear at once for whom the call is and what I want, and to get the truth when they ask who or what is talking, and I want to read one plain sentence about what came out, so that nobody is fooled, no call is lost at the start, and I do not have to read the whole talk.

### Every real call says first for whom it calls, whoever asks is told the truth, and no setting takes that away

"Hi, I'm calling for Dave." Bluebox itself puts this sentence together and says it, never the brain, on every call that can reach a real phone, and right behind it comes what Dave wants. The setting for the first sentence counts for practice calls only. The name has 1 to 40 letters. Bluebox asks for it once and keeps it on this computer, and without a name nobody is called. Somebody who calls in over a phone company, and a practice call, have no name to hear. They hear first that they talk with an AI voice assistant.

Nobody has to guess what is talking. When the other side asks whether this is an AI, a robot, a recording or a real person, Bluebox answers that itself, before anything else: "Yes, I'm an AI, calling for Dave." or "No, I'm an AI, calling for Dave." It says so at once and each time they ask, and when the brain says it again right behind, that part is left out. No setting, no task and no brain takes this answer away. Whoever asks whether Dave himself is on the line hears: "No, I'm calling for Dave." Whoever asks about recording hears: "I keep no recording, I only write down what is said." Whoever asks who made it hears Bluebox, and no other company is named as its maker.

By itself Bluebox says none of this. "Who is this?" is a question about the caller, and its answer is for whom Bluebox calls and what Dave wants. A voicemail, a machine and a new person after the hold hear no word about an AI or a recording either. When the brain brings it up although nobody asked, those words are left out. But when anything in what the other side said may be a question about it, they stay, because a truth too many is better than one too few.

A sentence in which the brain says that it is a person, that it is real, that it is no AI, that it has the name of a person, or that it is Dave or somebody of Dave's family, is never spoken. Bluebox keeps no recording, so it never asks whether recording is okay, and when the brain wants to ask that, the question is not spoken either.

```quint
pure val longestCallerName = 40
pure val nameLettersValues = Set(0, 1, 40, 41)

type TheyAskAbout = NothingLikeThat | WhetherItIsAnAi | WhetherItIsAPerson | WhetherItIsTheCaller | WhetherItRecords | WhoMadeIt
type TheTruth = NoWordAboutIt | YesAnAi | NoAnAi | NotTheCaller | KeepsNoRecording | MadeByBluebox

pure def saysTheFirstSentence(mode: CallMode, isSwitchedOn: bool): bool =
  mode != Rehearsal or isSwitchedOn

pure def theTruth(asked: TheyAskAbout): TheTruth =
  if (asked == WhetherItIsAnAi) YesAnAi
  else if (asked == WhetherItIsAPerson) NoAnAi
  else if (asked == WhetherItIsTheCaller) NotTheCaller
  else if (asked == WhetherItRecords) KeepsNoRecording
  else if (asked == WhoMadeIt) MadeByBluebox
  else NoWordAboutIt

pure def mayBringUpTheAi(asked: TheyAskAbout, mayBeAQuestionAboutIt: bool): bool =
  asked != NothingLikeThat or mayBeAQuestionAboutIt

pure def callerNameFits(nameLetters: int): bool =
  nameLetters >= 1 and nameLetters <= longestCallerName

pure def lawNoSettingHidesForWhomARealCallIs(mode: CallMode, isSwitchedOn: bool): bool =
  mode != Rehearsal implies saysTheFirstSentence(mode, isSwitchedOn)

pure def lawWhoeverAsksIsToldThatItIsAnAi(asked: TheyAskAbout): bool =
  (asked == WhetherItIsAnAi or asked == WhetherItIsAPerson) iff (theTruth(asked) == YesAnAi or theTruth(asked) == NoAnAi)

pure def lawNobodyHearsYesToAPerson(asked: TheyAskAbout): bool =
  (asked == WhetherItIsAPerson implies theTruth(asked) == NoAnAi) and
  (asked == WhetherItIsTheCaller implies theTruth(asked) == NotTheCaller)

pure def lawEveryQuestionAboutItHasItsAnswer(asked: TheyAskAbout): bool =
  (theTruth(asked) == NoWordAboutIt) iff (asked == NothingLikeThat)

pure def lawItNeverBringsItUpByItself(asked: TheyAskAbout): bool =
  mayBringUpTheAi(asked, false) iff (theTruth(asked) != NoWordAboutIt)

pure def lawATruthIsNeverTakenOutWhenInDoubt(asked: TheyAskAbout): bool =
  mayBringUpTheAi(asked, true)

pure def lawAnEmptyNameNeverFits(nameLetters: int): bool =
  nameLetters <= 0 implies not(callerNameFits(nameLetters))
```

### The first words come after a hello or two quiet seconds, once and in one breath

Bluebox says nothing while the phone rings and nothing while the other side talks. When they have said something and stop, even if it was only a short "hello?", it begins at once. When nobody says anything for two seconds after the call was picked up, it begins by itself. Over the Mac the sound of a call comes about two seconds after somebody picked up, and their first hello is lost. So there one more quiet second is enough. Seconds in which Bluebox cannot hear the line yet, because its sound part is still starting, are not quiet seconds: somebody may say hello in them. Then it says the first sentence and the question in one piece: "Hi, I'm calling for Dave. Do you have a table for four on Friday at seven?" The brain wrote the question from the task before anybody was called, and the sound of the whole opening was fetched before the call went out, so there is no "Hi," and then silence. A "hello?" while it speaks does not stop it, and nothing of it is said twice. The question is only about what the task names: an appointment, an order or a reason that is not in the task is thrown out, and the brain writes the question once more. What they said before the opening is answered by the opening. A recording, a menu and music are not somebody who said hello, see [On hold](./hold.md). In which order everything else is said stands in [Who talks when](./talk.md).

A message is passed on in the words of the person. "Tell Dan that I'm running ten minutes late" becomes "Dave is running ten minutes late.", not "Dave is late." and not "Dave is ten minutes late." Bluebox takes these words itself and changes only who says them. The brain is asked all the same, because nobody is called when it does not answer. When Bluebox cannot turn the words round by itself, because they speak of "him" or "us" or there is a question, too, the brain writes the sentence. When it leaves out a word that means something, a number or a "not", it writes once more and is told which words were missing. Only when it leaves them out again is its sentence said as it is, because it is true, and to ask for help says nothing at all about what the person wants.

```quint
type FirstMove = KeepListening | SayTheOpening

pure val quietSecondsBeforeTheOpening = 2
pure val quietSecondsValues = Set(0, 1, 2, 3, 24)

pure def quietSecondsAtFirst(mode: CallMode): int =
  if (mode == MacContinuity) 1 else 0

type FirstRequest = TheirOwnWords | WhatTheBrainWrote | WriteItOnceMore | AskForHelp

pure val triesLeftValues = Set(0, 1, 2)

pure def firstRequest(hasTheirOwnWords: bool, isTrue: bool, keepsTheirWords: bool, triesLeft: int): FirstRequest =
  if (hasTheirOwnWords) TheirOwnWords
  else if (isTrue and keepsTheirWords) WhatTheBrainWrote
  else if (triesLeft > 0) WriteItOnceMore
  else if (isTrue) WhatTheBrainWrote
  else AskForHelp

pure def firstMove(isPickedUp: bool, theyTalk: bool, theyHaveTalked: bool, quietSeconds: int): FirstMove =
  if (not(isPickedUp) or theyTalk) KeepListening
  else if (theyHaveTalked or quietSeconds >= quietSecondsBeforeTheOpening) SayTheOpening
  else KeepListening

pure def lawAMessageIsSaidInTheWordsOfThePerson(isTrue: bool, keepsTheirWords: bool, triesLeft: int): bool =
  firstRequest(true, isTrue, keepsTheirWords, triesLeft) == TheirOwnWords

pure def lawAWordThatIsMissingIsAskedForOnceMore(isTrue: bool, triesLeft: int): bool =
  triesLeft > 0 implies firstRequest(false, isTrue, false, triesLeft) == WriteItOnceMore

pure def lawOnlyATrueSentenceOfTheBrainIsSaid(hasTheirOwnWords: bool, keepsTheirWords: bool, triesLeft: int): bool =
  firstRequest(hasTheirOwnWords, false, keepsTheirWords, triesLeft) != WhatTheBrainWrote

pure def lawTheFirstRequestIsNotWrittenForEver(hasTheirOwnWords: bool, isTrue: bool, keepsTheirWords: bool): bool =
  firstRequest(hasTheirOwnWords, isTrue, keepsTheirWords, 0) != WriteItOnceMore

pure def lawNobodyAsksForHelpWhenThereAreWords(keepsTheirWords: bool, triesLeft: int): bool =
  firstRequest(false, true, keepsTheirWords, triesLeft) != AskForHelp

pure def lawEveryCallLeavesTimeForAHello(mode: CallMode): bool =
  quietSecondsAtFirst(mode) >= 0 and quietSecondsAtFirst(mode) < quietSecondsBeforeTheOpening

pure def lawNothingIsSaidWhileItRings(theyTalk: bool, theyHaveTalked: bool, quietSeconds: int): bool =
  firstMove(false, theyTalk, theyHaveTalked, quietSeconds) == KeepListening

pure def lawTheirHelloIsNotTalkedOver(isPickedUp: bool, theyHaveTalked: bool, quietSeconds: int): bool =
  firstMove(isPickedUp, true, theyHaveTalked, quietSeconds) == KeepListening

pure def lawAHelloIsAnsweredAtOnce(quietSeconds: int): bool =
  firstMove(true, false, true, quietSeconds) == SayTheOpening

pure def lawNobodyWaitsOnAQuietLine(quietSeconds: int): bool =
  quietSeconds >= quietSecondsBeforeTheOpening implies firstMove(true, false, false, quietSeconds) == SayTheOpening
```

### One plain sentence says what came out, only from what was said and only after the line is closed

When a call is over and its line is closed, the brain reads what was said and writes one short sentence for the person: "Friday at 7:30, table for four." It never holds up the hang-up, and when no sentence comes, the call is over all the same and the exact words are there. Each note has one of four endings: got it, they said no, nobody could say, nobody picked up. "Got it" and "they said no" need words of the other side that prove them. Bluebox looks these words up in the written call itself, and also checks that every number in the sentence was really said or stands in the task. When the proof is missing, the ending is "nobody could say". Half a sentence, such as "from 9 to", is no whole answer either: when the line lost the rest and it never came, the ending is "nobody could say", and the sentence says what is known and what is missing, such as "They open at 9. I did not catch until when." When nobody on the other side said a word, the brain is not asked at all. When only a [recording](./hold.md) answered, the note repeats what it said.

```quint
type CallEnding = GotIt | TheySaidNo | NobodyCouldSay | NobodyPickedUp

pure def callEnding(somebodySpoke: bool, brainSays: CallEnding, isProved: bool, isWhole: bool): CallEnding =
  if (not(somebodySpoke) or brainSays == NobodyPickedUp) NobodyPickedUp
  else if (isProved and (isWhole or brainSays != GotIt)) brainSays
  else NobodyCouldSay

pure def mayWriteTheNote(status: CallStatus, maybeOnTheLine: bool): bool =
  isTerminalCall(status) and not(maybeOnTheLine)

pure def lawNothingIsGotWithoutTheirOwnWords(somebodySpoke: bool, brainSays: CallEnding, isWhole: bool): bool =
  callEnding(somebodySpoke, brainSays, false, isWhole) != GotIt and callEnding(somebodySpoke, brainSays, false, isWhole) != TheySaidNo

pure def lawHalfASentenceIsNoWholeAnswer(somebodySpoke: bool, brainSays: CallEnding, isProved: bool): bool =
  callEnding(somebodySpoke, brainSays, isProved, false) != GotIt

pure def lawSilenceIsNotANo(brainSays: CallEnding, isProved: bool, isWhole: bool): bool =
  callEnding(false, brainSays, isProved, isWhole) == NobodyPickedUp

pure def lawTheNoteComesAfterTheHangUp(status: CallStatus, maybeOnTheLine: bool): bool =
  mayWriteTheNote(status, maybeOnTheLine) implies (isTerminalCall(status) and not(maybeOnTheLine))
```

### The Call window of the Mac is pressed only for the number of this call, and waits no longer than a minute

macOS asks in a small window of its own before the iPhone calls. Bluebox reads the number in that window and presses Call only when it is the number of this call. Only the digits count. The window is known by the mark that macOS puts on it or by the words "Click to Call", and its buttons by their words, in the languages that macOS is used in most. When Bluebox knows neither of the two buttons, it presses nothing and asks the person. A window in which somebody calls, a message or a mail is not a Call window, whatever number stands in it. A window for another number, or one that shows nobody Bluebox knows, is never pressed, and Bluebox says so. When the window does not come, or cannot be pressed, Bluebox tells the person in one sentence what to do. When nobody has pressed Call a minute after the call was handed over, Bluebox takes its window away, ends the call like every other one and gives the microphone back. A window for another number stays where it is. While the window waits, nothing is asked of the hosted service, so the waiting costs nothing.

For somebody in the contacts of the Mac, macOS shows the name in that window and no number. So before the call Bluebox looks up in the contacts who has the number it is about to call. It never asks for a permission to do this: it looks only when macOS already lets it read the contacts, or when the person has called somebody by a name from there, because then the Mac has said yes to this look. When it cannot look, all stays as it is, and the person presses Call. With the name known, a window without a number is pressed only when it shows exactly this name, not one that only contains it. When two contacts have this name or this number, the name proves nothing, and the window is not pressed. A name never counts against a number: a window with another number stays unpressed whatever name stands beside it. The name is only compared. It is not kept and not sent anywhere.

When the window is closed and for ten seconds there is no End button and no sound of a call, somebody pressed Cancel. When no window for this number came within the minute, and no End button and no sound of a call either, nobody could press Call. In both cases nobody was called: Bluebox says so, gives the microphone back and asks nothing. This is not so when Bluebox itself pressed Call, or when it cannot look at the screen.

While the person has to press, the sentence "Press Call in the small window at the top right of your Mac within a minute, or nobody is called." stands wherever the call is shown: on the page, in the Mac app and for the [AI agent](../core/agents.md). It goes away as soon as somebody has pressed. When nobody did, the answer is "Nobody was called", and never that the person hung up. Such a try is no call: it uses up none of the three tries of the [free call](../cloud/free.md), it does not count among the five of a day, and nobody hears an hour later that Bluebox has just called there.

```quint
type CallWindow = NoCallWindow | WindowOfThisCall | WindowOfAnotherNumber | WindowWithoutANumber
type WindowMove = PressCall | AskThePerson | TakeItAway

pure val secondsForTheCallWindow = 60
pure val waitedSecondsValues = Set(0, 1, 59, 60, 480)

type NumberShown = NoNumberShown | TheNumberOfThisCall | AnotherNumberShown

pure val contactsWithTheNumberValues = Set(0, 1, 2)
pure val contactsWithTheNameValues = Set(0, 1, 2)

pure def theNameIsEnough(contactsWithTheNumber: int, contactsWithTheName: int): bool =
  contactsWithTheNumber == 1 and contactsWithTheName == 1

pure def whoseWindow(shown: NumberShown, showsExactlyTheName: bool, contactsWithTheNumber: int, contactsWithTheName: int): CallWindow =
  if (shown == TheNumberOfThisCall) WindowOfThisCall
  else if (shown == AnotherNumberShown) WindowOfAnotherNumber
  else if (showsExactlyTheName and theNameIsEnough(contactsWithTheNumber, contactsWithTheName)) WindowOfThisCall
  else WindowWithoutANumber

pure def lawANameNeverBeatsANumber(showsExactlyTheName: bool, contactsWithTheNumber: int, contactsWithTheName: int): bool =
  whoseWindow(AnotherNumberShown, showsExactlyTheName, contactsWithTheNumber, contactsWithTheName) == WindowOfAnotherNumber

pure def lawANameOfTwoPeopleProvesNothing(showsExactlyTheName: bool, contactsWithTheNumber: int, contactsWithTheName: int): bool =
  (contactsWithTheNumber > 1 or contactsWithTheName > 1) implies
    whoseWindow(NoNumberShown, showsExactlyTheName, contactsWithTheNumber, contactsWithTheName) == WindowWithoutANumber

pure def lawWithoutALookNobodyIsKnownByName(showsExactlyTheName: bool): bool =
  whoseWindow(NoNumberShown, showsExactlyTheName, 0, 0) == WindowWithoutANumber

pure def windowMove(window: CallWindow, canBePressed: bool, waitedSeconds: int): WindowMove =
  if (waitedSeconds >= secondsForTheCallWindow) TakeItAway
  else if (window == WindowOfThisCall and canBePressed) PressCall
  else AskThePerson

pure def lawOnlyTheNumberOfThisCallIsPressed(window: CallWindow, canBePressed: bool, waitedSeconds: int): bool =
  windowMove(window, canBePressed, waitedSeconds) == PressCall implies window == WindowOfThisCall

pure def lawAForgottenWindowEndsTheCall(window: CallWindow, canBePressed: bool, waitedSeconds: int): bool =
  waitedSeconds >= secondsForTheCallWindow implies windowMove(window, canBePressed, waitedSeconds) == TakeItAway

pure def lawAWindowHasItsWholeMinute(window: CallWindow, canBePressed: bool, waitedSeconds: int): bool =
  waitedSeconds < secondsForTheCallWindow implies windowMove(window, canBePressed, waitedSeconds) != TakeItAway

pure val secondsUntilAClosedWindowCounts = 10
pure val goneSecondsValues = Set(0, 9, 10, 60)

pure def nobodyPressedCall(blueboxPressed: bool, aCallShows: bool, windowWasSeen: bool, goneSeconds: int, waitedSeconds: int): bool =
  not(blueboxPressed) and
  not(aCallShows) and
  goneSeconds >= secondsUntilAClosedWindowCounts and
  (windowWasSeen or waitedSeconds >= secondsForTheCallWindow)

pure def lawACallThatShowsWasPressed(blueboxPressed: bool, windowWasSeen: bool, goneSeconds: int, waitedSeconds: int): bool =
  not(nobodyPressedCall(blueboxPressed, true, windowWasSeen, goneSeconds, waitedSeconds))

pure def lawWhatBlueboxPressedIsNeverCalledUnpressed(aCallShows: bool, windowWasSeen: bool, goneSeconds: int, waitedSeconds: int): bool =
  not(nobodyPressedCall(true, aCallShows, windowWasSeen, goneSeconds, waitedSeconds))

pure def lawACallHasTenSecondsToShow(blueboxPressed: bool, windowWasSeen: bool, goneSeconds: int, waitedSeconds: int): bool =
  goneSeconds < secondsUntilAClosedWindowCounts implies
    not(nobodyPressedCall(blueboxPressed, false, windowWasSeen, goneSeconds, waitedSeconds))

pure def lawAWindowThatIsGoneEndsTheCall(windowWasSeen: bool, goneSeconds: int, waitedSeconds: int): bool =
  (goneSeconds >= secondsUntilAClosedWindowCounts and (windowWasSeen or waitedSeconds >= secondsForTheCallWindow)) implies
    nobodyPressedCall(false, false, windowWasSeen, goneSeconds, waitedSeconds)
```

### An iPhone that the Mac cannot reach is named, and never counts as somebody who did not pick up

A call over the Mac goes through the person's iPhone. Before anything is fetched, asked or shown, Bluebox looks at what macOS tells without a question. When the Wi-Fi of the Mac is off, or its switch "Calls from iPhone", nobody is called, and one sentence says what to do. A Mac that can call without the iPhone is not stopped by this, and what macOS does not tell stops no call. Bluetooth is not needed for a call, so nobody is asked to switch it on. Whether the iPhone is close cannot be known before. So then Bluebox dials and looks at what macOS says about it.

macOS says it in two ways. The Call window turns into "Call Failed" and shows no number any more, or an alert of the app Phone or FaceTime stands in the middle of the screen. Bluebox knows both by the words that macOS itself keeps for them in every language, and an alert with new words by its shape: one or two buttons, no number, and the iPhone in its text. It closes them within two seconds after they appear. Nothing of macOS stays on the screen after a call: an alert from an earlier call is closed before Bluebox dials, and one that comes late is closed as well. Other windows of the app Phone stay where they are.

When macOS says that it did not reach the iPhone, there are two cases. An iPhone that does not answer at all makes macOS wait 30 seconds, and all that time the End button stands there although nobody rings. It may have slept, so Bluebox tries once more, never after a stop, never after any sound of the call, and never a third time. An iPhone that answers over the internet, but gets no direct link to the Mac, makes macOS give up after about five seconds. What macOS then says about the Wi-Fi is only its guess. A second try at once most often fails the same way, so none is made. In a Call window with words that Bluebox does not know, the time decides: less than 15 seconds after Call was pressed, the iPhone had answered.

When macOS names another reason, a second try would not help either: the iPhone is on another call, it uses another Apple account, or it does not let this Mac call. Each reason has its own sentence. For an iPhone out of reach it is: "Your Mac can't reach your iPhone. Bring it close, and put both on the same Wi-Fi." Without a direct link it is: "Your Mac and iPhone can't connect directly. Put both on the same Wi-Fi. If they are, a VPN or a guest Wi-Fi may be in the way."

To say more exactly why there is no direct link, Bluebox looks into the Wi-Fi of the Mac, but only after such a failed call. It knows the name of the iPhone from the microphone that macOS lists for it while it is near. It asks macOS for the address of this name in the Wi-Fi and sends up to three short signals there. When nothing comes back, the sentence names the VPN if everything this Mac sends goes through one, and else the Wi-Fi itself. When the name is not known in this Wi-Fi, the sentence says that the Mac does not see the iPhone there. A VPN can also hide an iPhone that is there, so with one Bluebox does not say that. macOS remembers a name for more than an hour, so no sentence claims that both are on the same Wi-Fi. When the iPhone has no microphone in the list, nothing is sent and the sentence above stays. The look takes at most five seconds, never leaves the Wi-Fi, and neither keeps nor shows the name or the address. It never stops a call before it was dialed, because a call can go through with the same VPN that was there when another one failed.

"Nobody picked up" needs a sound of the call, such as ringing until the end. However long the End button was there, and even when macOS says that the call was picked up, without any sound nobody knows what happened at the other end. So Bluebox never says then that nobody picked up, and never that they hung up, also when it has said its own first sentence into the silence. Then Bluebox waits four seconds for a late alert and says that no sound came from the iPhone, and what to do. When the Mac cannot hand the call over at all, the iPhone was not reached. When Bluebox itself pressed Call and then for 45 seconds there was no End button and no sound of a call, it stops trying and says the same. A missing End button still proves nothing about the line, so in that last case the person is asked to look at the iPhone, as always.

```quint
type BeforeTheCall = JustDial | TurnWifiOn | AllowCallsFromIPhone

pure def whatComesFirst(wifiIsSurelyOff: bool, switchIsSurelyOff: bool, canDoWithoutIPhone: bool): BeforeTheCall =
  if (canDoWithoutIPhone) JustDial
  else if (wifiIsSurelyOff) TurnWifiOn
  else if (switchIsSurelyOff) AllowCallsFromIPhone
  else JustDial

pure def lawWhatIsNotKnownStopsNoCall(canDoWithoutIPhone: bool): bool =
  whatComesFirst(false, false, canDoWithoutIPhone) == JustDial

pure def lawAMacThatSurelyCannotCallDialsNobody(wifiIsSurelyOff: bool, switchIsSurelyOff: bool): bool =
  (wifiIsSurelyOff or switchIsSurelyOff) implies whatComesFirst(wifiIsSurelyOff, switchIsSurelyOff, false) != JustDial

type MacTrouble = NoTrouble | NotReached | NoDirectLink | NotSeenInThisWifi | VpnInTheWay | WifiInTheWay | OnAnotherCall | OtherAccount | NotAllowed
type WifiLook = NotLooked | NotSeen | SeenAndAnswers | SeenButNothingArrives

pure val secondsASilentIPhoneTakes = 15
pure val failedAfterSecondsValues = Set(0, 5, 14, 15, 30)

pure def troubleByTheTime(failedAfterSeconds: int): MacTrouble =
  if (failedAfterSeconds < secondsASilentIPhoneTakes) NoDirectLink else NotReached

pure def troubleAfterTheLook(trouble: MacTrouble, look: WifiLook, vpnCarriesAll: bool): MacTrouble =
  if (trouble != NoDirectLink) trouble
  else if (look == SeenButNothingArrives) (if (vpnCarriesAll) VpnInTheWay else WifiInTheWay)
  else if (look == NotSeen and not(vpnCarriesAll)) NotSeenInThisWifi
  else NoDirectLink

pure def lawOnlyAMissingDirectLinkIsLookedInto(trouble: MacTrouble, look: WifiLook, vpnCarriesAll: bool): bool =
  trouble != NoDirectLink implies troubleAfterTheLook(trouble, look, vpnCarriesAll) == trouble

pure def lawAFailedCallStaysAFailedCall(look: WifiLook, vpnCarriesAll: bool): bool =
  troubleAfterTheLook(NoDirectLink, look, vpnCarriesAll) != NoTrouble and troubleAfterTheLook(NoDirectLink, look, vpnCarriesAll) != NotReached

pure def lawWithoutALookTheWordOfTheMacStays(trouble: MacTrouble, vpnCarriesAll: bool): bool =
  troubleAfterTheLook(trouble, NotLooked, vpnCarriesAll) == trouble

pure def lawAVpnIsNamedOnlyWhenThereIsOne(look: WifiLook): bool =
  troubleAfterTheLook(NoDirectLink, look, false) != VpnInTheWay

pure def lawAnIPhoneThatAVpnMayHideIsNotCalledAway(look: WifiLook): bool =
  troubleAfterTheLook(NoDirectLink, look, true) != NotSeenInThisWifi

pure def lawASilentIPhoneIsKnownByTheTime(failedAfterSeconds: int): bool =
  (troubleByTheTime(failedAfterSeconds) == NotReached) iff failedAfterSeconds >= secondsASilentIPhoneTakes

type WhyItIsOver = TheyHungUp | NobodyAnswered | NoSoundOfTheLine

pure def whyItIsOver(lineWasHeard: bool, onlyRang: bool): WhyItIsOver =
  if (not(lineWasHeard)) NoSoundOfTheLine
  else if (onlyRang) NobodyAnswered
  else TheyHungUp

pure def lawNothingIsSaidAboutPeopleWhoWereNeverHeard(onlyRang: bool): bool =
  whyItIsOver(false, onlyRang) == NoSoundOfTheLine

pure val secondsWithoutASign = 45
pure val secondsForALateAlert = 4

pure def iPhoneWasReached(wasHandedOver: bool, trouble: MacTrouble, heardTheCall: bool): bool =
  wasHandedOver and trouble == NoTrouble and heardTheCall

pure val mostTriesOfOneCall = 2

pure def mayTryOnceMore(trouble: MacTrouble, heardTheCall: bool, wasStopped: bool, triesSoFar: int): bool =
  trouble == NotReached and not(heardTheCall) and not(wasStopped) and triesSoFar < mostTriesOfOneCall

pure def lawNobodyWhoWasReachedIsCalledTwice(trouble: MacTrouble, wasStopped: bool, triesSoFar: int): bool =
  not(mayTryOnceMore(trouble, true, wasStopped, triesSoFar))

pure def lawOnlyTheWordOfTheMacStartsASecondTry(heardTheCall: bool, wasStopped: bool, triesSoFar: int): bool =
  not(mayTryOnceMore(NoTrouble, heardTheCall, wasStopped, triesSoFar))

pure def lawASecondTryNeedsAReasonThatCanPass(trouble: MacTrouble, heardTheCall: bool, wasStopped: bool, triesSoFar: int): bool =
  mayTryOnceMore(trouble, heardTheCall, wasStopped, triesSoFar) implies trouble == NotReached

pure def lawAStoppedCallIsNotTriedAgain(trouble: MacTrouble, heardTheCall: bool, triesSoFar: int): bool =
  not(mayTryOnceMore(trouble, heardTheCall, true, triesSoFar))

pure def lawACallThatWasHeardReachedTheIPhone(wasHandedOver: bool): bool =
  iPhoneWasReached(wasHandedOver, NoTrouble, true) == wasHandedOver

pure def lawSilenceNeverMeansThatNobodyPickedUp(wasHandedOver: bool, trouble: MacTrouble): bool =
  not(iPhoneWasReached(wasHandedOver, trouble, false))

pure def lawWhatTheMacSaysFailedReachedNobody(wasHandedOver: bool, trouble: MacTrouble, heardTheCall: bool): bool =
  trouble != NoTrouble implies not(iPhoneWasReached(wasHandedOver, trouble, heardTheCall))

pure def lawACallThatWasNeverHandedOverCalledNobody(trouble: MacTrouble, heardTheCall: bool): bool =
  not(iPhoneWasReached(false, trouble, heardTheCall))
```
