# The Mac App

The Mac app carries everything Bluebox needs to call from a person's own iPhone, so nobody has to open Terminal. It holds the program of this repository, starts it, and is the whole of Bluebox for the person: one window with four places, a panel that opens over every other app, a pill while it calls, and a sign in the menu bar. It decides nothing about calls: whether a number may be called and whether the line is closed is still up to the program, by the rules in [Policy](../policy/) and [Call](../call/). The app lives in `apps/mac`, needs macOS 14.4 or later, and uses the same data folder as the command, so the saved numbers, the past calls and the one phone line are shared.

## Story: Use Bluebox like any other app

> As a person who never opened Terminal, I want an icon that I press, a window that shows Bluebox, and a small sign that tells me when a call runs, so that Bluebox is just there and I can always hang up.

### Four places, and never more

The window has Home, Calls, Voice and the gear, and one small switch leads to them. Home shows what is going on and today's answers, Calls every call there ever was, Voice who speaks, and the gear everything about the person and this Mac. A call goes on while somebody looks at another place, and then the switch shows it in place of the word Home, with a small red button beside it. So no place is without a way to hang up.

```quint
type MacPlace = AtHome | AtCalls | AtVoice | AtTheGear
type HomeSwitch = TheWordHome | TheCallWithARedButton

pure def homeSwitch(place: MacPlace, aCallRuns: bool): HomeSwitch =
  if (aCallRuns and place != AtHome) TheCallWithARedButton else TheWordHome

pure def lawNoPlaceIsWithoutAWayToHangUp(place: MacPlace): bool =
  place == AtHome or homeSwitch(place, true) == TheCallWithARedButton

pure def lawNothingIsRedWithoutACall(place: MacPlace): bool =
  homeSwitch(place, false) == TheWordHome
```

### One sentence stands on top, and it is always true

Every place begins with one sentence that is its title, its status and its empty text in one: "Two answers for you.", "Calling Luigi's in 3.", "Nora does the talking.", "87 minutes left." Nothing else on the page repeats it. Every past call has a small mark before its answer: a tick for a yes, a cross for a no, a question mark when nobody could say, a silent bell when nobody picked up. "Nobody was called" stands there only when that is certain. When somebody may have been called, it sends the person to the iPhone.

```quint
type OnTop = NobodyWasCalled | LookAtTheIPhone | ItIsCalling

pure def onTop(callIsKnown: bool, someMayBeOnTheLine: bool): OnTop =
  if (someMayBeOnTheLine) LookAtTheIPhone
  else if (callIsKnown) ItIsCalling
  else NobodyWasCalled

pure def lawNobodyWasCalledIsOnlySaidWhenItIsCertain(callIsKnown: bool, someMayBeOnTheLine: bool): bool =
  onTop(callIsKnown, someMayBeOnTheLine) == NobodyWasCalled implies not(someMayBeOnTheLine)
```

### One phone line runs through the window

A thin line goes from one edge of the window to the other. It shivers while it rings and hums while somebody talks: Bluebox's words run to the right, theirs come back to the left. When a call is over it swings out like a string, and then it lies flat and costs nothing. With "Reduce motion" it always lies flat.

```quint
type OnTheWire = NoCallIsThere | ItIsRinging | BlueboxSpeaks | TheySpeak | TheCallWasLetGo
type WireMoves = LiesFlat | Shivers | RunsToTheRight | RunsToTheLeft | SwingsOut

pure val swingLastsMillis = 2200
pure val sinceLetGoMillisValues = Set(0, 2199, 2200, 9000)

pure def wireMoves(onTheWire: OnTheWire, sinceLetGoMillis: int, reduceMotion: bool): WireMoves =
  if (reduceMotion or onTheWire == NoCallIsThere) LiesFlat
  else if (onTheWire == ItIsRinging) Shivers
  else if (onTheWire == BlueboxSpeaks) RunsToTheRight
  else if (onTheWire == TheySpeak) RunsToTheLeft
  else if (sinceLetGoMillis < swingLastsMillis) SwingsOut
  else LiesFlat

pure def lawWithReducedMotionNothingMoves(onTheWire: OnTheWire, sinceLetGoMillis: int): bool =
  wireMoves(onTheWire, sinceLetGoMillis, true) == LiesFlat

pure def lawAFinishedCallCostsNothingForEver(sinceLetGoMillis: int, reduceMotion: bool): bool =
  sinceLetGoMillis >= swingLastsMillis implies wireMoves(TheCallWasLetGo, sinceLetGoMillis, reduceMotion) == LiesFlat
```

### Before a person is there, the page says what the line does

A menu, music and a mailbox are large on the page: what the line does now, and above it what came before, each with its time. The wish stays below the headline all the while. As long as a person may still come, the page says: "I'll stay on. Go on with your day."

```quint
type BeforeAPerson = AMenuSpeaks | MusicPlays | AMailboxSpeaks
type PagePromises = ItStaysOn | ItTellsWhatComesOut

pure def aPersonMayStillCome(line: BeforeAPerson): bool =
  line != AMailboxSpeaks

pure def pagePromises(line: BeforeAPerson): PagePromises =
  if (line == AMenuSpeaks or line == MusicPlays) ItStaysOn else ItTellsWhatComesOut

pure def lawItPromisesToStayOnlyWhileAPersonMayCome(line: BeforeAPerson): bool =
  pagePromises(line) == ItStaysOn iff aPersonMayStillCome(line)
```

### The red button never moves

The time and the red button stand at the right end of the bar from Go to the goodbye. The bar lies over everything that scrolls, so nothing can cover them and nothing can push them out of the window, also in the smallest window with the largest text.

```quint
type PartOfTheCall = NothingWasStarted | TheSecondsRun | TheyAreCalled | SomebodyIsThere | TheGoodbyeIsSaid | TheLineIsClosed

pure def redButtonIsThere(part: PartOfTheCall): bool =
  part != NothingWasStarted and part != TheLineIsClosed

pure def lawFromGoToTheGoodbyeTheRedButtonIsThere(part: PartOfTheCall): bool =
  (part == TheSecondsRun or part == TheyAreCalled or part == SomebodyIsThere or part == TheGoodbyeIsSaid) implies redButtonIsThere(part)
```

### The words of a call come one by one

The program gives whole sentences. The app shows them at the pace of speaking, each when the one before is out, and old ones leave at the top. What was said before somebody looked stands there at once. A screen reader hears the headline and the name, never the call itself, because it would talk over it.

```quint
pure val saidAtValues = Set(0, 5, 20)
pure val lastIsOutAtValues = Set(0, 4, 5, 30)

pure def beginsAt(saidAt: int, lastIsOutAt: int, wasThereBefore: bool): int =
  if (wasThereBefore) 0
  else if (saidAt > lastIsOutAt) saidAt
  else lastIsOutAt

pure def lawTwoSentencesNeverComeTogether(saidAt: int, lastIsOutAt: int): bool =
  beginsAt(saidAt, lastIsOutAt, false) >= lastIsOutAt

pure def lawNothingIsShownBeforeItWasSaid(saidAt: int, lastIsOutAt: int): bool =
  beginsAt(saidAt, lastIsOutAt, false) >= saidAt

pure def lawWhatWasThereBeforeStandsThereAtOnce(saidAt: int, lastIsOutAt: int): bool =
  beginsAt(saidAt, lastIsOutAt, true) == 0
```

### Everything can be done with the keyboard

Return does the main thing. Escape takes back the last thing, then goes home, and it never hangs up: Command and full stop does that. Command 1 to 4 are the four places. The arrow keys walk through calls, voices and saved ones. Any letter goes into the bar, and in Calls into the search. Each of these keys stands in a menu.

```quint
type MacKey = TheReturnKey | TheEscapeKey | CommandAndFullStop | CommandAndANumber | AnArrowKey | AnyLetter
type KeyDoes = DoesTheMainThing | TakesTheLastThingBack | HangsUp | GoesToAPlace | WalksThroughTheList | WritesInTheField

pure def keyDoes(key: MacKey): KeyDoes =
  if (key == TheReturnKey) DoesTheMainThing
  else if (key == TheEscapeKey) TakesTheLastThingBack
  else if (key == CommandAndFullStop) HangsUp
  else if (key == CommandAndANumber) GoesToAPlace
  else if (key == AnArrowKey) WalksThroughTheList
  else WritesInTheField

pure def lawOnlyOneKeyHangsUp(key: MacKey): bool =
  keyDoes(key) == HangsUp iff key == CommandAndFullStop
```

### Bluebox never quits while a call may still be on the line

The program and its call end with the app, so the app asks the program before it goes. It quits by itself only when the line is quiet and no other place of the same wish is about to be called. In a call, and between two places of one wish, it offers to hang up first. What was deleted a moment ago goes for good before the app does. When a wish that was sent still waits for its call, the app asks once whether to quit anyway, and says that the wish stays. When a hang-up was never proved, the person settles that in the window first. When the program does not answer, the last thing it said counts, and a program that could have begun a call since then is not trusted: a person looks at the iPhone and says that there is no call. The app ends the program by force only after a quiet answer or the word of a person who looked, and never while the program still names a call. While a call runs the Mac does not go to sleep by itself.

```quint
type PhoneLine = QuietLine | CallOnTheLine | UnprovedLine | NoWordOfTheLine
type QuitAnswer = QuitsNow | HangsUpFirst | StopsFirst | AsksAboutTheWishes | SettlesFirst | PersonLooksFirst

pure def quitAnswer(line: PhoneLine, quietBefore: bool, couldHoldACall: bool, nextIsOnItsWay: bool, wishesWait: bool): QuitAnswer =
  if (line == QuietLine) (if (nextIsOnItsWay) StopsFirst else if (wishesWait) AsksAboutTheWishes else QuitsNow)
  else if (line == CallOnTheLine) HangsUpFirst
  else if (line == UnprovedLine) SettlesFirst
  else if (not(quietBefore) or couldHoldACall) PersonLooksFirst
  else if (wishesWait) AsksAboutTheWishes
  else QuitsNow

pure def lawItQuitsByItselfOnlyWhenNoCallCanBeThere(line: PhoneLine, quietBefore: bool, couldHoldACall: bool, nextIsOnItsWay: bool, wishesWait: bool): bool =
  quitAnswer(line, quietBefore, couldHoldACall, nextIsOnItsWay, wishesWait) == QuitsNow implies
    ((line == QuietLine and not(nextIsOnItsWay)) or (line == NoWordOfTheLine and quietBefore and not(couldHoldACall)))

pure def lawASilentProgramThatHadACallIsLookedAt(couldHoldACall: bool, nextIsOnItsWay: bool, wishesWait: bool): bool =
  quitAnswer(NoWordOfTheLine, false, couldHoldACall, nextIsOnItsWay, wishesWait) == PersonLooksFirst

pure def lawNoWaitingWishIsLeftWithoutAWord(line: PhoneLine, quietBefore: bool, couldHoldACall: bool, nextIsOnItsWay: bool): bool =
  quitAnswer(line, quietBefore, couldHoldACall, nextIsOnItsWay, true) != QuitsNow
```

### The menu says what is going on

The sign in the menu bar shows the time of a running call, and otherwise how many answers nobody has read. Its menu begins with what needs the person: "Hang up" stands first whenever somebody is on the line, may be, or will be in a moment. A state of a call that the app does not know counts as a call. Then comes "It's over" when a hang-up was not proved, "Start again" when the program can't start or does not answer for 15 seconds, and "Get this Mac ready for calls" as long as a step is open. A quiet Mac says nothing about itself. Below stand the last three answers, three saved ones, a new call, the window and the settings.

```quint
type MenuBegins = BeginsWithHangUp | BeginsWithStartAgain | BeginsWithGetReady | BeginsWithAnswers

pure val patienceSeconds = 15
pure val silentSecondsValues = Set(0, 15, 16)

pure def menuBegins(line: PhoneLine, someoneIsNext: bool, broken: bool, silentSeconds: int, ready: bool): MenuBegins =
  if (line == UnprovedLine or line == CallOnTheLine or someoneIsNext) BeginsWithHangUp
  else if (broken or silentSeconds > patienceSeconds) BeginsWithStartAgain
  else if (not(ready)) BeginsWithGetReady
  else BeginsWithAnswers

pure def lawHangUpIsFirstWheneverSomebodyMayBeOnTheLine(someoneIsNext: bool, broken: bool, silentSeconds: int, ready: bool): bool =
  menuBegins(UnprovedLine, someoneIsNext, broken, silentSeconds, ready) == BeginsWithHangUp and
    menuBegins(CallOnTheLine, someoneIsNext, broken, silentSeconds, ready) == BeginsWithHangUp

pure def lawAMenuWithoutAWordMeansThatNothingIsWrong(line: PhoneLine, someoneIsNext: bool, broken: bool, silentSeconds: int, ready: bool): bool =
  menuBegins(line, someoneIsNext, broken, silentSeconds, ready) == BeginsWithAnswers implies
    (line != UnprovedLine and line != CallOnTheLine and not(someoneIsNext) and not(broken) and silentSeconds <= patienceSeconds and ready)
```

### Bluebox comes back by itself, but not for ever

When the program ends by itself, the app starts it again after 1, 2, 5, 10 and 20 seconds. When it ends a sixth time within five minutes, the app stops trying and asks the person. A program that was already running with the same data folder, started in Terminal, is used and never stopped by the app. One that this app started before it was closed by force is taken back.

```quint
pure val endsValues = Set(0, 1, 2, 3, 4, 5, 6, 7)

pure def secondsBeforeStartingAgain(ends: int): int =
  if (ends <= 1) 1
  else if (ends == 2) 2
  else if (ends == 3) 5
  else if (ends == 4) 10
  else 20

pure def startsAgain(ends: int): bool =
  ends <= 5

pure def lawItNeverTriesForEver(ends: int): bool =
  ends > 5 implies not(startsAgain(ends))
```

### No link can dial

The app shows no web pages. A link to the web or to mail opens where the person always opens them. Everything else is ignored, above all a link that would dial a number: a call begins only through the program and its rules. And Bluebox never takes over such links from macOS, because its own program dials with one.

```quint
type LinkGoes = OpensOutside | GoesNowhere

pure def linkGoes(isWebOrMail: bool): LinkGoes =
  if (isWebOrMail) OpensOutside else GoesNowhere

pure def lawWhatIsNoWebAndNoMailGoesNowhere(isWebOrMail: bool): bool =
  linkGoes(isWebOrMail) == GoesNowhere iff not(isWebOrMail)
```

## Story: Ask for a call from wherever I am

> As somebody who is in the middle of something else, I want to write or say one sentence, press Return, and go on working, so that a call costs me ten seconds and no window.

### One bar takes the wish

One line takes who and what together. It stands at the bottom of Home, and Option Space brings it over every other app. Whatever belongs to the wish grows inside it: saved ones, and the places with the same name when there are several. After Return the cursor stands at the end of the words and nothing is marked, so the next letter adds to them. It can be spoken to as well: macOS writes the words down on this Mac, and they wait in the bar. Return ends the listening, waits for the last words and then sends them. Escape ends it, too, and brings the old words back. It also ends when the panel or the window goes, when the person goes to another place, and when a call begins. During a call the microphone is not offered, because it would write down the call. Every letter is kept, so it is there again after quitting or a crash.

```quint
type WhileItListens = NothingHappens | ReturnIsPressed | EscapeIsPressed | TheBarGoesAway | ACallBegins
type ListeningThen = ItListensOn | ItSendsTheLastWords | TheOldWordsComeBack | ItStopsAndKeepsTheWords

pure def listeningThen(what: WhileItListens): ListeningThen =
  if (what == NothingHappens) ItListensOn
  else if (what == ReturnIsPressed) ItSendsTheLastWords
  else if (what == EscapeIsPressed) TheOldWordsComeBack
  else ItStopsAndKeepsTheWords

pure def microphoneIsOffered(aCallRuns: bool): bool =
  not(aCallRuns)

pure def lawNoCallIsEverWrittenDownByTheBar(what: WhileItListens): bool =
  not(microphoneIsOffered(true)) and (what == ACallBegins implies listeningThen(what) != ItListensOn)

pure def lawOnlyReturnSendsAnything(what: WhileItListens): bool =
  listeningThen(what) == ItSendsTheLastWords iff what == ReturnIsPressed
```

### Go is the only yes, and Stop is there before the first ring

Return is the whole of it. The name and the number stand there at once, with what Bluebox will say first and [what time it is at the other end](../policy/), and it dials three seconds later. Between nine at night and eight in the morning there it waits ten seconds, and when the number is in another country it says that the call may cost extra. Stop is there all the time and in the same place. Stop, Escape or a changed word within these seconds means that nobody is called, and the words are still in the bar. Trying again after a trouble is a new Go with its own three seconds. Somebody who was sent to buy minutes and comes back with some is asked right there whether to call now. No second question comes, unless the person switched on "Ask me before each call". Two presses, a lost answer or a new start of the program never make a second call out of one Go.

```quint
import policy as Policy from "../policy"

type AfterGo = ItDials | NobodyIsCalled | StillCounting

pure val secondsSinceGoValues = Set(0, 2, 3, 9, 10)

pure def afterGo(secondsSinceGo: int, isNight: bool, stopped: bool, wordsChanged: bool): AfterGo =
  if (stopped or wordsChanged) NobodyIsCalled
  else if (secondsSinceGo < Policy::secondsToStop(isNight)) StillCounting
  else ItDials

pure def lawStopInTimeCallsNobody(secondsSinceGo: int, isNight: bool, wordsChanged: bool): bool =
  afterGo(secondsSinceGo, isNight, true, wordsChanged) == NobodyIsCalled

pure def lawAtNightThereIsMoreTimeToStop(wordsChanged: bool): bool =
  afterGo(9, true, false, wordsChanged) != ItDials

pure def lawNothingElseIsNeededAfterGo(secondsSinceGo: int, isNight: bool): bool =
  secondsSinceGo >= Policy::secondsToStop(isNight) implies afterGo(secondsSinceGo, isNight, false, false) == ItDials
```

### A Go is good for two minutes

Between Return and the ring the program may be starting, the Mac may be put to sleep, or the lid may be closed. Up to two minutes later the three seconds still run, and then it dials. After that perhaps nobody is at the Mac any more, so nobody is called: "This one was still waiting. It took a while, so nobody was called.", with "Call now". The same holds for a wish in the line, counted from the last moment the line was taken.

Nothing but a press is a Go. When the program starts again while a trouble or a question stands on the page, it stays there and is not answered by itself. When the set-up finds nothing left to do, only a Go that led there goes on. Whoever came from "Sign in" or from the menu is asked: "Everything is ready. Call now?"

```quint
type AfterAPause = TheThreeSecondsRun | APressIsNeeded

pure val goIsGoodForSeconds = 120
pure val secondsSinceThePressValues = Set(0, 3, 119, 120, 121, 28800)

pure def afterAPause(secondsSinceThePress: int, wasAGo: bool, somethingStandsOpen: bool): AfterAPause =
  if (wasAGo and not(somethingStandsOpen) and secondsSinceThePress <= goIsGoodForSeconds) TheThreeSecondsRun
  else APressIsNeeded

pure def lawNobodyIsCalledWithoutAFreshGo(secondsSinceThePress: int, wasAGo: bool, somethingStandsOpen: bool): bool =
  (secondsSinceThePress > goIsGoodForSeconds or not(wasAGo) or somethingStandsOpen) implies
    afterAPause(secondsSinceThePress, wasAGo, somethingStandsOpen) == APressIsNeeded
```

### What is written during a call waits behind it

One iPhone makes one call at a time. A wish that is sent during a call stands below it as the next one and goes out by itself five seconds after the line is free, so that the answer before can be read. It gets its own three seconds. It is counted and called from its own line and never touches the bar, so whoever writes there goes on writing. Only the small panel would disappear under the words of the person: while it is open the next one waits, and says so. When a waiting one needs the person, for example because there are two places with that name, its line says what for and has the button for it. A saved one or an old call that is pressed during a call waits in the same line.

Stop means all of it: the waiting ones are not called, and the first of them comes back into the bar. When something is written there already, they stay in their line and wait for a press.

What still waited when the app ended is never sent by the next start, because that could be the next morning. The first one stands in the bar then, under "This one was still waiting.", and only Return sends it. When the app ran on and two minutes went by on a free line, it waits for a press as well.

```quint
type WaitingWish = ItIsCalled | ItWaitsInItsLine | ItWaitsForThePerson

pure val restSeconds = 5
pure val secondsSinceTheLineIsFreeValues = Set(0, 4, 5, 60, 120, 121, 28800)

pure def waitingWish(lineIsFree: bool, secondsSinceTheLineIsFree: int, panelIsOpen: bool, needsThePerson: bool, wasStopped: bool, appWasStartedAgain: bool): WaitingWish =
  if (appWasStartedAgain or wasStopped or needsThePerson or secondsSinceTheLineIsFree > goIsGoodForSeconds) ItWaitsForThePerson
  else if (not(lineIsFree) or secondsSinceTheLineIsFree < restSeconds or panelIsOpen) ItWaitsInItsLine
  else ItIsCalled

pure def lawAStartCallsNobody(lineIsFree: bool, secondsSinceTheLineIsFree: int, panelIsOpen: bool, needsThePerson: bool, wasStopped: bool): bool =
  waitingWish(lineIsFree, secondsSinceTheLineIsFree, panelIsOpen, needsThePerson, wasStopped, true) == ItWaitsForThePerson

pure def lawAnOldGoCallsNobody(lineIsFree: bool, secondsSinceTheLineIsFree: int, panelIsOpen: bool, needsThePerson: bool, wasStopped: bool, appWasStartedAgain: bool): bool =
  secondsSinceTheLineIsFree > goIsGoodForSeconds implies
    waitingWish(lineIsFree, secondsSinceTheLineIsFree, panelIsOpen, needsThePerson, wasStopped, appWasStartedAgain) == ItWaitsForThePerson

pure def lawTheNextCallNeverBeginsBesideAnother(secondsSinceTheLineIsFree: int, panelIsOpen: bool, needsThePerson: bool, wasStopped: bool, appWasStartedAgain: bool): bool =
  waitingWish(false, secondsSinceTheLineIsFree, panelIsOpen, needsThePerson, wasStopped, appWasStartedAgain) != ItIsCalled
```

### If you can't see the call, the pill is there

While the window can be seen, the call is in the window. Closing it, hiding it, putting it into the Dock, another desktop or another window over it never ends a call: then a pill stands at the top of the screen with the name, the time, the end of what is being said and a red button. Made wide, it shows every word and has a line for the next wish. When the call is over the pill becomes the answer. When a hang-up was not proved, the same place says that the person has to look at the iPhone. Panel, pill and answer are one body and never two.

What needs the person comes to the same place, also when the panel was never open: why nobody was called, which one of two is meant, a question back, a wish that can't be done. It never takes the keyboard away from another app. The set-up fills the window, so a call that runs behind it has the pill, too.

The panel never comes over a call, and not over an answer that nobody has read. The shortcut shows such an answer first, and only the next press opens an empty bar. When an answer has to make room for the next call, it stays new, a notice tells of it, and it comes back after "Done" on the next one.

```quint
type Floats = NothingFloats | ThePanel | ThePill | TheCard

pure def floats(windowIsSeen: bool, panelIsOpen: bool, someoneIsCalled: bool, someoneMustLook: bool, answerIsShown: bool, needsThePerson: bool): Floats =
  if (windowIsSeen) NothingFloats
  else if (someoneMustLook) TheCard
  else if (someoneIsCalled) ThePill
  else if (answerIsShown) TheCard
  else if (panelIsOpen) ThePanel
  else if (needsThePerson) TheCard
  else NothingFloats

pure def lawACallIsAlwaysSeenSomewhere(windowIsSeen: bool, panelIsOpen: bool, answerIsShown: bool, needsThePerson: bool): bool =
  windowIsSeen or floats(windowIsSeen, panelIsOpen, true, false, answerIsShown, needsThePerson) == ThePill

pure def lawAnOpenLineIsNeverHiddenByThePanel(panelIsOpen: bool, someoneIsCalled: bool, answerIsShown: bool, needsThePerson: bool): bool =
  floats(false, panelIsOpen, someoneIsCalled, true, answerIsShown, needsThePerson) == TheCard

pure def lawWhatNeedsThePersonIsNeverSilent(panelIsOpen: bool, someoneIsCalled: bool, someoneMustLook: bool, answerIsShown: bool): bool =
  floats(false, panelIsOpen, someoneIsCalled, someoneMustLook, answerIsShown, true) != NothingFloats
```

### Every other door only fills in the bar

Words can come from elsewhere: a mission typed in Spotlight or the Shortcuts app, a text selected in another app, a dropped or pasted number, contact card or screenshot, a file on the icon in the Dock. All of them only put words into the bar, in front of the person. Nobody is called until the person presses Return there, because macOS can run such actions by itself, at a time of day or when a file appears. Pictures and cards are read on this Mac and not kept. The clipboard is only read when the person presses Paste. Spotlight gets the names of saved ones and nothing else, because everybody at this Mac can read it.

```quint
type DoorKind = TheBarItself | AnotherDoor

pure def doorMayCall(door: DoorKind, personPressedReturn: bool): bool =
  door == TheBarItself and personPressedReturn

pure def lawNoOtherDoorCallsAnybody(personPressedReturn: bool): bool =
  not(doorMayCall(AnotherDoor, personPressedReturn))
```

## Story: See and manage everything without the website

> As a person who uses the app, I want to see every past call with every word, pick or make a voice, and change or delete everything that Bluebox knows about me, so that I never have to go anywhere else, except to pay.

### What was deleted can come back for a few seconds

One call, one number, one saved one, the own voice or the account on this Mac goes at once and without a question. For 6.5 seconds "Undo" brings it back. Only then the program forgets it for ever, or earlier when something else is deleted or the app quits. All calls and everything can't come back, so those two buttons must be held for one and a half seconds, and they do nothing while somebody is on the line.

```quint
type DeletedThing = OneThing | AllOfThem

pure val tenthsToUndo = 65
pure val tenthsToHold = 15
pure val tenthsHeldValues = Set(0, 14, 15, 64, 65)
pure val tenthsSinceValues = Set(0, 14, 15, 64, 65)

pure def isGoneForGood(what: DeletedThing, tenthsHeld: int, tenthsSince: int, onTheLine: bool): bool =
  if (what == OneThing) tenthsSince >= tenthsToUndo
  else tenthsHeld >= tenthsToHold and not(onTheLine)

pure def lawAShortPressNeverDeletesAll(tenthsHeld: int, tenthsSince: int, onTheLine: bool): bool =
  tenthsHeld < tenthsToHold implies not(isGoneForGood(AllOfThem, tenthsHeld, tenthsSince, onTheLine))

pure def lawAllStaysDuringACall(tenthsHeld: int, tenthsSince: int): bool =
  not(isGoneForGood(AllOfThem, tenthsHeld, tenthsSince, true))
```

### During a call the voices are silent, and the account stays

A call hears every sound of this Mac and has its microphone. So from Go on no voice is played and none is recorded, and a recording that runs is stopped. It also stops when the person leaves the page or can't see it any more. Signing out and the set-up wait for the end of the call.

```quint
type BesideTheCall = PlaysAVoice | RecordsAVoice | SignsOut | GoesOnWithTheSetUp

pure def mayBegin(what: BesideTheCall, aCallRuns: bool): bool =
  not(aCallRuns)

pure def recordingGoesOn(aCallRuns: bool, pageIsSeen: bool): bool =
  not(aCallRuns) and pageIsSeen

pure def lawACallHearsNothingElseOfThisMac(what: BesideTheCall, pageIsSeen: bool): bool =
  not(mayBegin(what, true)) and not(recordingGoesOn(true, pageIsSeen))

pure def lawNobodyIsRecordedOnAPageThatNobodySees(aCallRuns: bool): bool =
  not(recordingGoesOn(aCallRuns, false))
```

### A wish that still runs is no past call

Calls shows only what is over. A wish with several places is not in the list before the last one, so nobody reads "Nobody picked up." after the first, and nobody can delete a wish whose answer is still to come. Every answer has the same four things, at Home and in Calls: call again, copy the answer, copy every word, delete.

```quint
pure val placesToComeValues = Set(0, 1, 4)

pure def standsInCalls(placesToCome: int, aCallRuns: bool): bool =
  placesToCome <= 0 and not(aCallRuns)

pure def lawNobodyReadsAnEndingBeforeTheLastPlace(placesToCome: int, aCallRuns: bool): bool =
  placesToCome > 0 implies not(standsInCalls(placesToCome, aCallRuns))

pure def lawNoRunningCallCanBeDeletedInCalls(placesToCome: int): bool =
  not(standsInCalls(placesToCome, true))
```

### What belongs to this Mac stays on this Mac

The shortcut, the sound and whether Bluebox starts with the Mac are kept beside the wish in the data folder, readable only for the person. When another app holds the keys of the shortcut for itself, Bluebox says so and offers others that are free. An app that shares them without holding them can't be seen. Saved numbers, saved ones, the name and "Ask me before each call" belong to the program, so the pages and the commands see the same. A number that can't be known, such as the minutes left without internet, is left out and never shown as zero.

```quint
type MacSetting = TheShortcut | TheSounds | StartsWithTheMac | SavedNumbers | SavedWishes | TheName | AskMeBeforeEachCall
type KeptBy = KeptOnThisMacOnly | KeptByTheProgram
type ShownNumber = ShownAsItIs | LeftOut

pure def keptBy(setting: MacSetting): KeptBy =
  if (setting == TheShortcut or setting == TheSounds or setting == StartsWithTheMac) KeptOnThisMacOnly else KeptByTheProgram

pure def shownNumber(isKnown: bool): ShownNumber =
  if (isKnown) ShownAsItIs else LeftOut

pure def lawPagesAndCommandsSeeTheSameNames(setting: MacSetting): bool =
  (setting == SavedNumbers or setting == SavedWishes or setting == TheName or setting == AskMeBeforeEachCall) implies keptBy(setting) == KeptByTheProgram

pure def lawANumberThatIsNotKnownIsNeverShown(isKnown: bool): bool =
  shownNumber(isKnown) == ShownAsItIs iff isKnown
```

### One switch lets Bluebox pick up, and it shows what the program says

"Pick up calls for me" switches [picking up](../call/pickup.md) on until midnight and off again. The switch shows what the program says and never the press alone. When the plan, the name of the person or a part on this Mac is missing, it goes back, and the sentence says why. While it is on, the row says until when, after how many rings and whose calls are taken. While it is off, the row says that it picks up as it was set last time, which at first is only numbers that are not in the Contacts, and, as long as it is true, that no real caller has tried it yet. Another time, other rings, other callers and what callers may be told are said to an AI agent. "Everything" under Delete switches it off as well.

```quint
type PickUpAnswer = TheProgramSaysOn | TheProgramSaysOff | TheProgramRefuses

pure def switchShowsOn(wasPressed: bool, answer: PickUpAnswer): bool =
  answer == TheProgramSaysOn

pure def lawAPressAloneNeverLooksLikeOn(wasPressed: bool, answer: PickUpAnswer): bool =
  answer != TheProgramSaysOn implies not(switchShowsOn(wasPressed, answer))
```

## Story: Get this Mac ready without Terminal

> As a person who never changed a setting like this, I want to be asked for one yes at a time, in plain words, and see each tick come by itself, so that I know what I allow and why.

### One step is open at a time

First the person says whom to call and what for, and the wish waits in the bar until the end. The examples there can only be meant for the person who presses them, and name nobody. Then come four steps: the account, the iPhone, speaking and listening, and pressing Call and End. Each one opens the place where the yes is given, looks twice a second, and ticks itself. While a window of another program is open, Bluebox's own window steps aside and a small one beside the other says what to do there. A step can lose its tick again. After the last tick Go is the only thing that dials. A person may do all this later: the wish and every tick stay, Go leads back to the step that is open, and Home says how many are left. Closing the window is the same as "Later".

```quint
type MacStep = AccountStep | IPhoneStep | SoundStep | PressingStep | MacIsReady

pure def macStep(account: bool, iPhone: bool, hasSound: bool, mayHear: bool, mayPress: bool): MacStep =
  if (not(account)) AccountStep
  else if (not(iPhone)) IPhoneStep
  else if (not(hasSound) or not(mayHear)) SoundStep
  else if (not(mayPress)) PressingStep
  else MacIsReady

pure def lawReadyMeansAllOfThem(account: bool, iPhone: bool, hasSound: bool, mayHear: bool, mayPress: bool): bool =
  macStep(account, iPhone, hasSound, mayHear, mayPress) == MacIsReady iff
    (account and iPhone and hasSound and mayHear and mayPress)
```

### The first call is free, and nobody is asked for a plan before it

The account step is done with a plan, or with the one free call that is still there. Its page says: "Your first call is free. Then $9.99 a month." The place of the minutes adds "(planned)" while the service says that nothing is for sale, and on the day it opens the word goes by itself. Until then the place of the minutes says "First call free.", the first page "Your first call is free. At most 3 minutes, and hold music counts.", and the own voice "Needs a plan". While the free call runs, "Free call, at most 3 minutes" stands beside the clock. After the call the answer is the headline, as always, and below everything that belongs to it stands one quiet line: "That was your free call. $9.99 a month." When nobody was reached, the line is: "That did not use up your free call. You have 2 tries left." When the free calls of the day are used up, or the free call is used, the app says so before the call, and the wish stays in the bar.

```quint
type AccountNow = NobodyIsSignedIn | NoPlanAndNoFreeCall | NoPlanButTheFreeCall | HasAPlan

pure def accountStepIsDone(account: AccountNow): bool =
  account == HasAPlan or account == NoPlanButTheFreeCall

pure def lawNobodyIsSentToThePlansBeforeTheFreeCall(account: AccountNow): bool =
  account == NoPlanButTheFreeCall implies accountStepIsDone(account)
```

### Wherever a person has to do something, there is a way on

No page of the set-up only waits for a person. A question that was not seen can be asked again after ten seconds, a list that was closed can be opened again, and "Later" is on every page. What failed twice offers help. Bluebox draws nothing that looks like a button of macOS and does nothing. It says before a password or a list comes what macOS will ask and what Bluebox does with it.

```quint
type WayOn = OnlyLater | LaterAndAskAgain | LaterAndHelp

pure val askAgainAfterSeconds = 10
pure val failsBeforeHelp = 2
pure val secondsSinceAskedValues = Set(0, 9, 10, 60)
pure val timesFailedValues = Set(0, 1, 2, 5)

pure def wayOn(secondsSinceAsked: int, timesFailed: int): WayOn =
  if (timesFailed >= failsBeforeHelp) LaterAndHelp
  else if (secondsSinceAsked >= askAgainAfterSeconds) LaterAndAskAgain
  else OnlyLater

pure def lawNobodyWaitsForAQuestionThatWasNotSeen(secondsSinceAsked: int, timesFailed: int): bool =
  secondsSinceAsked >= askAgainAfterSeconds implies wayOn(secondsSinceAsked, timesFailed) != OnlyLater

pure def lawWhatFailedTwiceOffersHelp(secondsSinceAsked: int, timesFailed: int): bool =
  timesFailed >= failsBeforeHelp implies wayOn(secondsSinceAsked, timesFailed) == LaterAndHelp
```

### A word of the person is believed until the first call

macOS does not always say whether the switch on the iPhone is on. Then the person says it, and Bluebox says that it can't see it. The first call that goes out proves it. When that call does not find the iPhone, the step opens again, with the wish.

```quint
type IPhoneTick = ProvenTick | BelievedTick | NoTick

pure def iPhoneTick(macSaysSo: bool, personSaysSo: bool, aCallWentOut: bool, aCallFoundNone: bool): IPhoneTick =
  if (macSaysSo or aCallWentOut) ProvenTick
  else if (personSaysSo and not(aCallFoundNone)) BelievedTick
  else NoTick

pure def lawAFailedCallTakesTheWordBack(personSaysSo: bool): bool =
  iPhoneTick(false, personSaysSo, false, true) == NoTick
```

#### How the app sees each step

- The account: the program says who is signed in and with which plan.
- The iPhone: Apple has no public way to read "Calls from iPhone". The app asks the part of macOS that makes calls, `TUCallCapabilities`. When a later macOS does not answer, the person says it themselves.
- The sound: the list of sound devices has "Bluebox Sound", or "BlackHole 2ch". A Bluebox sound that is older or damaged opens this step again. Its rules are in [The Bluebox Sound](sound.md). Bluebox does not read the real microphone in a call, so nobody is asked for it here. It is asked for when somebody speaks a wish or records a voice.
- Hearing: the app reads the answer that macOS keeps for recording the sound of this Mac. Then it whispers something too soft for an ear and lets the listener of the calls hear it.
- Pressing Call and End: macOS keeps this yes for the name "Bluebox", and the program asks its helper if it may.

### The app brings its own parts and keeps the yes that a person gave

The app puts its listener, its helper and its sound router into the data folder, where the program looks for them. macOS ties a yes to the exact helper it was given for, so a helper that is there and new enough stays. Only a missing, broken or older one is replaced.

A helper that the install line builds anew cannot use the old yes, so the install takes that one back and macOS asks afresh. That counts for somebody who took Bluebox off and comes back later, too: the old yes outlives the uninstall. The yes belongs to the account of the person on this Mac and not to a folder. So only the Bluebox in the real home folder takes it back, and never one that somebody tries in another folder, whatever the computer was told about where its home is.

```quint
pure val thereValues = Set(-1, 0, 1, 2, 3)
pure val broughtValues = Set(1, 2)

pure def helperIsReplaced(there: int, brought: int): bool =
  there < brought

pure def lawAHelperThatIsNewEnoughKeepsItsYes(there: int, brought: int): bool =
  there >= brought implies not(helperIsReplaced(there, brought))

pure def takesTheOldYesBack(isBuiltAnew: bool, standsInTheRealHome: bool): bool =
  isBuiltAnew and standsInTheRealHome

pure def lawATrialTakesNoYesAway(isBuiltAnew: bool): bool =
  not(takesTheOldYesBack(isBuiltAnew, false))
```

#### Can macOS do it without BlackHole? Read on December 30 and 31, 2026

Hearing: yes, and Bluebox does. Speaking: only with a part of our own, [The Bluebox Sound](sound.md). It is built, but was not yet heard in a real call. Until then BlackHole 2ch is still offered.

- A process tap only takes sound out of a program. Apple's [sample](https://developer.apple.com/documentation/coreaudio/capturing-system-audio-with-core-audio-taps) uses it "as an input in a HAL aggregate device, just like a microphone", and says that a tap can be public, "visible to all users". In theory Bluebox could tap its own voice, put the tap into a public aggregate device and make that the microphone. Three things speak against relying on it. Apple says that the program which records from such a device needs the yes for recording system audio, and in a call that program is Apple's own `avconferenced`. macOS turns down other programs during a call, and nobody says whether a tap gets the sound before or after that. [One developer](https://github.com/mickdarling/hailing-station/issues/1094) tried it in two FaceTime calls: the device was in the list, and the other person heard nothing. It was not tried here.
- Apple does have a way to speak into another app's microphone, [microphone injection](https://developer.apple.com/documentation/avfaudio/avaudiosession/microphoneinjectionmode), from iOS 18.2 on. The header in Xcode 27.3 marks it as not available on macOS, and it is meant for people who speak with the help of a device.
- A microphone that other programs can choose needs a driver. Apple's word from [WWDC 2021](https://developer.apple.com/videos/play/wwdc2021/10190/): "If a virtual audio driver or device is all that is needed, the audio server plug-in driver model should continue to be used." Drivers with AudioDriverKit get no entitlement for this. Apple's [sample](https://developer.apple.com/documentation/coreaudio/creating-an-audio-server-driver-plug-in) is such a plug-in, installed in `/Library/Audio/Plug-Ins/HAL` with a restart.
- [BlackHole](https://github.com/ExistentialAudio/BlackHole) is GPL-3.0, and its makers ask for a license from every project that is not. Its ready-made installers are "All rights reserved" since June 18, 2026. So the app does not carry it and opens the maker's own page.

#### What is missing until a stranger can download it

`apps/mac/scripts/build.sh` makes the app and a disk image without any key. On another Mac, macOS refuses to open them. The owner must sign with a Developer ID certificate, send the image to Apple for notarising and staple the answer. The three names `dev.bluebox.mac`, `dev.bluebox.helper` and `dev.bluebox.listener` must be final before the first signed copy, because macOS ties every yes to them. Not there yet: updates by themselves, and a build for Intel Macs, which needs an Intel Mac.
