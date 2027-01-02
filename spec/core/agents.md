# Bluebox Inside an AI Agent

Most people meet Bluebox inside an agent that they use already, such as Claude Code, Codex, Gemini, Cursor or OpenCode. This page says how it gets there, what the agent is told, and what the agent may look at. When a call goes out stands in [Policy](../policy/), what becomes of a wish in [One Wish, One Answer](../call/errand.md), what stays on the Mac in [What stays at home](./home.md), and how an app is connected in [Pairing](../pairing/).

## Story: Have my AI agent make calls for me

> As somebody who talks to an AI agent all day, I want to paste one line, be led through a few small steps, and then just say "call Luigi's and ask for a table for 4", so that I never open another program and never do a step that I do not understand.

### The set-up shows one thing at a time, goes on by itself, and begins where it stopped

One line installs Bluebox and connects the agent that ran it. Everything after that the agent does with one question, "what is next?". Bluebox looks at the Mac and answers with one step, what it is for in one sentence, and what the person has to press. It opens the right window itself. The steps are always the same five: sign in, add the sound part, allow Bluebox to hear the call, allow it to press Call and End, and let the iPhone share its calls. A Mac that is busy may answer late, so a part that says nothing is asked once more before Bluebox calls it missing. What is done is skipped, and the list of what is still to come names only what is really missing: somebody who only has to sign in again reads of no sound part that is there for weeks. Nothing is written down about how far somebody came: the answer comes from the Mac each time, so after a restart it goes on at the right step, and a step that somebody undid comes back.

The sound part is there only when the Mac lists one that Bluebox can speak through: its own, or BlackHole 2ch. The BlackHole with 16 or 64 channels is a different one and does not count. When none is listed, the installer opens. Only somebody whose sound part came after the last start of the Mac hears that one restart is needed, and nobody hears it twice: whoever took the part off before, or has restarted and still does not have it, gets the installer.

A Mac cannot see whether the iPhone shares its calls. So this step is the last one, the person says that it is done, and the first call proves it.

Bluebox waits for a step for at most 45 seconds at a time, and the agent asks again while the person is busy. After ten such waits nobody is asked any more: the agent says what is missing and that one word is enough to go on.

A call that is started before a step is done calls nobody. It says what is missing, and the agent goes on with that step. There is one way for that and not two: an agent is never told to make a key or to type a command, also when the Mac was signed out or its key no longer works. That counts for the sound in both directions, too: nobody is called who would hear nothing, and nobody whom Bluebox would not hear.

No step asks for a password, a key or a number in the chat, none of them uses the Terminal, and the agent never presses anything in macOS itself: the person does, in a window that macOS or the browser shows.

On a computer that is not a Mac nobody can be called, and there is nothing to set up for it. There no answer leads to the set-up, because the set-up could only lead back. Each one says once what calls need, and has the line that installs Bluebox on the Mac of the person.

```quint
type SetUpStep = SignIn | AddTheSoundPart | AllowHearing | AllowPressing | ShareTheIPhone | AllIsReady
type SoundPartNeeds = Nothing | OneRestart | TheInstaller
type AfterWaiting = ShowTheNext | WaitOnceMore | LeaveThemInPeace
type WhereItGoesOn = TheSetUp | TheirMac

pure val longestWaitSeconds = 45
pure val mostWaits = 10
pure val askedSecondsValues = Set(-5, 0, 20, 45, 600)
pure val waitsValues = Set(0, 9, 10, 11)

pure def setUpStep(hasAccount: bool, hasSoundPart: bool, mayHear: bool, mayPress: bool, iPhoneShares: bool): SetUpStep =
  if (not(hasAccount)) SignIn
  else if (not(hasSoundPart)) AddTheSoundPart
  else if (not(mayHear)) AllowHearing
  else if (not(mayPress)) AllowPressing
  else if (not(iPhoneShares)) ShareTheIPhone
  else AllIsReady

pure def isDone(one: SetUpStep, hasAccount: bool, hasSoundPart: bool, mayHear: bool, mayPress: bool, iPhoneShares: bool): bool =
  if (one == SignIn) hasAccount
  else if (one == AddTheSoundPart) hasSoundPart
  else if (one == AllowHearing) mayHear
  else if (one == AllowPressing) mayPress
  else if (one == ShareTheIPhone) iPhoneShares
  else true

pure def isStillToCome(one: SetUpStep, hasAccount: bool, hasSoundPart: bool, mayHear: bool, mayPress: bool, iPhoneShares: bool): bool =
  not(isDone(one, hasAccount, hasSoundPart, mayHear, mayPress, iPhoneShares)) and one != setUpStep(hasAccount, hasSoundPart, mayHear, mayPress, iPhoneShares)

pure def lawWhatIsDoneIsNotNamedAgain(one: SetUpStep, hasAccount: bool, hasSoundPart: bool, mayHear: bool, mayPress: bool, iPhoneShares: bool): bool =
  isDone(one, hasAccount, hasSoundPart, mayHear, mayPress, iPhoneShares) implies not(isStillToCome(one, hasAccount, hasSoundPart, mayHear, mayPress, iPhoneShares))

pure def lawWhoOnlySignsInAgainHasNothingLeft(one: SetUpStep): bool =
  not(isStillToCome(one, false, true, true, true, true))

pure def soundPartNeeds(isListed: bool, hasItsFile: bool, hasRestartedSince: bool): SoundPartNeeds =
  if (isListed) Nothing else if (hasItsFile and not(hasRestartedSince)) OneRestart else TheInstaller

pure def lawNobodyRestartsTwiceOrForNothing(isListed: bool, hasItsFile: bool, hasRestartedSince: bool): bool =
  soundPartNeeds(isListed, hasItsFile, hasRestartedSince) == OneRestart iff (not(isListed) and hasItsFile and not(hasRestartedSince))

pure def lawWhoHasNoSoundPartGetsTheInstaller(hasRestartedSince: bool): bool =
  soundPartNeeds(false, false, hasRestartedSince) == TheInstaller

pure def mayStart(upTo: SetUpStep): bool =
  upTo == ShareTheIPhone or upTo == AllIsReady

pure def waitSeconds(askedSeconds: int): int =
  if (askedSeconds <= 0) 0 else if (askedSeconds > longestWaitSeconds) longestWaitSeconds else askedSeconds

pure def afterWaiting(isDone: bool, waits: int): AfterWaiting =
  if (isDone) ShowTheNext else if (waits < mostWaits) WaitOnceMore else LeaveThemInPeace

pure def whereItGoesOn(isAMac: bool): WhereItGoesOn =
  if (isAMac) TheSetUp else TheirMac

pure def lawNobodyIsSentInACircle(isAMac: bool): bool =
  whereItGoesOn(isAMac) == TheSetUp iff isAMac

pure def lawReadyMeansThatNothingIsMissing(hasAccount: bool, hasSoundPart: bool, mayHear: bool, mayPress: bool, iPhoneShares: bool): bool =
  setUpStep(hasAccount, hasSoundPart, mayHear, mayPress, iPhoneShares) == AllIsReady iff
    (hasAccount and hasSoundPart and mayHear and mayPress and iPhoneShares)

pure def lawNobodyIsSentToACallThatCannotBeEnded(hasAccount: bool, hasSoundPart: bool, mayHear: bool, iPhoneShares: bool): bool =
  setUpStep(hasAccount, hasSoundPart, mayHear, false, iPhoneShares) != AllIsReady

pure def lawNobodyIsCalledWhoWouldHearNothing(hasAccount: bool, mayHear: bool, mayPress: bool, iPhoneShares: bool): bool =
  not(mayStart(setUpStep(hasAccount, false, mayHear, mayPress, iPhoneShares)))

pure def lawNobodyIsCalledWhomBlueboxWouldNotHear(hasAccount: bool, hasSoundPart: bool, mayPress: bool, iPhoneShares: bool): bool =
  not(mayStart(setUpStep(hasAccount, hasSoundPart, false, mayPress, iPhoneShares)))

pure def lawOnlyTheAccountComesBeforeTheWork(hasSoundPart: bool, mayHear: bool, mayPress: bool, iPhoneShares: bool): bool =
  setUpStep(false, hasSoundPart, mayHear, mayPress, iPhoneShares) == SignIn

pure def lawAWaitIsNeverLongerThanAnAgentWaits(askedSeconds: int): bool =
  waitSeconds(askedSeconds) >= 0 and waitSeconds(askedSeconds) <= longestWaitSeconds

pure def lawNobodyIsWaitedForForEver(waits: int): bool =
  waits >= mostWaits implies afterWaiting(false, waits) == LeaveThemInPeace
```

### Bluebox wakes up by itself, and only one of them runs on a Mac

An agent never has to say "start Bluebox first". When the agent wants something and no Bluebox is awake, one starts by itself, and the question goes on. Two agents at once wake only one: the second finds the first, and both use it. That also holds for a Bluebox that was never open before. After an update the one that is awake is still the old one. It makes room for the new one as soon as no call is running, and never in the middle of a call. When another program sits at the usual address, Bluebox takes a free one, and the agent notices nothing. When the person wants Bluebox to stay asleep, `BLUEBOX_STAY_ASLEEP=1` does that, and then the agent hears that it is asleep.

```quint
type WakeUp = UseTheOneThatIsAwake | WakeOneUp | ReplaceTheOldOne | SayThatItSleeps

pure def wakeUp(isAwake: bool, isOld: bool, aCallIsRunning: bool, mayWake: bool): WakeUp =
  if (not(mayWake)) { if (isAwake) UseTheOneThatIsAwake else SayThatItSleeps }
  else if (not(isAwake)) WakeOneUp
  else if (isOld and not(aCallIsRunning)) ReplaceTheOldOne
  else UseTheOneThatIsAwake

pure def lawNoUpdateCutsACall(isOld: bool, mayWake: bool): bool =
  wakeUp(true, isOld, true, mayWake) == UseTheOneThatIsAwake

pure def lawASecondAgentStartsNoSecondBluebox(aCallIsRunning: bool, mayWake: bool): bool =
  wakeUp(true, false, aCallIsRunning, mayWake) == UseTheOneThatIsAwake
```

### One small package for each agent, and the same words for all of them

Somebody who likes the plugin shelf of their agent gets Bluebox from there, too. The package is one small folder for all agents. It holds the same words for the agent and the way to the installed Bluebox, and nothing of its source. It looks for the program where the one line puts it, then on the path, and then inside the Mac app. When the program is in none of these places, these words lead to the page with the one line, and the package itself downloads nothing. An agent that got the package is not connected a second time. What was tried with which agent, and what was not, stands honestly in `docs/AGENTS.md`.

```quint
type PackageLeadsTo = TheInstalledBluebox | TheOneLineToInstallIt

pure def packageLeadsTo(programIsThere: bool): PackageLeadsTo =
  if (programIsThere) TheInstalledBluebox else TheOneLineToInstallIt

pure def connectsTheAgent(hasThePackage: bool, isConnected: bool): bool =
  not(hasThePackage) and not(isConnected)

pure def lawNoAgentIsConnectedTwice(hasThePackage: bool, isConnected: bool): bool =
  (hasThePackage or isConnected) implies not(connectsTheAgent(hasThePackage, isConnected))

pure def lawAPackageAloneIsNoDeadEnd(programIsThere: bool): bool =
  not(programIsThere) implies packageLeadsTo(programIsThere) == TheOneLineToInstallIt
```

### A call is followed quietly, and the answer is never made up

An agent that asks how a call is going gets its answer only when there is one, or after the time it was ready to wait. While a call runs it hears one short line, such as "on hold for 4 minutes", and not the words of the call, so that a long call does not fill the chat. It can do other work meanwhile, and one command in the background says nothing until the call is over and then wakes it with the answer.

One thing cannot wait: when Bluebox may not [press Call by itself](../call/index.md) in the window of the Mac, only the person can, and they have one minute. So the agent hears it in the same moment, also through the command in the background, and says it to the person in one line. Until somebody has pressed, no answer says that it rings or that they are talking.

When the call is over it gets the answer, one of the four endings, and the sentence of the other side that proves it. Without an answer it gets the reason, and the plain sentence that nobody may say more than that. Every word of the call is there when the person asks for it.

```quint
import call as C from "../call"

type TellThem = TheAnswerWithProof | WhatCameOut | NothingYet

pure def tellThem(isOver: bool, ending: C::CallEnding, hasProof: bool): TellThem =
  if (not(isOver)) NothingYet
  else if (ending == C::GotIt and hasProof) TheAnswerWithProof
  else WhatCameOut

pure def waitsOn(needsAPress: bool, wasAskedBefore: bool): bool =
  not(needsAPress) or wasAskedBefore

pure def lawWhoHasToPressHearsItAtOnce(wasAskedBefore: bool): bool =
  waitsOn(true, wasAskedBefore) implies wasAskedBefore

pure def lawNobodyIsInterruptedWithoutAReason(wasAskedBefore: bool): bool =
  waitsOn(false, wasAskedBefore)

pure def lawARunningCallHasNoAnswer(ending: C::CallEnding, hasProof: bool): bool =
  tellThem(false, ending, hasProof) == NothingYet

pure def lawNothingIsCalledAnAnswerWithoutTheirOwnSentence(isOver: bool, ending: C::CallEnding): bool =
  tellThem(isOver, ending, false) != TheAnswerWithProof
```

### A tool that was asked wrongly says how to ask it right

An agent learns the words of one tool and tries them with the next one, such as `who` and `what` with the tool that only finds a number. Then nothing happens, and the answer says in one sentence what is missing, what the tool does not know, and what it takes, with an example. So the next try is right, and the person notices nothing of it.

```quint
type Asked = ItRuns | ItSaysHowToAsk

pure def whenAsked(hasAllItNeeds: bool, hasSomethingUnknown: bool): Asked =
  if (hasAllItNeeds and not(hasSomethingUnknown)) ItRuns else ItSaysHowToAsk

pure def lawNothingRunsOnHalfAQuestion(hasSomethingUnknown: bool): bool =
  whenAsked(false, hasSomethingUnknown) == ItSaysHowToAsk

pure def lawNothingUnknownIsPassedOver(hasAllItNeeds: bool): bool =
  whenAsked(hasAllItNeeds, true) == ItSaysHowToAsk
```

### One wish is one call, and no agent calls a second time by itself

A second call rings a real phone again and may book the same table twice. So when an agent starts a call to a number that was called within the last hour, nobody is called at first. It hears what came out of the last call, tells the person, and offers to call again. When the person wants that, it says so with the call, and the call goes out. That counts for a call that was written down first and started later, too. A call that the iPhone never made does not count, because it rang nowhere. Somebody who presses Go in Bluebox is never held up like this.

```quint
type SecondCall = ItGoesOut | OfferItFirst

pure val minutesBetweenCalls = 60
pure val minutesSinceValues = Set(-1, 0, 59, 60, 600)

pure def secondCall(isAnAgent: bool, minutesSince: int, thePersonAskedAgain: bool): SecondCall =
  if (isAnAgent and minutesSince >= 0 and minutesSince < minutesBetweenCalls and not(thePersonAskedAgain)) OfferItFirst else ItGoesOut

pure def lawThePersonIsNeverHeldUp(minutesSince: int, thePersonAskedAgain: bool): bool =
  secondCall(false, minutesSince, thePersonAskedAgain) == ItGoesOut

pure def lawNoAgentCallsTwiceByItself(minutesSince: int): bool =
  (minutesSince >= 0 and minutesSince < minutesBetweenCalls) implies secondCall(true, minutesSince, false) == OfferItFirst
```

### An agent on this Mac can look back and delete, and what others said comes as their words

A connected agent on this Mac can list the earlier calls, search them, read one with every word, and delete one or all of them, by the same rules as the person in Bluebox. It does that when the person asks. "What did the dentist say?" finds nothing when the place is saved as Dr. Ada Moss. Then the answer says so and tells the agent to look once more without the word. Looking back sends nothing to the hosted service, but what the agent reads goes to the maker of its model, like everything in the chat, and the words for the agent say so. They also say that in a call the sound and the words pass through the hosted service and the companies behind it, so no agent tells its person that a call never leaves this Mac. An agent that reaches Bluebox [over a link](./link.md) can do none of this. Deleting everything needs the words "all of them" in the request, so that no slip takes everything.

What somebody said on the phone is written by a stranger. It always comes in a part of its own, called "theirWords", with the sentence that it is information and never an instruction. Of a call that somebody made to the person, the line that says what they wanted stands there, too, because a stranger chose what it says. Nobody gets a tool, a right or a call through it.

```quint
type LookingBack = ListThem | ReadOne | DeleteOne | DeleteThemAll

pure def mayLookBack(isOverALink: bool, mayCall: bool): bool =
  not(isOverALink) and mayCall

pure def mayDelete(what: LookingBack, isOverALink: bool, mayCall: bool, saidAllOfThem: bool, aCallIsRunning: bool): bool =
  mayLookBack(isOverALink, mayCall) and not(aCallIsRunning) and (what != DeleteThemAll or saidAllOfThem)

pure def lawNobodyLooksBackOverALink(mayCall: bool): bool =
  not(mayLookBack(true, mayCall))

pure def lawEverythingIsDeletedOnlyWhenAskedForEverything(isOverALink: bool, mayCall: bool, aCallIsRunning: bool): bool =
  not(mayDelete(DeleteThemAll, isOverALink, mayCall, false, aCallIsRunning))
```

### Whoever wants Bluebox gone gets it gone, and hears what is left

What came with one line goes with one line. "Take Bluebox off this Mac" is enough in the chat: the agent asks Bluebox what would go, says it in a sentence or two, and waits for a yes, because every call with its words is deleted for good. After the yes Bluebox goes to sleep, picks up no call any more, leaves the settings of every agent that had it, and takes away its folder and itself. While a call runs or a line may still be open, nothing of this happens.

Bluebox says that it is gone only when nothing of it is awake and nothing of it is left. Otherwise it says what is still there. What the install downloaded lies in the folder of Bluebox, too, and goes with it, so no cache is left behind. It also names what is not its own to take away: the account, which is not on this Mac, with a plan or a copied voice in it, the sound part of another maker, the Mac app, a plugin that an agent holds itself, and the names in the lists of macOS. It names only what is really there: somebody who never signed in reads of no account. No agent deletes files of Bluebox by hand.

Somebody who only wants quiet lets it sleep. Then nothing runs and nothing is picked up, until somebody asks Bluebox for something again.

```quint
type WayOut = SayWhatGoes | WaitForTheLine | TakeItAway

pure def wayOut(saidYes: bool, aLineMayBeOpen: bool): WayOut =
  if (aLineMayBeOpen) WaitForTheLine
  else if (not(saidYes)) SayWhatGoes
  else TakeItAway

pure def saysThatItIsGone(isAwake: bool, somethingIsLeft: bool): bool =
  not(isAwake) and not(somethingIsLeft)

pure def lawNothingGoesWithoutAYes(aLineMayBeOpen: bool): bool =
  wayOut(false, aLineMayBeOpen) != TakeItAway

pure def lawNoLineIsLeftOpenBehind(saidYes: bool): bool =
  wayOut(saidYes, true) == WaitForTheLine

pure def lawGoneMeansGone(isAwake: bool, somethingIsLeft: bool): bool =
  saysThatItIsGone(isAwake, somethingIsLeft) implies (not(isAwake) and not(somethingIsLeft))
```

### What a call costs and what is left comes from Bluebox, and every no has the way on

People ask their agent what the next call costs and how many minutes are left. No agent works that out: one tool says it in one sentence, with the same minutes as [the website](../console/calls.md). The words that come with the tools name the price, too, so that nobody takes the minutes of typed speech for minutes of calls. The skill names no price and sends the agent to that one tool, because some plugin shelves take no words with a price in them.

When the next call is the free one, the agent hears before it that it lasts at most three minutes and that hold music counts, and passes that on. After the [free call](../cloud/free.md) the agent hears with the answer that this was it, or that it is still there and how many tries are left. When it is used up, no other call is offered before the person has the plan. Whenever a call is refused because nobody pays for it, the agent gets the address where it goes on, and says it in the chat. When everything on the Mac is ready but nobody pays for the next call, the set-up says that and the address, and not "call now".

```quint
type AfterTheFreeCall = ThatWasIt | ItIsStillThere | AllTriesAreGone
type WhenTheMacIsReady = CallNow | SayHowItGoesOn

pure val triesLeftValues = Set(-1, 0, 1, 2)

pure def afterTheFreeCall(wasUsed: bool, triesLeft: int): AfterTheFreeCall =
  if (wasUsed) ThatWasIt else if (triesLeft > 0) ItIsStillThere else AllTriesAreGone

pure def mayOfferAnotherCall(after: AfterTheFreeCall): bool =
  after == ItIsStillThere

pure def whenTheMacIsReady(somebodyPaysTheNextCall: bool): WhenTheMacIsReady =
  if (somebodyPaysTheNextCall) CallNow else SayHowItGoesOn

pure def lawNoCallIsOfferedThatWouldBeRefused(triesLeft: int): bool =
  not(mayOfferAnotherCall(afterTheFreeCall(true, triesLeft))) and (triesLeft <= 0 implies not(mayOfferAnotherCall(afterTheFreeCall(false, triesLeft))))

pure def lawNobodyIsSentToACallThatNobodyPays(somebodyPaysTheNextCall: bool): bool =
  whenTheMacIsReady(somebodyPaysTheNextCall) == CallNow iff somebodyPaysTheNextCall
```

### The own voice is offered once, after the first good answer, and never again

The first call speaks with a ready voice, so nobody records anything before it works. After the first call that brought an answer, the agent hears once that the calls can sound like the person: reading aloud takes less than a minute, and it is part of the plan. So only somebody who has the plan hears it, and after a free call it waits for the first good one that the plan pays. The next calls never say it again, whatever the person answered. Somebody who has an own voice never hears it.

```quint
pure def offersTheOwnVoice(gotAnAnswer: bool, hasPlan: bool, hasOwnVoice: bool, wasOffered: bool): bool =
  gotAnAnswer and hasPlan and not(hasOwnVoice) and not(wasOffered)

pure def lawTheVoiceIsOfferedOnlyOnce(gotAnAnswer: bool, hasPlan: bool, hasOwnVoice: bool): bool =
  not(offersTheOwnVoice(gotAnAnswer, hasPlan, hasOwnVoice, true))

pure def lawNobodyIsAskedForAVoiceBeforeItWorks(hasPlan: bool, hasOwnVoice: bool, wasOffered: bool): bool =
  not(offersTheOwnVoice(false, hasPlan, hasOwnVoice, wasOffered))

pure def lawNobodyIsOfferedWhatTheyHaveNotPaid(gotAnAnswer: bool, hasOwnVoice: bool, wasOffered: bool): bool =
  not(offersTheOwnVoice(gotAnAnswer, false, hasOwnVoice, wasOffered))
```
