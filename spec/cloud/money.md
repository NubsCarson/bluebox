# Money

One wallet for each account. People pay first and spend after. Every amount is a whole number of millionths of a US dollar, never a fraction: one cent is 10,000. Card numbers, tax and invoices stay with Stripe.

## Story: Pay first, then use

> As a customer, I want to use only what I have paid for, see every charge once and get my money taken out only when the work succeeded, so that I can never be surprised by a bill.

### A payment counts once, and refunds and open disputes take the money back out

A payment is known by its Stripe payment id. What the service stores is always Stripe's present answer about that payment, read again after every message, so a message that comes twice, late or in the wrong order changes nothing. `asOf` says when the answer was read, and an older answer never replaces a newer one. The credit comes from our own price list and never changes. `refunded` is the running total, not a difference. While a dispute is open the whole payment is out of the wallet. If the dispute is won the money comes back.

```quint
type Payment = {
  id: str,
  credit: int,
  refunded: int,
  disputed: bool,
  asOf: int
}

type Hold = { id: int, amount: int, day: int }

type Wallet = {
  payments: List[Payment],
  holds: List[Hold],
  nextHold: int,
  used: int,
  firstDay: int,
  day: int,
  dayTotal: int,
  dayLimit: int,
  stopped: bool,
  frozen: bool
}

pure val jobsAtOnce = 2
pure val highestDayLimit = 25000000
pure val firstWeekDayLimit = 10000000

pure val initial: Wallet = {
  payments: List(),
  holds: List(),
  nextHold: 1,
  used: 0,
  firstDay: 0,
  day: 0,
  dayTotal: 0,
  dayLimit: highestDayLimit,
  stopped: false,
  frozen: false
}

pure val idValues = Set("pi_1", "pi_2", "")
pure val creditValues = Set(10000000, 20000000)
pure val refundedValues = Set(0, 5000000, 20000000)
pure val asOfValues = Set(1, 2, 3)
pure val dayValues = Set(0, 1, 7, 8)
pure val amountValues = Set(0, 3000, 5000000, 10000000, 20000000)
pure val holdIdValues = Set(1, 2, 3)
pure val chargeValues = Set(0, 3000, 5000000, 10000000)
pure val limitValues = Set(-1, 0, 5000000, 25000000, 25000001)
pure val chargedValues = Set(0, 1000, 2000)
pure val returnedValues = Set(0, 1, 500, 1000, 2000)

pure def takenBack(p: Payment): int =
  if (p.disputed) p.credit else p.refunded

pure def paidIn(payments: List[Payment]): int =
  payments.foldl(0, (sum, p) => sum + p.credit)

pure def takenOut(payments: List[Payment]): int =
  payments.foldl(0, (sum, p) => sum + takenBack(p))

pure def heldNow(holds: List[Hold]): int =
  holds.foldl(0, (sum, h) => sum + h.amount)

pure def left(w: Wallet): int =
  paidIn(w.payments) - takenOut(w.payments) - w.used - heldNow(w.holds)

pure def shareReturned(credit: int, charged: int, returned: int): int =
  if (charged <= 0 or returned >= charged) credit
  else if (returned <= 0) 0
  else (credit * returned + charged - 1) / charged

pure def lawAShareReturnedIsNeverMoreThanTheCredit(credit: int, charged: int, returned: int): bool =
  credit >= 0 implies (
    shareReturned(credit, charged, returned) >= 0 and
    shareReturned(credit, charged, returned) <= credit
  )

pure def lawAFullRefundReturnsTheWholeCredit(credit: int, charged: int): bool =
  shareReturned(credit, charged, charged) == credit

pure def canRecordPayment(w: Wallet, id: str, credit: int, refunded: int, asOf: int, day: int): bool =
  id != "" and
  credit > 0 and
  refunded >= 0 and
  refunded <= credit and
  asOf > 0 and
  day >= 0 and
  w.payments.every(p => p.id == id implies (p.credit == credit and p.asOf < asOf))

pure def recordPayment(
  w: Wallet,
  id: str,
  credit: int,
  refunded: int,
  disputed: bool,
  asOf: int,
  day: int
): Wallet =
  if (w.payments.some(p => p.id == id))
    {
      ...w,
      payments: w.payments.listMap(p =>
        if (p.id == id) { ...p, refunded: refunded, disputed: disputed, asOf: asOf } else p
      )
    }
  else
    {
      ...w,
      payments: w.payments.append({
        id: id,
        credit: credit,
        refunded: refunded,
        disputed: disputed,
        asOf: asOf
      }),
      firstDay: if (w.payments.length() == 0) day else w.firstDay
    }

pure def alwaysEachPaymentIsWholeAndCountedOnce(w: Wallet): bool =
  w.payments.every(p =>
    p.id != "" and
    p.credit > 0 and
    p.refunded >= 0 and
    p.refunded <= p.credit and
    p.asOf > 0 and
    w.payments.select(other => other.id == p.id).length() == 1
  )

pure def stepOnlyAPaymentAddsMoney(before: Wallet, via: str, after: Wallet): bool =
  (via != "recordPayment" implies after.payments == before.payments) and
  before.payments.every(p => after.payments.some(q => q.id == p.id and q.credit == p.credit))

pure def sometimesADisputeTakesThePaymentOut(w: Wallet): bool =
  w.payments.some(p => p.disputed) and left(w) == 0

pure def sometimesAPartRefundLeavesTheRest(w: Wallet): bool =
  w.payments.some(p => p.refunded == 5000000 and p.credit == 20000000) and left(w) == 15000000

pure def sometimesUsedMoneyThatWasRefundedIsOwed(w: Wallet): bool =
  left(w) < 0

pure val eval_witness_sometimesADisputeTakesThePaymentOut = (
  ("recordPayment", "pi_1", 20000000, 0, true, 1, 0)
)

pure val eval_witness_sometimesAPartRefundLeavesTheRest = (
  ("recordPayment", "pi_1", 20000000, 0, false, 1, 0),
  ("recordPayment", "pi_1", 20000000, 5000000, false, 2, 1)
)

pure val eval_witness_sometimesUsedMoneyThatWasRefundedIsOwed = (
  ("recordPayment", "pi_1", 20000000, 0, false, 1, 0),
  ("hold", 5000000, 0),
  ("finish", 1, 5000000),
  ("recordPayment", "pi_1", 20000000, 20000000, false, 2, 1)
)
```

### Money is set aside before the work and charged once, only when the work succeeds

The highest price of a job is set aside first. A job the wallet cannot cover is refused before any work starts. When the work succeeds the real price is charged, never more than was set aside. When it fails, or the service stops halfway, all of it goes back. A hosted call sets its money aside in the same step that records the call, and settles both in one step, so neither can be left behind. Each job has its own number that is never used again, so it is charged at most once. Two jobs may run at the same time.

```quint
pure def dayTotalOn(w: Wallet, day: int): int =
  if (day == w.day) w.dayTotal else 0

pure def dayLimitOn(w: Wallet, day: int): int =
  if ((w.payments.length() == 0 or day < w.firstDay + 7) and w.dayLimit > firstWeekDayLimit) firstWeekDayLimit
  else w.dayLimit

pure def findHold(holds: List[Hold], holdId: int): Hold =
  holds.select(h => h.id == holdId).nthOr(0, { id: 0, amount: 0, day: 0 })

pure def dayTotalAfter(dayTotal: int, day: int, h: Hold, unspent: int): int =
  if (h.day != day) dayTotal
  else if (unspent > dayTotal) 0
  else dayTotal - unspent

pure def canHold(w: Wallet, amount: int, day: int): bool =
  not(w.stopped) and
  not(w.frozen) and
  w.payments.every(p => not(p.disputed)) and
  w.holds.length() < jobsAtOnce and
  amount > 0 and
  amount <= left(w) and
  day >= w.day and
  dayTotalOn(w, day) + amount <= dayLimitOn(w, day)

pure def hold(w: Wallet, amount: int, day: int): Wallet =
  {
    ...w,
    holds: w.holds.append({ id: w.nextHold, amount: amount, day: day }),
    nextHold: w.nextHold + 1,
    day: day,
    dayTotal: dayTotalOn(w, day) + amount
  }

pure def canFinish(w: Wallet, holdId: int, charge: int): bool =
  charge >= 0 and w.holds.some(h => h.id == holdId and charge <= h.amount)

pure def finish(w: Wallet, holdId: int, charge: int): Wallet = {
  val h = findHold(w.holds, holdId)
  {
    ...w,
    holds: w.holds.select(other => other.id != holdId),
    used: w.used + charge,
    dayTotal: dayTotalAfter(w.dayTotal, w.day, h, h.amount - charge)
  }
}

pure def canRelease(w: Wallet, holdId: int): bool =
  w.holds.some(h => h.id == holdId)

pure def release(w: Wallet, holdId: int): Wallet = {
  val h = findHold(w.holds, holdId)
  {
    ...w,
    holds: w.holds.select(other => other.id != holdId),
    dayTotal: dayTotalAfter(w.dayTotal, w.day, h, h.amount)
  }
}

pure def alwaysNobodySpendsMoreThanWasPaid(w: Wallet): bool =
  w.used >= 0 and w.used + heldNow(w.holds) <= paidIn(w.payments)

pure def alwaysJobsAreFewAndNumberedOnce(w: Wallet): bool =
  w.nextHold >= 1 and
  w.holds.length() <= jobsAtOnce and
  w.holds.every(h =>
    h.amount > 0 and
    h.id >= 1 and
    h.id < w.nextHold and
    w.holds.select(other => other.id == h.id).length() == 1
  )

pure def stepAJobStartsOnlyWithMoneyLeft(before: Wallet, via: str, after: Wallet): bool =
  via == "hold" implies (
    left(after) >= 0 and
    not(before.stopped) and
    not(before.frozen) and
    before.payments.every(p => not(p.disputed))
  )

pure def stepAFinishedJobNeverComesBack(before: Wallet, via: str, after: Wallet): bool =
  after.nextHold >= before.nextHold and
  after.holds.every(h => before.holds.includes(h) or (via == "hold" and h.id == before.nextHold))

pure def stepOnlyFinishedWorkIsCharged(before: Wallet, via: str, after: Wallet): bool =
  after.used >= before.used and
  (after.used > before.used implies (via == "finish" and after.holds.length() < before.holds.length()))

pure def sometimesAllMoneyIsUsed(w: Wallet): bool =
  w.payments.length() == 1 and left(w) == 0 and w.used > 0 and w.holds.length() == 0

pure def sometimesTwoJobsRunAtOnce(w: Wallet): bool =
  w.holds.length() == 2

pure val eval_witness_sometimesAllMoneyIsUsed = (
  ("recordPayment", "pi_1", 10000000, 0, false, 1, 0),
  ("hold", 10000000, 0),
  ("finish", 1, 10000000)
)

pure val eval_witness_sometimesTwoJobsRunAtOnce = (
  ("recordPayment", "pi_1", 10000000, 0, false, 1, 0),
  ("hold", 3000, 0),
  ("hold", 3000, 0)
)
```

### Each charge says what it was for and counts it in its own unit

The list of charges on the account page names every charge: speaking in letters, listening in seconds, calling in paid seconds, and thinking in the tokens that were read and written together. No two kinds of work share a name. The free seconds of a call are not in its charge, so they are not counted there.

```quint
type ChargedFor = SpokenLetters | HeardSeconds | CallSeconds | Tokens
type ChargeName = Speaking | Listening | Calling | Thinking
type ChargeUnit = Letter | Second | PaidSecond | Token

pure def chargeName(what: ChargedFor): ChargeName =
  match what {
    | SpokenLetters => Speaking
    | HeardSeconds => Listening
    | CallSeconds => Calling
    | Tokens => Thinking
  }

pure def chargeUnit(what: ChargedFor): ChargeUnit =
  match what {
    | SpokenLetters => Letter
    | HeardSeconds => Second
    | CallSeconds => PaidSecond
    | Tokens => Token
  }

pure def lawNoTwoKindsOfWorkShareAName(what: ChargedFor, other: ChargedFor): bool =
  what != other implies (
    chargeName(what) != chargeName(other) and
    chargeUnit(what) != chargeUnit(other)
  )
```

### A call that cost nothing is listed as a call, never as a job that did not finish

A call inside the free seconds can end well and cost nothing. So a call for which money was set aside is always listed as calling, with the paid seconds it used. That is zero for a call inside the free seconds, for a call nobody answered and for a call that broke on our side. Only speaking, listening or thinking that failed is listed as a job that did not finish.

```quint
type JobEnd = EndedWithCharge | EndedFree | EndedWithoutWork

pure def listedAsUnfinished(what: ChargedFor, end: JobEnd): bool =
  end == EndedWithoutWork and what != CallSeconds

pure def lawACallIsNeverListedAsUnfinished(end: JobEnd): bool =
  not(listedAsUnfinished(CallSeconds, end))

pure def lawOnlyFailedWorkIsListedAsUnfinished(what: ChargedFor, end: JobEnd): bool =
  listedAsUnfinished(what, end) implies end == EndedWithoutWork
```

### Daily limits, the customer's stop and the owner's freeze refuse new work at once

An account may use $25 a day, and $10 a day until seven days after its first payment. The customer can choose a lower limit. After 100 failed jobs on one day the account starts no more until midnight UTC, so jobs that fail and cost nothing cannot use up the day of everybody. Stop is the customer's own switch. Freeze is the owner's, and it also ends a hosted call that the account has running. Either one refuses the next job, and neither takes money. Stop always works. Starting again and changing the limit work 30 times in ten minutes.

```quint
pure def canSetDayLimit(w: Wallet, limit: int): bool =
  limit >= 0 and limit <= highestDayLimit and limit != w.dayLimit

pure def setDayLimit(w: Wallet, limit: int): Wallet = { ...w, dayLimit: limit }

pure def canStop(w: Wallet): bool = not(w.stopped)
pure def stop(w: Wallet): Wallet = { ...w, stopped: true }
pure def canResume(w: Wallet): bool = w.stopped
pure def resume(w: Wallet): Wallet = { ...w, stopped: false }
pure def canFreeze(w: Wallet): bool = not(w.frozen)
pure def freeze(w: Wallet): Wallet = { ...w, frozen: true }
pure def canUnfreeze(w: Wallet): bool = w.frozen
pure def unfreeze(w: Wallet): Wallet = { ...w, frozen: false }

pure def alwaysTheDayIsCountedFromZero(w: Wallet): bool =
  w.day >= 0 and
  w.firstDay >= 0 and
  w.dayTotal >= 0 and
  w.dayLimit >= 0 and
  w.dayLimit <= highestDayLimit

pure def stepADayNeverPassesItsLimit(before: Wallet, via: str, after: Wallet): bool =
  after.day >= before.day and
  (via == "hold" implies (
    after.dayTotal <= after.dayLimit and
    (after.day < after.firstDay + 7 implies after.dayTotal <= firstWeekDayLimit)
  ))

pure def stepAStopTakesNoMoney(before: Wallet, via: str, after: Wallet): bool =
  (via == "stop" or via == "freeze" or via == "resume" or via == "unfreeze") implies
    left(after) == left(before)
```

### A hold or a debt comes back with the person

Deleting an account does not lift a hold or pay a debt. When an account that ever paid, was held, used free call time or has a free call running is deleted, a keyed fingerprint of its mailbox stays for 180 days, and longer while there is a hold or a debt. When somebody opens or already has another account with the same mailbox, however its address is written, and the old one was on hold, in a dispute or below zero, every open account of that mailbox is put on hold and the owner is told. That happens when the old account is deleted and when the other one is opened, whichever comes last. Somebody who opens another account while the first one is still open and on hold, in a dispute or below zero starts on hold too. An account that was open before the first one got into that state is held only when the first one is deleted. Nobody else is held. Only the owner lifts the hold.

```quint
pure val rememberedDays = 180
pure val closedDayValues = Set(0, 1, 100)
pure val todayValues = Set(0, 1, 180, 181, 280, 400)
pure val followsValues = Set(true, false)

pure def followsThePerson(w: Wallet): bool =
  w.frozen or w.payments.some(p => p.disputed) or left(w) < 0

pure def comesBackWith(sameMailbox: bool, follows: bool): bool =
  sameMailbox and follows

pure def lawAHoldFollowsTheMailboxAndNobodyElse(sameMailbox: bool, follows: bool): bool =
  (follows and sameMailbox implies comesBackWith(sameMailbox, follows)) and
  (not(sameMailbox) implies not(comesBackWith(sameMailbox, follows)))

type OtherAccount = OpenBefore | OpensNow

pure def isHeldToo(sameMailbox: bool, follows: bool, firstIsDeleted: bool, other: OtherAccount): bool =
  comesBackWith(sameMailbox, follows) and (firstIsDeleted or other == OpensNow)

pure def lawANewAccountIsNoWayAroundAHold(firstIsDeleted: bool): bool =
  isHeldToo(true, true, firstIsDeleted, OpensNow)

pure def lawDeletingReachesEveryAccountOfTheMailbox(other: OtherAccount): bool =
  isHeldToo(true, true, true, other)

pure def lawNobodyElseIsHeldToo(sameMailbox: bool, follows: bool, firstIsDeleted: bool, other: OtherAccount): bool =
  isHeldToo(sameMailbox, follows, firstIsDeleted, other) implies sameMailbox and follows

pure def staysRemembered(closedDay: int, today: int, follows: bool): bool =
  follows or today < closedDay + rememberedDays

pure def lawAHoldIsNeverForgotten(closedDay: int, today: int): bool =
  staysRemembered(closedDay, today, true)

pure def lawAPersonWhoOwesNothingIsForgotten(closedDay: int, today: int): bool =
  today >= closedDay + rememberedDays implies not(staysRemembered(closedDay, today, false))
```

## Story: Buy a plan or a top-up and get exactly that

> As a customer, I want one payment on Stripe's page to give me the one thing I bought, and a refund or a dispute to take exactly that thing away, so that what I can use always matches what I really paid.

### Only the whole price of one thing counts

Stripe's answer about a payment is used only when it shows one thing from our price list, once, at our own price in dollars, paid in full, with no discount and nothing taken from an older balance at Stripe. Tax on top and other currencies change nothing, because the credit never comes from the amount that was charged. Anything else adds nothing and is shown to the owner, until the owner says it is taken care of. What a payment bought is decided once and never again. What a plan is, is kept from the order that opened it. So a price that is taken out of the settings or replaced is no longer sold, and a person who already has that plan keeps getting what they pay for.

```quint
pure val listPriceValues = Set(0, 500, 2000)
pure val unitCentsValues = Set(0, 200, 500, 2000)
pure val countValues = Set(0, 1, 2)
pure val discountValues = Set(0, 500)
pure val totalValues = Set(0, 2000, 2400)
pure val receivedValues = Set(0, 1500, 2000, 2400)

pure def isWholePrice(
  listPrice: int,
  unitCents: int,
  count: int,
  discount: int,
  total: int,
  received: int
): bool =
  listPrice > 0 and
  unitCents == listPrice and
  count == 1 and
  discount == 0 and
  total > 0 and
  received >= total

pure val rememberedValues = Set("", "Pro", "Link")
pure val soldNowValues = Set("", "Pro", "Link")
pure val soldLaterValues = Set("", "Pro", "Link")

pure def boughtAs(remembered: str, soldNow: str): str =
  if (remembered != "") remembered else soldNow

pure def lawAPlanStaysWhatItWasWhenBought(remembered: str, soldNow: str, soldLater: str): bool =
  remembered != "" implies boughtAs(remembered, soldNow) == boughtAs(remembered, soldLater)

pure def lawNothingReceivedCountsForNothing(
  listPrice: int,
  unitCents: int,
  count: int,
  discount: int,
  total: int,
  received: int
): bool =
  received <= 0 implies not(isWholePrice(listPrice, unitCents, count, discount, total, received))

pure def lawLessThanOneWholePriceNeverCounts(
  listPrice: int,
  unitCents: int,
  count: int,
  discount: int,
  total: int,
  received: int
): bool =
  (unitCents != listPrice or count != 1 or discount != 0 or received < total) implies
    not(isWholePrice(listPrice, unitCents, count, discount, total, received))
```

### A lost dispute returns the whole payment, and the account waits for the owner

A dispute counts as open until Stripe says it was won, closed without a claim, or prevented. A word we do not know counts as open. A lost dispute returns the whole payment. The account is put on hold when a dispute is lost, and as soon as a dispute opens on a payment that gave no money to spend, because the wallet cannot refuse work for that payment by itself. Only the owner lifts the hold.

```quint
type DisputeState = NoDispute | OpenDispute | LostDispute

pure val statusValues = Set("won", "lost", "needs_response", "warning_closed", "prevented", "new_word")

pure def disputeState(status: str): DisputeState =
  if (status == "won" or status == "warning_closed" or status == "prevented") NoDispute
  else if (status == "lost") LostDispute
  else OpenDispute

pure def worstDispute(statuses: List[str]): DisputeState =
  if (statuses.some(status => disputeState(status) == OpenDispute)) OpenDispute
  else if (statuses.some(status => disputeState(status) == LostDispute)) LostDispute
  else NoDispute

pure def returnedNow(charged: int, returned: int, dispute: DisputeState): int =
  if (dispute == LostDispute or returned > charged) charged else returned

pure def putsOnHold(dispute: DisputeState, givesMoney: bool): bool =
  dispute == LostDispute or (dispute == OpenDispute and not(givesMoney))

pure def lawALostDisputeReturnsTheWholeCredit(credit: int, charged: int, returned: int): bool =
  shareReturned(credit, charged, returnedNow(charged, returned, LostDispute)) == credit

pure def lawNoMoreIsReturnedThanWasCharged(charged: int, returned: int, dispute: DisputeState): bool =
  returnedNow(charged, returned, dispute) <= charged

pure def lawAPaymentWithoutADisputeHoldsNobody(givesMoney: bool): bool =
  not(putsOnHold(NoDispute, givesMoney))
```

### A blocked or disputed card closes the paid work of its account

Stripe blocks a payment when it looks like fraud. A blocked payment puts the account on hold, also when another card pays a moment later, and the owner is told. A card that the bank only refuses, for example because there is too little money on it, changes nothing. From the moment Stripe tells us of a block or of a dispute, the account starts no paid work and buys nothing, its links hang up and a hosted call that is running is ended. A dispute that is won opens the work again when there is no hold. Only the owner lifts a hold, and the same blocked payment never puts it back.

```quint
pure val verdictValues = Set("authorized", "manual_review", "issuer_declined", "invalid", "blocked", "new_word")

pure def cardIsBlocked(verdict: str): bool = verdict == "blocked"

pure def closesPaidWork(blocked: bool, dispute: DisputeState): bool =
  blocked or dispute != NoDispute

pure def lawABlockedCardClosesPaidWork(dispute: DisputeState): bool =
  closesPaidWork(cardIsBlocked("blocked"), dispute)

pure def lawADisputeClosesPaidWork(blocked: bool, status: str): bool =
  disputeState(status) != NoDispute implies closesPaidWork(blocked, disputeState(status))

pure def lawACardTheBankRefusesClosesNothing(verdict: str): bool =
  verdict != "blocked" implies not(closesPaidWork(cardIsBlocked(verdict), NoDispute))
```

### Test payments buy only for the owner

Stripe has test keys that take test cards. While a test key is in use only the owner can buy, and sign-ups cannot open. The owner page says that payments are tests.

```quint
pure def mayBuy(testPayments: bool, isOwner: bool): bool =
  not(testPayments) or isOwner

pure def lawATestCardBuysNothingForAStranger(testPayments: bool): bool =
  testPayments implies not(mayBuy(testPayments, false))

pure def lawRealPaymentsAreForEverybody(isOwner: bool): bool =
  mayBuy(false, isOwner)
```

### Plan time is paid time that was not given back

Each plan payment opens the time Stripe wrote on its invoice. A full refund or a dispute closes that time again. A part refund leaves the plan open, because the owner chose to give back only a part. The plan is open until the latest time that still counts.

```quint
type PlanPayment = { paidUntil: int, charged: int, returned: int, disputed: bool }

pure val limitTimeValues = Set(0, 1000, 2000)
pure val planPaymentsValues = Set(
  List(),
  List({ paidUntil: 1000, charged: 500, returned: 0, disputed: false }),
  List({ paidUntil: 1000, charged: 500, returned: 500, disputed: false }),
  List(
    { paidUntil: 2000, charged: 500, returned: 0, disputed: true },
    { paidUntil: 1000, charged: 500, returned: 200, disputed: false }
  )
)

pure def opensTime(p: PlanPayment): bool = not(p.disputed) and p.returned < p.charged

pure def planPaidUntil(planPayments: List[PlanPayment]): int =
  planPayments.foldl(0, (latest, p) => if (opensTime(p) and p.paidUntil > latest) p.paidUntil else latest)

pure def lawAPlanNeverPassesTheTimeThatStillCounts(planPayments: List[PlanPayment], limitTime: int): bool =
  (limitTime >= 0 and planPayments.every(p => opensTime(p) implies p.paidUntil <= limitTime)) implies
    planPaidUntil(planPayments) <= limitTime

pure def lawPaidTimeIsNeverCutShort(planPayments: List[PlanPayment]): bool =
  planPayments.every(p => opensTime(p) implies p.paidUntil <= planPaidUntil(planPayments))

pure def lawAPlanWithNothingPaidIsClosed(planPayments: List[PlanPayment]): bool =
  planPayments.every(p => not(opensTime(p))) implies planPaidUntil(planPayments) == 0
```

## Story: Move from Link to Pro

> As a customer with a Link, I want to move to Pro on the day I need it and get back what I paid for the Link days I did not use, so that changing my mind costs me nothing.

### Only Link moves to Pro while its month runs

Somebody without a plan can order any plan that is for sale. Somebody with a Link can order Pro at once. Any other change of plan waits: the person cancels, and the plan stays open until its paid month ends. Until Pro is paid, nothing about the Link changes.

```quint
pure val runningValues = Set("", "Link", "Pro", "Scale")
pure val wantedValues = Set("Link", "Pro", "Scale")

pure def mayOrderPlan(running: str, wanted: str): bool =
  running == "" or (running == "Link" and wanted == "Pro")

pure def lawNobodyOrdersThePlanTheyHave(running: str, wanted: str): bool =
  (running != "" and running == wanted) implies not(mayOrderPlan(running, wanted))

pure def lawOnlyLinkMovesToPro(running: str, wanted: str): bool =
  (running != "" and mayOrderPlan(running, wanted)) implies (running == "Link" and wanted == "Pro")
```

### A move gives back the Link days that were not used

Pro costs its whole price, gives all of its money to spend and starts its own month when it is paid. At that moment the Link ends and never renews, so nobody pays for two plans. The part of the Link's month that is left goes back to the card that paid it. It is counted by the second, from the payment of the Link to the payment of Pro, and rounded up to a whole cent, for the customer. Tax goes back in the same share. Time that was used is not charged again, and what was given back before is not given back twice. A Link that is paid after Pro comes back whole. Links, keys, agents and money to spend stay as they are. A refund of Pro later does not bring the Link back.

```quint
pure val chargedCentsValues = Set(0, 500, 600)
pure val returnedCentsValues = Set(0, 200, 500)
pure val paidFromValues = Set(0, 1000)
pure val linkUntilValues = Set(1000, 2592000)
pure val movedAtValues = Set(0, 1000, 1296000, 2592000)

pure def givenBackOnMove(chargedCents: int, returnedCents: int, paidFrom: int, linkUntil: int, movedAt: int): int = {
  val unused = shareReturned(chargedCents, linkUntil - paidFrom, linkUntil - movedAt)
  val kept = chargedCents - returnedCents
  if (movedAt >= linkUntil or kept <= 0) 0
  else if (unused < kept) unused
  else kept
}

pure def linkEndsAt(linkUntil: int, movedAt: int): int =
  if (movedAt < linkUntil) movedAt else linkUntil

pure def lawAMoveNeverGivesBackMoreThanWasKept(chargedCents: int, returnedCents: int, paidFrom: int, linkUntil: int, movedAt: int): bool =
  (returnedCents >= 0 and returnedCents <= chargedCents) implies (
    givenBackOnMove(chargedCents, returnedCents, paidFrom, linkUntil, movedAt) >= 0 and
    givenBackOnMove(chargedCents, returnedCents, paidFrom, linkUntil, movedAt) <= chargedCents - returnedCents
  )

pure def lawAnUnusedMonthComesBackWhole(chargedCents: int, returnedCents: int, paidFrom: int, linkUntil: int, movedAt: int): bool =
  (returnedCents >= 0 and returnedCents <= chargedCents and movedAt <= paidFrom and movedAt < linkUntil) implies
    givenBackOnMove(chargedCents, returnedCents, paidFrom, linkUntil, movedAt) == chargedCents - returnedCents

pure def lawAMonthThatIsOverGivesNothingBack(chargedCents: int, returnedCents: int, paidFrom: int, linkUntil: int, movedAt: int): bool =
  movedAt >= linkUntil implies givenBackOnMove(chargedCents, returnedCents, paidFrom, linkUntil, movedAt) == 0

pure def lawAPartOfACentGoesToTheCustomer(chargedCents: int, paidFrom: int, linkUntil: int, movedAt: int): bool =
  (chargedCents > 0 and paidFrom < movedAt and movedAt < linkUntil) implies
    givenBackOnMove(chargedCents, 0, paidFrom, linkUntil, movedAt) * (linkUntil - paidFrom) >= chargedCents * (linkUntil - movedAt)

pure def lawAMovedLinkGivesNoTimeAfterTheMove(linkUntil: int, movedAt: int): bool =
  linkEndsAt(linkUntil, movedAt) <= movedAt and linkEndsAt(linkUntil, movedAt) <= linkUntil
```
