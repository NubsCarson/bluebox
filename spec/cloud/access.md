# Accounts and Keys

An account is one person, known by an email address. Signing in needs no account at another company: a code of eight letters and digits by email, or a passkey after that.

An AI app such as ChatGPT or Claude needs no key. It sends the person to our page, and the person lets it in there. The page says where the access goes, because an app can give itself any name. It wants a sign-in from the last hour, and both Allow and Cancel lead back to the app. The access ends after 90 days at the latest, and at once when the person takes it back or signs out on every device. Anybody can send such an app, so new ones have a limit for each address, for each network and for everybody, and one that nobody let in is forgotten after 30 days. As long as calls from the cloud are closed, no app is offered a right, a tool or a word for them.

## Story: Open an account and keep my keys to myself

> As a customer, I want to sign in with a code from my email or a passkey, make keys for my agents and take any key away at once, so that nobody else can use my money or my Bluebox.

### A code works once, for ten minutes and at most five tries, and new accounts open only while sign-ups are open

While sign-ups are closed only people who already have an account, people whom the owner let in, and the owner of the service can sign in. The page says the same thing in every case, so nobody can learn who has an account. The code goes only to the address that asked. It has eight letters and digits, so nobody can guess it. A code whose owner may not come in, because sign-ups were closed in the meantime, loses no try: the answer is the same for a right and a wrong one, and when they open again within the ten minutes it still works. There is a limit on codes [for each mailbox](#a-stranger-cannot-use-up-a-persons-sign-in-codes), however its address is written, for each visitor, for the whole network a visitor comes from, for new people together and for everybody together. The owner is told when half of the codes for new people are gone, and when one of the last two limits is reached.

```quint
type CodeStatus = CodeOpen | CodeUsed | CodeDead

type SignInCode = {
  email: str,
  tries: int,
  status: CodeStatus,
  expiresAt: int
}

type KeyKind = ApiKey | MacKey | Passkey | BoxKey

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
  keys: str -> KeyRecord,
  inLine: Set[str],
  invited: Set[str],
  tookAway: Set[str]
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
  keys: Map(),
  inLine: Set(),
  invited: Set(),
  tookAway: Set()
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
  s.accounts.contains(email) or s.signupsOpen or s.invited.contains(email) or email == ownerEmail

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

pure def canTryCode(s: Access, codeId: str, right: bool, agreed: bool): bool = {
  val code = codeOf(s, codeId)
  s.codeIds.contains(codeId) and
  code.status == CodeOpen and
  code.expiresAt > s.clock and
  mayEnter(s, code.email) and
  (right implies (agreed or s.accounts.contains(code.email)))
}

pure def tryCode(s: Access, codeId: str, right: bool, agreed: bool): Access = {
  val code = codeOf(s, codeId)
  if (right)
    {
      ...s,
      codes: s.codes.put(codeId, { ...code, status: CodeUsed }),
      accounts: s.accounts.union(Set(code.email)),
      inLine: s.inLine.exclude(Set(code.email)),
      invited: s.invited.exclude(Set(code.email)),
      tookAway: s.tookAway.exclude(Set(code.email))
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
    (via == "tryCode" and (before.signupsOpen or before.invited.contains(a) or a == ownerEmail))
  )

pure def sometimesTheOwnerSignsInWhileSignupsAreClosed(s: Access): bool =
  not(s.signupsOpen) and s.accounts.contains(ownerEmail)

pure def sometimesFiveWrongTriesEndACode(s: Access): bool =
  s.codeIds.exists(id => codeOf(s, id).status == CodeDead)

pure val eval_witness_sometimesTheOwnerSignsInWhileSignupsAreClosed = (
  ("askCode", "code-1", "owner@example.com"),
  ("tryCode", "code-1", true, true)
)

pure val eval_witness_sometimesFiveWrongTriesEndACode = (
  ("askCode", "code-1", "owner@example.com"),
  ("tryCode", "code-1", false, false),
  ("tryCode", "code-1", false, false),
  ("tryCode", "code-1", false, false),
  ("tryCode", "code-1", false, false),
  ("tryCode", "code-1", false, false)
)
```

### A stranger cannot use up a person's sign-in codes

Codes are counted for each mailbox and network together, five an hour and fifteen a day, and for each mailbox alone, fifteen an hour and forty-five a day. So one stranger who asks again and again for another person's address reaches their own limit and leaves codes for that person. A browser that has signed in to an account before is counted by itself, so nobody else can keep the person out there, however many computers they use. All such browsers of one mailbox together may ask as often as all strangers together. So one person who signs in with ever new browsers cannot use up the letters for everybody. That browser is known by a second cookie. It holds no address, signs nobody in, stays for a year, and goes when the account is deleted or when the person signs out everywhere.

One mailbox can be written in several ways. What stands behind a plus sign does not count, and neither does the second name of a mail company, like googlemail.com for gmail.com. Dots do not count at Gmail. At every other company ann.b and annb can be two people, so there they are two mailboxes.

```quint
pure val codesPerAsker = 5
pure val codesPerMailbox = 15
pure val codesPerAskerADay = 15
pure val codesPerMailboxADay = 45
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

### An address stands in line once, and only the owner lets somebody in while sign-ups are closed

Who wants to come later leaves an email address, and nothing else. The answer is the same for every address, so nobody learns who is in line or who has an account. An address that is already in line, was let in, or has an account is not written down a second time. One mailbox has one place, however its address is written, by [the same rule as for codes](#a-stranger-cannot-use-up-a-persons-sign-in-codes). One network puts at most 40 addresses in line a day, and all networks together 20,000. After that the page says: try again tomorrow.

The owner page shows how many people are in line. One press lets the ten in who have waited longest. The owner can also type an address and invite somebody who never stood in line. Both open an account while sign-ups are closed, for this address only. While everything is stopped, or payments are still tests, nobody can be let in, and an invitation waits.

Who is let in gets one mail and never a second one. It is tried again every five minutes until it went out. It says that it is their turn, and it has a link that takes the address away. An address that the company which sends our mails refuses by name is taken off the list, because no code could reach it either. Until then nobody in line gets a mail, except when they ask for that link on the page. One mailbox gets that mail at most once a day. A link takes the address away at once, for somebody who waits and for somebody who was let in. It works only from the mailbox itself, and only the newest one works. An address that was taken away stays away. Whoever types it in again, the person or somebody else, gets the same answer as everybody, and it is not written down and gets no mail. The owner cannot invite it either, and is told why. For this the service keeps a keyed fingerprint of the mailbox and no address. Only an account that the person opens with a code from that mailbox ends it. When the account opens, the address leaves the line by itself. Who neither comes nor leaves is taken off the list a year after getting in line, or a year after being let in.

```quint
pure val letInAtOnce = 10
pure val lineKeptSeconds = 31536000

pure val waitedSecondsValues = Set(0, 31535999, 31536000)

pure def staysInLine(waitedSeconds: int): bool = waitedSeconds < lineKeptSeconds

pure def lawNoAddressIsKeptForEver(waitedSeconds: int): bool =
  waitedSeconds >= lineKeptSeconds implies not(staysInLine(waitedSeconds))

pure val placesForAMailbox = 1
pure val addressesANetworkADay = 40
pure val addressesADay = 20000

pure val placesOfTheMailboxValues = Set(0, 1)
pure val addressesOfTheNetworkValues = Set(0, 39, 40)
pure val addressesTodayValues = Set(0, 19999, 20000)

pure def getsAPlace(placesOfTheMailbox: int, addressesOfTheNetwork: int, addressesToday: int): bool =
  placesOfTheMailbox < placesForAMailbox and
  addressesOfTheNetwork < addressesANetworkADay and
  addressesToday < addressesADay

pure def lawOneMailboxStandsInLineOnce(placesOfTheMailbox: int, addressesOfTheNetwork: int, addressesToday: int): bool =
  placesOfTheMailbox >= 1 implies not(getsAPlace(placesOfTheMailbox, addressesOfTheNetwork, addressesToday))

pure def lawOneNetworkDoesNotFillTheLine(placesOfTheMailbox: int, addressesOfTheNetwork: int, addressesToday: int): bool =
  addressesOfTheNetwork >= addressesANetworkADay implies
    not(getsAPlace(placesOfTheMailbox, addressesOfTheNetwork, addressesToday))

pure def isKnown(s: Access, email: str): bool =
  s.accounts.contains(email) or s.inLine.contains(email) or s.invited.contains(email)

pure def canGetInLine(s: Access, email: str): bool =
  email != "" and not(isKnown(s, email)) and not(s.tookAway.contains(email))
pure def getInLine(s: Access, email: str): Access = { ...s, inLine: s.inLine.union(Set(email)) }

pure def canLetIn(s: Access, email: str): bool =
  email != "" and not(s.accounts.contains(email)) and not(s.invited.contains(email)) and not(s.tookAway.contains(email))
pure def letIn(s: Access, email: str): Access =
  { ...s, inLine: s.inLine.exclude(Set(email)), invited: s.invited.union(Set(email)) }

pure def canLeaveLine(s: Access, email: str): bool = s.inLine.contains(email) or s.invited.contains(email)
pure def leaveLine(s: Access, email: str): Access =
  {
    ...s,
    inLine: s.inLine.exclude(Set(email)),
    invited: s.invited.exclude(Set(email)),
    tookAway: s.tookAway.union(Set(email))
  }

pure def alwaysAnAddressStandsInOnePlace(s: Access): bool =
  s.inLine.forall(e => e != "" and not(s.invited.contains(e)) and not(s.accounts.contains(e))) and
  s.invited.forall(e => e != "" and not(s.accounts.contains(e)))

pure def alwaysWhoTookTheAddressAwayGetsNoMail(s: Access): bool =
  s.tookAway.forall(e => not(s.inLine.contains(e)) and not(s.invited.contains(e)))

pure def stepOnlyTheOwnerLetsSomebodyIn(before: Access, via: str, after: Access): bool =
  after.invited.forall(e => before.invited.contains(e) or via == "letIn")

pure def stepOnlyAnAccountBringsAnAddressBack(before: Access, after: Access): bool =
  before.tookAway.forall(e => after.tookAway.contains(e) or after.accounts.contains(e))

pure def sometimesSomebodyComesInWhileSignupsAreClosed(s: Access): bool =
  not(s.signupsOpen) and s.accounts.contains("ann@example.com")

pure val eval_witness_sometimesSomebodyComesInWhileSignupsAreClosed = (
  ("getInLine", "ann@example.com"),
  ("letIn", "ann@example.com"),
  ("askCode", "code-1", "ann@example.com"),
  ("tryCode", "code-1", true, true)
)
```

### The terms and the privacy page say what Bluebox really does, and what is still open

Both pages are about the service as it is. They name who speaks, who listens and who thinks. They forbid to make Bluebox deny that it is an AI, and say that it does not bring it up by itself. They forbid to call somebody again who wants no more calls, and to advertise, and not the ordinary call to a shop or a friend. They say what stays when somebody deletes their calls, that Bluebox is no way to reach 911, and what it may do when it picks up.

What only the owner can fill in stands in square brackets until it is filled in, such as the legal name and the address. As long as one is open, the page says at the top how many there are. No page says that a lawyer read it, and none says that it does not count while it asks people to agree to it.

```quint
type TopOfThePage = NothingStandsThere | SaysHowManyAreOpen

pure val openPlacesValues = Set(0, 1, 5)

pure def topOfThePage(openPlaces: int): TopOfThePage =
  if (openPlaces > 0) SaysHowManyAreOpen else NothingStandsThere

pure def lawAnOpenPlaceIsNeverHidden(openPlaces: int): bool =
  openPlaces > 0 implies topOfThePage(openPlaces) == SaysHowManyAreOpen
```

### An account opens only after one yes to being 18 and to the terms

After the right code, and before the account opens, the page shows one line to tick: "I am 18 or older and I agree to the terms and the privacy page." Without it no account is made, nothing is written down, and the code still works. The service keeps the day of the yes and the version of the words. The page sends the version that it showed, and a yes to other words does not count. The page on which a person lets an AI app in asks in the same way, and so does signing in by phone. The service never says this yes for a person.

The question comes once. It comes again only at the next sign-in after the words got a new version. An account that said yes before goes on working until then, so nobody is stopped in the middle of a call.

```quint
pure val agreedVersionValues = Set(0, 1, 2)
pure val shownVersionValues = Set(0, 1, 2)
pure val wordsVersionValues = Set(1, 2)

pure def mustAgree(agreedVersion: int, wordsVersion: int): bool = agreedVersion != wordsVersion
pure def yesCounts(shownVersion: int, wordsVersion: int): bool = shownVersion == wordsVersion

pure def lawNobodyNewComesInWithoutTheYes(wordsVersion: int): bool =
  wordsVersion > 0 implies mustAgree(0, wordsVersion)

pure def lawNobodyIsAskedTwiceForTheSameWords(wordsVersion: int): bool =
  not(mustAgree(wordsVersion, wordsVersion))

pure def lawAYesToOtherWordsDoesNotCount(shownVersion: int, wordsVersion: int): bool =
  shownVersion != wordsVersion implies not(yesCounts(shownVersion, wordsVersion))
```

### When no more sign-in mails go out, the page says so and shows the line

The service sends at most 200 sign-in mails a day to people without an account and 1,000 in all, so that nobody can use it to flood mailboxes. Somebody who was let in is no stranger and counts only to the 1,000. The last 200 of the 1,000 are kept for people who have an account. One network uses up at most 40 of the codes for new people a day, so that one visitor with many addresses cannot shut the others out. A network is one internet address or, with the new long ones, the whole block that one customer gets. When the 200 are used up, people with an account still get their code. When the 1,000 are used up, or the company that sends our mails does not take them, nobody does. Then a passkey still works.

A mail with the link that takes an address out of the line has nothing to do with these 1,000. Such mails have a small room of their own, 100 a day, because anybody can ask for them with anybody's address.

Our mails count as broken at once when the company answers with an error of its own. When it refuses one address by name, that says nothing about the others, and the page stays as it is. When nobody can say whose fault it was, three different addresses in a row are needed. The next mail that goes out ends it, or 15 minutes.

The page says this before somebody asks for a code, and again in the answer to it. It says the same to everybody in one network, whatever address they typed, so it tells nothing about one address. Whoever is new can get in line right there.

```quint
type WhoGetsMail = Everybody | PeopleWithAnAccount | Nobody

pure val lettersToNewPeopleADay = 200
pure val newLettersToldAt = 100
pure val lettersADay = 1000
pure val lettersKeptForAccounts = 200
pure val asksANetworkADay = 40
pure val linkLettersADay = 100
pure val linkLettersAMailboxADay = 1
pure val unclearAddressesInARow = 3

pure val newLettersValues = Set(0, 199, 200)
pure val allLettersValues = Set(0, 200, 799, 800, 999, 1000)
pure val asksOfTheNetworkValues = Set(0, 39, 40)
pure val companyErrorsValues = Set(0, 1)
pure val unclearAddressesValues = Set(0, 1, 2, 3)
pure val linkLettersValues = Set(0, 99, 100)
pure val linkLettersOfTheMailboxValues = Set(0, 1)

pure def isMailBroken(companyErrors: int, unclearAddresses: int): bool =
  companyErrors > 0 or unclearAddresses >= unclearAddressesInARow

pure def whoGetsMail(newLetters: int, allLetters: int, asksOfTheNetwork: int, mailIsBroken: bool): WhoGetsMail =
  if (mailIsBroken or allLetters >= lettersADay) Nobody
  else if (
    newLetters >= lettersToNewPeopleADay or
    allLetters >= lettersADay - lettersKeptForAccounts or
    asksOfTheNetwork >= asksANetworkADay
  ) PeopleWithAnAccount
  else Everybody

pure def linkLetterGoesOut(linkLetters: int, linkLettersOfTheMailbox: int): bool =
  linkLetters < linkLettersADay and linkLettersOfTheMailbox < linkLettersAMailboxADay

pure def lawNobodyWaitsForAMailThatDoesNotCome(newLetters: int, allLetters: int, asksOfTheNetwork: int): bool =
  whoGetsMail(newLetters, allLetters, asksOfTheNetwork, true) == Nobody and
  whoGetsMail(newLetters, lettersADay, asksOfTheNetwork, false) == Nobody

pure def lawManyNewPeopleShutNobodyOut(newLetters: int, allLetters: int, asksOfTheNetwork: int): bool =
  allLetters < lettersADay implies whoGetsMail(newLetters, allLetters, asksOfTheNetwork, false) != Nobody

pure def lawTheLastLettersAreForPeopleWithAnAccount(newLetters: int, allLetters: int, asksOfTheNetwork: int): bool =
  allLetters >= lettersADay - lettersKeptForAccounts implies
    whoGetsMail(newLetters, allLetters, asksOfTheNetwork, false) != Everybody

pure def lawOneNetworkLeavesCodesForOthers(newLetters: int, allLetters: int): bool =
  asksANetworkADay * 5 <= lettersToNewPeopleADay and
  whoGetsMail(newLetters, allLetters, asksANetworkADay, false) != Everybody

pure def lawNobodyFloodsMailboxesWithLinks(linkLetters: int, linkLettersOfTheMailbox: int): bool =
  (linkLetters >= linkLettersADay or linkLettersOfTheMailbox >= 1) implies
    not(linkLetterGoesOut(linkLetters, linkLettersOfTheMailbox))

pure def lawOneRefusedAddressShutsNobodyOut(unclearAddresses: int): bool =
  unclearAddresses <= 1 implies not(isMailBroken(0, unclearAddresses))

pure def lawAnErrorOfTheCompanyCountsAtOnce(companyErrors: int, unclearAddresses: int): bool =
  companyErrors >= 1 implies isMailBroken(companyErrors, unclearAddresses)
```

### A key belongs to one account for ever and never works again once it is removed

This covers the keys agents use, passkeys, and the key a person's own computer uses to connect a link. A key is shown once when it is made. The service keeps only its SHA-256 hash. A person's own Mac gets its key without anybody copying one. The program on the Mac keeps a secret and shows our page only the hash of it. The page shows a word, and the person has read the same one in Bluebox or in the chat with their AI agent. Only when it is the same word do they say that this is their Mac, and who was told no word is asked to say no. Then the page hands a short code of ten letters and digits, which belongs to this hash, back to the program on the same Mac. The page never shows the code. The program trades the code and its secret for a new key and says whose account it is. It asks at once what this account may do, with the [fingerprint of the Mac](./free.md) like every other question, because without it the service knows of no free call. Only when this account has neither a plan nor the free call does the same page go on to the plans. Everybody else reads that this is their Mac now and goes back to Bluebox or to their agent. Without the secret the code is worth nothing. It works once, for ten minutes, and a new code, signing out everywhere or closing the account ends it. That key stands in the list like the others and can be removed at once. It is the only kind of key that counts as the person's own Mac, which may also [look after their voices](./voices.md). A key that was shown on a page to be copied never becomes one. Making a key, asking for such a code or adding a passkey needs a sign-in from the last hour, so a stolen session cannot make a way in that lasts. A sign-in or a key is looked at when the whole request has arrived, not when it began. So a request that waits halfway does nothing once its key was removed or its person signed out. With a key a program can also read how much money is left, which plan with calls is open and until when it is paid, and whether the [free call](./free.md) is still there. Only the person's own Mac also reads the email address of the account. Reading that changes nothing and costs nothing.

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

pure def isOwnMac(s: Access, keyId: str, account: str): bool = keyOpens(s, keyId, MacKey, account)

pure def stepACopiedKeyNeverBecomesTheOwnMac(before: Access, after: Access): bool =
  before.keyIds.forall(id =>
    isOwnMac(after, id, keyOf(after, id).account) implies isOwnMac(before, id, keyOf(after, id).account)
  )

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

pure def sometimesAMacIsConnected(s: Access): bool = s.keyIds.exists(id => isOwnMac(s, id, ownerEmail))

pure val eval_witness_sometimesAMacIsConnected = (
  ("askCode", "code-1", "owner@example.com"),
  ("tryCode", "code-1", true, true),
  ("makeKey", "key-1", MacKey, "owner@example.com")
)

pure val eval_witness_sometimesAKeyIsRemoved = (
  ("askCode", "code-1", "owner@example.com"),
  ("tryCode", "code-1", true, true),
  ("makeKey", "key-1", ApiKey, "owner@example.com"),
  ("removeKey", "key-1")
)
```
