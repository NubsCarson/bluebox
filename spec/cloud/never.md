# Never Call Again

A number on this list is called by nobody's Bluebox. It gets there when somebody says so in a call, or when somebody writes to the owner of the service. Each Bluebox at home also has [a list of its own](../policy/index.md), which works without the service.

## Story: Be left alone by every Bluebox

> As somebody who was called by a Bluebox, I want to say once that I do not want to be called again, and be called by nobody's Bluebox after that, so that I do not have to say it to each person who has one.

### A number that said never is called by nobody, and the service keeps no number

When the other side says in a call that it does not want to be called again, the Bluebox at home writes that down for itself. Then it asks [the brain](./brain.md) once if this was really meant, and only then it tells the service. It tells only about numbers that it called itself. What somebody says who called the person never comes here, because a caller can show the number of somebody else. The owner can add a number when somebody writes in, and can take one off when it was heard wrong.

Whoever told the service about a number can take that back, when their Bluebox heard it wrong: the program at home does it as soon as the person says that it was a mistake. That takes back only what this one account had said. When another Bluebox heard the same, or the owner put the number there, it stays on the list. Nobody else can take one off, and a connected AI app cannot either.

The service never keeps the number itself. It keeps a keyed fingerprint of it, made with a secret that is not in the database and in none of its copies. So who finds the database cannot read or guess the numbers. Beside it stands the day and a second keyed fingerprint, of the account that said it, so that it can be taken back. Who finds the database cannot tell who was called by whom.

Before each call the program at home asks the service about this one number. It sends its key with it. The service answers yes or no and writes the question down nowhere. An account can ask 500 times a day. That needs no plan and no money, and it works while the account is on hold and while everything is stopped, because it protects others.

An account can add 20 numbers a day, also without a plan and while everything is stopped, but only when it made at least one call through the service, and not while it is on hold. The service cannot know if that call went to this number, because it never hears a number of a call. So when one account adds more than three numbers in a day, the owner gets a note, sees the account on the owner page, and can take off everything that it said and put it on hold.

```quint
type HowAdded = SaidInACall | WroteToTheOwner

pure val asksADay = 500
pure val addsADay = 20
pure val addsUntilTheOwnerIsTold = 3

pure val countedValues = Set(0, 3, 4, 19, 20, 499, 500)
pure val reportsValues = Set(0, 1, 2)

pure def mayAsk(counted: int): bool = counted < asksADay

pure def mayAdd(how: HowAdded, counted: int, hasCalled: bool, isOnHold: bool): bool =
  how == WroteToTheOwner or (hasCalled and not(isOnHold) and counted < addsADay)

pure def ownerIsTold(counted: int): bool = counted > addsUntilTheOwnerIsTold

pure def isOnTheList(ownerSaidIt: bool, reports: int): bool = ownerSaidIt or reports > 0

pure def reportsAfterAMistake(reports: int, isOwnReport: bool): int =
  if (isOwnReport and reports > 0) reports - 1 else reports

pure def lawTheOwnerCanAlwaysAddANumber(counted: int, hasCalled: bool, isOnHold: bool): bool =
  mayAdd(WroteToTheOwner, counted, hasCalled, isOnHold)

pure def lawOneAccountFillsTheListSlowly(counted: int, hasCalled: bool, isOnHold: bool): bool =
  counted >= addsADay implies not(mayAdd(SaidInACall, counted, hasCalled, isOnHold))

pure def lawWhoNeverCalledAddsNothing(counted: int, isOnHold: bool): bool =
  not(mayAdd(SaidInACall, counted, false, isOnHold))

pure def lawAMistakeOfOneOpensTheNumberAgain(isOwnReport: bool): bool =
  isOwnReport implies not(isOnTheList(false, reportsAfterAMistake(1, isOwnReport)))

pure def lawWhatSomebodyElseHeardStays(ownerSaidIt: bool, reports: int, isOwnReport: bool): bool =
  (ownerSaidIt or reports > 1 or not(isOwnReport)) implies
    (isOnTheList(ownerSaidIt, reports) iff isOnTheList(ownerSaidIt, reportsAfterAMistake(reports, isOwnReport)))
```
