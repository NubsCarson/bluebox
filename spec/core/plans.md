# Hosted Plans and Prices

What hosted Bluebox sells, what each thing costs, and what a payment opens. Running Bluebox yourself needs none of this: it is free, complete and needs no account. The Mac program, the website and the hosted service all read these numbers from here, so a price is written once.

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

Speaking costs 30 millionths of a dollar a letter, which is $30 for a million letters. Listening to a file costs 100 millionths a second, started seconds counted whole, which is $0.006 a minute. A link has no price for use. The price of a unit is at least 1.32 times the list price of the speech model behind it, which leaves room for card fees, tax handling and disputes.

```quint
type Meter = SpokenLetters | HeardSeconds

pure val unitsValues = Set(0, 1, 60, 1000, 2000)

pure def unitPriceMicros(meter: Meter): int =
  if (meter == SpokenLetters) 30 else 100

pure def unitCostMicros(meter: Meter): int =
  if (meter == SpokenLetters) 15 else 9

pure def chargeMicros(meter: Meter, units: int): int =
  units * unitPriceMicros(meter)

pure def lawAUnitNeverSellsBelowItsFloor(meter: Meter): bool =
  unitPriceMicros(meter) * 100 >= unitCostMicros(meter) * 132

pure def lawWorkIsNeverFree(meter: Meter, units: int): bool =
  units > 0 implies chargeMicros(meter, units) > 0
```

### Something is for sale only when its price is set up and what it buys is switched on

`Link` needs links switched on. `Pro` needs links and at least one kind of speech. The $10 and $25 top-ups need at least one kind of speech. `Scale` and the $100 top-up have a price but are not for sale yet.

```quint
pure def isOffered(thing: Item, priceReady: bool, linksOpen: bool, speechOpen: bool): bool =
  priceReady and (
    if (thing == Link) linksOpen
    else if (thing == Pro) linksOpen and speechOpen
    else if (thing == TopUp10 or thing == TopUp25) speechOpen
    else false
  )

pure def lawNothingIsSoldWhenAllIsClosed(thing: Item, priceReady: bool): bool =
  not(isOffered(thing, priceReady, false, false))

pure def lawNothingIsSoldWithoutAPrice(thing: Item, linksOpen: bool, speechOpen: bool): bool =
  not(isOffered(thing, false, linksOpen, speechOpen))

pure def lawMoneyForUseIsSoldOnlyWithSomethingToUse(thing: Item, priceReady: bool, linksOpen: bool): bool =
  creditMicros(thing) > 0 implies not(isOffered(thing, priceReady, linksOpen, false))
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
