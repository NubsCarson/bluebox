# Keep Going When I Run Out

Somebody with the plan can let Bluebox add $10 by itself whenever the money is nearly used up. It is off until the person switches it on, and it never adds more in a month than the person chose. What money buys stands in [Plans and prices](../core/plans.md), and how it is counted in [Money](./money.md).

## Story: Let it go on before my minutes run out

> As somebody who calls a lot, I want Bluebox to add $10 by itself before my minutes are gone, up to a limit that I choose, so that no call ends for want of money and no bill surprises me.

### It is off until the person switches it on, and no month passes the limit that the person chose

The switch is on the billing page, and only somebody with the open plan sees it. Beside it stands the limit for a month. It starts at $30, and the person can choose from $10 to $200. A month is a calendar month in UTC. Only whole steps of $10 are added, so with a limit of $35 three of them fit.

One $10 is on its way at a time, also when two calls run at once. When the person switches it off or lowers the limit, the next one does not come. One that the bank has already taken still counts, because it is paid. When the card says no, nothing is added, the switch goes off by itself, and the card is not asked again until the person switches it on.

```quint
type KeepGoing = { isOn: bool, limit: int, month: int, added: int, asked: int }

pure val oneStep = 10000000
pure val firstLimit = 30000000
pure val highestLimit = 200000000

pure val initial: KeepGoing = { isOn: false, limit: firstLimit, month: 0, added: 0, asked: 0 }

pure val limitValues = Set(-1, 0, 9999999, 10000000, 20000000, 30000000, 200000000, 200000001)
pure val monthValues = Set(0, 1, 2)

pure def mayBeALimit(limit: int): bool = limit >= oneStep and limit <= highestLimit

pure def addedIn(k: KeepGoing, month: int): int = if (month == k.month) k.added else 0

pure def canSwitchOn(k: KeepGoing, limit: int): bool = not(k.isOn) and mayBeALimit(limit)
pure def switchOn(k: KeepGoing, limit: int): KeepGoing = { ...k, isOn: true, limit: limit }

pure def canChooseLimit(k: KeepGoing, limit: int): bool = k.isOn and limit != k.limit and mayBeALimit(limit)
pure def chooseLimit(k: KeepGoing, limit: int): KeepGoing = { ...k, limit: limit }

pure def canSwitchOff(k: KeepGoing): bool = k.isOn
pure def switchOff(k: KeepGoing): KeepGoing = { ...k, isOn: false }

pure def canAsk(k: KeepGoing, month: int): bool =
  k.isOn and k.asked == 0 and month >= k.month and addedIn(k, month) + oneStep <= k.limit
pure def ask(k: KeepGoing, month: int): KeepGoing =
  { ...k, month: month, added: addedIn(k, month), asked: oneStep }

pure def canArrive(k: KeepGoing): bool = k.asked > 0
pure def arrive(k: KeepGoing): KeepGoing = { ...k, added: k.added + k.asked, asked: 0 }

pure def canHearNo(k: KeepGoing): bool = k.asked > 0
pure def hearNo(k: KeepGoing): KeepGoing = { ...k, isOn: false, asked: 0 }

pure def canLetItGo(k: KeepGoing): bool = k.asked > 0
pure def letItGo(k: KeepGoing): KeepGoing = { ...k, asked: 0 }

pure def alwaysOneStepIsOnItsWayAtMost(k: KeepGoing): bool =
  (k.asked == 0 or k.asked == oneStep) and k.added >= 0 and mayBeALimit(k.limit)

pure def stepNothingIsAddedWithoutTheSwitch(before: KeepGoing, via: str, after: KeepGoing): bool =
  after.asked > before.asked implies (via == "ask" and before.isOn)

pure def stepNoMonthPassesItsLimit(before: KeepGoing, via: str, after: KeepGoing): bool =
  via == "ask" implies after.added + after.asked <= after.limit

pure def stepOnlyWhatWasAskedIsCounted(before: KeepGoing, via: str, after: KeepGoing): bool =
  (via != "ask" and after.added > before.added) implies
    (via == "arrive" and after.added == before.added + before.asked and after.asked == 0)

pure def stepACardThatSaidNoIsNotAskedAgain(before: KeepGoing, via: str, after: KeepGoing): bool =
  via == "hearNo" implies (not(after.isOn) and after.added == before.added)

pure def stepSwitchingOffTakesNothingBack(before: KeepGoing, via: str, after: KeepGoing): bool =
  via == "switchOff" implies (not(after.isOn) and after.asked == before.asked and after.added == before.added)

pure def sometimesTheMonthIsFull(k: KeepGoing): bool = k.isOn and k.added == k.limit

pure def sometimesItIsOffWhileMoneyIsOnItsWay(k: KeepGoing): bool = not(k.isOn) and k.asked > 0

pure val eval_witness_sometimesTheMonthIsFull = (
  ("switchOn", 20000000),
  ("ask", 1),
  "arrive",
  ("ask", 1),
  "arrive"
)

pure val eval_witness_sometimesItIsOffWhileMoneyIsOnItsWay = (
  ("switchOn", 30000000),
  ("ask", 1),
  "switchOff"
)
```

### Money is added only when it is nearly gone, when it is of use today, and while the plan goes on

It looks when a job starts, and when Bluebox asks what is left. When less than [about 15 minutes of calls](../core/plans.md) are left, the $10 come while the call runs, so nobody on the phone notices anything. When nothing at all is left, the job waits for them.

Nothing is added on a day on which the [daily limit](./money.md) is the reason why work stops, because more money would not help before the next day. Nothing is added while the plan is not paid, after it was cancelled, or while the person or the owner has stopped the work.

```quint
import plans as Plans from "../core/plans"

pure val unspentValues = Set(-5, 0, 1049999, 1050000, 9990000)
pure val roomTodayValues = Set(0, 1, 1050000, 20000000)
pure val paidUntilValues = Set(0, 1000)
pure val nowValues = Set(999, 1000)

pure def isDue(unspent: int, roomToday: int, mayWork: bool, paidUntil: int, now: int, isEnding: bool): bool =
  Plans::isNearlyEmpty(unspent) and roomToday > unspent and mayWork and now < paidUntil and not(isEnding)

pure def lawNothingIsAddedWhileThereIsEnough(unspent: int, roomToday: int, mayWork: bool, paidUntil: int, now: int, isEnding: bool): bool =
  unspent >= Plans::littleLeftMicros implies not(isDue(unspent, roomToday, mayWork, paidUntil, now, isEnding))

pure def lawNothingIsAddedThatIsOfNoUseToday(unspent: int, mayWork: bool, paidUntil: int, now: int, isEnding: bool): bool =
  unspent >= 0 implies not(isDue(unspent, 0, mayWork, paidUntil, now, isEnding))

pure def lawNothingIsAddedToAPlanThatEnds(unspent: int, roomToday: int, mayWork: bool, paidUntil: int, now: int): bool =
  not(isDue(unspent, roomToday, mayWork, paidUntil, now, true)) and
  (now >= paidUntil implies not(isDue(unspent, roomToday, mayWork, paidUntil, now, false)))

pure def lawNothingIsAddedWhileWorkIsStopped(unspent: int, roomToday: int, paidUntil: int, now: int, isEnding: bool): bool =
  not(isDue(unspent, roomToday, false, paidUntil, now, isEnding))
```

### What broke off in the middle is finished later, and nobody pays twice

Each $10 is a bill of its own at Stripe, for the price of our list, and the card of the plan pays it. Bluebox gives each one a number before it asks Stripe, and sends this number with every question about it. So Stripe answers a repeated question with the same bill and the same payment. When Stripe does not answer, or the service itself stops halfway, the service asks again every five minutes with the same number until it knows what happened. After 20 hours it gives up, takes the bill back, and tells the owner. When the price at Stripe is not the price of our list, nothing is added, and the owner finds a note under "Needs you". A bill that was not paid is taken back, so nobody can pay it later by mistake.

Between the bill and the payment the service asks everything once more that it asked before the first try, because hours may lie between the two: is the switch still on, does this $10 still fit under the limit, is the money still nearly gone, does the plan still go on and is it paid, and has nobody stopped the work, neither the person nor the owner, by a hold, a dispute or for everybody. When one of these has changed, the bill is taken back and nothing is charged. The switch stays as the person left it, so a new $10 is asked for when it is needed again. Only a bill that was paid already counts, because the money is there.

```quint
type OnItsWay = WhoAskedIsStillAtIt | AskAgainWithTheSameNumber | GiveUpAndTellTheOwner

pure val finishedElsewhereAfterSeconds = 120
pure val givesUpAfterSeconds = 72000
pure val askedSecondsAgoValues = Set(0, 119, 120, 300, 71999, 72000, 90000)

pure def onItsWay(askedSecondsAgo: int): OnItsWay =
  if (askedSecondsAgo < finishedElsewhereAfterSeconds) WhoAskedIsStillAtIt
  else if (askedSecondsAgo < givesUpAfterSeconds) AskAgainWithTheSameNumber
  else GiveUpAndTellTheOwner

pure def isStillWanted(k: KeepGoing, month: int, isStillDue: bool, mayBeSold: bool): bool =
  k.isOn and isStillDue and mayBeSold and addedIn(k, month) + k.asked <= k.limit

pure def takesTheBillBack(isWanted: bool, wasPaid: bool): bool =
  not(isWanted) and not(wasPaid)

pure def lawWhatWouldNotBeginIsNotFinished(mayBeSold: bool, wasPaid: bool): bool =
  (wasPaid or takesTheBillBack(isStillWanted(initial, 0, true, mayBeSold), wasPaid)) and
  (wasPaid or takesTheBillBack(isStillWanted({ ...initial, isOn: true, asked: oneStep }, 0, false, mayBeSold), wasPaid))

pure def lawNobodyAsksForEver(askedSecondsAgo: int): bool =
  askedSecondsAgo >= givesUpAfterSeconds implies onItsWay(askedSecondsAgo) == GiveUpAndTellTheOwner

pure def lawTwoNeverAskAtOnce(askedSecondsAgo: int): bool =
  onItsWay(askedSecondsAgo) == AskAgainWithTheSameNumber implies askedSecondsAgo >= finishedElsewhereAfterSeconds

pure def lawSwitchedOffInTimeMeansNothingIsCharged(wasPaid: bool): bool =
  wasPaid or takesTheBillBack(false, wasPaid)

pure def lawAPaidBillIsNeverTakenBack(isWanted: bool): bool =
  not(takesTheBillBack(isWanted, true))
```

### The person gets one letter each time, and reads on the page what was added

After each $10 a letter says what was added, how much that is this month, and where to switch it off. When the card says no, or the bank wants the person to confirm a payment, a letter says that nothing was charged and what to do. When the limit of the month is reached, one letter says so, and work goes on until the money is used up.

```quint
type HowItEnded = MoneyWasAdded | TheCardSaidNo | TheBankWantsThePerson | TheMonthIsFull
type KeepLetter = SaysWhatWasAdded | SaysThatNothingWasCharged | SaysThatTheLimitIsReached

pure def keepLetter(howItEnded: HowItEnded): KeepLetter =
  if (howItEnded == MoneyWasAdded) SaysWhatWasAdded
  else if (howItEnded == TheMonthIsFull) SaysThatTheLimitIsReached
  else SaysThatNothingWasCharged

pure def lawOnlyAddedMoneyIsCalledAdded(howItEnded: HowItEnded): bool =
  keepLetter(howItEnded) == SaysWhatWasAdded iff howItEnded == MoneyWasAdded

pure def lawANoOfTheCardOrTheBankIsSaid(howItEnded: HowItEnded): bool =
  (howItEnded == TheCardSaidNo or howItEnded == TheBankWantsThePerson) implies keepLetter(howItEnded) == SaysThatNothingWasCharged
```
