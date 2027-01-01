# When a Call Goes Out

Bluebox calls when its person wants it to. Pressing Go is the yes, and nothing has to be saved, allowed or unlocked before. This page says when a call goes out, what a stop ends, who is never called, what the one switch for careful people does, and how keys and the record of calls are kept.

## Story: Press Go, and Bluebox calls

> As a person who wants a call to be made, I want Go to be the only yes, so that no list, no fingerprint and no setting stands between my wish and the call.

### Go is the only yes: a call that the person or an AI app they connected started goes out, and nothing else is asked

A call goes out when four things are true. The person started it, with Go on the page or in the app or with the command, or an AI app that the person connected started it for them. The number is a real one and neither an emergency number nor one that costs extra. Nobody there said never to call again. And stop was not pressed for this call. Nothing else counts: no list of allowed numbers, no fingerprint, no password, no second button and no mode. This is so from the first start, and a data folder of an older Bluebox moves over by itself, without a question.

A web page on the internet, another computer or a program that was never connected starts nothing. The address of Bluebox on this computer answers calls for them only with the key that the pages, the app and the [connected AI apps](../pairing/) have.

The list of numbers is an address book: the people Bluebox has called, and those the person saved. It decides nothing.

```quint
type StartedBy = ThePerson | AConnectedApp | SomethingElse
type NumberKind = OrdinaryNumber | AbroadNumber | EmergencyNumber | ExtraCostNumber | NotANumber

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
  asksFirst: bool,
  addressBook: Set[str],
  neverAgain: Set[str],
  requireDisclosure: bool,
  configuredSecretIds: Set[str],
  keyring: SecretKeyring,
  clock: int,
  auditLog: List[AuditRecord]
}

pure val emptyKeyring: SecretKeyring = { keys: List() }

pure val initial: PolicyState = {
  asksFirst: false,
  addressBook: Set(),
  neverAgain: Set(),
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

pure val destinationValues = Set("+14155550101", "+442079460958", "")

pure def mayEverBeCalled(kind: NumberKind): bool =
  kind == OrdinaryNumber or kind == AbroadNumber

pure def callGoesOut(
  startedBy: StartedBy,
  kind: NumberKind,
  saidNeverAgain: bool,
  stopWasPressed: bool,
  asksFirst: bool,
  personSaidYes: bool
): bool =
  startedBy != SomethingElse and
  mayEverBeCalled(kind) and
  not(saidNeverAgain) and
  not(stopWasPressed) and
  (not(asksFirst) or personSaidYes)

pure def canSaveNumber(s: PolicyState, destination: str): bool =
  destination != "" and not(s.addressBook.contains(destination))

pure def saveNumber(s: PolicyState, destination: str): PolicyState =
  { ...s, addressBook: s.addressBook.union(Set(destination)) }

pure def canForgetNumber(s: PolicyState, destination: str): bool =
  s.addressBook.contains(destination)

pure def forgetNumber(s: PolicyState, destination: str): PolicyState =
  { ...s, addressBook: s.addressBook.exclude(Set(destination)) }

pure def lawGoIsTheOnlyYes(startedBy: StartedBy, kind: NumberKind, personSaidYes: bool): bool =
  (startedBy != SomethingElse and mayEverBeCalled(kind)) implies
    callGoesOut(startedBy, kind, false, false, false, personSaidYes)

pure def lawAConnectedAppCallsLikeThePerson(
  kind: NumberKind,
  saidNeverAgain: bool,
  stopWasPressed: bool,
  asksFirst: bool,
  personSaidYes: bool
): bool =
  callGoesOut(AConnectedApp, kind, saidNeverAgain, stopWasPressed, asksFirst, personSaidYes) iff
    callGoesOut(ThePerson, kind, saidNeverAgain, stopWasPressed, asksFirst, personSaidYes)

pure def lawNothingElseStartsACall(
  kind: NumberKind,
  saidNeverAgain: bool,
  stopWasPressed: bool,
  asksFirst: bool,
  personSaidYes: bool
): bool =
  not(callGoesOut(SomethingElse, kind, saidNeverAgain, stopWasPressed, asksFirst, personSaidYes))
```

### Stop ends everything that runs and is planned, and the next Go works at once

Stop is there during every call. It ends the call that runs, every call that waits behind it, and one that is just being started, in every Bluebox data folder of this computer user. It is a moment and no state: it counts for everything that began before it and for nothing that begins after it. So nothing has to be cleared or unlocked, and the next Go calls again. A Go that comes while the stopped call is still being closed waits for that and then goes out.

```quint
pure val stopsAtStartValues = Set(0, 1, 2)
pure val stopsNowValues = Set(0, 1, 2)

pure def stopWasPressedSince(stopsAtStart: int, stopsNow: int): bool =
  stopsNow > stopsAtStart

pure def lawAStopCountsForEverythingThatBeganBeforeIt(
  startedBy: StartedBy,
  kind: NumberKind,
  stopsAtStart: int,
  stopsNow: int,
  personSaidYes: bool
): bool =
  stopsNow > stopsAtStart implies
    not(callGoesOut(startedBy, kind, false, stopWasPressedSince(stopsAtStart, stopsNow), false, personSaidYes))

pure def lawTheNextGoWorksAtOnce(stopsNow: int): bool =
  callGoesOut(ThePerson, OrdinaryNumber, false, stopWasPressedSince(stopsNow, stopsNow), false, false)
```

### One Go covers one wish: the places that were shown, each called once, and nothing else

A wish is one task for one to five places. One Go covers all of them, one after the other. Only the places that were shown are called, each at most once, and with exactly the task that was shown. Another place, another number or another word in the task is a new wish with its own Go. A Go is for now: the first call starts within two minutes after it, and each next one within two minutes after the one before is over, so a Mac that slept in between calls nobody. When a person hangs up or presses stop, nobody else is called for this wish, and nothing brings it back.

```quint
pure val mostPlaces = 5
pure val mostQuietMinutes = 2

pure val placesValues = Set(0, 1, 5, 6)
pure val shownValues = Set(Set(), Set("+14155550101"), Set("+14155550101", "+442079460958"))
pure val calledValues = Set(Set(), Set("+14155550101"))
pure val shownTaskValues = Set("Ask for a table", "Ask for a room")
pure val taskValues = Set("Ask for a table", "Ask for a room")
pure val quietMinutesValues = Set(0, 1, 2, 600)

pure def fitsOneWish(places: int): bool =
  places >= 1 and places <= mostPlaces

pure def goCovers(
  shown: Set[str],
  called: Set[str],
  destination: str,
  shownTask: str,
  task: str,
  isStopped: bool,
  quietMinutes: int
): bool =
  shown.contains(destination) and
  not(called.contains(destination)) and
  shownTask == task and
  not(isStopped) and
  quietMinutes < mostQuietMinutes

pure def lawNobodyWhoWasNotShownIsCalled(
  shown: Set[str],
  called: Set[str],
  destination: str,
  shownTask: str,
  task: str,
  isStopped: bool,
  quietMinutes: int
): bool =
  not(shown.contains(destination)) implies
    not(goCovers(shown, called, destination, shownTask, task, isStopped, quietMinutes))

pure def lawNoPlaceIsCalledTwice(
  shown: Set[str],
  called: Set[str],
  destination: str,
  shownTask: str,
  task: str,
  isStopped: bool,
  quietMinutes: int
): bool =
  called.contains(destination) implies
    not(goCovers(shown, called, destination, shownTask, task, isStopped, quietMinutes))

pure def lawAChangedWishNeedsItsOwnGo(
  shown: Set[str],
  called: Set[str],
  destination: str,
  shownTask: str,
  task: str,
  isStopped: bool,
  quietMinutes: int
): bool =
  shownTask != task implies
    not(goCovers(shown, called, destination, shownTask, task, isStopped, quietMinutes))

pure def lawAStopEndsTheRestOfTheWish(
  shown: Set[str],
  called: Set[str],
  destination: str,
  shownTask: str,
  task: str,
  quietMinutes: int
): bool =
  not(goCovers(shown, called, destination, shownTask, task, true, quietMinutes))

pure def lawAnOldGoCallsNobody(
  shown: Set[str],
  called: Set[str],
  destination: str,
  shownTask: str,
  task: str,
  isStopped: bool,
  quietMinutes: int
): bool =
  quietMinutes >= mostQuietMinutes implies
    not(goCovers(shown, called, destination, shownTask, task, isStopped, quietMinutes))
```

### Emergency numbers, numbers that cost extra and numbers that are none are never called, and a call abroad says so

Bluebox is too slow for an emergency, so it never calls 911, 988, 112 and their like: the person takes the phone and calls. It never calls numbers that charge the caller extra, such as area codes 900, 500 and 700 or an exchange 976, and nothing that cannot be a phone number. No yes changes that, and nobody is asked for one. A number in another country can be called, and where it is shown it says that it is one and that it may cost extra. The islands that share the country code +1 count as another country.

```quint
pure def saysItMayCostExtra(kind: NumberKind): bool =
  kind == AbroadNumber

pure def lawNoYesOpensAForbiddenNumber(
  startedBy: StartedBy,
  kind: NumberKind,
  saidNeverAgain: bool,
  stopWasPressed: bool,
  asksFirst: bool,
  personSaidYes: bool
): bool =
  (kind == EmergencyNumber or kind == ExtraCostNumber or kind == NotANumber) implies
    not(callGoesOut(startedBy, kind, saidNeverAgain, stopWasPressed, asksFirst, personSaidYes))

pure def lawACallAbroadIsNoSurprise(kind: NumberKind): bool =
  mayEverBeCalled(kind) implies (kind == OrdinaryNumber or saysItMayCostExtra(kind))
```

### Somebody who says never to call again is not called again

When the other side says on a real call that it does not want to be called again, Bluebox writes the number down, and no wish, no saved name and no AI app calls it any more. It says so instead of calling. This stays when the call and its words are deleted. When Bluebox heard it wrong, the person can take the number off that list. An AI app cannot.

```quint
pure def canNeverCallAgain(s: PolicyState, destination: str): bool =
  destination != "" and not(s.neverAgain.contains(destination))

pure def neverCallAgain(s: PolicyState, destination: str): PolicyState =
  { ...s, neverAgain: s.neverAgain.union(Set(destination)) }

pure def canAllowCallsAgain(s: PolicyState, destination: str): bool =
  s.neverAgain.contains(destination)

pure def allowCallsAgain(s: PolicyState, destination: str): PolicyState =
  { ...s, neverAgain: s.neverAgain.exclude(Set(destination)) }

pure def stepNobodyIsTakenOffTheNeverListByItself(before: PolicyState, via: str, after: PolicyState): bool =
  via != "allowCallsAgain" implies before.neverAgain.forall(d => after.neverAgain.contains(d))

pure def lawWhoSaidNeverIsNotCalled(
  startedBy: StartedBy,
  kind: NumberKind,
  stopWasPressed: bool,
  asksFirst: bool,
  personSaidYes: bool
): bool =
  not(callGoesOut(startedBy, kind, true, stopWasPressed, asksFirst, personSaidYes))
```

### Asking before each call is one switch, off from the start, and only a person turns it off again

Who wants to be asked turns on the switch "Ask me before each call". Then the computer's own Touch ID or password window opens before each call and before each wish. It shows every name, every number and the whole task, and any language model, voice server, voice, phone company, phone account or caller number that was picked for this call, and what does not fit is refused. That yes is bound to these numbers, this text and this kind of call, expires within a minute, is spent on first use, and no longer counts once stop was pressed after it was asked. While the switch is on, the window also asks before Bluebox takes a line for closed that it cannot see, and before the switch is turned off, so that no program can turn it off in the person's place. A computer without such a window calls nobody while the switch is on. While it is off, none of these windows opens.

```quint
pure def askSwitchPermitted(asksNow: bool, asks: bool, personSaidYes: bool): bool =
  asks != asksNow and (asks or personSaidYes)

pure def canSetAsksFirst(s: PolicyState, asks: bool, personSaidYes: bool): bool =
  askSwitchPermitted(s.asksFirst, asks, personSaidYes)

pure def setAsksFirst(s: PolicyState, asks: bool, personSaidYes: bool): PolicyState =
  { ...s, asksFirst: asks }

pure def lawWithTheSwitchOnNothingGoesOutWithoutAYes(
  startedBy: StartedBy,
  kind: NumberKind,
  saidNeverAgain: bool,
  stopWasPressed: bool
): bool =
  not(callGoesOut(startedBy, kind, saidNeverAgain, stopWasPressed, true, false))

pure def lawOnlyAPersonTurnsTheQuestionsOff(asksNow: bool): bool =
  not(askSwitchPermitted(asksNow, false, false))
```

## Story: Keep keys sealed and a true record of every call

> As the person whose phone line this is, I want keys of other services to stay sealed inside this computer and every try to call to be written down, so that nothing leaks and I can always see what was done in my name.

### Secret API keys never leave the keyring, and the record only grows

`SecretApiKey` values reside exclusively in `SecretKeyring` without any declassification path, while public `configuredSecretIds` tracks configured key identifiers. `requireDisclosure` counts for practice calls only: a real call always says first that it is an AI ([Call](../call/)).

`evaluateDial` applies the rule for a call and appends an `AuditRecord` with `seq == s.auditLog.length() + 1`, `actionKind == "dial"`, `destination`, `permitted`, and `timestamp == s.clock`. A number that is called stands in the address book from then on. The number, text and kind of call that were started are the ones that are dialed and recorded: Bluebox keeps them in memory, and a stored call that no longer matches is refused. The audit log is strictly sequenced (`seq == index + 1`) and append-only.

```quint
pure val secretIdValues = Set("cartesia-cloud", "openai-brain", "")
pure val apiKeyValues = Set("sk-secret-1", "sk-secret-2")
pure val nextClockValues = Set(1, 2, 3, 5)

pure def canStoreSecret(s: PolicyState, secretId: str): bool =
  secretId != "" and not(s.configuredSecretIds.contains(secretId))

pure def storeSecret(s: PolicyState, secretId: str, apiKey: SecretApiKey): PolicyState =
  {
    ...s,
    configuredSecretIds: s.configuredSecretIds.union(Set(secretId)),
    keyring: { keys: s.keyring.keys.append(apiKey) }
  }

pure def canSetRequireDisclosure(s: PolicyState, required: bool): bool =
  required != s.requireDisclosure

pure def setRequireDisclosure(s: PolicyState, required: bool): PolicyState =
  { ...s, requireDisclosure: required }

pure def canAdvanceClock(s: PolicyState, nextClock: int): bool =
  nextClock > s.clock

pure def advanceClock(s: PolicyState, nextClock: int): PolicyState =
  { ...s, clock: nextClock }

pure def canEvaluateDial(
  s: PolicyState,
  destination: str,
  startedBy: StartedBy,
  kind: NumberKind,
  stopWasPressed: bool,
  personSaidYes: bool
): bool =
  destination != ""

pure def evaluateDial(
  s: PolicyState,
  destination: str,
  startedBy: StartedBy,
  kind: NumberKind,
  stopWasPressed: bool,
  personSaidYes: bool
): PolicyState = {
  val permitted = callGoesOut(startedBy, kind, s.neverAgain.contains(destination), stopWasPressed, s.asksFirst, personSaidYes)
  val entry = {
    seq: s.auditLog.length() + 1,
    actionKind: "dial",
    destination: destination,
    permitted: permitted,
    timestamp: s.clock
  }
  {
    ...s,
    addressBook: if (permitted) s.addressBook.union(Set(destination)) else s.addressBook,
    auditLog: s.auditLog.append(entry)
  }
}

pure def alwaysPolicyIdentifiersNonEmpty(s: PolicyState): bool =
  s.clock > 0 and
  s.addressBook.forall(d => d != "") and
  s.neverAgain.forall(d => d != "") and
  s.configuredSecretIds.forall(id => id != "")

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

pure def stepClockNeverRegresses(before: PolicyState, after: PolicyState): bool =
  after.clock >= before.clock

pure def dialAuditStepConsistent(before: PolicyState, after: PolicyState): bool = {
  val latest = after.auditLog.nthOr(before.auditLog.length(), emptyAuditRecord)
  after.auditLog.length() == before.auditLog.length() + 1 and
  latest.seq == before.auditLog.length() + 1 and
  latest.timestamp == before.clock and
  (latest.permitted implies not(before.neverAgain.contains(latest.destination)))
}

pure def stepAuditLogIsAppendOnly(before: PolicyState, via: str, after: PolicyState): bool =
  after.auditLog.length() >= before.auditLog.length() and
  before.auditLog.every(entry => after.auditLog.nthOr(entry.seq - 1, emptyAuditRecord) == entry) and
  (via == "evaluateDial" implies dialAuditStepConsistent(before, after))

pure def sometimesACallGoesOutWithoutAnyQuestion(s: PolicyState): bool =
  not(s.asksFirst) and s.auditLog.some(entry => entry.permitted)

pure def sometimesACallGoesOutAfterTheQuestion(s: PolicyState): bool =
  s.asksFirst and s.auditLog.some(entry => entry.permitted)

pure def sometimesWhoSaidNeverIsNotCalled(s: PolicyState): bool =
  not(s.asksFirst) and s.neverAgain.exists(d => s.auditLog.some(entry => entry.destination == d and not(entry.permitted)))

pure val eval_witness_sometimesACallGoesOutWithoutAnyQuestion = (
  ("advanceClock", 2),
  ("evaluateDial", "+14155550101", ThePerson, OrdinaryNumber, false, false)
)

pure val eval_witness_sometimesACallGoesOutAfterTheQuestion = (
  ("setAsksFirst", true, false),
  ("evaluateDial", "+14155550101", ThePerson, OrdinaryNumber, false, true)
)

pure val eval_witness_sometimesWhoSaidNeverIsNotCalled = (
  ("neverCallAgain", "+14155550101"),
  ("evaluateDial", "+14155550101", ThePerson, OrdinaryNumber, false, false)
)
```
