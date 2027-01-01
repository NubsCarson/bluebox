# Bluebox Inside an AI Agent

Most people meet Bluebox inside an agent that they use already, such as Claude Code, Codex, Gemini, Cursor or OpenCode. This page says how it gets there, what the agent is told, and what the agent may look at. When a call goes out stands in [Policy](../policy/), what becomes of a wish in [One Wish, One Answer](../call/errand.md), what stays on the Mac in [What stays at home](./home.md), and how an app is connected in [Pairing](../pairing/).

## Story: Have my AI agent make calls for me

> As somebody who talks to an AI agent all day, I want to paste one line, be led through a few small steps, and then just say "call Luigi's and ask for a table for 4", so that I never open another program and never do a step that I do not understand.

### The set-up shows one thing at a time, goes on by itself, and begins where it stopped

One line installs Bluebox and connects the agent that ran it. Everything after that the agent does with one question, "what is next?". Bluebox looks at the Mac and answers with one step, what it is for in one sentence, and what the person has to press. It opens the right window itself. The steps are always the same five: sign in, add the sound part, allow Bluebox to hear the call, allow it to press Call and End, and let the iPhone share its calls. What is done is skipped. Nothing is written down about how far somebody came: the answer comes from the Mac each time, so after a restart it goes on at the right step, and a step that somebody undid comes back.

A Mac cannot see whether the iPhone shares its calls. So this step is the last one, the person says that it is done, and the first call proves it.

Bluebox waits for a step for at most 45 seconds at a time, and the agent asks again while the person is busy. After ten such waits nobody is asked any more: the agent says what is missing and that one word is enough to go on.

A call that is started before a step is done calls nobody. It says what is missing, and the agent goes on with that step. That counts for the sound in both directions, too: nobody is called who would hear nothing, and nobody whom Bluebox would not hear.

No step asks for a password, a key or a number in the chat, none of them uses the Terminal, and the agent never presses anything in macOS itself: the person does, in a window that macOS or the browser shows.

```quint
type SetUpStep = SignIn | AddTheSoundPart | AllowHearing | AllowPressing | ShareTheIPhone | AllIsReady
type AfterWaiting = ShowTheNext | WaitOnceMore | LeaveThemInPeace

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

pure def mayStart(upTo: SetUpStep): bool =
  upTo == ShareTheIPhone or upTo == AllIsReady

pure def waitSeconds(askedSeconds: int): int =
  if (askedSeconds <= 0) 0 else if (askedSeconds > longestWaitSeconds) longestWaitSeconds else askedSeconds

pure def afterWaiting(isDone: bool, waits: int): AfterWaiting =
  if (isDone) ShowTheNext else if (waits < mostWaits) WaitOnceMore else LeaveThemInPeace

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

An agent never has to say "start Bluebox first". When the agent wants something and no Bluebox is awake, one starts by itself, and the question goes on. Two agents at once wake only one: the second finds the first, and both use it. After an update the one that is awake is still the old one. It makes room for the new one as soon as no call is running, and never in the middle of a call. When another program sits at the usual address, Bluebox takes a free one, and the agent notices nothing. When the person wants Bluebox to stay asleep, `BLUEBOX_STAY_ASLEEP=1` does that, and then the agent hears that it is asleep.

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

Somebody who likes the plugin shelf of their agent gets Bluebox from there, too. The package is one small folder for all agents. It holds the same words for the agent and the way to the installed Bluebox, and nothing of its source. When the program itself is not there yet, these words tell the agent to install it with the one line. An agent that got the package is not connected a second time. What was tried with which agent, and what was not, stands honestly in `docs/AGENTS.md`.

### A call is followed quietly, and the answer is never made up

An agent that asks how a call is going gets its answer only when there is one, or after the time it was ready to wait. While a call runs it hears one short line, such as "on hold for 4 minutes", and not the words of the call, so that a long call does not fill the chat. It can do other work meanwhile, and one command in the background says nothing until the call is over and then wakes it with the answer. When the call is over it gets the answer, one of the four endings, and the sentence of the other side that proves it. Without an answer it gets the reason, and the plain sentence that nobody may say more than that. Every word of the call is there when the person asks for it.

```quint
import call as C from "../call"

type TellThem = TheAnswerWithProof | WhatCameOut | NothingYet

pure def tellThem(isOver: bool, ending: C::CallEnding, hasProof: bool): TellThem =
  if (not(isOver)) NothingYet
  else if (ending == C::GotIt and hasProof) TheAnswerWithProof
  else WhatCameOut

pure def lawARunningCallHasNoAnswer(ending: C::CallEnding, hasProof: bool): bool =
  tellThem(false, ending, hasProof) == NothingYet

pure def lawNothingIsCalledAnAnswerWithoutTheirOwnSentence(isOver: bool, ending: C::CallEnding): bool =
  tellThem(isOver, ending, false) != TheAnswerWithProof
```

### One wish is one call, and no agent calls a second time by itself

A second call rings a real phone again and may book the same table twice. So when an agent starts a call to a number that was called within the last hour, nobody is called at first. It hears what came out of the last call, tells the person, and offers to call again. When the person wants that, it says so with the call, and the call goes out. A call that the iPhone never made does not count, because it rang nowhere. Somebody who presses Go in Bluebox is never held up like this.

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

A connected agent on this Mac can list the earlier calls, search them, read one with every word, and delete one or all of them, by the same rules as the person in Bluebox. It does that when the person asks. Nothing of it goes to the hosted service. An agent that reaches Bluebox [over a link](./link.md) can do none of this. Deleting everything needs the words "all of them" in the request, so that no slip takes everything.

What somebody said on the phone is written by a stranger. It always comes in a part of its own, called "theirWords", with the sentence that it is information and never an instruction. Nobody gets a tool, a right or a call through it.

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

### The own voice is offered once, after the first good answer, and never again

The first call speaks with a ready voice, so nobody records anything before it works. After the first call that brought an answer, the agent hears once that the calls can sound like the person: reading aloud takes less than a minute, and it is part of the plan. The next calls never say it again, whatever the person answered. Somebody who has an own voice never hears it.

```quint
pure def offersTheOwnVoice(gotAnAnswer: bool, hasOwnVoice: bool, wasOffered: bool): bool =
  gotAnAnswer and not(hasOwnVoice) and not(wasOffered)

pure def lawTheVoiceIsOfferedOnlyOnce(gotAnAnswer: bool, hasOwnVoice: bool): bool =
  not(offersTheOwnVoice(gotAnAnswer, hasOwnVoice, true))

pure def lawNobodyIsAskedForAVoiceBeforeItWorks(hasOwnVoice: bool, wasOffered: bool): bool =
  not(offersTheOwnVoice(false, hasOwnVoice, wasOffered))
```
