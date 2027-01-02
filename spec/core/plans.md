# Hosted Plans and Prices

What hosted Bluebox sells, what each thing costs, and what a payment opens. Everybody gets [one free call](#the-first-call-is-free-and-after-it-a-plan-pays) before paying, and there is no free plan. The Mac program, the website and the hosted service all read these numbers from here, so a price is written once. The code is open, and running it yourself needs none of this.

Money is counted in whole millionths of a US dollar. One cent is 10,000 of them.

## Story: See what hosting costs

> As a visitor, I want to see what a month of Bluebox costs and about how many minutes of calls that buys, so that I know the price before I open an account.

### There is one plan, and money bought for use is worth what was paid

`Bluebox` is $9.99 a month. It opens everything: calls, all ready voices, one copied voice, and one link for online agents. It gives its whole price as money to spend. Who runs out adds $10, $25 or $100, and that is only money to spend. Money to spend never expires, and what is left at the end of a month stays.

```quint
type Item = Bluebox | TopUp10 | TopUp25 | TopUp100

pure val microsPerCent = 10000

pure def priceCents(thing: Item): int =
  if (thing == Bluebox) 999
  else if (thing == TopUp10) 1000
  else if (thing == TopUp25) 2500
  else 10000

pure def isMonthly(thing: Item): bool = thing == Bluebox

pure def creditMicros(thing: Item): int = priceCents(thing) * microsPerCent

pure def linksIncluded(thing: Item): int = if (isMonthly(thing)) 1 else 0

pure def voicesIncluded(thing: Item): int = if (isMonthly(thing)) 1 else 0

pure def lawMoneyForUseEqualsThePrice(thing: Item): bool =
  creditMicros(thing) == priceCents(thing) * microsPerCent

pure def lawEveryItemGivesMoney(thing: Item): bool = creditMicros(thing) > 0

pure def lawOnlyThePlanOpensVoicesAndLinks(thing: Item): bool =
  (voicesIncluded(thing) > 0 iff isMonthly(thing)) and (linksIncluded(thing) > 0 iff isMonthly(thing))
```

### The first call is free, and after it a plan pays

Everybody gets [one call](../cloud/free.md) before paying. It lasts at most three minutes, waiting on hold included, it speaks with a ready voice, and it needs no card. After it, and for everything else, a plan pays. Every page, the Mac app, the terms and every film say it in the same words: "Your first call is free. Then $9.99 a month." As long as nothing is for sale, "(planned)" stands behind it. Nobody has to take that word out by hand on the day it opens: the pages, the Mac app and the program ask the service, and the word goes when the plan is for sale. The app and the program can ask only when somebody is signed in. Before that they leave the word out, and the program names the page that knows.

The open plan always comes first. So nobody who pays gets a call that ends after three minutes, and a plan whose money is used up does not turn into a free call.

```quint
type CallPayer = ThePlanPays | TheFreeCallPays | NobodyPays
type FreeCallAnswer = ItIsThere | ItIsUsedUp | TheTriesAreUsed | UsedUpForToday | TooManyAtOnce | NoFreeCalls

type WhatTheServiceSays = ItIsForSale | NothingIsForSale | NobodyIsSignedIn

pure def saysPlanned(service: WhatTheServiceSays): bool = service == NothingIsForSale

pure def lawThePlannedWordGoesOnTheDayItOpens(service: WhatTheServiceSays): bool =
  service == ItIsForSale implies not(saysPlanned(service))

pure val freeCallSeconds = 180

pure val includedValues = Set(0, 1)
pure val moneyLeftValues = Set(-1, 0, 1, 9990000)

pure def whoPaysTheCall(planIsOpen: bool, included: int, moneyLeft: int, freeCallIsThere: bool): CallPayer =
  if (planIsOpen and included > 0) (if (moneyLeft > 0) ThePlanPays else NobodyPays)
  else if (freeCallIsThere) TheFreeCallPays
  else NobodyPays

pure def lawTheFirstCallNeedsNoCard(included: int, moneyLeft: int): bool =
  whoPaysTheCall(false, included, moneyLeft, true) == TheFreeCallPays

pure def lawWhoHasAPlanIsNotCutOffAfterThreeMinutes(included: int, moneyLeft: int, freeCallIsThere: bool): bool =
  included > 0 implies whoPaysTheCall(true, included, moneyLeft, freeCallIsThere) != TheFreeCallPays

pure def lawAfterTheFreeCallAPlanPays(planIsOpen: bool, included: int, moneyLeft: int): bool =
  whoPaysTheCall(planIsOpen, included, moneyLeft, false) == ThePlanPays iff (planIsOpen and included > 0 and moneyLeft > 0)
```

### Each use is priced in whole units, above what it costs to buy

Speaking costs 100 millionths of a dollar a letter, which is $0.10 for 1,000 letters. Listening costs 180 millionths a second, live and for files, started seconds counted whole, which is $0.0108 a minute. Thinking costs 2 millionths a token, the same for what goes in and what comes out, which is $0.002 for 1,000 tokens. A token is a piece of a word, and 1,000 of them are about 750 words. A link has no price for use. The price of a unit is at least 1.32 times the most Bluebox accepts to pay for it, which leaves room for card fees, tax handling and disputes. For speaking that most is 45 millionths a letter, because Cartesia takes $45 for 1,000,000 letters once the letters in its monthly plan are used up. For listening it is 135 millionths a second, because the live ears of Cartesia use up three such letters each second.

```quint
type Meter = SpokenLetters | HeardSeconds | ThoughtTokens

pure val unitsValues = Set(0, 1, 60, 1000, 2000)

pure def unitPriceMicros(meter: Meter): int =
  if (meter == ThoughtTokens) 2
  else if (meter == HeardSeconds) 180
  else 100

pure def unitCostMicros(meter: Meter): int =
  if (meter == SpokenLetters) 45
  else if (meter == HeardSeconds) 135
  else 1

pure def chargeMicros(meter: Meter, units: int): int =
  units * unitPriceMicros(meter)

pure def lawAUnitNeverSellsBelowItsFloor(meter: Meter): bool =
  unitPriceMicros(meter) * 100 >= unitCostMicros(meter) * 132

pure def lawWorkIsNeverFree(meter: Meter, units: int): bool =
  units > 0 implies chargeMicros(meter, units) > 0
```

### Pages show money as minutes of speech, never more than it buys

A minute of speech is about 1,000 letters. The pages say "about", because people and texts differ. A started minute is not counted, so $9.99 is shown as about 99 minutes and $10 as 100.

```quint
pure val lettersPerMinute = 1000
pure val microsPerMinute = 100000
pure val microsValues = Set(-1, 0, 99999, 100000, 9990000, 10000000, 100000000)

pure def aboutMinutes(micros: int): int =
  if (micros <= 0) 0 else micros / microsPerMinute

pure def lawAMinuteIsPricedLikeItsLetters(meter: Meter): bool =
  meter == SpokenLetters implies chargeMicros(meter, lettersPerMinute) == microsPerMinute

pure def lawTheShownMinutesAreCovered(micros: int): bool =
  micros >= 0 implies (
    aboutMinutes(micros) * microsPerMinute <= micros and
    micros < (aboutMinutes(micros) + 1) * microsPerMinute
  )
```

### A quiet hint comes when about 15 minutes of calls are left

Our pages and the Mac app say it beside the minutes that are left, with the way to add more. It never comes up while a call runs, and the other side never hears about it. Who switched on [Keep going](../cloud/keep.md) gets $10 more at the same point instead. At about 7 cents a minute, 15 minutes of calls are $1.05.

```quint
pure val littleLeftMicros = 1050000
pure val moneyLeftNowValues = Set(-5, 0, 1049999, 1050000)

pure def isNearlyEmpty(moneyLeftNow: int): bool = moneyLeftNow < littleLeftMicros

pure def lawNothingLeftIsNearlyEmptyToo(moneyLeftNow: int): bool = moneyLeftNow <= 0 implies isNearlyEmpty(moneyLeftNow)
```

### Something is for sale only when its price is set up and speaking is switched on

The plan and every top-up need a price in Stripe and speaking switched on, and nothing else.

```quint
pure def isOffered(priceReady: bool, speakingOpen: bool): bool = priceReady and speakingOpen

pure def lawNothingIsSoldWithoutAPrice(speakingOpen: bool): bool = not(isOffered(false, speakingOpen))

pure def lawMoneyForUseIsSoldOnlyWithSomethingToUse(priceReady: bool): bool = not(isOffered(priceReady, false))
```

### A plan is open for the time that was paid, plus three days

Times are whole seconds. The three days let a card be fixed before the plan stops.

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

## Story: Talk to a copy of my own voice before I sign up

> As a visitor who wonders whether a copy would really sound like me, I want to record my voice and talk with the copy for two minutes without an account, so that I can hear it before I sign up.

### A visitor's copy needs their yes, and there are only so many a day

A visitor without an account can make one trial copy of their own voice from their own recording. The visitor says yes by pressing the button on Bluebox's own page that records and copies the voice; the page sends that yes with the recording, and a recording that arrives without it makes no copy. The visitor reads no sentence aloud. One visitor can start three trials a day, and all visitors together two hundred, so that a crowd or a robot cannot run up the bill. A trial is offered only while speaking and copied voices are switched on.

```quint
pure val demosPerVisitorEachDay = 3

pure val demosPerDay = 200

pure val visitorDemosTodayValues = Set(0, 2, 3)

pure val demosTodayValues = Set(0, 199, 200)

pure def mayStartDemo(agreed: bool, visitorDemosToday: int, demosToday: int): bool =
  agreed and visitorDemosToday < demosPerVisitorEachDay and demosToday < demosPerDay

pure def lawNoTrialCopyWithoutAYes(visitorDemosToday: int, demosToday: int): bool =
  not(mayStartDemo(false, visitorDemosToday, demosToday))

pure def lawTrialsStopAtTheLimits(agreed: bool, visitorDemosToday: int, demosToday: int): bool =
  (visitorDemosToday >= demosPerVisitorEachDay or demosToday >= demosPerDay)
    implies not(mayStartDemo(agreed, visitorDemosToday, demosToday))
```

### A trial copy talks for two minutes, and is then deleted

The copy speaks first, as soon as it is made, and then answers what the visitor says, in the visitor's own voice, for two minutes from the moment it was made and for at most twenty answers. This is a mock call with themselves and the demo of Bluebox: the copy says what Bluebox would do for them and invites them to sign up. After that it says nothing more and is deleted. A trial copy never makes a phone call. To have a voice that stays and to call with it, the visitor signs up and [makes a copy on the account](../cloud/voices.md), which is the only kind of copy that calls.

```quint
pure val demoSeconds = 120

pure val demoAnswers = 20

pure val secondsSinceMadeValues = Set(0, 60, 119, 120, 500)

pure val answersGivenValues = Set(0, 19, 20)

pure def mayAnswerInDemo(secondsSinceMade: int, answersGiven: int): bool =
  secondsSinceMade >= 0 and secondsSinceMade < demoSeconds and answersGiven < demoAnswers

pure def demoSecondsLeft(secondsSinceMade: int): int =
  if (secondsSinceMade < 0 or secondsSinceMade >= demoSeconds) 0 else demoSeconds - secondsSinceMade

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
