# Accounts and Keys

An account is one person, known by an email address. Signing in needs no account at another company: a code of eight letters and digits by email, or a passkey after that.

## Story: Open an account and keep my keys to myself

> As a customer, I want to sign in with a code from my email or a passkey, make keys for my agents and take any key away at once, so that nobody else can use my money or my Bluebox.

### A code works once, for ten minutes and at most five tries, and new accounts open only while sign-ups are open

While sign-ups are closed only people who already have an account, and the owner of the service, can sign in. The page says the same thing in every case, so nobody can learn who has an account. The code goes only to the address that asked. It has eight letters and digits, so nobody can guess it. There is a limit on codes for each mailbox, however its address is written, for each visitor, for new people together and for everybody together, and the owner is told when one of the last two is reached.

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

This covers the keys agents use, passkeys, and the key a person's own computer uses to connect a link. A key is shown once when it is made. The service keeps only its SHA-256 hash. Making a key or adding a passkey needs a sign-in from the last hour, so a stolen session cannot make a way in that lasts. A sign-in or a key is looked at when the whole request has arrived, not when it began. So a request that waits halfway does nothing once its key was removed or its person signed out.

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
