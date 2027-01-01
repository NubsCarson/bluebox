# Hosted Plans and Prices

What hosted Bluebox sells, what each thing costs, what a new person gets free, and what a payment opens. Running Bluebox yourself needs none of this: it is free, complete and needs no account. The Mac program, the website and the hosted service all read these numbers from here, so a price is written once.

Money is counted in whole millionths of a US dollar. One cent is 10,000 of them.

## Story: See what hosting costs

> As a visitor, I want to see what I can run myself for free, what Bluebox can host for me and what each use costs, so that I know the price before I open an account.

### Every plan and top-up has one price, and money bought for use is worth what was paid

`Link` is one web address for a Bluebox on your own computer, with no money for use. `Pro` is one link and the same amount to spend as its price. `Scale` is five links and the same. A top-up is only money to spend. Money to spend never expires.

```quint
type Item = Link | Pro | Scale | TopUp10 | TopUp25 | TopUp100

pure val microsPerCent = 10000

pure def priceCents(thing: Item): int =
  if (thing == Link) 500
  else if (thing == Pro) 2000
  else if (thing == Scale) 6000
  else if (thing == TopUp10) 1000
  else if (thing == TopUp25) 2500
  else 10000

pure def isMonthly(thing: Item): bool =
  thing == Link or thing == Pro or thing == Scale

pure def creditMicros(thing: Item): int =
  if (thing == Link) 0 else priceCents(thing) * microsPerCent

pure def linksIncluded(thing: Item): int =
  if (thing == Scale) 5 else if (isMonthly(thing)) 1 else 0

pure def lawMoneyForUseEqualsThePrice(thing: Item): bool =
  creditMicros(thing) == 0 or creditMicros(thing) == priceCents(thing) * microsPerCent

pure def lawEveryItemGivesALinkOrMoney(thing: Item): bool =
  linksIncluded(thing) > 0 or creditMicros(thing) > 0
```

### Each use is priced in whole units, above what it costs to buy

Speaking costs 30 millionths of a dollar a letter, which is $30 for a million letters. Listening to a file costs 100 millionths a second, started seconds counted whole, which is $0.006 a minute. Thinking is the hosted language model. It costs 400 millionths for a thousand tokens that it reads and 3,000 millionths for a thousand tokens that it writes, which is $0.40 and $3 for a million. Tokens are counted one by one, and the price of each kind is rounded up to the next whole millionth. A call costs 1,500 millionths a second, which is $0.09 a minute, and that pays for the phone line, the listening, the thinking and the speaking of the call, which together are counted at 800 millionths a second to buy. A link has no price for use. The price of a unit, and of a thousand tokens, is at least 1.32 times the list price of the model behind it, which leaves room for card fees, tax handling and disputes.

```quint
type Meter = SpokenLetters | HeardSeconds | CallSeconds

pure val unitsValues = Set(0, 1, 60, 1000, 2000)

pure def unitPriceMicros(meter: Meter): int =
  if (meter == SpokenLetters) 30
  else if (meter == HeardSeconds) 100
  else 1500

pure def unitCostMicros(meter: Meter): int =
  if (meter == SpokenLetters) 15
  else if (meter == HeardSeconds) 9
  else 800

pure def chargeMicros(meter: Meter, units: int): int =
  units * unitPriceMicros(meter)

pure def lawAUnitNeverSellsBelowItsFloor(meter: Meter): bool =
  unitPriceMicros(meter) * 100 >= unitCostMicros(meter) * 132

pure def lawWorkIsNeverFree(meter: Meter, units: int): bool =
  units > 0 implies chargeMicros(meter, units) > 0

type TokenKind = TokensRead | TokensWritten

pure val tokensValues = Set(0, 1, 2, 999, 1000, 1001, 64000)

pure def thousandPriceMicros(kind: TokenKind): int =
  if (kind == TokensRead) 400 else 3000

pure def thousandCostMicros(kind: TokenKind): int =
  if (kind == TokensRead) 293 else 2253

pure def tokenChargeMicros(kind: TokenKind, tokens: int): int =
  (tokens * thousandPriceMicros(kind) + 999) / 1000

pure def lawAThousandTokensNeverSellBelowTheirFloor(kind: TokenKind): bool =
  thousandPriceMicros(kind) * 100 >= thousandCostMicros(kind) * 132

pure def lawThinkingIsNeverFree(kind: TokenKind, tokens: int): bool =
  tokens > 0 implies tokenChargeMicros(kind, tokens) > 0

pure def lawTokensCostTheirPriceRoundedUpToAWholeMillionth(kind: TokenKind, tokens: int): bool =
  tokens >= 0 implies (
    tokenChargeMicros(kind, tokens) * 1000 >= tokens * thousandPriceMicros(kind) and
    tokenChargeMicros(kind, tokens) * 1000 < tokens * thousandPriceMicros(kind) + 1000
  )
```

### Thinking sets aside the most a request can cost, and charges the tokens it used

Nobody knows how many tokens a request has before the model reads it. So a request counts as one token to read for each byte it sends, which is never fewer than its real tokens in ordinary text, and as the longest answer it allows. That price is set aside. A request has at most 64,000 bytes and allows an answer of at most 4,096 tokens, or 1,024 when it does not say. So no request sets aside more than 4 cents. When the answer comes, the tokens the model counted are charged, and never more than was set aside.

```quint
pure val thinkingRequestBytes = 64000
pure val thinkingAnswerTokens = 4096
pure val thinkingAnswerTokensUnasked = 1024

pure val bytesValues = Set(0, 1, 2000, 64000, 64001)
pure val mostWrittenValues = Set(0, 1, 1024, 4096, 4097)
pure val readValues = Set(0, 1, 1200, 2000, 70000)
pure val writtenValues = Set(0, 1, 80, 4096, 5000)

pure def thinkingFits(bytes: int, mostWritten: int): bool =
  bytes > 0 and bytes <= thinkingRequestBytes and
  mostWritten > 0 and mostWritten <= thinkingAnswerTokens

pure def thinkingPriceMicros(read: int, written: int): int =
  tokenChargeMicros(TokensRead, read) + tokenChargeMicros(TokensWritten, written)

pure def thinkingHoldMicros(bytes: int, mostWritten: int): int =
  thinkingPriceMicros(bytes, mostWritten)

pure def thinkingChargeMicros(bytes: int, mostWritten: int, read: int, written: int): int =
  if (thinkingPriceMicros(read, written) > thinkingHoldMicros(bytes, mostWritten)) thinkingHoldMicros(bytes, mostWritten)
  else thinkingPriceMicros(read, written)

pure def lawThinkingNeverChargesMoreThanWasSetAside(bytes: int, mostWritten: int, read: int, written: int): bool =
  thinkingChargeMicros(bytes, mostWritten, read, written) <= thinkingHoldMicros(bytes, mostWritten)

pure def lawThinkingChargesTheRealTokensWhenTheyFit(bytes: int, mostWritten: int, read: int, written: int): bool =
  (read >= 0 and read <= bytes and written >= 0 and written <= mostWritten) implies
    thinkingChargeMicros(bytes, mostWritten, read, written) == thinkingPriceMicros(read, written)

pure def lawARequestThatFitsSetsAsideAtMostFourCents(bytes: int, mostWritten: int): bool =
  thinkingFits(bytes, mostWritten) implies (
    thinkingHoldMicros(bytes, mostWritten) > 0 and
    thinkingHoldMicros(bytes, mostWritten) <= 40000
  )

pure def lawTheUnaskedAnswerFits(bytes: int): bool =
  (bytes > 0 and bytes <= thinkingRequestBytes) implies thinkingFits(bytes, thinkingAnswerTokensUnasked)
```

### Something is for sale only when its price is set up and what it buys is switched on

`Link` needs links switched on. `Pro` needs links and at least one thing that money buys. The $10 and $25 top-ups need at least one thing that money buys. That is speaking, listening, calls or thinking. Each of them counts only when it can really do its work, so an open switch sells nothing while a part is missing: the speech and language models for all four, and for calls also the keys of the phone company and of the model that talks. The owner page names the missing parts and refuses to open that switch. `Scale` and the $100 top-up have a price but are not for sale yet.

```quint
pure def isOffered(thing: Item, priceReady: bool, linksOpen: bool, useOpen: bool): bool =
  priceReady and (
    if (thing == Link) linksOpen
    else if (thing == Pro) linksOpen and useOpen
    else if (thing == TopUp10 or thing == TopUp25) useOpen
    else false
  )

pure def lawNothingIsSoldWhenAllIsClosed(thing: Item, priceReady: bool): bool =
  not(isOffered(thing, priceReady, false, false))

pure def lawNothingIsSoldWithoutAPrice(thing: Item, linksOpen: bool, useOpen: bool): bool =
  not(isOffered(thing, false, linksOpen, useOpen))

pure def lawMoneyForUseIsSoldOnlyWithSomethingToUse(thing: Item, priceReady: bool, linksOpen: bool): bool =
  creditMicros(thing) > 0 implies not(isOffered(thing, priceReady, linksOpen, false))

pure val partsMissingValues = Set(0, 1, 5)

pure def worksNow(switchedOn: bool, partsMissing: int): bool =
  switchedOn and partsMissing == 0

pure def lawAnOpenSwitchAloneSellsNoMoneyForUse(thing: Item, priceReady: bool, linksOpen: bool, switchedOn: bool, partsMissing: int): bool =
  (creditMicros(thing) > 0 and partsMissing != 0)
    implies not(isOffered(thing, priceReady, linksOpen, worksNow(switchedOn, partsMissing)))
```

### A plan is open for the time that was paid, plus three days

Times are whole seconds. The three days let a card be fixed before links stop.

```quint
pure val graceSeconds = 259200

pure val paidUntilValues = Set(0, 1000, 300000)
pure val nowValues = Set(0, 999, 1000, 260199, 260200, 600000)

pure def planOpen(paidUntil: int, now: int): bool =
  paidUntil > 0 and now < paidUntil + graceSeconds

pure def lawAnUnpaidPlanIsNeverOpen(now: int): bool =
  not(planOpen(0, now))

pure def lawAPlanClosesAfterTheGrace(paidUntil: int, now: int): bool =
  now >= paidUntil + graceSeconds implies not(planOpen(paidUntil, now))
```

## Story: Call as myself with fifteen minutes free

> As a person who would rather not make a phone call, I want the hosted service to make my calls in my own voice, with my first fifteen minutes free, so that I can try it before I pay anything.

### A new person gets fifteen minutes of calls free, once

The free time is 900 seconds of calls. It is given once to a person. A person is known by the mailbox, however its address is written, so `ann+1@example.com` and `a.nn@example.com` are the same person. A person whose earlier account is still remembered gets none again. Free time that a running call holds counts as given, so deleting the account during a call brings none back. A call uses free seconds first and paid seconds after. Free time is not money: it buys nothing else and cannot be paid out.

```quint
pure val freeCallSeconds = 900

pure val secondsValues = Set(0, 1, 60, 900, 901, 2000)
pure val freeLeftValues = Set(0, 1, 60, 900)

pure def freeSecondsFor(hadAnAccountBefore: bool, mailboxHadFreeTime: bool): int =
  if (hadAnAccountBefore or mailboxHadFreeTime) 0 else freeCallSeconds

pure def freeSecondsUsed(seconds: int, freeLeft: int): int =
  if (seconds < freeLeft) seconds else freeLeft

pure def paidCallSeconds(seconds: int, freeLeft: int): int =
  seconds - freeSecondsUsed(seconds, freeLeft)

pure def lawAReturningPersonGetsNoFreeTimeAgain(hadAnAccountBefore: bool, mailboxHadFreeTime: bool): bool =
  freeSecondsFor(hadAnAccountBefore, mailboxHadFreeTime) == (if (hadAnAccountBefore or mailboxHadFreeTime) 0 else 900)

pure def lawFreeTimeIsNeverUsedBeyondWhatIsLeft(seconds: int, freeLeft: int): bool =
  freeSecondsUsed(seconds, freeLeft) <= freeLeft and paidCallSeconds(seconds, freeLeft) >= 0

pure def lawEverySecondIsFreeOrPaid(seconds: int, freeLeft: int): bool =
  freeSecondsUsed(seconds, freeLeft) + paidCallSeconds(seconds, freeLeft) == seconds
```

### Free seconds cost nothing, and every other second of a call is paid

A call is charged for the seconds that were not free, at the price of a call second. Seconds are counted from the moment somebody answers. A call that nobody answers costs nothing and uses no free time. The phone company's own count of the seconds decides. When its message is lost, the service asks for the count, and a call is never settled as free only because a message did not come.

```quint
pure def callChargeMicros(seconds: int, freeLeft: int): int =
  chargeMicros(CallSeconds, paidCallSeconds(seconds, freeLeft))

pure def lawFreeTimeCostsNothing(seconds: int, freeLeft: int): bool =
  seconds <= freeLeft implies callChargeMicros(seconds, freeLeft) == 0

pure def lawAPaidSecondIsNeverFree(seconds: int, freeLeft: int): bool =
  seconds > freeLeft implies callChargeMicros(seconds, freeLeft) > 0
```

### A call that breaks on our side costs nothing and uses no free time

When the part that listens, thinks or speaks fails during a call, Bluebox hangs up at once and says so in the report. None of the call's seconds are then charged or taken from the free time, even when somebody had answered. A call that the caller ended, or that the other side ended, did not break.

```quint
pure def secondsToSettle(seconds: int, brokeOnOurSide: bool): int =
  if (brokeOnOurSide) 0 else seconds

pure def lawOurFailureIsNeverCharged(seconds: int, freeLeft: int): bool =
  freeLeft >= 0 implies (
    callChargeMicros(secondsToSettle(seconds, true), freeLeft) == 0 and
    freeSecondsUsed(secondsToSettle(seconds, true), freeLeft) == 0
  )

pure def lawACallThatWorkedIsSettledWhole(seconds: int): bool =
  secondsToSettle(seconds, false) == seconds
```

### Every call counts in the owner's day, free or not, and an unanswered one gives all of it back

Before a call starts, its free seconds are set aside in the day's limit for all customers at what they cost to buy, and its paid seconds at their price. When it ends, the day keeps the seconds that were used. A call that broke on our side is kept at what it cost to buy, because the phone company still bills it. A call that nobody answered is not billed to us, so it gives everything back and cannot use up the day of other customers.

```quint
pure def dayMicrosSetAside(freeHeld: int, paidHeld: int): int =
  freeHeld * unitCostMicros(CallSeconds) + chargeMicros(CallSeconds, paidHeld)

pure def dayMicrosKept(seconds: int, freeHeld: int, brokeOnOurSide: bool): int =
  if (brokeOnOurSide) seconds * unitCostMicros(CallSeconds)
  else freeSecondsUsed(seconds, freeHeld) * unitCostMicros(CallSeconds) + callChargeMicros(seconds, freeHeld)

pure def lawAnUnansweredCallKeepsNothingOfTheDay(freeLeft: int, brokeOnOurSide: bool): bool =
  freeLeft >= 0 implies dayMicrosKept(0, freeLeft, brokeOnOurSide) == 0

pure def lawAnAnsweredCallAlwaysCountsInTheDay(seconds: int, freeLeft: int, brokeOnOurSide: bool): bool =
  (seconds > 0 and freeLeft >= 0) implies dayMicrosKept(seconds, freeLeft, brokeOnOurSide) > 0

pure def lawTheDayKeepsNoMoreThanWasSetAside(seconds: int, freeLeft: int, brokeOnOurSide: bool): bool =
  (seconds >= freeLeft and freeLeft >= 0) implies
    dayMicrosKept(seconds, freeLeft, brokeOnOurSide) <= dayMicrosSetAside(freeLeft, seconds - freeLeft)
```

### A call starts only when a minute of it is covered, one at a time, and ends when its time is used

A call may last thirty minutes at most, and never longer than the free seconds and the paid seconds that were set aside for it. It starts only when at least one minute is covered and the account has no other call running. A call keeps its place until the phone company says that it ended, also when the caller has already hung up, so nobody can free the place while a phone still rings. A call on which nobody makes a sound for two minutes ends.

```quint
pure val longestCallSeconds = 1800
pure val shortestCallSeconds = 60

pure val quietSecondsAllowed = 120

pure val paidForValues = Set(0, 59, 60, 1800, 5000)
pure val callsRunningValues = Set(0, 1)

pure def secondsAllowed(freeLeft: int, paidFor: int): int =
  if (freeLeft + paidFor > longestCallSeconds) longestCallSeconds else freeLeft + paidFor

pure def mayStartCall(callsRunning: int, freeLeft: int, paidFor: int): bool =
  callsRunning == 0 and secondsAllowed(freeLeft, paidFor) >= shortestCallSeconds

pure def lawOneCallAtATime(freeLeft: int, paidFor: int): bool =
  not(mayStartCall(1, freeLeft, paidFor))

pure def lawACallNeverRunsPastWhatIsCovered(freeLeft: int, paidFor: int): bool =
  secondsAllowed(freeLeft, paidFor) <= longestCallSeconds and
  (freeLeft >= 0 and paidFor >= 0 implies secondsAllowed(freeLeft, paidFor) <= freeLeft + paidFor)

pure def lawNoCallStartsWithoutAMinute(callsRunning: int, freeLeft: int, paidFor: int): bool =
  freeLeft + paidFor < shortestCallSeconds implies not(mayStartCall(callsRunning, freeLeft, paidFor))
```

### Nobody is rung over and over

One account can start ten calls an hour and thirty a day, and can ring the same number five times a day. All accounts together can ring one number twenty times a day. After ten calls in one day that nobody answered, or that broke on our side, an account starts no more until midnight UTC. A free or unanswered call counts like any other.

```quint
pure val callsPerHour = 10
pure val callsPerDay = 30
pure val callsToOneNumberPerDay = 5
pure val callsToOneNumberByAllPerDay = 20
pure val callsForNothingPerDay = 10

pure val thisHourValues = Set(0, 9, 10)
pure val todayValues = Set(0, 29, 30)
pure val toTheNumberValues = Set(0, 4, 5)
pure val toTheNumberByAllValues = Set(0, 19, 20)
pure val forNothingValues = Set(0, 9, 10)

pure def mayRing(thisHour: int, today: int, toTheNumber: int, toTheNumberByAll: int, forNothing: int): bool =
  thisHour < callsPerHour and today < callsPerDay and
  toTheNumber < callsToOneNumberPerDay and toTheNumberByAll < callsToOneNumberByAllPerDay and
  forNothing < callsForNothingPerDay

pure def lawOneNumberIsRungOnlySoOften(toTheNumber: int, toTheNumberByAll: int): bool =
  (toTheNumber >= callsToOneNumberPerDay or toTheNumberByAll >= callsToOneNumberByAllPerDay)
    implies not(mayRing(0, 0, toTheNumber, toTheNumberByAll, 0))

pure def lawOneAccountCallsOnlySoOften(thisHour: int, today: int, forNothing: int): bool =
  (thisHour >= callsPerHour or today >= callsPerDay or forNothing >= callsForNothingPerDay)
    implies not(mayRing(thisHour, today, 0, 0, forNothing))
```

### A hosted call opens by saying that an AI is calling

The first words of every hosted call say that an AI assistant is calling for somebody. This holds for a copied voice too.

```quint
pure val turnValues = Set(0, 1, 5)

pure def saysItIsAnAi(turn: int): bool =
  turn == 0

pure def lawTheFirstWordsSayAnAiIsCalling(turn: int): bool =
  turn == 0 implies saysItIsAnAi(turn)
```

### A hosted call is recorded only after it said so, and only its owner can listen

The first words of every hosted call also say that the call is recorded. The sound of a call is kept only when those words were played on it to the end, as the phone company reports it, so a call that ended before or during them leaves no recording. Only the account that made a call can listen to its recording or read what was said. Deleting the account ends a running call, deletes the recordings and what was said, and nothing about the call is written after that. A recording that the phone company does not delete at once is asked for again until it is gone.

```quint
pure def wordsWereHeard(wordsSent: bool, wordsPlayed: bool): bool =
  wordsSent and wordsPlayed

pure def keepsRecording(saidItIsRecorded: bool): bool =
  saidItIsRecorded

pure def lawWordsThatWereOnlySentKeepNoRecording(wordsSent: bool): bool =
  not(keepsRecording(wordsWereHeard(wordsSent, false)))

pure def mayHearCall(callIsTheListeners: bool): bool =
  callIsTheListeners

pure def lawNoCallIsRecordedBeforeItSaidSo(saidItIsRecorded: bool): bool =
  keepsRecording(saidItIsRecorded) implies saidItIsRecorded

pure def lawOnlyTheOwnerHearsACall(callIsTheListeners: bool): bool =
  mayHearCall(callIsTheListeners) == callIsTheListeners
```

### A hosted call goes only to an ordinary number in the United States or Canada

Emergency numbers, numbers that bill the caller extra, and numbers in other countries are never dialed. Numbers that follow a person or belong to a special service, such as 500, 600 and 700, can bill extra too and count as such.

```quint
type NumberKind = OrdinaryNumber | EmergencyNumber | PremiumNumber | AbroadNumber | NotANumber

pure def mayDial(kind: NumberKind): bool =
  kind == OrdinaryNumber

pure def lawOnlyOrdinaryNumbersAreDialed(kind: NumberKind): bool =
  mayDial(kind) implies (kind != EmergencyNumber and kind != PremiumNumber and kind != AbroadNumber and kind != NotANumber)
```

### A hosted copy of a voice needs its owner's recorded yes, and speaks only for its owner

An account can hold one copy of its owner's voice, made free from the owner's own recording. The recording counts as a yes only when it begins with the sentence that Bluebox may copy the voice, and then holds only the words that the page gives to read, with at most four others for a slip. So a recording of somebody else cannot be put before or after the yes. What was heard, a fingerprint of the recording and the time are kept as proof. The place for the copy is taken before the voice is copied, so two recordings sent at once make one copy. Deleting the account deletes the copy. A copy that cannot be kept, or that the voice company does not delete at once, is deleted there later. A copied voice is used only in calls of the account that made it. The preset voices are for everyone.

```quint
pure val voiceCopiesPerAccount = 1

pure val copiesHeldValues = Set(0, 1, 2)

pure def mayCopyVoice(consentRecorded: bool, copiesHeld: int): bool =
  consentRecorded and copiesHeld < voiceCopiesPerAccount

pure val otherWordsAllowed = 4

pure val otherWordsValues = Set(0, 4, 5, 40)

pure def countsAsAYes(beginsWithTheYes: bool, otherWords: int): bool =
  beginsWithTheYes and otherWords <= otherWordsAllowed

pure def lawAYesComesFirst(otherWords: int): bool =
  not(countsAsAYes(false, otherWords))

pure def lawSomebodyElsesWordsAreNoYes(beginsWithTheYes: bool, otherWords: int): bool =
  otherWords > otherWordsAllowed implies not(countsAsAYes(beginsWithTheYes, otherWords))

pure def maySpeakAs(voiceIsACopy: bool, voiceIsTheCallers: bool): bool =
  not(voiceIsACopy) or voiceIsTheCallers

pure def lawNoVoiceIsCopiedWithoutAYes(copiesHeld: int): bool =
  not(mayCopyVoice(false, copiesHeld))

pure def lawAnAccountHoldsOneCopy(consentRecorded: bool, copiesHeld: int): bool =
  copiesHeld >= voiceCopiesPerAccount implies not(mayCopyVoice(consentRecorded, copiesHeld))

pure def lawACopiedVoiceSpeaksOnlyForItsOwner(voiceIsTheCallers: bool): bool =
  maySpeakAs(true, voiceIsTheCallers) == voiceIsTheCallers and maySpeakAs(false, voiceIsTheCallers)
```

### Hosted calls are offered only when calls and a voice to speak with are switched on

```quint
pure def callsOffered(callsOpen: bool, speechOpen: bool): bool =
  callsOpen and speechOpen

pure def lawNoCallIsOfferedWhileCallsAreClosed(speechOpen: bool): bool =
  not(callsOffered(false, speechOpen))
```

## Story: Talk to a copy of my own voice before I sign up

> As a visitor who wonders whether a copy would really sound like me, I want to record my voice and talk with the copy for two minutes without an account, so that I can hear it before I sign up.

### A visitor's copy needs the same recorded yes, and there are only so many a day

A visitor without an account can make one trial copy of their own voice from their own recording. It needs the same spoken yes as a copy on an account. One visitor can start three trials a day, and all visitors together two hundred, so that a crowd or a robot cannot run up the bill. Listening to a recording costs money even when it holds no yes, so the service listens to at most a thousand recordings of visitors a day. The owner is told when the trials or the recordings of a day are used up. A trial counts in the owner's daily limit at what two minutes of a call cost to buy. A trial is offered only while calls and copied voices are switched on and new people may open an account. So an owner who opens calls to try them, with sign-ups still closed, pays for no visitor. A trial that began before sign-ups were closed still runs to its end. Stopping everything also stops the answers of a trial that is running. The switches are read again when a recording has arrived. So a recording that was still being sent when everything was stopped makes no copy, on a trial or on an account.

```quint
pure val demosPerVisitorEachDay = 3

pure val demosPerDay = 200

pure val recordingsPerDay = 1000

pure val recordingsTodayValues = Set(0, 999, 1000)

pure def demoDayMicros(talkSeconds: int): int =
  talkSeconds * unitCostMicros(CallSeconds)

pure val visitorDemosTodayValues = Set(0, 2, 3)

pure val demosTodayValues = Set(0, 199, 200)

pure def trialsOffered(newPeopleWelcome: bool, callsOpen: bool, copiesReady: bool): bool =
  newPeopleWelcome and callsOpen and copiesReady

pure def lawNoTrialWhileSignupsAreClosed(callsOpen: bool, copiesReady: bool): bool =
  not(trialsOffered(false, callsOpen, copiesReady))

pure def mayStartDemo(consentRecorded: bool, visitorDemosToday: int, demosToday: int): bool =
  consentRecorded and visitorDemosToday < demosPerVisitorEachDay and demosToday < demosPerDay

pure def mayListenToAVisitor(recordingsToday: int): bool =
  recordingsToday < recordingsPerDay

pure def lawListeningStopsAtTheLimitOfTheDay(recordingsToday: int): bool =
  recordingsToday >= recordingsPerDay implies not(mayListenToAVisitor(recordingsToday))

pure def lawNoTrialCopyWithoutAYes(visitorDemosToday: int, demosToday: int): bool =
  not(mayStartDemo(false, visitorDemosToday, demosToday))

pure def lawTrialsStopAtTheLimits(consentRecorded: bool, visitorDemosToday: int, demosToday: int): bool =
  (visitorDemosToday >= demosPerVisitorEachDay or demosToday >= demosPerDay)
    implies not(mayStartDemo(consentRecorded, visitorDemosToday, demosToday))
```

### A trial copy talks for two minutes, and is then deleted

The copy answers what the visitor says, in the visitor's own voice, for two minutes from the moment it was made and for at most twenty answers, counted when they are asked for. A question counts as asked when its recording has arrived, so one that began in time and arrives too late gets no answer. The copy hears the first thousand letters of a question and says at most a thousand letters, so neither a very long recording nor a request for a very long answer can run up the bill. After that it says nothing more and is deleted. A trial copy never makes a phone call. To keep a voice and call with it, the visitor signs up and records it on the account.

```quint
pure val demoSeconds = 120

pure val demoAnswers = 20

pure val demoLetters = 1000

pure val lettersInTurnValues = Set(0, 1, 1000, 1001, 40000)

pure val secondsSinceMadeValues = Set(0, 60, 119, 120, 500)

pure val answersGivenValues = Set(0, 19, 20)

pure def mayAnswerInDemo(secondsSinceMade: int, answersGiven: int): bool =
  secondsSinceMade >= 0 and secondsSinceMade < demoSeconds and answersGiven < demoAnswers

pure def demoSecondsLeft(secondsSinceMade: int): int =
  if (secondsSinceMade < 0 or secondsSinceMade >= demoSeconds) 0 else demoSeconds - secondsSinceMade

pure def lettersKept(lettersInTurn: int): int =
  if (lettersInTurn < demoLetters) lettersInTurn else demoLetters

pure def lawNoTurnOfATrialIsLongerThanAThousandLetters(lettersInTurn: int): bool =
  lettersKept(lettersInTurn) <= demoLetters

pure def mayCallWith(voiceIsATrialCopy: bool): bool =
  not(voiceIsATrialCopy)

pure def lawATrialCopyNeverCalls(voiceIsATrialCopy: bool): bool =
  voiceIsATrialCopy implies not(mayCallWith(voiceIsATrialCopy))

pure def lawATrialEndsAfterTwoMinutes(secondsSinceMade: int, answersGiven: int): bool =
  secondsSinceMade >= demoSeconds implies not(mayAnswerInDemo(secondsSinceMade, answersGiven))

pure def lawATrialEndsAfterItsAnswers(secondsSinceMade: int): bool =
  not(mayAnswerInDemo(secondsSinceMade, demoAnswers))

pure def lawNoTimeIsLeftOnceATrialIsOver(secondsSinceMade: int, answersGiven: int): bool =
  demoSecondsLeft(secondsSinceMade) == 0 implies not(mayAnswerInDemo(secondsSinceMade, answersGiven))
```
