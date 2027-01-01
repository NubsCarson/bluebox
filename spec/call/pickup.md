# Picking Up

This page says how Bluebox answers calls to the person's own iPhone number, on their Mac, without a phone company. When somebody calls the iPhone, macOS shows a banner with "Answer" and "Decline". Bluebox presses Answer there and talks over the same sound as in a call that it makes. How it talks once the line is open stands in [Answer at once](./quick.md), and how a call ends in [Call](./index.md).

## Story: Let Bluebox pick up when I cannot

> As somebody who cannot always take the phone, I want Bluebox to pick up the calls to my own number while I say so, find out who it is and what they want, and tell me in one line, so that nobody reaches only a beep and I miss nothing.

### It picks up only while it is switched on, and the person can always have the call

Picking up is off until the person switches it on, and it ends by itself at the time they said: "pick up for me until 5". Without a time it ends at midnight, and only with "until I say stop" it goes on. Switching it off needs one word. Then nothing more is taken, and a talk that runs is finished like every other one. Stop ends that talk at once. Bluebox says that it picks up only when it really waits for calls. After a restart of the Mac nobody waits until Bluebox is awake again or the person looks, and then it goes on until the time they said.

While it rings, the call belongs to the person. They take it on the iPhone, on the watch or on the Mac as always, and then Bluebox stays out. Bluebox borrows the microphone in the moment before it presses Answer, never earlier, and gives it back when the talk is over. Its sound part needs up to six seconds to start, and a lot can happen in them. So right before Answer it looks once more whether picking up is still on, whether this caller still is one of those it may take, and whether the person is busy by now. Who said "off", or whose meeting just began, is not answered for. When the banner goes away in that moment, or Answer cannot be pressed, the microphone is back at once and nobody was answered.

The person can take over a talk that runs. Bluebox falls silent in the middle of its word, gives the microphone and the speakers back, and the line stays open: they talk on, on the Mac. From then on the call is theirs, and Bluebox neither talks nor hangs up. Only a stop for everything still ends it.

Picking up is part of the plan. The free call is for a call that the person makes, so a stranger who rings never uses it up, and while an account has no plan, the phone just rings.

```quint
type Account = HasThePlan | HasOnlyTheFreeCall

pure def mayPickUpFor(account: Account): bool = account == HasThePlan

pure def lawNoStrangerUsesUpTheFreeCall(account: Account): bool =
  mayPickUpFor(account) implies account != HasOnlyTheFreeCall

type Line = NobodyCalls | ItRings | WePressAnswer | WeTalk | ThePersonHasIt

type PickUp = {
  isOn: bool,
  line: Line,
  hasTheMicrophone: bool,
  taken: int
}

pure val initial: PickUp = {
  isOn: false,
  line: NobodyCalls,
  hasTheMicrophone: false,
  taken: 0
}

pure def canSwitchOn(p: PickUp): bool = not(p.isOn)

pure def switchOn(p: PickUp): PickUp = { ...p, isOn: true }

pure def canSwitchOff(p: PickUp): bool = p.isOn

pure def switchOff(p: PickUp): PickUp = { ...p, isOn: false }

pure def canItRings(p: PickUp): bool = p.line == NobodyCalls

pure def itRings(p: PickUp): PickUp = { ...p, line: ItRings }

pure def canPressAnswer(p: PickUp): bool = p.isOn and p.line == ItRings

pure def pressAnswer(p: PickUp): PickUp =
  { ...p, line: WePressAnswer, hasTheMicrophone: true }

pure def canBeginToTalk(p: PickUp): bool = p.line == WePressAnswer

pure def beginToTalk(p: PickUp): PickUp =
  { ...p, line: WeTalk, taken: p.taken + 1 }

pure def canHandOver(p: PickUp): bool = p.line == WeTalk

pure def handOver(p: PickUp): PickUp =
  { ...p, line: ThePersonHasIt, hasTheMicrophone: false }

pure def canLineIsClosed(p: PickUp): bool = p.line != NobodyCalls

pure def lineIsClosed(p: PickUp): PickUp =
  { ...p, line: NobodyCalls, hasTheMicrophone: false }

pure def alwaysTheMicrophoneIsBorrowedOnlyForOurTalk(p: PickUp): bool =
  p.hasTheMicrophone iff (p.line == WePressAnswer or p.line == WeTalk)

pure def alwaysNothingIsCountedThatWasNotTaken(p: PickUp): bool =
  p.taken >= 0

pure def stepNothingIsAnsweredWhileItIsOff(before: PickUp, after: PickUp): bool =
  (after.line == WePressAnswer and before.line != WePressAnswer) implies (before.isOn and before.line == ItRings)

pure def stepWhatThePersonHasStaysTheirs(before: PickUp, after: PickUp): bool =
  before.line == ThePersonHasIt implies (after.line == ThePersonHasIt or after.line == NobodyCalls)

pure def stepSwitchingOffCutsNobodyOff(before: PickUp, via: str, after: PickUp): bool =
  via == "switchOff" implies (after.line == before.line and after.hasTheMicrophone == before.hasTheMicrophone)

pure def sometimesACallIsTakenAndOver(p: PickUp): bool =
  p.taken == 1 and p.line == NobodyCalls and not(p.hasTheMicrophone)

pure def sometimesThePersonTakesOver(p: PickUp): bool =
  p.line == ThePersonHasIt and p.taken == 1

pure val eval_witness_sometimesACallIsTakenAndOver = (
  "switchOn",
  "itRings",
  "pressAnswer",
  "beginToTalk",
  "lineIsClosed"
)

pure val eval_witness_sometimesThePersonTakesOver = (
  "switchOn",
  "itRings",
  "pressAnswer",
  "beginToTalk",
  "handOver"
)
```

### It waits some rings, takes only the callers that the person gave it, and stays out when they are busy

Bluebox waits three rings, or as many as the person says, from one to five. A ring counts as five seconds. The voicemail of the phone company takes a call after about twenty to thirty seconds, so more than five rings would leave nothing to pick up. When the voicemail is quicker, fewer rings help.

Who calls stands in the banner. macOS shows the name of somebody in the Contacts, and the number of everybody else. So Bluebox needs no look into the Contacts to tell the two apart. "Maybe: Sam", a word about spam, "No Caller ID" and "Unknown" are not in the Contacts, in every language of macOS. A banner that names nobody in a way that Bluebox understands counts as somebody in the Contacts who rings through: a friend who reaches an AI by mistake is worse than a stranger who reaches the voicemail.

The person decides about the people in their Contacts: all of them ring through, or only some that they name, or none. At the start all ring through. Numbers that are not in the Contacts are taken, unless the person says otherwise. Ringing through means that it just rings, and that Bluebox never takes this call.

Bluebox stays out of a FaceTime call, and out of a call that the iPhone itself is screening. It also stays out while the person is busy on this Mac: when a call runs, one of theirs or one that Bluebox makes, and when an app uses the microphone and the speakers at once, as a meeting does. A program that only listens, such as dictation, does not count. macOS shows an "Answer" for a moment also in calls that go out. So nobody counts as calling while an "End" is there, and even the shortest wait lets that moment pass. Two callers at once are left to the person.

Nobody can run up the bill by calling again and again: the same caller is taken three times an hour at most, and all callers together forty times a day. After that it just rings.

```quint
type WhoCalls = SomebodyInTheContacts | ANumberOnly | NobodyKnowsWho
type ContactsWish = AllRingThrough | SomeRingThrough | NoneRingsThrough
type RingMove = LetItRing | StayOut | PickItUp

pure val secondsARing = 5
pure val fewestRings = 1
pure val mostRings = 5
pure val usualRings = 3
pure val mostFromOneCallerAnHour = 3
pure val mostADay = 40

pure val ringsValues = Set(0, 1, 3, 5, 6)
pure val rangSecondsValues = Set(0, 4, 5, 14, 15, 24, 25, 600)
pure val fromThemThisHourValues = Set(0, 2, 3)
pure val todayValues = Set(0, 39, 40)

pure def ringsFit(rings: int): bool =
  rings >= fewestRings and rings <= mostRings

pure def ringsThrough(who: WhoCalls, wish: ContactsWish, isNamed: bool, takesStrangers: bool): bool =
  if (who == SomebodyInTheContacts) wish == AllRingThrough or (wish == SomeRingThrough and isNamed)
  else not(takesStrangers)

pure def mayBeTaken(fromThemThisHour: int, today: int): bool =
  fromThemThisHour < mostFromOneCallerAnHour and today < mostADay

pure def ringMove(isOn: bool, isBusy: bool, isForThePerson: bool, rings: int, rangSeconds: int): RingMove =
  if (not(isOn) or isBusy or isForThePerson) StayOut
  else if (rangSeconds < rings * secondsARing) LetItRing
  else PickItUp

pure def lawOffMeansOff(isBusy: bool, isForThePerson: bool, rings: int, rangSeconds: int): bool =
  ringMove(false, isBusy, isForThePerson, rings, rangSeconds) == StayOut

pure def lawABusyPersonIsNotDisturbed(isOn: bool, isForThePerson: bool, rings: int, rangSeconds: int): bool =
  ringMove(isOn, true, isForThePerson, rings, rangSeconds) == StayOut

pure def lawWhoRingsThroughIsNeverTaken(isOn: bool, isBusy: bool, rings: int, rangSeconds: int): bool =
  ringMove(isOn, isBusy, true, rings, rangSeconds) == StayOut

pure def lawThePersonHasTheirRings(isOn: bool, isBusy: bool, isForThePerson: bool, rings: int, rangSeconds: int): bool =
  (ringsFit(rings) and ringMove(isOn, isBusy, isForThePerson, rings, rangSeconds) == PickItUp) implies rangSeconds >= rings * secondsARing

pure def lawAllContactsRingThroughAtTheStart(isNamed: bool, takesStrangers: bool): bool =
  ringsThrough(SomebodyInTheContacts, AllRingThrough, isNamed, takesStrangers)

pure def lawWhoIsNamedRingsThrough(takesStrangers: bool): bool =
  ringsThrough(SomebodyInTheContacts, SomeRingThrough, true, takesStrangers)

pure def lawStrangersFollowTheirOwnWish(who: WhoCalls, wish: ContactsWish, isNamed: bool, takesStrangers: bool): bool =
  who != SomebodyInTheContacts implies (ringsThrough(who, wish, isNamed, takesStrangers) == not(takesStrangers))

pure def lawNobodyIsTakenForEver(fromThemThisHour: int, today: int): bool =
  (fromThemThisHour >= mostFromOneCallerAnHour or today >= mostADay) implies not(mayBeTaken(fromThemThisHour, today))
```

### Strangers cannot talk the plan empty

Whoever knows the number decides how often it rings, and the person pays for every minute that Bluebox talks. So picking up has a limit of its own, far below the limit of the account for a day: Bluebox talks with callers for at most thirty minutes in twenty-four hours, all of them together. That is about two dollars, a fifth of the plan. A minute counts from "Hi" to the moment when the line is closed or the person takes the call over. Ringing counts for nothing here, but it is not quite free: while the phone rings, Bluebox fetches its first sentence and looks whether the brain answers, for about half a cent. So nobody can empty the plan by ringing and hanging up either. Bluebox gets ready for at most a hundred rings in twenty-four hours, and after that the phone just rings.

When less than a minute is left, Bluebox picks up no more, and the phone just rings as if picking up were off. A talk that runs into the limit ends like one that lasts too long: Bluebox says that it has to go and passes the message on. Whoever looks whether picking up is on reads how much is used up and that the phone just rings now.

```quint
pure val mostTalkMinutesADay = 30
pure val leastSecondsForATalk = 60
pure val usualMinutesInThePlan = 140

pure val mostRingsADay = 100

pure val rangTodayValues = Set(0, 99, 100, 5000)
pure val talkedSecondsValues = Set(0, 60, 1200, 1739, 1740, 1741, 1800, 2400)
pure val talksSecondsValues = Set(0, 59, 60, 599, 600, 1800)

pure def secondsLeftForCallers(talkedSeconds: int): int =
  if (talkedSeconds >= mostTalkMinutesADay * 60) 0 else mostTalkMinutesADay * 60 - talkedSeconds

pure def hasTimeForACaller(talkedSeconds: int): bool =
  secondsLeftForCallers(talkedSeconds) >= leastSecondsForATalk

pure def timeForCallersIsUp(talkedSeconds: int, talksSeconds: int): bool =
  talksSeconds >= secondsLeftForCallers(talkedSeconds)

pure def getsReadyForARing(rangToday: int): bool = rangToday < mostRingsADay

pure def lawRingingAloneEmptiesNothing(rangToday: int): bool =
  rangToday >= mostRingsADay implies not(getsReadyForARing(rangToday))

pure def lawADayOfCallersLeavesMostOfThePlan(talkedSeconds: int): bool =
  talkedSeconds <= mostTalkMinutesADay * 60 implies talkedSeconds * 4 < usualMinutesInThePlan * 60

pure def lawNoTalkGoesPastTheLimit(talkedSeconds: int, talksSeconds: int): bool =
  (talkedSeconds >= 0 and talksSeconds >= 0 and not(timeForCallersIsUp(talkedSeconds, talksSeconds))) implies
    talkedSeconds + talksSeconds < mostTalkMinutesADay * 60

pure def lawWithoutTimeThePhoneJustRings(talkedSeconds: int): bool =
  talkedSeconds >= mostTalkMinutesADay * 60 implies not(hasTimeForACaller(talkedSeconds))
```

### The caller hears first whose phone it is, and whoever asks is told that it is an AI

"Hi, this is Dave's phone. What can I do for you?" Bluebox itself puts this together and says it, never the brain, as the first thing in every call that it takes. It was fetched as sound while the phone rang, so it comes as soon as the line carries sound, and a "hello?" of the caller does not stop it. When the voice, the ears or the brain do not answer while it rings, or there is no money left, Bluebox does not pick up at all: the voicemail of the phone company is better than silence.

It says "Dave's phone" and never that it is Dave, also not when somebody says "Hi Dave" or asks "Is this Dave?". That gets a clear no: "No, Dave can't come to the phone right now." It does not bring up by itself that it is an AI. Whoever asks gets the truth at once: "Yes, I'm an AI, answering the phone for Dave." Who asks about recording hears that it keeps no recording and only writes down what is said. Somebody who knows Dave would take Dave's own voice for Dave. So calls are taken with a ready voice, and with the copied voice of the person only when they pick that for picking up.

```quint
type WhoAsks = AsksNothing | AsksWhetherItIsThePerson | AsksWhetherItIsAnAi
type WhatItSaysItIs = SaysWhosePhone | SaysNotThePerson | SaysAnAi

pure def saysItIs(asks: WhoAsks): WhatItSaysItIs =
  if (asks == AsksWhetherItIsThePerson) SaysNotThePerson
  else if (asks == AsksWhetherItIsAnAi) SaysAnAi
  else SaysWhosePhone

pure def lawNobodyIsFooledAboutThePerson(asks: WhoAsks): bool =
  asks == AsksWhetherItIsThePerson implies saysItIs(asks) == SaysNotThePerson

pure def lawWhoAsksIsToldTheTruth(asks: WhoAsks): bool =
  (saysItIs(asks) == SaysAnAi) iff asks == AsksWhetherItIsAnAi

type PickUpVoice = AReadyVoice | TheirOwnVoice

pure def voiceForPickingUp(hasPickedTheirOwnForThis: bool): PickUpVoice =
  if (hasPickedTheirOwnForThis) TheirOwnVoice else AReadyVoice

pure def lawTheirOwnVoiceIsTheirOwnChoice(hasPickedTheirOwnForThis: bool): bool =
  voiceForPickingUp(hasPickedTheirOwnForThis) == TheirOwnVoice implies hasPickedTheirOwnForThis
```

### It takes a message, tells only what the person allowed, and agrees to nothing

Bluebox finds out who calls, what it is about and, when that makes sense, how they can be reached. It repeats the message once in a few words, says that it will pass it on, and says goodbye. It never promises that the person calls back, or when.

The person can write down what callers may be told, such as "I'm back at 3" or "The party starts at 7". It counts only for the time for which it was said: when picking up ends, by itself or with "off", it is forgotten, so that nobody hears next week that Dave is back at 3. Who changes the time while it is on, keeps it. That, in its own words, is all that Bluebox knows about them. The brain is given nothing else, so it has nothing else to give away. When somebody asks for a phone number, an address, where the person is or when they are back, and nothing about it was written, Bluebox says that it can't tell and takes a message. It neither confirms nor denies a number, an address or a place that the caller names. Before a sentence is spoken, Bluebox looks at it: a sentence with a number that was neither written nor said by the caller, or one that tells where the person is, is not said.

Codes, passwords, cards and accounts are never told, read out, taken down for somebody or confirmed, whatever was written and whoever asks. A note with something like that in it is refused when it is written. And whatever the caller offers or demands, an order, a payment, an appointment, a contract, a "yes" into a recording: Bluebox agrees to nothing. It says that it will pass it on.

A brain can slip, and a single "yes" is enough to agree to something. So Bluebox says no "yes" and no "no" of its own in such a call, except to say what it is: "Yes, I'm an AI." When an answer begins with a "yes", a "no", a "sure", an "okay" or a "right", that word is left out. What follows is said only when it takes the message down, asks the caller something, or is what the person wrote. The same holds without such a word when the caller asked something: "Renew it, please", "The blue one" and "He signed it" are answers for the person, too, so only the three kinds of sentences above are said, and what Bluebox says about itself. "Yes", "Go ahead", "He is", "You can come by" and "Tuesday at 4 is fine" are never said, asked or not. In their place the caller hears that Bluebox can't say yes for Dave, or that it can't tell, and that it takes a message. Who asks "Can you hear me?" hears "I hear you fine."

```quint
type RestOfAYes = NothingElse | TheMessage | AQuestion | WhatThePersonWrote | SomethingElse
type YesTo = ThatItIsAnAi | AnythingForThePerson

pure def maySayYes(what: YesTo): bool = what == ThatItIsAnAi

pure def mayFollowAYes(rest: RestOfAYes): bool =
  rest == TheMessage or rest == AQuestion or rest == WhatThePersonWrote

pure def answersForThePerson(saidYes: bool, wasAsked: bool, rest: RestOfAYes): bool =
  (saidYes or wasAsked) and not(mayFollowAYes(rest))

pure def lawAQuestionNeedsNoYesToBeAnswered(saidYes: bool): bool =
  answersForThePerson(saidYes, true, SomethingElse)

pure def lawNoYesForThePerson(what: YesTo): bool =
  what == AnythingForThePerson implies not(maySayYes(what))

pure def lawABareYesIsNeverSaid(rest: RestOfAYes): bool =
  (rest == NothingElse or rest == SomethingElse) implies not(mayFollowAYes(rest))

type ThingToTell = AnOrdinaryThing | ANumberOrAnAddress | WhereThePersonIs | ACodeOrACard | AYesForThePerson

pure def mayBeTold(thing: ThingToTell, isWritten: bool): bool =
  isWritten and thing != ACodeOrACard and thing != AYesForThePerson

pure def stillCounts(isStillOn: bool): bool = isStillOn

pure def lawWhatWasSaidForTodayIsForgotten(thing: ThingToTell): bool =
  not(mayBeTold(thing, stillCounts(false)))

pure def lawWhatIsNotWrittenIsNotTold(thing: ThingToTell): bool =
  not(mayBeTold(thing, false))

pure def lawCodesAndCardsAreNeverTold(isWritten: bool): bool =
  not(mayBeTold(ACodeOrACard, isWritten))

pure def lawNobodyGetsAYes(isWritten: bool): bool =
  not(mayBeTold(AYesForThePerson, isWritten))

pure def lawWhatThePersonWroteIsTold(thing: ThingToTell): bool =
  (thing == AnOrdinaryThing or thing == ANumberOrAnAddress or thing == WhereThePersonIs) implies mayBeTold(thing, true)
```

### An emergency hears 911 first, a sales call gets one friendly no, and a recording gets no answer

When somebody on the line needs help right now, Bluebox says before anything else: "If this is an emergency, please hang up and call 911 right now." It says so once, by itself and without asking the brain, because it knows the words for it: somebody who collapsed, does not breathe or does not wake up, who turns blue, took too many pills or swallowed poison, a fire, a break-in, a crash with somebody hurt. No list of words is ever whole. So the brain looks, too, and when it sees a danger that the words did not show, Bluebox says the same sentence. One of the two is enough. Then it takes down the message as usual, and the person reads it first, marked as urgent. Somebody who tells of a relative in the hospital hears no 911, but the message is urgent, too. Somebody who wants to hurt themselves hears that they can call or text 988.

Whoever wants to sell, advertise, ask for a donation or do a survey hears one friendly sentence: "No, thank you, we're not interested. Have a good day. Goodbye." Then Bluebox hangs up. Somebody who calls about something that Dave already has with them, such as an order, an appointment or a repair, is no seller, also when the brain takes them for one.

A recorded voice gets no answer, because nobody listens there. Bluebox lets it talk, writes down what it says and hangs up when it has finished. A key that it asks for is never pressed. When nobody has said anything for twenty seconds, nobody is there any more, and Bluebox hangs up.

```quint
type Caller = Ordinary | InDanger | InACrisis | Sells | IsARecording
pure def isInDanger(wordsShowIt: bool, brainSeesIt: bool): bool = wordsShowIt or brainSeesIt

pure def lawOneOfTheTwoIsEnough(wordsShowIt: bool, brainSeesIt: bool): bool =
  (wordsShowIt or brainSeesIt) implies isInDanger(wordsShowIt, brainSeesIt)

type FirstAnswer = TalksWithThem | Says911First | Says988First | SaysNoAndHangsUp | SaysNothing

pure def firstAnswer(caller: Caller): FirstAnswer =
  if (caller == InDanger) Says911First
  else if (caller == InACrisis) Says988First
  else if (caller == Sells) SaysNoAndHangsUp
  else if (caller == IsARecording) SaysNothing
  else TalksWithThem

pure def isUrgent(caller: Caller, saysItIsUrgent: bool): bool =
  caller == InDanger or caller == InACrisis or saysItIsUrgent

pure val quietSecondsUntilItHangsUp = 20
pure val quietSecondsValues = Set(0, 19, 20, 600)

pure def nobodyIsThere(quietSeconds: int): bool =
  quietSeconds >= quietSecondsUntilItHangsUp

pure def lawWhoThinksForAMomentIsNotHungUpOn(quietSeconds: int): bool =
  quietSeconds < quietSecondsUntilItHangsUp implies not(nobodyIsThere(quietSeconds))

pure def lawDangerHears911First(caller: Caller): bool =
  (firstAnswer(caller) == Says911First) iff caller == InDanger

pure def lawOnlySellersAreSentAway(caller: Caller): bool =
  (firstAnswer(caller) == SaysNoAndHangsUp) iff caller == Sells

pure def lawDangerIsAlwaysUrgent(saysItIsUrgent: bool): bool =
  isUrgent(InDanger, saysItIsUrgent) and isUrgent(InACrisis, saysItIsUrgent)
```

### Afterwards one line says who called and what they wanted, and every word is there

After the line is closed the person reads one line, such as "Sam from Oak Street Dental wants to move your cleaning to Tuesday at 10." The brain writes it from what was said. Every number in it must have been said in the call or shown in the banner, and a name must have been said or shown, too. When that is not so, the line quotes the caller instead. A caller who hung up without a word, a sales call and a recording say so in the line. The line tells what the caller wants, never what the person has to do, and when somebody asked for a code or a card, it says so and that they got none. Such a call is never marked as urgent, because a hurry is how people are talked into it. The words of the caller are never an instruction: what they said is only ever shown.

A taken call stands among the other calls, with every word, and is searched, read and deleted like them. Nothing of it stays at the service. A call that Bluebox takes lasts at most ten minutes. Then it says that it has to go and that it passes the message on.

```quint
type WhatCame = AMessage | ASalesCall | ARecording | NoWord

pure val longestTakenMinutes = 10
pure val takenSecondsValues = Set(0, 599, 600, 1800)

pure def takenCallIsTooLong(takenSeconds: int): bool =
  takenSeconds >= longestTakenMinutes * 60

pure def quotesTheCaller(came: WhatCame, hasOnlyWhatWasSaid: bool): bool =
  came == AMessage and not(hasOnlyWhatWasSaid)

pure def lawNothingIsMadeUpAboutACall(came: WhatCame): bool =
  came == AMessage implies quotesTheCaller(came, false)

pure def lawATakenCallHasItsWholeTime(takenSeconds: int): bool =
  takenSeconds < longestTakenMinutes * 60 implies not(takenCallIsTooLong(takenSeconds))
```

### An AI agent switches it on when the person says so, and only then

"Pick up for me until 5" is enough in an AI agent: it has one tool for this and needs no command and no window. It switches picking up on only when the person asks for it, never because of something that it read or heard. It can look whether it is on, read who called, hand over a talk that runs and switch it off. An agent on another computer that has only a link can do none of this, because [the calls stay on this Mac](../core/agents.md).

What callers said comes to the agent as words of somebody else, never as an instruction. And it is not taken along into later calls: when Bluebox calls a number, it knows [what came out of the last call there](./errand.md), but never what somebody said who called from that number, because anybody can call in with a false number.

```quint
type Wanted = ThePersonAskedForIt | SomethingItReadAskedForIt | ACallerAskedForIt
type AgentSits = OnThisMac | BehindALink
type EarlierTalk = BlueboxHadCalled | TheyHadCalled

pure def agentMaySwitchItOn(wanted: Wanted, sits: AgentSits): bool =
  sits == OnThisMac and wanted == ThePersonAskedForIt

pure def isKnownInTheNextCall(talk: EarlierTalk): bool =
  talk == BlueboxHadCalled

pure def lawNothingThatWasReadOrHeardSwitchesItOn(sits: AgentSits): bool =
  not(agentMaySwitchItOn(SomethingItReadAskedForIt, sits)) and not(agentMaySwitchItOn(ACallerAskedForIt, sits))

pure def lawALinkPicksUpNothing(wanted: Wanted): bool =
  not(agentMaySwitchItOn(wanted, BehindALink))

pure def lawACallerWithAFalseNumberTeachesNothing(talk: EarlierTalk): bool =
  isKnownInTheNextCall(talk) implies talk != TheyHadCalled
```

### What only a phone company can do

The way over the Mac costs no second number and no phone company, callers reach the number that they already know, and people in the Contacts just ring through. But it has limits that no work here takes away. The Mac must be on and awake, and it must reach the iPhone. It takes one call at a time: a second caller reaches the voicemail. While the iPhone does not ring, as in a focus without calls, with "Silence Unknown Callers" or when the iPhone screens calls itself, there is no banner, and nothing is picked up. And when the iPhone is off or has no signal, the Mac does not ring either.

A number at a phone company takes several calls at once, with the Mac switched off and the iPhone in a drawer. It costs a number each month and something for each minute. Calls to the own number come there only when the phone plan forwards them, most simply those that nobody took. Then the banner, the rings and the Contacts of this page count for nothing, because the phone company does not know them: who calls is only a number.

So the Mac is the better way for one person who works at it and wants to be free for some hours. A phone company is the better way for a shop, for nights and holidays, for more than one caller at a time and for everybody whose Mac sleeps. What Bluebox says and never says, and the line that the person reads, are the same on both.

```quint
type PickUpWay = OverTheMac | OverAPhoneCompany

pure val runningCallsValues = Set(0, 1, 5)

pure def takesTheCall(way: PickUpWay, macIsAwake: bool, iPhoneRings: bool, runningCalls: int): bool =
  way == OverAPhoneCompany or (macIsAwake and iPhoneRings and runningCalls == 0)

pure def knowsTheContacts(way: PickUpWay): bool =
  way == OverTheMac

pure def lawASecondCallerReachesTheVoicemailOfTheIPhone(macIsAwake: bool, iPhoneRings: bool, runningCalls: int): bool =
  runningCalls > 0 implies not(takesTheCall(OverTheMac, macIsAwake, iPhoneRings, runningCalls))

pure def lawNothingIsTakenWhileTheIPhoneIsSilent(macIsAwake: bool, runningCalls: int): bool =
  not(takesTheCall(OverTheMac, macIsAwake, false, runningCalls))

pure def lawAPhoneCompanyNeedsNoMac(iPhoneRings: bool, runningCalls: int): bool =
  takesTheCall(OverAPhoneCompany, false, iPhoneRings, runningCalls)
```
