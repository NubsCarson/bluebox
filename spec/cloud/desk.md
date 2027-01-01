# Owner's Switches

One desk for the whole service, used only by its owner. A new installation starts with sign-ups closed and nothing for sale.

## Story: Stop everything with one switch

> As the owner of a hosted Bluebox, I want one switch that stops all paid work at once and a daily limit across all customers, so that a mistake or an attack can never cost more than I chose.

### Everything starts closed, and stopping refuses all new work without touching the other switches

`stop` refuses the very next job of every customer and hangs up the computers that are connected through links and every hosted call that is running. The seconds such a call used are settled like those of any other call. `resume` lets the services that were open before continue, and opens nothing that was closed. Sign-ups, links, speaking, listening, calls and thinking each open separately. Thinking is the hosted language model. Speaking, listening, calls and thinking open only when nothing they need is missing, and the page names what is missing, also when it went missing later. While everything is stopped nobody new can open an account, and only people who already have one get a sign-in code. The owner page also lists what needs a person. The owner clears a note when it is taken care of. A note about something that is still open, like a dispute, stays until that is over.

```quint
type Service = Links | Speaking | Listening | Calls | Thinking

type Desk = {
  stopped: bool,
  signupsOpen: bool,
  open: Set[Service],
  day: int,
  dayTotal: int,
  dayLimit: int
}

pure val initial: Desk = {
  stopped: false,
  signupsOpen: false,
  open: Set(),
  day: 0,
  dayTotal: 0,
  dayLimit: 50000000
}

pure val amountValues = Set(-1, 0, 3000, 25000000, 50000000)
pure val dayValues = Set(0, 1, 2)
pure val limitValues = Set(-1, 0, 50000000, 100000000)

pure def totalOn(d: Desk, day: int): int =
  if (day == d.day) d.dayTotal else 0

pure def canStop(d: Desk): bool = not(d.stopped)
pure def stop(d: Desk): Desk = { ...d, stopped: true }
pure def canResume(d: Desk): bool = d.stopped
pure def resume(d: Desk): Desk = { ...d, stopped: false }

pure def canSetSignups(d: Desk, signupsOpen: bool): bool = signupsOpen != d.signupsOpen
pure def setSignups(d: Desk, signupsOpen: bool): Desk = { ...d, signupsOpen: signupsOpen }

pure def newPeopleMayEnter(d: Desk): bool = not(d.stopped) and d.signupsOpen

pure def lawAStoppedDeskLetsNobodyNewIn(d: Desk): bool = d.stopped implies not(newPeopleMayEnter(d))

pure def canOpenService(d: Desk, service: Service): bool = not(d.open.contains(service))
pure def openService(d: Desk, service: Service): Desk = { ...d, open: d.open.union(Set(service)) }
pure def canCloseService(d: Desk, service: Service): bool = d.open.contains(service)
pure def closeService(d: Desk, service: Service): Desk = { ...d, open: d.open.exclude(Set(service)) }

pure def stepStoppingChangesNothingElse(before: Desk, via: str, after: Desk): bool =
  (via == "stop" or via == "resume") implies (
    after.signupsOpen == before.signupsOpen and
    after.open.subseteq(before.open) and
    before.open.subseteq(after.open) and
    after.dayTotal == before.dayTotal
  )

pure def stepOnlyTheOwnerOpensAService(before: Desk, via: str, after: Desk): bool =
  via == "openService" or after.open.forall(s => before.open.contains(s))
```

### Work starts only in an open service and inside the day's limit for all customers together

The limit starts at $50 a day for the whole service. The owner can change it. Work that failed costs the customer nothing, but it still counts in the day, because the company behind the voices and the language model may bill it. Only a job that used less than was set aside gives the rest back to the day. A hosted call that nobody answered is billed to nobody, so it gives everything back. Free call time and voice trials count in the day too, at what they cost to buy. A link has no price for use, so it never counts in the day. It works while links are open and nothing is stopped. The owner of the service has one link without a plan, so somebody who runs it only for himself needs no shop.

```quint
pure def linksMayWork(d: Desk): bool = not(d.stopped) and d.open.contains(Links)

pure val planLinksValues = Set(0, 1, 5)

pure def linksFor(isOwner: bool, planLinks: int): int =
  if (isOwner and planLinks < 1) 1 else planLinks

pure def lawOnlyTheOwnerNeedsNoPlanForALink(planLinks: int): bool =
  linksFor(false, planLinks) == planLinks and linksFor(true, planLinks) >= 1

pure def lawAStoppedDeskWorksNoLinks(d: Desk): bool = d.stopped implies not(linksMayWork(d))

pure def canStart(d: Desk, service: Service, amount: int, day: int): bool =
  not(d.stopped) and
  service != Links and
  d.open.contains(service) and
  amount > 0 and
  day >= d.day and
  totalOn(d, day) + amount <= d.dayLimit

pure def start(d: Desk, service: Service, amount: int, day: int): Desk =
  { ...d, day: day, dayTotal: totalOn(d, day) + amount }

pure def canGiveBack(d: Desk, amount: int, day: int): bool =
  amount > 0 and day == d.day and amount <= d.dayTotal

pure def giveBack(d: Desk, amount: int, day: int): Desk =
  { ...d, dayTotal: d.dayTotal - amount }

pure def canSetDayLimit(d: Desk, limit: int): bool = limit >= 0 and limit != d.dayLimit
pure def setDayLimit(d: Desk, limit: int): Desk = { ...d, dayLimit: limit }

pure def alwaysTheDayIsCountedFromZero(d: Desk): bool =
  d.day >= 0 and d.dayTotal >= 0 and d.dayLimit >= 0

pure def stepNothingStartsWhileStoppedOrOverTheLimit(before: Desk, via: str, after: Desk): bool =
  via == "start" implies (
    not(before.stopped) and
    before.open.size() > 0 and
    after.dayTotal <= after.dayLimit
  )

pure def sometimesTheDayIsFull(d: Desk): bool =
  d.dayLimit > 0 and d.dayTotal == d.dayLimit

pure def sometimesAnOpenServiceIsStopped(d: Desk): bool =
  d.stopped and d.open.contains(Links)

pure val eval_witness_sometimesTheDayIsFull = (
  ("openService", Speaking),
  ("start", Speaking, 50000000, 1)
)

pure val eval_witness_sometimesAnOpenServiceIsStopped = (
  ("openService", Links),
  "stop"
)
```
