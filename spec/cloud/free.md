# The Free Call

Everybody gets one real call before paying. It needs no card, it speaks with a ready voice, and it lasts at most three minutes. Bluebox pays for it. This page says who gets it, what uses it up, when it ends and what all of them together may cost. What comes after it stands in [Plans and prices](../core/plans.md).

## Story: Try one real call before I pay

> As somebody who does not know yet whether this works, I want one real call for free and without a card, so that I read the answer first and decide after that.

### One free call belongs to one email address and one Mac, and only a call that reached somebody uses it up

An account counts by its email address, however the address is written, also after it was deleted and opened again. A Mac counts by a number that the program on it made by chance and keeps. The number itself never leaves the Mac. The program sends only a keyed fingerprint of it, together with its key, and the service keeps only a second keyed fingerprint of that. Both fingerprints, of the address and of the Mac, are kept as long as the account is there, and 180 days after it was deleted. Either one is enough for a no: a new account on a Mac that had its free call has none, and neither has an old account on a new Mac. Without the fingerprint of a Mac there is no free call, so a key alone, in a program of somebody else, does not get one.

One free call runs at a time. Every call that went out is a try, and a wish that was written and not dialed is none. It is none either when the Mac asked in its small window whether to call and nobody [pressed Call](../call/index.md) there. When a try reached nobody, the free call is still there: nobody picked up, only a machine did, the iPhone was not there, or something failed on our side. Three tries are the most. When all three reached nobody, nobody had a free call, so no page says that it is used. It says: "Your three free tries are used." The program on the Mac says how the call ended, because only it knows. When it says nothing, for example because the Mac was switched off, the service decides by itself: a line on which it heard words counts as a call that reached somebody.

That is only a guess, and the word of the Mac counts more. When the internet breaks in the middle of a call, the Mac cannot say at once that nobody was reached. So it keeps that and says it again before it asks for the next call, and then the free call is there again. What the Mac has said once stays.

Only work for a real call is done for free: reading the wish, looking up the number, the call and the answer after it. Talking with Bluebox at home, writing down speech for another program and reading a text out loud need a plan. So the free call cannot get used up by something that was no call.

Somebody with bad will can still get around this, and nobody should think otherwise. Who changes the program can say three times that nobody was reached, and then has three short calls. Who changes it so that it hears with other ears than ours can talk longer than three minutes, until the 25 cents of that call are used up. Who takes a new email address and also deletes the folder of Bluebox on the Mac looks like a new person and gets a new free call, as often as they do both. No fingerprint of the machine itself is taken to stop that, because it would follow honest people, too. What stops it is the money: a free call can never cost more than what was set aside for it, and all free calls together never more than the limit of the day. Nobody can use up the free calls of a day from one place either, because [one network gets a fifth of them](#a-free-call-can-cost-us-25-cents-at-most-and-all-free-calls-of-a-day-what-the-owner-allows). So somebody who does this again and again, and from several networks, can use up the free calls of a day for everybody else, and nothing more. Calls that are paid go on, and the next day there are free ones again.

```quint
type Stage = NoCall | GettingReady | OnTheLine | TheyTalk

type FreeCall = { stage: Stage, tries: int, isUsed: bool, isGuess: bool }

pure val mostTries = 3

pure val initial: FreeCall = { stage: NoCall, tries: 0, isUsed: false, isGuess: false }

pure def canGetReady(c: FreeCall): bool =
  c.stage == NoCall and not(c.isUsed) and c.tries < mostTries

pure def getReady(c: FreeCall): FreeCall = { ...c, stage: GettingReady }

pure def canOpenTheLine(c: FreeCall): bool = c.stage == GettingReady

pure def openTheLine(c: FreeCall): FreeCall = { ...c, stage: OnTheLine, tries: c.tries + 1 }

pure def canHearWords(c: FreeCall): bool = c.stage == OnTheLine

pure def hearWords(c: FreeCall): FreeCall = { ...c, stage: TheyTalk }

pure def canEndIt(c: FreeCall, reachedSomebody: bool): bool = c.stage != NoCall

pure def endIt(c: FreeCall, reachedSomebody: bool): FreeCall =
  {
    stage: NoCall,
    tries: if (c.stage == GettingReady) c.tries + 1 else c.tries,
    isUsed: c.stage == TheyTalk and reachedSomebody,
    isGuess: false
  }

pure def canGuessIt(c: FreeCall): bool = c.stage == OnTheLine or c.stage == TheyTalk

pure def guessIt(c: FreeCall): FreeCall =
  { stage: NoCall, tries: c.tries, isUsed: c.stage == TheyTalk, isGuess: c.stage == TheyTalk }

pure def canCorrectIt(c: FreeCall, reachedSomebody: bool): bool = c.stage == NoCall and c.isGuess

pure def correctIt(c: FreeCall, reachedSomebody: bool): FreeCall =
  { ...c, isUsed: reachedSomebody, isGuess: false }

pure def canLetItGo(c: FreeCall): bool = c.stage == GettingReady

pure def letItGo(c: FreeCall): FreeCall = { ...c, stage: NoCall }

pure def alwaysNobodyTriesMoreThanThreeTimes(c: FreeCall): bool =
  c.tries >= 0 and c.tries <= mostTries and (c.stage == GettingReady implies c.tries < mostTries)

pure def alwaysAUsedFreeCallRunsNoMore(c: FreeCall): bool =
  c.isUsed implies c.stage == NoCall

pure def alwaysAGuessIsAboutAUsedCall(c: FreeCall): bool =
  c.isGuess implies c.isUsed

pure def stepWhatTheMacHasSaidStays(before: FreeCall, after: FreeCall): bool =
  after.tries >= before.tries and ((before.isUsed and not(before.isGuess)) implies after == before)

pure def stepOnlyTheMacTakesAGuessBack(before: FreeCall, via: str, after: FreeCall): bool =
  (before.isUsed and not(after.isUsed)) implies (via == "correctIt" and before.isGuess and after.tries == before.tries)

pure def stepOnlyACallThatReachedSomebodyUsesItUp(before: FreeCall, via: str, after: FreeCall): bool =
  (after.isUsed and not(before.isUsed)) implies ((via == "endIt" or via == "guessIt") and before.stage == TheyTalk)

pure def stepAWishThatWasNotDialedIsNoTry(before: FreeCall, via: str, after: FreeCall): bool =
  (via == "getReady" or via == "letItGo") implies after.tries == before.tries

pure def sometimesTheFreeCallIsUsed(c: FreeCall): bool = c.isUsed and c.tries == 1

pure def sometimesThreeTriesReachNobody(c: FreeCall): bool =
  not(c.isUsed) and c.stage == NoCall and c.tries == mostTries

pure def sometimesTheServiceGuesses(c: FreeCall): bool = c.isGuess

pure val eval_witness_sometimesTheFreeCallIsUsed = (
  "getReady",
  "openTheLine",
  "hearWords",
  ("endIt", true)
)

pure val eval_witness_sometimesTheServiceGuesses = (
  "getReady",
  "openTheLine",
  "hearWords",
  "guessIt"
)

pure val eval_witness_sometimesThreeTriesReachNobody = (
  "getReady",
  ("endIt", false),
  "getReady",
  "openTheLine",
  "hearWords",
  ("endIt", false),
  "getReady",
  "openTheLine",
  ("endIt", false)
)

type Past = { tries: int, isUsed: bool, isRunning: bool }

pure val pastValues = Set(
  { tries: 0, isUsed: false, isRunning: false },
  { tries: 2, isUsed: false, isRunning: false },
  { tries: 3, isUsed: false, isRunning: false },
  { tries: 1, isUsed: true, isRunning: false },
  { tries: 1, isUsed: false, isRunning: true }
)
pure val ofTheAccountValues = pastValues
pure val ofTheMacValues = pastValues

pure def isLeft(past: Past): bool = not(past.isUsed) and past.tries < mostTries

pure def freeCallIsThere(ofTheAccount: Past, ofTheMac: Past, hasEverPaid: bool): bool =
  isLeft(ofTheAccount) and isLeft(ofTheMac) and not(hasEverPaid)

pure def mayGetReady(ofTheAccount: Past, ofTheMac: Past, hasEverPaid: bool): bool =
  freeCallIsThere(ofTheAccount, ofTheMac, hasEverPaid) and not(ofTheAccount.isRunning) and not(ofTheMac.isRunning)

pure def whyItIsGone(ofTheAccount: Past, ofTheMac: Past, hasEverPaid: bool): Plans::FreeCallAnswer =
  if (ofTheAccount.isUsed or ofTheMac.isUsed or hasEverPaid) Plans::ItIsUsedUp else Plans::TheTriesAreUsed

pure def lawWhoReachedNobodyIsNotToldThatTheyHadTheirCall(ofTheAccount: Past, ofTheMac: Past): bool =
  (not(ofTheAccount.isUsed) and not(ofTheMac.isUsed)) implies whyItIsGone(ofTheAccount, ofTheMac, false) == Plans::TheTriesAreUsed

pure def lawANewAccountOnTheSameMacGetsNothing(ofTheAccount: Past, ofTheMac: Past, hasEverPaid: bool): bool =
  ofTheMac.isUsed implies not(freeCallIsThere(ofTheAccount, ofTheMac, hasEverPaid))

pure def lawTheSameAccountOnANewMacGetsNothing(ofTheAccount: Past, ofTheMac: Past, hasEverPaid: bool): bool =
  ofTheAccount.isUsed implies not(freeCallIsThere(ofTheAccount, ofTheMac, hasEverPaid))

pure def lawThreeTriesAreTheMost(ofTheAccount: Past, ofTheMac: Past, hasEverPaid: bool): bool =
  (ofTheAccount.tries >= mostTries or ofTheMac.tries >= mostTries) implies
    not(freeCallIsThere(ofTheAccount, ofTheMac, hasEverPaid))

pure def lawOneFreeCallRunsAtATime(ofTheAccount: Past, ofTheMac: Past, hasEverPaid: bool): bool =
  (ofTheAccount.isRunning or ofTheMac.isRunning) implies not(mayGetReady(ofTheAccount, ofTheMac, hasEverPaid))
```

### The three minutes begin with their first word, and the service counts them

Nobody loses a second to the ringing. The three minutes begin with the first word that the service hears on the line, and they run on when the call waits on hold. Who offers the free call says both before it, the pages, the app and the agent: at most three minutes, and hold music counts. So nobody spends it on a place where everybody waits, without knowing. Words that the ears make up in a silent piece of sound are none. The service measures them with its own clock, and never asks the Mac for the time.

When they are over, the service says so on the open line of the ears. The program at home then lets both sides [finish their sentence](../call/quick.md), says a short goodbye and hangs up. The goodbye was fetched before the call, so it is there even when nothing else works. For 25 seconds more the service still hears, thinks and speaks for this call, so that no word breaks off in the middle. After that it does nothing more for it, whatever the program at home does.

A line on which nobody says a word for two minutes ends in the same way. When it breaks and is opened again, the two minutes begin anew, but only in the first ten minutes after the wish. So nobody can keep a silent line open for ever. A wish that was written and not dialed is kept ready for ten minutes. After the three minutes the brain has five more to write the answer down, and it only thinks then: this call hears and speaks no more.

```quint
import plans as Plans from "../core/plans"

type FreeTimes = { readyAt: int, lineAt: int, wordsAt: int }

type FreeMoment = BeforeTheCall | InTheCall | TimeForGoodbye | WritesTheAnswer | ItIsOver

type Work = Hears | Speaks | Thinks

pure val readySeconds = 600
pure val noWordsSeconds = 120
pure val goodbyeSeconds = 25
pure val answerSeconds = 300

pure val timesValues = Set(
  { readyAt: 1000, lineAt: 0, wordsAt: 0 },
  { readyAt: 1000, lineAt: 1100, wordsAt: 0 },
  { readyAt: 1000, lineAt: 1100, wordsAt: 1130 }
)
pure val nowValues = Set(1000, 1100, 1219, 1220, 1245, 1309, 1310, 1334, 1335, 1545, 1599, 1600, 1635)

pure def talkEndsAt(times: FreeTimes): int =
  if (times.wordsAt > 0) times.wordsAt + Plans::freeCallSeconds
  else times.lineAt + noWordsSeconds

pure def lineBeginsAt(times: FreeTimes, now: int): int =
  if (times.lineAt > 0 and (times.wordsAt > 0 or now >= times.readyAt + readySeconds)) times.lineAt else now

pure def momentAt(times: FreeTimes, now: int): FreeMoment =
  if (times.lineAt <= 0) (if (now < times.readyAt + readySeconds) BeforeTheCall else ItIsOver)
  else if (now < talkEndsAt(times)) InTheCall
  else if (now < talkEndsAt(times) + goodbyeSeconds) TimeForGoodbye
  else if (now < talkEndsAt(times) + goodbyeSeconds + answerSeconds) WritesTheAnswer
  else ItIsOver

pure def worksNow(moment: FreeMoment, work: Work): bool =
  if (moment == ItIsOver) false
  else if (moment == WritesTheAnswer) work == Thinks
  else true

pure def lawNoFreeCallGoesOnAfterItsThreeMinutes(times: FreeTimes, now: int, work: Work): bool =
  (times.lineAt > 0 and times.wordsAt > 0 and now >= times.wordsAt + Plans::freeCallSeconds + goodbyeSeconds and work != Thinks) implies
    not(worksNow(momentAt(times, now), work))

pure def lawALineWithoutAWordEndsToo(times: FreeTimes, now: int, work: Work): bool =
  (times.lineAt > 0 and times.wordsAt <= 0 and now >= times.lineAt + noWordsSeconds + goodbyeSeconds and work != Thinks) implies
    not(worksNow(momentAt(times, now), work))

pure def lawASilentLineIsNotOpenedForEver(times: FreeTimes, now: int): bool =
  (times.lineAt > 0 and now >= times.readyAt + readySeconds) implies lineBeginsAt(times, now) == times.lineAt

pure def lawTheWholeThreeMinutesAreGiven(times: FreeTimes, now: int, work: Work): bool =
  (times.lineAt > 0 and times.wordsAt > 0 and now < times.wordsAt + Plans::freeCallSeconds) implies
    (momentAt(times, now) == InTheCall and worksNow(momentAt(times, now), work))

pure def lawTheAnswerIsStillWritten(times: FreeTimes, now: int): bool =
  (times.lineAt > 0 and now < talkEndsAt(times) + goodbyeSeconds + answerSeconds) implies
    worksNow(momentAt(times, now), Thinks)

pure def lawNothingWorksForEver(times: FreeTimes, now: int, work: Work): bool =
  (now >= times.readyAt + readySeconds and (times.lineAt <= 0 or now >= talkEndsAt(times) + goodbyeSeconds + answerSeconds)) implies
    not(worksNow(momentAt(times, now), work))
```

### A free call can cost us 25 cents at most, and all free calls of a day what the owner allows

Nobody pays for a free call, so it never touches a [wallet](./money.md), and it adds nothing to the [limit of the day](./desk.md) for customers. It is counted in what it costs us, with the highest prices that Bluebox accepts for a letter, a second and a token. In a usual call that is about 9 cents.

When a free call gets ready, 25 cents are set aside for it from the free money of the day. Reading the wish, looking up the number, the lines that are fetched before the call, the call itself and the answer after it all come out of these 25 cents. When they are used up, the call ends as if its time was over. What was not used goes back as soon as the answer is written. A wish that was not dialed gives the rest back too, but what it cost stays on the same 25 cents. So who writes wishes and never calls uses up one try with them and nothing more.

The free money of a day starts at $10. The owner can change it, and can switch free calls off without touching anything else. When it does not reach for one more call, the answer is: "Free calls are used up for today. Try tomorrow, or start for $9.99." When it does not reach only because other free calls are running this minute, the answer says that instead, because then it is a matter of minutes. One network gets a fifth of this money, and at least one call: $2 of the first $10, which is eight calls at once or about twenty a day. So one person with many addresses cannot take the free calls of everybody. [A network](./access.md) is one internet address or, with the new long ones, the whole block that one customer gets. Whoever comes later from a network that is full reads the same sentences. The service keeps only a keyed fingerprint of the network, forgets it after two days, and writes it into no [copy](./watch.md).

A free call that is ready or running is never stopped by the limit of the day. "Stop everything" stops free calls, too.

```quint
type FreeMoney = OneMoreFits | TooManyAtOnce | UsedUpForToday

pure val mostFreeMicros = 250000
pure val networksShare = 5

pure val usedValues = Set(0, 9750000, 9750001, 10000000)
pure val setAsideValues = Set(0, 250000, 5000000)
pure val usedHereValues = Set(0, 90000, 1750000, 1750001)
pure val setAsideHereValues = Set(0, 250000, 1750000, 2000000)
pure val dayLimitValues = Set(0, 249999, 250000, 10000000)
pure val spentValues = Set(0, 90000, 250000)
pure val heldValues = Set(0, 8100, 160000)
pure val amountValues = Set(0, 1, 8100, 250000)

pure def freeMoneyLeft(used: int, setAside: int, dayLimit: int): FreeMoney =
  if (used + mostFreeMicros > dayLimit) UsedUpForToday
  else if (used + setAside + mostFreeMicros > dayLimit) TooManyAtOnce
  else OneMoreFits

pure def limitOfANetwork(dayLimit: int): int =
  if (dayLimit / networksShare > mostFreeMicros) dayLimit / networksShare else mostFreeMicros

pure def freeMoneyFor(used: int, setAside: int, usedHere: int, setAsideHere: int, dayLimit: int): FreeMoney =
  val ofAll = freeMoneyLeft(used, setAside, dayLimit)
  if (ofAll != OneMoreFits) ofAll
  else freeMoneyLeft(usedHere, setAsideHere, limitOfANetwork(dayLimit))

pure def fitsInTheCall(spent: int, held: int, amount: int): bool =
  amount > 0 and spent + held + amount <= mostFreeMicros

pure def lawTheDayNeverPassesItsFreeLimit(used: int, setAside: int, dayLimit: int): bool =
  freeMoneyLeft(used, setAside, dayLimit) == OneMoreFits implies used + setAside + mostFreeMicros <= dayLimit

pure def lawALimitOfNothingGivesNoFreeCall(used: int, setAside: int): bool =
  used >= 0 implies freeMoneyLeft(used, setAside, 0) == UsedUpForToday

pure def lawOneNetworkLeavesFourFifthsToTheOthers(usedHere: int, setAsideHere: int, dayLimit: int): bool =
  (dayLimit >= networksShare * mostFreeMicros and freeMoneyFor(0, 0, usedHere, setAsideHere, dayLimit) == OneMoreFits) implies
    (usedHere + setAsideHere + mostFreeMicros) * networksShare <= dayLimit

pure def lawTheFirstCallOfANetworkNeedsOnlyTheDay(used: int, setAside: int, dayLimit: int): bool =
  freeMoneyFor(used, setAside, 0, 0, dayLimit) == freeMoneyLeft(used, setAside, dayLimit)

pure def lawACallNeverCostsMoreThanWasSetAside(spent: int, held: int, amount: int): bool =
  fitsInTheCall(spent, held, amount) implies spent + held + amount <= mostFreeMicros
```

### A free call speaks with a ready voice, to one place, and shows its price only after the answer

A copied voice needs a plan. When somebody without a plan has copied one already, the free call still speaks with a [ready voice](./voices.md). When a wish names several places, the free call goes to the first one that answers. The others are not called, and the page says so.

What the person reads before the call and after the answer stands on [the page for calls](../console/calls.md).

```quint
type SpeaksInTheCall = AReadyVoice | TheirOwnCopy

pure val placesLeftValues = Set(0, 1, 4)

pure def speaksInTheCall(isFree: bool, pickedTheirCopy: bool): SpeaksInTheCall =
  if (isFree or not(pickedTheirCopy)) AReadyVoice else TheirOwnCopy

pure def callsTheNextPlace(isFree: bool, somebodyWasReached: bool, placesLeft: int): bool =
  placesLeft > 0 and not(isFree and somebodyWasReached)

pure def showsThePrice(isFree: bool, answerIsThere: bool): bool =
  isFree and answerIsThere

pure def lawAFreeCallNeverSpeaksWithACopy(pickedTheirCopy: bool): bool =
  speaksInTheCall(true, pickedTheirCopy) == AReadyVoice

pure def lawAFreeCallReachesOnePlace(placesLeft: int): bool =
  not(callsTheNextPlace(true, true, placesLeft))

pure def lawNoPriceStandsBeforeTheAnswer(isFree: bool): bool =
  not(showsThePrice(isFree, false))
```
