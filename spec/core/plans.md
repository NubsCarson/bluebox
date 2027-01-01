# Hosted Plans and Prices

What hosted Bluebox sells, what each thing costs, and what a payment opens. Everybody gets [one free call](#the-first-call-is-free-and-after-it-a-plan-pays) before paying, and there is no free plan. The Mac program, the website and the hosted service all read these numbers from here, so a price is written once. The code is open, and running it yourself needs none of this.

Money is counted in whole millionths of a US dollar. One cent is 10,000 of them.

## Story: See what hosting costs

> As a visitor, I want to see what a voice of my own costs each month and about how much speech that buys, so that I know the price before I open an account.

### Every plan and top-up has one price, and money bought for use is worth what was paid

`Starter` is $9 a month with one copied voice, `Creator` is $19 with three and `Studio` is $39 with ten. Each gives the same amount to spend as its price, and `Studio` also has one link. `Link` is $5 for one web address for a Bluebox on your own computer, with no money for use and no voice. A top-up is only money to spend. Money to spend never expires.

```quint
type Item = Link | Starter | Creator | Studio | TopUp10 | TopUp25 | TopUp100

pure val microsPerCent = 10000

pure def priceCents(thing: Item): int =
  if (thing == Link) 500
  else if (thing == Starter) 900
  else if (thing == Creator) 1900
  else if (thing == Studio) 3900
  else if (thing == TopUp10) 1000
  else if (thing == TopUp25) 2500
  else 10000

pure def isMonthly(thing: Item): bool =
  thing == Link or thing == Starter or thing == Creator or thing == Studio

pure def creditMicros(thing: Item): int =
  if (thing == Link) 0 else priceCents(thing) * microsPerCent

pure def linksIncluded(thing: Item): int =
  if (thing == Link or thing == Studio) 1 else 0

pure def voicesIncluded(thing: Item): int =
  if (thing == Starter) 1
  else if (thing == Creator) 3
  else if (thing == Studio) 10
  else 0

pure def lawMoneyForUseEqualsThePrice(thing: Item): bool =
  creditMicros(thing) == 0 or creditMicros(thing) == priceCents(thing) * microsPerCent

pure def lawEveryItemGivesALinkOrMoney(thing: Item): bool =
  linksIncluded(thing) > 0 or creditMicros(thing) > 0

pure def lawOnlyAPlanWithMoneyIncludesVoices(thing: Item): bool =
  voicesIncluded(thing) > 0 iff (isMonthly(thing) and creditMicros(thing) > 0)
```

### The first call is free, and after it a plan pays

Everybody gets [one call](../cloud/free.md) before paying. It lasts at most three minutes, it speaks with a ready voice, and it needs no card. After it, and for everything else, a plan pays. Every page, the Mac app, the terms and every film say it in the same words: "Your first call is free. Then from $9 a month." As long as nothing is for sale, "(planned)" stands behind it.

An open plan with a voice always comes first. So nobody who pays gets a call that ends after three minutes, and a plan whose money is used up does not turn into a free call.

```quint
type CallPayer = ThePlanPays | TheFreeCallPays | NobodyPays
type FreeCallAnswer = ItIsThere | ItIsUsedUp | UsedUpForToday | TooManyAtOnce | NoFreeCalls

pure val freeCallSeconds = 180

pure val includedValues = Set(0, 1, 10)
pure val moneyLeftValues = Set(-1, 0, 1, 9000000)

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

A minute of speech is about 1,000 letters. The pages say "about", because people and texts differ. A started minute is not counted, so $9 is shown as about 90 minutes, $19 as 190 and $39 as 390.

```quint
pure val lettersPerMinute = 1000
pure val microsPerMinute = 100000
pure val microsValues = Set(-1, 0, 99999, 100000, 9000000, 19000000, 39000000)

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

### Something is for sale only when its price is set up and what it buys is switched on

`Link` needs links switched on. `Starter`, `Creator`, `Studio` and the $10 and $25 top-ups need speaking switched on, and nothing else. The $100 top-up has a price but is not for sale yet.

```quint
pure def isOffered(thing: Item, priceReady: bool, linksOpen: bool, speakingOpen: bool): bool =
  priceReady and (
    if (thing == Link) linksOpen
    else thing != TopUp100 and speakingOpen
  )

pure def lawNothingIsSoldWhenAllIsClosed(thing: Item, priceReady: bool): bool =
  not(isOffered(thing, priceReady, false, false))

pure def lawNothingIsSoldWithoutAPrice(thing: Item, linksOpen: bool, speakingOpen: bool): bool =
  not(isOffered(thing, false, linksOpen, speakingOpen))

pure def lawMoneyForUseIsSoldOnlyWithSomethingToUse(thing: Item, priceReady: bool, linksOpen: bool): bool =
  creditMicros(thing) > 0 implies not(isOffered(thing, priceReady, linksOpen, false))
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
