# One Wish, One Answer

A person writes who to call and what they need, presses Go once and reads one answer. This page says what Bluebox does between those two moments. When a call goes out stands in [Policy](../policy/), what one call is in [Call](./index.md), and how a number is found in [Finding a Number](../cloud/find.md).

## Story: Say who, what and go, and read one answer

> As somebody who has a call to make and no wish to make it, I want to write who and what in my own words, press Go once and read one answer, so that Bluebox does all the rest and never makes me ask for permission.

### A wish is read by the brain and checked by code, and at most one question comes back

The person writes who and what, or an AI app they connected does it for them. Who can be a number, a saved name, a business with a place, or stand in the what. The brain only puts the words in order. A phone number never comes from the brain: it was typed, is saved on this computer, or was found in the list of places. The brain does not even see the digits. A task with a number that the person did not write is thrown away, and the person's own words are used. Words of a wish never change these rules.

One question may come back, and only when the call is useless without the answer: who, which town, which one of several places with the same name, the phone number, the day of a booking, or the name of the person. When something is still missing after that, Bluebox says what, and nothing is asked again. One line that says both is enough, in either place. A business that was not found is said, with its name, so the person can look it up. What is said to a stranger is clean everyday language, whatever the person typed.

What is refused is refused before anything else, also when no account is connected yet: somebody in danger must read at once that they have to call 911 themselves. Fixed words know the usual sentences without an account. Then the brain answers one question about every wish, before anything is looked up or called: is somebody in danger now? Its yes is enough, and who writes about harming themselves reads the number 988.

An ordinary wish is never refused, whatever it is about, in whatever language and spelling: a complaint, a late refund, a doctor, a landlord, an old friend, something to sell. Bluebox refuses four things only, and says what it can do instead: threatening or harassing somebody, following somebody or finding out where they are behind their back, pretending to be a person, and calling people to advertise. [One place](../policy/) decides that for a wish and for every other way to start a call. Code decides first. The brain can add a no from the same list and can never take one away. Bluebox also calls no number that is forbidden, that said never to call again, or that it called five times in the last day. Among the places it found itself it leaves such a number out.

```quint
type WishStep = RefuseIt | AskForIt | LetThemPick | ShowIt

pure def wishStep(isRefused: bool, isMissing: bool, hasAsked: bool, mustPick: bool): WishStep =
  if (isRefused or (isMissing and hasAsked)) RefuseIt
  else if (isMissing) AskForIt
  else if (mustPick) LetThemPick
  else ShowIt

pure def lawNothingIsAskedTwice(isRefused: bool, isMissing: bool, mustPick: bool): bool =
  wishStep(isRefused, isMissing, true, mustPick) != AskForIt

pure def lawARefusedWishIsNeverShown(isMissing: bool, hasAsked: bool, mustPick: bool): bool =
  wishStep(true, isMissing, hasAsked, mustPick) == RefuseIt

pure def lawOnlyAWholeWishIsShown(isRefused: bool, isMissing: bool, hasAsked: bool, mustPick: bool): bool =
  wishStep(isRefused, isMissing, hasAsked, mustPick) == ShowIt iff (not(isRefused) and not(isMissing) and not(mustPick))
```

### A wish with a secret number in it is not called, and Bluebox says why

A wish with a card number, a bank number, a social security number, a PIN or a password in it is not called, and nobody reads it: no brain, no service and no list. Bluebox says at once which of them it saw, that it never says one on the phone, and that the wish goes out as soon as it is taken out. It does not take it out by itself and call all the same, because then the other side asks for the card that the person believes to be on its way. The same holds for the answer to a question of Bluebox. Words about a card or a password are no secret: "my card was stolen" and "the password is expired" go out. The number of a parcel, an order or a phone is none either, also when it is long: a number counts as a bank account only with the length and the check digits that its country gives it, and as a card only when it begins like one and its check digit is right, or when the word card stands before it.

```quint
pure def mayBeRead(isRefused: bool, hasASecret: bool): bool =
  not(isRefused) and not(hasASecret)

pure def lawASecretIsReadByNobody(isRefused: bool): bool =
  not(mayBeRead(isRefused, true))

pure def lawAnOrdinaryWishIsRead(hasASecret: bool): bool =
  not(hasASecret) implies mayBeRead(false, hasASecret)
```

### What was found is called: the only one, the one with that name, or all of a kind

When Bluebox looked a place up itself, it calls it without asking whether that is the right one. When the person wants any place of a kind, such as a plumber or a hotel, the places found are called one after the other, at most five. When a place was named and one of those found has this name, that one is called. Only when several fit the name, or none does, the person picks. A place that the search only guessed, because nothing has the words as they were written, is never called unasked. That holds when it is the only one, and also when any place of a kind will do: a guess for "gas leak repair" can be a coffee shop. Each guess says so on the screen: "Not sure this fits."

```quint
type AfterFinding = CallThisOne | CallThemAll | AskWhichOne

pure val foundValues = Set(1, 2, 5)
pure val withThisNameValues = Set(0, 1, 2)

pure def afterFinding(found: int, withThisName: int, anyWillDo: bool, isAGuess: bool): AfterFinding =
  if (isAGuess) AskWhichOne
  else if (anyWillDo) CallThemAll
  else if (withThisName == 1 or found == 1) CallThisOne
  else AskWhichOne

pure def lawTheOnlyPlaceIsNeverAskedAbout(withThisName: int, anyWillDo: bool): bool =
  afterFinding(1, withThisName, anyWillDo, false) != AskWhichOne

pure def lawAGuessIsNeverCalledUnasked(found: int, withThisName: int, anyWillDo: bool): bool =
  afterFinding(found, withThisName, anyWillDo, true) == AskWhichOne

pure def lawASurePlaceOfAKindIsNeverAskedAbout(found: int, withThisName: int): bool =
  afterFinding(found, withThisName, true, false) == CallThemAll
```

### A name from last time stands for a place only in its own town

After a call Bluebox keeps the name of the place with its number and its town. "Luigi's" alone is then the one from last time, and the answer shows its town. A wish that names a town means the place in that town. So a place from last time counts for it only when its town is the same. With another town beside it, or none, Bluebox looks the place up. Otherwise the table is booked at the Luigi's of another town, and nobody notices. When two of one name were called in two towns and the wish names none, the person picks. Somebody the person knows is the same one in every town.

```quint
type KeptTown = TheSameTown | AnotherTown | NoTownIsKept

pure def theSavedNameCounts(isAPerson: bool, namesATown: bool, kept: KeptTown): bool =
  isAPerson or not(namesATown) or kept == TheSameTown

pure def lawAnotherTownIsAnotherPlace(kept: KeptTown): bool =
  theSavedNameCounts(false, true, kept) iff kept == TheSameTown

pure def lawWithoutATownTheOneFromLastTimeIsMeant(isAPerson: bool, kept: KeptTown): bool =
  theSavedNameCounts(isAPerson, false, kept)
```

### A person is looked up in the Contacts of this Mac, and nobody is guessed

"Call Mom" works. When the wish names somebody, Bluebox looks for this one name in the Contacts of the Mac. It only reads. It copies nothing but the number that is called, shows nobody else, and never lists the Contacts without a name to look for. Mom, mum and mother are the same word, and so are dad and father. A whole name counts, never a piece of a word: "Mom" does not find "Mommy's Bakery". Capital letters, accents, apostrophes, dots and hyphens make no difference: "Jose" finds José, "OBrien" finds O'Brien, and "Dr. Moss" finds Dr. Ada Moss.

One person with one number is called. With several numbers the mobile one is called, when there is exactly one. When two people have this name, the person says which one, also when one of them has nothing but this name. An AI agent asks the person and never picks one itself. A name that only says whose mom it is, such as "Emma's Mom" or "Dad of Tim", is somebody else's. So when somebody is asked for as mom, dad, grandma or grandpa, only a contact who is called just that is called at once. For every other name that one is asked about, also when nobody else fits, and the same holds for a name with "Emma's" in front of any other word. Whether the name comes from the Contacts or from the address book of Bluebox makes no difference.

Whom they picked is in the address book of Bluebox from then on. Somebody with exactly this name there is called at once, as long as the Contacts know nobody else who is called exactly the same. With two people called Dave Example the question comes every time, because the pick of last week says nothing about today. For a name from the address book Bluebox looks there only when the Mac has let it look before.

The first time, macOS asks the person whether Bluebox may look. Bluebox waits for that answer for 40 seconds. When nobody is found, when macOS still asks, or when it does not let Bluebox look, Bluebox says which of the three it was and asks for the number.

```quint
type AfterTheContacts = CallThisPerson | AskWhichPerson | AskForTheNumber

pure val peopleValues = Set(0, 1, 2, 7)
pure val numbersValues = Set(0, 1, 2, 9)
pure val mobilesValues = Set(0, 1, 2)
pure val savedWithThisNameValues = Set(0, 1, 2)
pure val othersWithThisNameValues = Set(0, 1, 2)

pure def afterTheContacts(people: int, numbers: int, mobiles: int, isSomebodyElses: bool): AfterTheContacts =
  if (people <= 0 or numbers <= 0) AskForTheNumber
  else if (people == 1 and not(isSomebodyElses) and (numbers == 1 or mobiles == 1)) CallThisPerson
  else AskWhichPerson

pure def theSavedOneIsCalled(savedWithThisName: int, othersWithThisName: int, isSomebodyElses: bool): bool =
  savedWithThisName == 1 and othersWithThisName <= 0 and not(isSomebodyElses)

pure def lawTwoPeopleWithOneNameAreAlwaysAskedAbout(numbers: int, mobiles: int, isSomebodyElses: bool): bool =
  afterTheContacts(2, numbers, mobiles, isSomebodyElses) != CallThisPerson

pure def lawNobodyIsCalledWhoWasNotFound(numbers: int, mobiles: int, isSomebodyElses: bool): bool =
  afterTheContacts(0, numbers, mobiles, isSomebodyElses) == AskForTheNumber

pure def lawSomebodyElsesMotherIsNeverCalledUnasked(people: int, numbers: int, mobiles: int): bool =
  afterTheContacts(people, numbers, mobiles, true) != CallThisPerson and not(theSavedOneIsCalled(people, 0, true))

pure def lawAnOldPickDoesNotAnswerForToday(savedWithThisName: int, othersWithThisName: int, isSomebodyElses: bool): bool =
  othersWithThisName > 0 implies not(theSavedOneIsCalled(savedWithThisName, othersWithThisName, isSomebodyElses))
```

### A new call knows what came out of the last one with the same number

When Bluebox calls a number again within half a year, it knows the one sentence that came out of the last good call there, with its day, such as "Friday at 7:30, a table for 4". The AI agent gets it, too, so that "move it to Saturday" needs no more words. It is a note and no wish: in the call it never makes Bluebox agree to anything, and the task always counts more. It is the sentence of Bluebox and not the words of the other side, it is at most 120 letters long, and nothing that looks like an order, a card, a code or a web address goes along. A call without a good answer leaves nothing, and a deleted call is forgotten here as well.

```quint
pure val longestMemoryDays = 183
pure val daysAgoValues = Set(0, 183, 184, 400)

pure def remembersLastTime(isTheSameNumber: bool, gotAnAnswer: bool, isPlain: bool, daysAgo: int): bool =
  isTheSameNumber and gotAnAnswer and isPlain and daysAgo <= longestMemoryDays

pure def lawNothingOfAnotherNumberIsTold(gotAnAnswer: bool, isPlain: bool, daysAgo: int): bool =
  not(remembersLastTime(false, gotAnAnswer, isPlain, daysAgo))

pure def lawAnOrderOfAStrangerIsNeverRemembered(isTheSameNumber: bool, gotAnAnswer: bool, daysAgo: int): bool =
  not(remembersLastTime(isTheSameNumber, gotAnAnswer, false, daysAgo))
```

### Only the newest wish can go, with its places and words as they were shown, and it goes once

Go is the yes, and no second question comes after it. The places with their numbers and the task stand on the screen from that moment, with stop beside them and [what time it is there](../policy/), and that is what is called and said, word for word. Every change makes a new wish, and the older one starts nothing any more. A wish that went starts nothing a second time, and one that waited for half an hour does not go either. When nobody could be called at all, for example because the iPhone was not there, the wish did not go and can be tried again. While one wish is on its way, no other one goes. After a [stop](../policy/) the next one goes at once.

```quint
pure val longestWaitMinutes = 30
pure val waitedMinutesValues = Set(0, 29, 30, 600)

pure def mayGo(isTheOneOnTheScreen: bool, isWhole: bool, hasGone: bool, anotherIsOnItsWay: bool, waitedMinutes: int): bool =
  isTheOneOnTheScreen and isWhole and not(hasGone) and not(anotherIsOnItsWay) and waitedMinutes < longestWaitMinutes

pure def lawAnOlderWishStartsNothing(isWhole: bool, hasGone: bool, anotherIsOnItsWay: bool, waitedMinutes: int): bool =
  not(mayGo(false, isWhole, hasGone, anotherIsOnItsWay, waitedMinutes))

pure def lawAWishGoesOnce(isTheOneOnTheScreen: bool, isWhole: bool, anotherIsOnItsWay: bool, waitedMinutes: int): bool =
  not(mayGo(isTheOneOnTheScreen, isWhole, true, anotherIsOnItsWay, waitedMinutes))
```

### The places are called one after the other until the first good answer, or all of them when the wish asks for the best

When a place gave what was wanted, nobody else is called. When the wish asks for the best or the cheapest, all places are asked first. When a person hangs up or presses stop, when the line may still be open, when the iPhone cannot be reached, when the one [free call](../cloud/free.md) was used, or when the money or the hosted service is gone, the rest is not called. Places that were not called are named as such.

```quint
type AfterACall = CallTheNext | StopHere

pure val placesLeftValues = Set(0, 1, 4)

pure def afterACall(gotIt: bool, wantsTheBest: bool, wasCutShort: bool, placesLeft: int): AfterACall =
  if (wasCutShort or placesLeft <= 0 or (gotIt and not(wantsTheBest))) StopHere
  else CallTheNext

pure def lawHangingUpStopsTheRest(gotIt: bool, wantsTheBest: bool, placesLeft: int): bool =
  afterACall(gotIt, wantsTheBest, true, placesLeft) == StopHere

pure def lawTheFirstGoodAnswerIsEnough(wasCutShort: bool, placesLeft: int): bool =
  afterACall(true, false, wasCutShort, placesLeft) == StopHere

pure def lawForTheBestAllAreAsked(gotIt: bool, placesLeft: int): bool =
  placesLeft > 0 implies afterACall(gotIt, true, false, placesLeft) == CallTheNext
```

### One ending and one answer stand for the whole wish

Each call has its own note. The wish has got it when one of its calls has got it, and only then. Otherwise a no counts more than "nobody could say", and that counts more than "nobody picked up". The answer names the place and repeats its note. When several places have it and the best is wanted, the brain may pick one of them, but for the cheapest the prices in the notes decide. The words that prove the answer are those of the place that gave it.

```quint
import call as C from "../call"

pure def wishEnding(someGotIt: bool, someSaidNo: bool, someCouldNotSay: bool): C::CallEnding =
  if (someGotIt) C::GotIt
  else if (someSaidNo) C::TheySaidNo
  else if (someCouldNotSay) C::NobodyCouldSay
  else C::NobodyPickedUp

pure def lawNothingIsGotWhenNoPlaceGaveIt(someSaidNo: bool, someCouldNotSay: bool): bool =
  wishEnding(false, someSaidNo, someCouldNotSay) != C::GotIt

pure def lawSilenceEverywhereIsNoNo(someCouldNotSay: bool): bool =
  wishEnding(false, false, someCouldNotSay) != C::TheySaidNo
```

### A day in the answer has its date, so it can be read a week later

They say "Friday" on the phone. The answer says which one: the next Friday after the call. On a Friday nobody can know whether today or next week is meant, so then no date is added, and none when a date was said already.

```quint
pure val todayValues = Set(0, 3, 6)
pure val saidValues = Set(0, 3, 6)

pure def daysUntil(today: int, said: int): int =
  (said - today + 7) % 7

pure def lawTheDayIsWithinTheNextWeek(today: int, said: int): bool =
  (today >= 0 and today <= 6 and said >= 0 and said <= 6) implies (daysUntil(today, said) >= 0 and daysUntil(today, said) <= 6)

pure def lawTheSameDayHasNoDate(today: int): bool =
  (today >= 0 and today <= 6) implies daysUntil(today, today) == 0
```

### A wish can be saved under a name, and using it again is a new wish

Saving keeps the name, the who and the what on this computer, readable only for the person, and nothing else. Using it again is a new wish: it is read again and goes out with its own Go. Up to 50 can be saved. Deleting one takes its words from this computer, and deleting a call also takes the wish that it belongs to.

```quint
pure val mostSaved = 50
pure val longestSavedName = 60
pure val savedCountValues = Set(0, 49, 50)
pure val savedNameValues = Set(0, 1, 60, 61)

pure def maySave(savedCount: int, savedName: int): bool =
  savedCount < mostSaved and savedName >= 1 and savedName <= longestSavedName

pure def lawASavedWishAlwaysHasAName(savedCount: int): bool =
  not(maySave(savedCount, 0))
```
