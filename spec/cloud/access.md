# Accounts and Keys

An account is one person, known by an email address. Signing in needs no account at another company: a code of eight letters and digits by email, or a passkey after that.

## Story: Open an account and keep my keys to myself

> As a customer, I want to sign in with a code from my email or a passkey, make keys for my agents and take any key away at once, so that nobody else can use my money or my Bluebox.

### A code works once, for ten minutes and at most five tries, and new accounts open only while sign-ups are open

While sign-ups are closed only people who already have an account, and the owner of the service, can sign in. The page says the same thing in every case, so nobody can learn who has an account, and a wrong code is counted in the same way whether or not a letter was sent. The code goes only to the address that asked. It has eight letters and digits, so nobody can guess it. There is a limit on codes for each mailbox, however its address is written, for each visitor, for new people together and for everybody together, and the owner is told when one of the last two is reached.

```quint
type CodeStatus = CodeOpen | CodeUsed | CodeDead

type SignInCode = {
  email: str,
  tries: int,
  status: CodeStatus,
  expiresAt: int
}

type KeyKind = ApiKey | Passkey | BoxKey

type KeyRecord = {
  kind: KeyKind,
  account: str,
  live: bool
}

type Access = {
  clock: int,
  signupsOpen: bool,
  accounts: Set[str],
  codeIds: Set[str],
  codes: str -> SignInCode,
  keyIds: Set[str],
  keys: str -> KeyRecord
}

pure val ownerEmail = "owner@example.com"
pure val codeSeconds = 600
pure val codeTries = 5

pure val initial: Access = {
  clock: 1,
  signupsOpen: false,
  accounts: Set(),
  codeIds: Set(),
  codes: Map(),
  keyIds: Set(),
  keys: Map()
}

pure val noCode: SignInCode = { email: "", tries: 0, status: CodeDead, expiresAt: 0 }
pure val noKey: KeyRecord = { kind: ApiKey, account: "", live: false }

pure val codeIdValues = Set("code-1", "code-2")
pure val emailValues = Set("owner@example.com", "ann@example.com", "")
pure val accountValues = Set("owner@example.com", "ann@example.com")
pure val keyIdValues = Set("key-1", "key-2")
pure val nextClockValues = Set(1, 2, 601, 602)

pure def codeOf(s: Access, codeId: str): SignInCode = s.codes.getOr(codeId, noCode)
pure def keyOf(s: Access, keyId: str): KeyRecord = s.keys.getOr(keyId, noKey)

pure def mayEnter(s: Access, email: str): bool =
  s.accounts.contains(email) or s.signupsOpen or email == ownerEmail

pure def canSetSignups(s: Access, signupsOpen: bool): bool = signupsOpen != s.signupsOpen
pure def setSignups(s: Access, signupsOpen: bool): Access = { ...s, signupsOpen: signupsOpen }

pure def canAskCode(s: Access, codeId: str, email: str): bool =
  codeId != "" and email != "" and not(s.codeIds.contains(codeId)) and mayEnter(s, email)

pure def askCode(s: Access, codeId: str, email: str): Access =
  {
    ...s,
    codeIds: s.codeIds.union(Set(codeId)),
    codes: s.codes.put(codeId, {
      email: email,
      tries: 0,
      status: CodeOpen,
      expiresAt: s.clock + codeSeconds
    })
  }

pure def canTryCode(s: Access, codeId: str): bool = {
  val code = codeOf(s, codeId)
  s.codeIds.contains(codeId) and
  code.status == CodeOpen and
  code.expiresAt > s.clock and
  mayEnter(s, code.email)
}

pure def tryCode(s: Access, codeId: str, right: bool): Access = {
  val code = codeOf(s, codeId)
  if (right)
    {
      ...s,
      codes: s.codes.put(codeId, { ...code, status: CodeUsed }),
      accounts: s.accounts.union(Set(code.email))
    }
  else
    {
      ...s,
      codes: s.codes.put(codeId, {
        ...code,
        tries: code.tries + 1,
        status: if (code.tries + 1 >= codeTries) CodeDead else CodeOpen
      })
    }
}

pure def canAdvanceClock(s: Access, nextClock: int): bool = nextClock > s.clock
pure def advanceClock(s: Access, nextClock: int): Access = { ...s, clock: nextClock }

pure def alwaysACodeIsTriedAtMostFiveTimes(s: Access): bool =
  s.clock > 0 and
  s.codeIds.forall(id =>
    codeOf(s, id).email != "" and
    codeOf(s, id).tries >= 0 and
    codeOf(s, id).tries <= codeTries and
    (codeOf(s, id).status == CodeOpen implies codeOf(s, id).tries < codeTries)
  )

pure def stepAUsedOrDeadCodeStaysThatWay(before: Access, after: Access): bool =
  before.codeIds.forall(id =>
    after.codeIds.contains(id) and
    codeOf(after, id).email == codeOf(before, id).email and
    (codeOf(before, id).status != CodeOpen implies codeOf(after, id).status == codeOf(before, id).status)
  )

pure def stepAnAccountOpensOnlyWithACodeAndOpenSignups(before: Access, via: str, after: Access): bool =
  before.accounts.forall(a => after.accounts.contains(a)) and
  after.accounts.forall(a =>
    before.accounts.contains(a) or
    (via == "tryCode" and (before.signupsOpen or a == ownerEmail))
  )

pure def sometimesTheOwnerSignsInWhileSignupsAreClosed(s: Access): bool =
  not(s.signupsOpen) and s.accounts.contains(ownerEmail)

pure def sometimesFiveWrongTriesEndACode(s: Access): bool =
  s.codeIds.exists(id => codeOf(s, id).status == CodeDead)

pure val eval_witness_sometimesTheOwnerSignsInWhileSignupsAreClosed = (
  ("askCode", "code-1", "owner@example.com"),
  ("tryCode", "code-1", true)
)

pure val eval_witness_sometimesFiveWrongTriesEndACode = (
  ("askCode", "code-1", "owner@example.com"),
  ("tryCode", "code-1", false),
  ("tryCode", "code-1", false),
  ("tryCode", "code-1", false),
  ("tryCode", "code-1", false),
  ("tryCode", "code-1", false)
)
```

### A stranger cannot use up a person's sign-in codes

Codes are counted for each mailbox and visitor together, five an hour and fifteen a day, and for each mailbox alone, fifteen an hour and forty-five a day. So one stranger who asks again and again for another person's address reaches their own limit and leaves codes for that person. A browser that has signed in to an account before is counted by itself, so nobody else can keep the person out there, however many computers they use. All such browsers of one mailbox together may ask as often as all strangers together. So one person who signs in as ever new browsers cannot use up the letters for everybody. That browser is known by a cookie that holds no address and signs nobody in.

```quint
pure val codesPerAsker = 5
pure val codesPerMailbox = 15
pure val codesPerAskerEachDay = 15
pure val codesPerMailboxEachDay = 45
pure val askedHereValues = Set(0, 4, 5, 6)
pure val askedByAllValues = Set(0, 5, 14, 15, 1000)
pure val askedByOwnBrowsersValues = Set(0, 5, 14, 15, 1000)

pure def mayAskAgain(knownBrowser: bool, askedHere: int, askedByAll: int, askedByOwnBrowsers: int): bool = {
  val askedTogether = if (knownBrowser) askedByOwnBrowsers else askedByAll
  askedHere < codesPerAsker and askedTogether < codesPerMailbox
}

pure def lawStrangersNeverUseUpAKnownBrowser(askedByAll: int): bool =
  mayAskAgain(true, 0, askedByAll, 0)

pure def lawOneStrangerLeavesCodesForThePerson(askedByAll: int, askedByOwnBrowsers: int): bool =
  askedByAll <= codesPerAsker implies mayAskAgain(false, 0, askedByAll, askedByOwnBrowsers)

pure def lawNobodyAsksWithoutEnd(knownBrowser: bool, askedHere: int, askedByAll: int, askedByOwnBrowsers: int): bool =
  askedHere >= codesPerAsker implies not(mayAskAgain(knownBrowser, askedHere, askedByAll, askedByOwnBrowsers))

pure def lawNewBrowsersAreNotNewPeople(askedHere: int, askedByAll: int, askedByOwnBrowsers: int): bool =
  askedByOwnBrowsers >= codesPerMailbox implies not(mayAskAgain(true, askedHere, askedByAll, askedByOwnBrowsers))
```

### A visitor with many internet addresses still has a limit

A visitor is counted by the internet address, and by the whole home network where addresses are plentiful. One person can hold many such home networks, so the two wider networks around them are counted too: the next one may do twice as much as one visitor, and the widest five times as much.

```quint
type Network = HomeNetwork | WiderNetwork | WidestNetwork

pure val mostForOneValues = Set(1, 3, 20)
pure val homesHeldValues = Set(1, 5, 65536)

pure def networkTimes(network: Network): int =
  match network {
    | HomeNetwork => 1
    | WiderNetwork => 2
    | WidestNetwork => 5
  }

pure def mostFromManyHomes(mostForOne: int, homesHeld: int): int = {
  val alone = homesHeld * mostForOne
  val together = networkTimes(WidestNetwork) * mostForOne
  if (alone < together) alone else together
}

pure def lawManyHomesAreNotManyVisitors(mostForOne: int, homesHeld: int): bool =
  mostForOne >= 0 implies mostFromManyHomes(mostForOne, homesHeld) <= 5 * mostForOne
```

### Nobody new gets in without a robot check, and without a key for the check sign-ups stay closed

Asking for a code needs a passed robot check. The page shows Cloudflare Turnstile, and the service itself asks Cloudflare whether the check was passed. It is asked of everybody in the same way, so nobody can learn who has an account. A check that was not passed, was used before or that Cloudflare does not confirm sends no code to anybody. A passkey needs no check. Without a key for the check, sign-ups cannot open, so the check is never skipped for somebody new. People who already have an account, and the owner of the service, can still get a code then. Cloudflare's published test keys pass everybody, so they count as no key, except on a person's own computer.

```quint
type CheckKey = NoKey | TestKey | RealKey

pure def checkReady(key: CheckKey, onOwnComputer: bool): bool =
  key == RealKey or (key == TestKey and onOwnComputer)

pure def maySendCode(ready: bool, passed: bool): bool =
  not(ready) or passed

pure def newPersonMayEnter(doorOpen: bool, ready: bool, passed: bool): bool =
  doorOpen and ready and maySendCode(ready, passed)

pure def lawNobodyNewWithoutAPassedCheck(doorOpen: bool, ready: bool, passed: bool): bool =
  newPersonMayEnter(doorOpen, ready, passed) implies passed

pure def lawWithoutAKeySignupsStayClosed(doorOpen: bool, onOwnComputer: bool, passed: bool): bool =
  not(newPersonMayEnter(doorOpen, checkReady(NoKey, onOwnComputer), passed))

pure def lawATestKeyOpensNothingOnline(doorOpen: bool, passed: bool): bool =
  not(newPersonMayEnter(doorOpen, checkReady(TestKey, false), passed))

pure def lawAFailedCheckSendsNoCode(key: CheckKey, onOwnComputer: bool): bool =
  checkReady(key, onOwnComputer) implies not(maySendCode(checkReady(key, onOwnComputer), false))
```

### A key belongs to one account for ever and never works again once it is removed

This covers the keys agents use, passkeys, and the key a person's own computer uses to connect a link. A key is shown once when it is made. The service keeps only its SHA-256 hash. A program on the person's own computer gets a key without anybody copying one: the signed-in person asks for a code of ten letters and digits and types it into the program, and the program trades it for a new key. The code works once, for ten minutes, and a new code ends the one before it. That key is a key like the others: it is in the list and can be removed at once. Making a key, asking for a code that gives a program its key, adding a passkey, making a link or a code that connects a computer to it, approving an agent and deleting the account need a sign-in from the last hour, so a stolen session cannot make a way in that lasts or destroy the account. Taking a way in away, or refusing an agent, never needs a new sign-in. Signing in again ends the sign-in that the browser had before. Signing out on every device also ends every code that still waits, to connect a computer or to give a program its key. A sign-in or a key is looked at when the whole request has arrived, not when it began. So a request that waits halfway does nothing once its key was removed or its person signed out. A new way in is saved only while its sign-in still exists. So nothing that somebody asks for at the very moment the person signs out on every device is left behind.

```quint
pure def canMakeKey(s: Access, keyId: str, account: str): bool =
  keyId != "" and not(s.keyIds.contains(keyId)) and s.accounts.contains(account)

pure def makeKey(s: Access, keyId: str, kind: KeyKind, account: str): Access =
  {
    ...s,
    keyIds: s.keyIds.union(Set(keyId)),
    keys: s.keys.put(keyId, { kind: kind, account: account, live: true })
  }

pure def canRemoveKey(s: Access, keyId: str): bool =
  s.keyIds.contains(keyId) and keyOf(s, keyId).live

pure def removeKey(s: Access, keyId: str): Access =
  { ...s, keys: s.keys.put(keyId, { ...keyOf(s, keyId), live: false }) }

pure val freshSeconds = 3600
pure val signedInAtValues = Set(0, 1, 1000)
pure val nowValues = Set(0, 1, 3600, 3601, 5000)

pure def isFresh(signedInAt: int, now: int): bool =
  signedInAt <= now and now < signedInAt + freshSeconds

pure def lawAnOldSignInMakesNoKey(signedInAt: int, now: int): bool =
  now >= signedInAt + freshSeconds implies not(isFresh(signedInAt, now))

type AccountWork = AddAWayIn | DeleteTheAccount | TakeAWayInAway

pure def mayDoAccountWork(work: AccountWork, signedInAt: int, now: int): bool =
  work == TakeAWayInAway or isFresh(signedInAt, now)

pure def lawAnOldSignInAddsNoWayInAndDeletesNothing(work: AccountWork, signedInAt: int, now: int): bool =
  now >= signedInAt + freshSeconds and work != TakeAWayInAway implies not(mayDoAccountWork(work, signedInAt, now))

pure def mayBeSaved(stillSignedIn: bool, work: AccountWork, signedInAt: int, now: int): bool =
  stillSignedIn and mayDoAccountWork(work, signedInAt, now)

pure def lawSigningOutEverywhereLeavesNoNewWayIn(work: AccountWork, signedInAt: int, now: int): bool =
  not(mayBeSaved(false, work, signedInAt, now))

pure val waitingCodeSeconds = 600
pure val secondsOldValues = Set(0, 1, 599, 600, 5000)

pure def waitingCodeWorks(signedOutEverywhereSince: bool, usedBefore: bool, secondsOld: int): bool =
  not(signedOutEverywhereSince) and not(usedBefore) and secondsOld < waitingCodeSeconds

pure def lawSigningOutEverywhereEndsEveryWaitingCode(usedBefore: bool, secondsOld: int): bool =
  not(waitingCodeWorks(true, usedBefore, secondsOld))

pure def lawAWaitingCodeWorksOnceAndForTenMinutes(signedOutEverywhereSince: bool, usedBefore: bool, secondsOld: int): bool =
  usedBefore or secondsOld >= waitingCodeSeconds implies not(waitingCodeWorks(signedOutEverywhereSince, usedBefore, secondsOld))

pure def lawAWayInCanAlwaysBeTakenAway(signedInAt: int, now: int): bool =
  mayDoAccountWork(TakeAWayInAway, signedInAt, now)

pure def keyOpens(s: Access, keyId: str, kind: KeyKind, account: str): bool = {
  val key = keyOf(s, keyId)
  s.keyIds.contains(keyId) and key.live and key.kind == kind and key.account == account
}

pure def alwaysEveryKeyBelongsToAnAccount(s: Access): bool =
  s.keyIds.forall(id => id != "" and s.accounts.contains(keyOf(s, id).account))

pure def stepAKeyNeverChangesHandsOrComesBack(before: Access, after: Access): bool =
  before.keyIds.forall(id =>
    after.keyIds.contains(id) and
    keyOf(after, id).account == keyOf(before, id).account and
    keyOf(after, id).kind == keyOf(before, id).kind and
    (not(keyOf(before, id).live) implies not(keyOf(after, id).live))
  )

pure def sometimesAKeyIsRemoved(s: Access): bool =
  s.keyIds.exists(id => not(keyOf(s, id).live))

pure val eval_witness_sometimesAKeyIsRemoved = (
  ("askCode", "code-1", "owner@example.com"),
  ("tryCode", "code-1", true),
  ("makeKey", "key-1", ApiKey, "owner@example.com"),
  ("removeKey", "key-1")
)
```

### One code for a program waits at a time, and the page shows no other

A person can have several projects, but only one code for a program waits over all of them. A new code ends the one before it, in whichever project and on whichever page it was made. The page shows a code only to the page that made it, and only while that very code still works. So a page that stays open never shows a code that was used or replaced, also when a newer code is waiting.

```quint
pure val codesMadeValues = Set(0, 1, 2, 3)
pure val codeNumberValues = Set(0, 1, 2, 3)

pure def newestCodeWorks(codesMade: int, codeNumber: int, usedBefore: bool): bool =
  codeNumber > 0 and codeNumber == codesMade and not(usedBefore)

pure def pageShowsCode(codesMade: int, codeNumber: int, usedBefore: bool, madeOnThisPage: bool): bool =
  madeOnThisPage and newestCodeWorks(codesMade, codeNumber, usedBefore)

pure def lawANewCodeEndsTheOneBefore(codesMade: int, codeNumber: int, usedBefore: bool): bool =
  codeNumber < codesMade implies not(newestCodeWorks(codesMade, codeNumber, usedBefore))

pure def lawThePageShowsOnlyACodeThatWorks(codesMade: int, codeNumber: int, usedBefore: bool, madeOnThisPage: bool): bool =
  pageShowsCode(codesMade, codeNumber, usedBefore, madeOnThisPage) implies
    newestCodeWorks(codesMade, codeNumber, usedBefore)
```
