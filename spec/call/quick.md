# Answer At Once

This page says how Bluebox talks while the [live ears](../cloud/ears.md) listen to a call. They hear by the meaning of the words when somebody has finished, so an answer can be ready at that moment. What every call says first stands in [Call](./index.md), and waiting for a person in [On hold](./hold.md). When the live ears are gone, the same rules go on with one heard piece at a time, and a piece counts as a turn that is over.

## Story: Answer at once, and only when they are done

> As somebody who lets Bluebox call for me, I want the other side to get one short answer the moment they have finished, and to get through when they talk over it, so that it feels like a good phone call and nobody is cut off or hung up on too early.

### A draft may be made early, but only a turn that is over is answered, and only once

The first sentence, [for whom Bluebox calls](./index.md), is the first thing that is said in a call, whatever was heard before it. Everything else waits until it has been said to its end. What the other side said before it began is answered by the question behind it, also when the ears write it down later, while the question is being said. Only when they already asked whether a robot is there, the true answer comes first, in the place of the first sentence, and the question behind it.

A machine is nobody. When Bluebox has said its first sentence into an announcement or a menu, no person has heard it. So for the first person who comes after that the call begins again: they hear the whole first sentence with its question in one breath, and what was said before is forgotten. The brain is not needed for that, so a slow internet line cannot hold it up.

When the ears say that the other side may be done, Bluebox makes a draft of its answer and turns the first sentence into sound. Nothing of a draft is heard. When the turn is really over and its words are the same, the draft becomes the answer and is said at once. When the words are different or the other side goes on, the draft is thrown away. Only the first sentence of a draft is ever paid for as sound.

One answer is for everything that was said and not answered yet, so two turns in a row get one answer and no turn gets two. While the other side talks, no answer begins. After the call was hung up nothing is said any more.

A real turn never gets silence. When nothing is left of an answer, because every sentence of it was one that Bluebox may not say, it says for whom it calls and asks its question again. Only one thing is answered with silence: words that the ears make up while Bluebox waits for somebody.

```quint
type Opening = OpeningWaits | OpeningPlays | OpeningIsOver
type SaidFirst = NothingYet | TheFirstSentence | SomethingElse
type Draft = NoDraft | DraftForAnOpenTurn | AnswerToADoneTurn
type Mouth = Silent | SaysTheOpening | SaysAnAnswer | SaysAShortLine | SaysGoodbye

type Turns = {
  opening: Opening,
  saidFirst: SaidFirst,
  mouth: Mouth,
  theyTalk: bool,
  isSettled: bool,
  isCutOff: bool,
  heard: int,
  answered: int,
  draft: Draft,
  hungUp: bool
}

pure val initial: Turns = {
  opening: OpeningWaits,
  saidFirst: NothingYet,
  mouth: Silent,
  theyTalk: false,
  isSettled: false,
  isCutOff: false,
  heard: 0,
  answered: 0,
  draft: NoDraft,
  hungUp: false
}

pure def firstOf(t: Turns, words: SaidFirst): SaidFirst =
  if (t.saidFirst == NothingYet) words else t.saidFirst

pure def mayTalk(t: Turns): bool =
  t.opening == OpeningIsOver and not(t.hungUp) and t.mouth == Silent

pure def canStartTheOpening(t: Turns, answersThem: bool): bool =
  t.opening == OpeningWaits and not(t.hungUp)

pure def startTheOpening(t: Turns, answersThem: bool): Turns =
  {
    ...t,
    opening: OpeningPlays,
    saidFirst: firstOf(t, TheFirstSentence),
    mouth: SaysTheOpening,
    answered: if (answersThem) t.heard else t.answered,
    draft: if (answersThem) NoDraft else t.draft
  }

pure def canFinishTheOpening(t: Turns): bool =
  t.opening == OpeningPlays and not(t.hungUp)

pure def finishTheOpening(t: Turns): Turns =
  { ...t, opening: OpeningIsOver, mouth: Silent }

pure def canBeginAgain(t: Turns): bool =
  t.opening == OpeningIsOver and t.mouth == Silent and not(t.hungUp)

pure def beginAgain(t: Turns): Turns =
  { ...t, opening: OpeningWaits, saidFirst: NothingYet, isCutOff: false, draft: NoDraft }

pure def canTheyBegin(t: Turns): bool = not(t.theyTalk)

pure def theyBegin(t: Turns): Turns =
  { ...t, theyTalk: true }

pure def canMakeADraft(t: Turns): bool = t.theyTalk and not(t.hungUp)

pure def makeADraft(t: Turns): Turns =
  { ...t, draft: DraftForAnOpenTurn }

pure def canThrowTheDraftAway(t: Turns): bool = t.draft != NoDraft

pure def throwTheDraftAway(t: Turns): Turns =
  { ...t, draft: NoDraft }

pure def canTheyAreDone(t: Turns, isTheSame: bool, settlesIt: bool): bool = t.theyTalk

pure def theyAreDone(t: Turns, isTheSame: bool, settlesIt: bool): Turns =
  {
    ...t,
    theyTalk: false,
    isSettled: settlesIt,
    isCutOff: false,
    heard: t.heard + 1,
    draft: if (isTheSame and t.draft == DraftForAnOpenTurn) AnswerToADoneTurn else NoDraft
  }

pure def canItWasOnlyASound(t: Turns): bool = t.theyTalk

pure def itWasOnlyASound(t: Turns): Turns =
  {
    ...t,
    theyTalk: false,
    draft: if (t.draft == DraftForAnOpenTurn) NoDraft else t.draft
  }

pure def canPrepareAnAnswer(t: Turns): bool =
  not(t.theyTalk) and not(t.hungUp) and t.draft == NoDraft and t.answered < t.heard

pure def prepareAnAnswer(t: Turns): Turns =
  { ...t, draft: AnswerToADoneTurn }

pure def canSayTheAnswer(t: Turns): bool =
  mayTalk(t) and not(t.theyTalk) and t.draft == AnswerToADoneTurn

pure def sayTheAnswer(t: Turns): Turns =
  {
    ...t,
    saidFirst: firstOf(t, SomethingElse),
    mouth: SaysAnAnswer,
    isCutOff: false,
    answered: t.heard,
    draft: NoDraft
  }

pure def canLetThemThrough(t: Turns): bool =
  t.mouth == SaysAnAnswer or t.mouth == SaysAShortLine or (t.mouth == SaysGoodbye and t.isSettled)

pure def letThemThrough(t: Turns): Turns =
  { ...t, mouth: Silent, isCutOff: t.mouth != SaysAShortLine }

pure def canGoOn(t: Turns): bool =
  mayTalk(t) and not(t.theyTalk) and t.isCutOff

pure def goOn(t: Turns): Turns =
  { ...t, mouth: SaysAnAnswer, isCutOff: false }

pure def canSayAShortLine(t: Turns): bool = mayTalk(t) and not(t.theyTalk)

pure def sayAShortLine(t: Turns): Turns =
  { ...t, saidFirst: firstOf(t, SomethingElse), mouth: SaysAShortLine }

pure def canSayGoodbye(t: Turns): bool =
  t.mouth == SaysAnAnswer and t.isSettled and not(t.hungUp)

pure def sayGoodbye(t: Turns): Turns =
  { ...t, mouth: SaysGoodbye }

pure def canSayTheLastWords(t: Turns): bool = mayTalk(t)

pure def sayTheLastWords(t: Turns): Turns =
  { ...t, saidFirst: firstOf(t, SomethingElse), mouth: SaysGoodbye, isCutOff: false, draft: NoDraft }

pure def canFallSilent(t: Turns): bool =
  t.mouth != Silent and t.mouth != SaysTheOpening

pure def fallSilent(t: Turns): Turns =
  { ...t, mouth: Silent }

pure def canHangUp(t: Turns): bool = not(t.hungUp)

pure def hangUp(t: Turns): Turns =
  { ...t, mouth: Silent, isCutOff: false, draft: NoDraft, hungUp: true }

pure def alwaysTheFirstSentenceComesFirst(t: Turns): bool =
  t.saidFirst != SomethingElse

pure def alwaysNothingIsSaidBeforeTheOpening(t: Turns): bool =
  if (t.opening == OpeningWaits) (t.saidFirst == NothingYet and t.mouth == Silent and not(t.isCutOff))
  else t.saidFirst == TheFirstSentence

pure def alwaysTheOpeningIsAlone(t: Turns): bool =
  t.opening == OpeningPlays implies (t.mouth == SaysTheOpening or t.hungUp)

pure def alwaysNothingIsSaidAfterHangingUp(t: Turns): bool =
  t.hungUp implies (t.mouth == Silent and t.draft == NoDraft)

pure def alwaysADraftBelongsToAnOpenTurn(t: Turns): bool =
  t.draft == DraftForAnOpenTurn implies t.theyTalk

pure def alwaysAnAnswerHasATurnToAnswer(t: Turns): bool =
  t.draft == AnswerToADoneTurn implies t.answered < t.heard

pure def alwaysNothingIsAnsweredThatNobodySaid(t: Turns): bool =
  t.answered >= 0 and t.answered <= t.heard

pure def stepADraftIsNeverHeard(before: Turns, after: Turns): bool =
  after.answered > before.answered implies
    (not(before.theyTalk) and before.draft == AnswerToADoneTurn) or before.opening == OpeningWaits

pure def stepAnAnswerBeginsOnlyWhenTheyAreDone(before: Turns, via: str, after: Turns): bool =
  (after.mouth == SaysAnAnswer and before.mouth != SaysAnAnswer) implies
    (not(before.theyTalk) and (via == "goOn" or after.answered > before.answered))

pure def stepNoTurnIsAnsweredTwice(before: Turns, after: Turns): bool =
  after.answered >= before.answered and (after.answered == before.answered or after.answered == after.heard)

pure def stepWhoComesAfterAMachineHearsTheFirstSentence(before: Turns, via: str, after: Turns): bool =
  via == "beginAgain" implies (after.opening == OpeningWaits and canStartTheOpening(after, true))

pure def stepAHangUpIsForEver(before: Turns, after: Turns): bool =
  before.hungUp implies (after.hungUp and after.mouth == Silent)

pure def stepNoGoodbyeBeforeItIsSettled(before: Turns, via: str, after: Turns): bool =
  (after.mouth == SaysGoodbye and before.mouth != SaysGoodbye) implies
    (before.isSettled or via == "sayTheLastWords")

pure def sometimesADraftIsSaidTheMomentTheyAreDone(t: Turns): bool =
  t.mouth == SaysAnAnswer and t.heard == 1 and t.answered == 1

pure def sometimesTwoTurnsGetOneAnswer(t: Turns): bool =
  t.mouth == SaysAnAnswer and t.heard == 2 and t.answered == 2

pure def sometimesTheCallEndsWithAGoodbye(t: Turns): bool =
  t.mouth == SaysGoodbye and t.isSettled and t.answered == t.heard

pure def sometimesTheFirstSentenceIsSaidToAPersonAfterAMachine(t: Turns): bool =
  t.opening == OpeningIsOver and t.heard == 2 and t.answered == 2 and t.saidFirst == TheFirstSentence

pure val eval_witness_sometimesTheFirstSentenceIsSaidToAPersonAfterAMachine = (
  ("startTheOpening", true),
  "finishTheOpening",
  "theyBegin",
  ("theyAreDone", false, false),
  "beginAgain",
  "theyBegin",
  ("theyAreDone", false, false),
  ("startTheOpening", true),
  "finishTheOpening"
)

pure val eval_witness_sometimesADraftIsSaidTheMomentTheyAreDone = (
  ("startTheOpening", true),
  "finishTheOpening",
  "theyBegin",
  "makeADraft",
  ("theyAreDone", true, false),
  "sayTheAnswer"
)

pure val eval_witness_sometimesTwoTurnsGetOneAnswer = (
  ("startTheOpening", true),
  "finishTheOpening",
  "theyBegin",
  ("theyAreDone", false, false),
  "prepareAnAnswer",
  "theyBegin",
  ("theyAreDone", false, true),
  "prepareAnAnswer",
  "sayTheAnswer"
)

pure val eval_witness_sometimesTheCallEndsWithAGoodbye = (
  ("startTheOpening", true),
  "finishTheOpening",
  "theyBegin",
  "makeADraft",
  ("theyAreDone", true, true),
  "sayTheAnswer",
  "sayGoodbye"
)
```

### They get through when they talk over Bluebox, and a short mhm does not stop it

When the other side talks while Bluebox speaks, Bluebox stops as soon as it is clear that they want to say something: the ears have written down real words, or their voice has lasted longer than a mhm, which is half a second. The ears tell the words while they are spoken, so one real word is enough. A mhm, an "okay" or a cough that is over before that does not stop it, from the first moment of an answer to the last, and it gets no answer of its own. When the ears have already written down that it is only a mhm, it may last 1.2 seconds. The first sentence with its question is the exception: it is always said to its end. A goodbye goes on when they only say goodbye too, and stops for anything else.

People also stop for a second in the middle of what they say, for example in a phone number. Then their last words do not sound like an end: no full stop, a word such as "and", or some digits. When they begin again within 1.2 seconds after an answer to such words began, they were not done, and Bluebox stops at the first sound. An answer that was heard for less than 1.2 seconds has answered nothing yet, so the next answer is for everything they said.

When Bluebox has stopped and it was only a longer mhm or a noise, it goes on where it stopped. When it was something to answer, the rest of the old answer is dropped, and only the part that was heard is written down as said. An "okay" over the last 0.9 seconds of a question of Bluebox is the answer to it. An earlier one is only a nod, so the question is not asked again because of it.

```quint
type TheirWords = NoWordsYet | OnlyAMhm | RealWords
type AfterTheStop = GoOnWhereItStopped | AnswerThemInstead

pure val longestMhmMillis = 500
pure val longestKnownMhmMillis = 1200
pure val notDoneWithinMillis = 1200
pure val nodAnswersWithinMillis = 900
pure val voicedMillisValues = Set(0, 260, 500, 501, 1200, 1201, 3000)
pure val playedMillisValues = Set(0, 1199, 1200, 9000)

pure def hasAnsweredNothingYet(playedMillis: int): bool =
  playedMillis < notDoneWithinMillis

pure def theyWereNotDone(theyBeginAgain: bool, soundedDone: bool, playedMillis: int): bool =
  theyBeginAgain and not(soundedDone) and hasAnsweredNothingYet(playedMillis)

pure def longestNod(words: TheirWords): int =
  if (words == OnlyAMhm) longestKnownMhmMillis else longestMhmMillis

pure def letsThemThrough(words: TheirWords, voicedMillis: int, theyBeginAgain: bool, soundedDone: bool, playedMillis: int): bool =
  words == RealWords or voicedMillis > longestNod(words) or theyWereNotDone(theyBeginAgain, soundedDone, playedMillis)

pure def afterTheStop(words: TheirWords): AfterTheStop =
  if (words == RealWords) AnswerThemInstead else GoOnWhereItStopped

pure def lawAShortMhmDoesNotStopIt(words: TheirWords, voicedMillis: int, theyBeginAgain: bool, soundedDone: bool, playedMillis: int): bool =
  (words != RealWords and voicedMillis <= longestMhmMillis and (soundedDone or playedMillis >= notDoneWithinMillis)) implies
    not(letsThemThrough(words, voicedMillis, theyBeginAgain, soundedDone, playedMillis))

pure def lawAKnownMhmMayBeLonger(voicedMillis: int, theyBeginAgain: bool, playedMillis: int): bool =
  letsThemThrough(OnlyAMhm, voicedMillis, theyBeginAgain, true, playedMillis) iff voicedMillis > longestKnownMhmMillis

pure def lawRealWordsAlwaysStopIt(voicedMillis: int, theyBeginAgain: bool, soundedDone: bool, playedMillis: int): bool =
  letsThemThrough(RealWords, voicedMillis, theyBeginAgain, soundedDone, playedMillis)

pure def lawNobodyIsTalkedOverForLong(words: TheirWords, voicedMillis: int, theyBeginAgain: bool, soundedDone: bool, playedMillis: int): bool =
  voicedMillis > longestNod(words) implies letsThemThrough(words, voicedMillis, theyBeginAgain, soundedDone, playedMillis)

pure def lawWhoeverWasNotDoneGoesFirst(words: TheirWords, playedMillis: int): bool =
  playedMillis < notDoneWithinMillis implies letsThemThrough(words, 0, true, false, playedMillis)

pure def lawAStopForNothingLosesNothing(words: TheirWords): bool =
  words != RealWords implies afterTheStop(words) == GoOnWhereItStopped
```

### After they got through it answers them and goes on from where it was, and never begins the same sentence again

Whoever talked over Bluebox hears first an answer to what they said. Then Bluebox goes on with what they have not heard yet, unless their words have already settled it. The brain is told which words were heard and which were not. Code keeps the rest of the rule: a sentence that was heard to its end is left out, and of a sentence whose beginning was heard only the rest is said, such as "On Friday at seven?" after "Do you have a table for four on". A beginning of up to three words is no sentence yet, such as "I" or "Do you", and it may come again. This also holds when they get through a second and a third time in a row, until Bluebox has said an answer to its end. The one exception is somebody who asks. "What did you say?" or "Sorry?" brings all of it once more, and the answer to another question is said although the same words were heard before.

In one answer nothing is said twice in other words either, such as "I asked how many it is for. For how many is it?"

```quint
type HeardOfIt = NothingOfIt | ItsBeginning | AllOfIt
type NextSentence = SayIt | SayTheRestOfIt | LeaveItOut

pure val leastWordsOfABeginning = 4
pure val heardWordsValues = Set(0, 1, 3, 4, 12)
pure val wholeWordsValues = Set(1, 4, 12)

pure def heardOfIt(heardWords: int, wholeWords: int): HeardOfIt =
  if (heardWords < leastWordsOfABeginning) NothingOfIt
  else if (heardWords >= wholeWords) AllOfIt
  else ItsBeginning

pure def nextSentence(heard: HeardOfIt, theyAskForItAgain: bool): NextSentence =
  if (theyAskForItAgain or heard == NothingOfIt) SayIt
  else if (heard == ItsBeginning) SayTheRestOfIt
  else LeaveItOut

pure def lawNoSentenceIsBegunASecondTime(heardWords: int, wholeWords: int): bool =
  (heardWords >= leastWordsOfABeginning) iff (nextSentence(heardOfIt(heardWords, wholeWords), false) != SayIt)

pure def lawWhoeverAsksHearsItAgain(heard: HeardOfIt): bool =
  nextSentence(heard, true) == SayIt

pure def lawWhatNobodyHeardIsNotLost(theyAskForItAgain: bool): bool =
  nextSentence(NothingOfIt, theyAskForItAgain) == SayIt and nextSentence(ItsBeginning, theyAskForItAgain) != LeaveItOut
```

### Nobody waits in silence for long, and on hold nothing is said

When three seconds after their last word nothing of the answer is to be heard, Bluebox says "One moment, please." once. It does not matter whether the ears, the brain or the voice are slow: Bluebox hears by itself that somebody has talked and that the line has been quiet since then. So it also says it when the ears are [late](./hold.md) and have not written down a word of it, or have begun and do not come to an end. When the words are still not there three seconds after that, it asks them to say it again. That is later than the two seconds in [Call](./index.md), because here nearly every answer comes within one second. When they say nothing for eight seconds after Bluebox has finished, it asks "Are you still there?" once and then waits. Both lines were fetched before the call. When somebody asked it to wait, and on hold, it says neither of them.

On a bad internet line one question to the brain or to the voice can get stuck while the next one goes through at once. So when the first word of an answer is not there after 1.5 seconds, or the first sound of a sentence after 1.2, the same is asked a second time, and whatever comes first counts. After four seconds without a word both are given up. When a new person has heard for whom Bluebox calls, or somebody the truth about it, and the brain is still silent 2.5 seconds after they finished, Bluebox does not wait for it: it asks its question, which it knows by heart.

```quint
type QuietMove = KeepQuiet | AskForAMoment | AskWhetherTheyAreThere | AskThemToSayItAgain

pure val momentAfterMillis = 3000
pure val brainIsAskedAgainAfterMillis = 1500
pure val questionComesAfterMillis = 2500
pure val voiceIsAskedAgainAfterMillis = 1200
pure val givenUpAfterMillis = 4000
pure val stillThereAfterMillis = 8000
pure val quietMillisValues = Set(0, 2999, 3000, 7999, 8000, 600000)

pure def quietMove(mustWait: bool, theyTalk: bool, owesAnAnswer: bool, wasSaid: bool, quietMillis: int): QuietMove =
  if (mustWait or theyTalk or wasSaid) KeepQuiet
  else if (owesAnAnswer and quietMillis >= momentAfterMillis) AskForAMoment
  else if (not(owesAnAnswer) and quietMillis >= stillThereAfterMillis) AskWhetherTheyAreThere
  else KeepQuiet

pure def unheardMove(theyWaitAlready: bool, quietMillis: int): QuietMove =
  if (quietMillis < momentAfterMillis) KeepQuiet
  else if (theyWaitAlready) AskThemToSayItAgain
  else AskForAMoment

pure def lawSomebodyWhoWasNotHeardIsNotLeftInSilence(theyWaitAlready: bool, quietMillis: int): bool =
  unheardMove(theyWaitAlready, quietMillis) == KeepQuiet iff quietMillis < momentAfterMillis

pure def lawOnHoldNothingIsSaid(theyTalk: bool, owesAnAnswer: bool, wasSaid: bool, quietMillis: int): bool =
  quietMove(true, theyTalk, owesAnAnswer, wasSaid, quietMillis) == KeepQuiet

pure def lawItIsAskedOnce(mustWait: bool, theyTalk: bool, owesAnAnswer: bool, quietMillis: int): bool =
  quietMove(mustWait, theyTalk, owesAnAnswer, true, quietMillis) == KeepQuiet

pure def lawNobodyIsAskedWhileTheyWaitForAnAnswer(mustWait: bool, theyTalk: bool, wasSaid: bool, quietMillis: int): bool =
  quietMove(mustWait, theyTalk, true, wasSaid, quietMillis) != AskWhetherTheyAreThere

pure def lawNobodyWaitsLongerThanThreeSecondsForAnAnswer(quietMillis: int): bool =
  quietMillis >= momentAfterMillis implies quietMove(false, false, true, false, quietMillis) == AskForAMoment

pure def lawWhatIsSlowIsAskedAgainBeforeTheyAreAskedToWait(spokenMillis: int): bool =
  (spokenMillis == 0) implies (
    brainIsAskedAgainAfterMillis < momentAfterMillis and
    questionComesAfterMillis < momentAfterMillis and
    voiceIsAskedAgainAfterMillis < momentAfterMillis and
    givenUpAfterMillis - brainIsAskedAgainAfterMillis >= 2000
  )

pure def lawNobodyWaitsLongerThanEightSeconds(owesAnAnswer: bool, quietMillis: int): bool =
  quietMillis >= stillThereAfterMillis implies quietMove(false, false, owesAnAnswer, false, quietMillis) != KeepQuiet
```

### When the time is up, both sides finish their sentence first

A [free call](../cloud/free.md) ends after three minutes, and the service says when. Bluebox then finishes what it is saying and begins no new answer. When the other side is talking, it waits until they are done, but never longer than eight seconds. Then it says one short goodbye, which was fetched before the call, and hangs up. When nobody is there to hear it, because a machine talks or music plays, it hangs up without a word.

```quint
type WhenTimeIsUp = HangUpWithoutAWord | LetThemFinish | SayTheShortGoodbye

pure val mostWaitForThemMillis = 8000
pure val waitedMillisValues = Set(0, 7999, 8000, 20000)

pure def whenTimeIsUp(somebodyIsThere: bool, theyAreTalking: bool, waitedMillis: int): WhenTimeIsUp =
  if (not(somebodyIsThere)) HangUpWithoutAWord
  else if (theyAreTalking and waitedMillis < mostWaitForThemMillis) LetThemFinish
  else SayTheShortGoodbye

pure def lawNobodyIsCutOffInASentence(waitedMillis: int): bool =
  waitedMillis < mostWaitForThemMillis implies whenTimeIsUp(true, true, waitedMillis) == LetThemFinish

pure def lawNobodyHoldsTheLineByTalking(theyAreTalking: bool, waitedMillis: int): bool =
  waitedMillis >= mostWaitForThemMillis implies whenTimeIsUp(true, theyAreTalking, waitedMillis) == SayTheShortGoodbye

pure def lawAPersonAlwaysHearsAGoodbye(theyAreTalking: bool, waitedMillis: int): bool =
  whenTimeIsUp(true, theyAreTalking, waitedMillis) != HangUpWithoutAWord
```

### Where the time before an answer went stands in the log of the call

A slow answer has three causes: the ears, the brain and the voice. So the log says for each answer how long after their last word its first sound came, and how much of that each of the three took. An answer counts as sounding only when its sound really plays. So the player that plays into the phone line is started before it is needed: its start alone takes half a second and more on a busy Mac. There is always one ready, silent and already running, from the beginning of the call, and when one begins to play, the next one is started. A stop ends the one that plays, so nothing of an old answer is heard after it. Nothing of what was thrown away goes on being made: when a draft or a sentence is dropped, the brain and the voice are told to stop at once.

```quint
pure val earsMillisValues = Set(0, 180, 900)
pure val brainMillisValues = Set(0, 250, 2000)
pure val voiceMillisValues = Set(0, 90, 700)

pure def firstSoundAfter(earsMillis: int, brainMillis: int, voiceMillis: int): int =
  earsMillis + brainMillis + voiceMillis

pure def countsAsSounding(itsSoundPlays: bool, wasThrownAway: bool): bool =
  itsSoundPlays and not(wasThrownAway)

pure def lawNoPartTookLongerThanTheWholeWait(earsMillis: int, brainMillis: int, voiceMillis: int): bool =
  (earsMillis >= 0 and brainMillis >= 0 and voiceMillis >= 0) implies
    (firstSoundAfter(earsMillis, brainMillis, voiceMillis) >= earsMillis and
      firstSoundAfter(earsMillis, brainMillis, voiceMillis) >= brainMillis and
      firstSoundAfter(earsMillis, brainMillis, voiceMillis) >= voiceMillis)

pure def lawNothingOfWhatWasThrownAwayIsHeard(itsSoundPlays: bool): bool =
  not(countsAsSounding(itsSoundPlays, true))
```

### A goodbye comes only after they settled it, and then Bluebox hangs up

A goodbye is never the answer to a greeting, a question, an offer or a request to wait, because then the other side still expects something. When they say nothing but goodbye, they get "Thank you. Goodbye." at once, without the brain, and nothing else. "I will not call again" is for people who want no more calls, and nobody else hears it. It comes after they agreed, told what was asked, said no or said goodbye themselves. It also comes when they ask for the same thing again and Bluebox has already given the same answer twice, because a third time does not help anybody. When the brain says goodbye too early, Bluebox leaves the goodbye out and stays on the line. After its goodbye Bluebox hangs up. When they still have something to say, it listens and answers first. The goodbye when the money or the time is used up needs no agreement.

On a bad line words get lost, and then a sentence stops in the middle, such as "from 9 to". Half a sentence settles nothing and is never taken for a whole answer. Bluebox asks once for the part that is missing, such as "Sorry, from 9 to when?". When the rest is lost a second time it does not ask a third time, and [what came out](./index.md) says what is missing.

```quint
type TheirTurn = TheyGreet | TheyAsk | TheyAskInVain | TheyOffer | TheyAskToWait | TheyBrokeOff | TheyTellSomething | TheySayGoodbye

pure def settlesIt(turn: TheirTurn): bool =
  turn == TheyTellSomething or turn == TheySayGoodbye or turn == TheyAskInVain

pure def askedAgain(turn: TheirTurn, saidTheSameTwice: bool): TheirTurn =
  if (turn == TheyAsk and saidTheSameTwice) TheyAskInVain else turn

pure def brokeOffAgain(turn: TheirTurn, wasAskedForTheRest: bool): TheirTurn =
  if (turn == TheyBrokeOff and wasAskedForTheRest) TheyTellSomething else turn

pure def asksForTheRest(turn: TheirTurn, asksThem: bool): bool =
  turn == TheyBrokeOff and not(asksThem)

pure def hangsUp(turn: TheirTurn, wantsToEnd: bool, asksThem: bool): bool =
  settlesIt(turn) and not(asksThem) and (wantsToEnd or turn == TheySayGoodbye)

pure def lawNobodyIsHungUpOnBeforeItIsSettled(turn: TheirTurn, wantsToEnd: bool, asksThem: bool): bool =
  not(settlesIt(turn)) implies not(hangsUp(turn, wantsToEnd, asksThem))

pure def lawAQuestionWaitsForItsAnswer(turn: TheirTurn, wantsToEnd: bool): bool =
  not(hangsUp(turn, wantsToEnd, true))

pure def lawNobodyAsksInVainForEver(wantsToEnd: bool): bool =
  settlesIt(askedAgain(TheyAsk, true)) and not(settlesIt(askedAgain(TheyAsk, false)))

pure def lawTheirGoodbyeEndsTheCall(wantsToEnd: bool): bool =
  hangsUp(TheySayGoodbye, wantsToEnd, false)

pure def lawHalfASentenceIsNeverTheEnd(wantsToEnd: bool, asksThem: bool): bool =
  not(hangsUp(TheyBrokeOff, wantsToEnd, asksThem))

pure def lawTheRestIsAskedForOnce(asksThem: bool): bool =
  not(asksForTheRest(brokeOffAgain(TheyBrokeOff, true), asksThem)) and
  asksForTheRest(brokeOffAgain(TheyBrokeOff, false), false)
```
