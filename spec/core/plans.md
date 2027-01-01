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

Speaking costs 30 millionths of a dollar a letter, which is $30 for a million letters. Listening to a file costs 100 millionths a second, started seconds counted whole, which is $0.006 a minute. Thinking is the hosted language model. It costs 400 millionths for a thousand tokens that it reads and 3,000 millionths for a thousand tokens that it writes, which is $0.40 and $3 for a million. Tokens are counted one by one, and the price of each kind is rounded up to the next whole millionth. A link has no price for use. The price of a unit, and of a thousand tokens, is at least 1.32 times the list price of the model behind it, which leaves room for card fees, tax handling and disputes.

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

`Link` needs links switched on. `Pro` needs links and at least one thing that is paid by use: speaking, listening or thinking. The $10 and $25 top-ups need at least one of those. `Scale` and the $100 top-up have a price but are not for sale yet.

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
