# On Hold and in Phone Menus

Many calls do not start with a person. They start with a recorded voice, a menu that wants a key, and music. This page says how Bluebox gets through that without talking to a machine, without pressing a wrong key, and without missing the person who comes in the end. What a call is, how long it may last and how it ends stands in [Call](./index.md).

## Story: Wait on hold and get through a menu

> As somebody who hates waiting on the phone, I want Bluebox to press the right key, wait quietly while the music plays and start talking the moment a real person comes, so that I get my time back.

### Bluebox always knows what it hears, and speaks only to a person or to a menu that has finished

At any moment the line is one of these: a person talks, somebody talks and it is not clear yet who, a recording talks, music plays, it rings, it is quiet, or the line is dead. Bluebox speaks only while the line is quiet, and only when a person is there or a recording that asks for something has finished. When a key may be pressed has its own rule below. It says nothing at all during music, during ringing and while a recording talks, and "your call is important to us" is a recording. Singing belongs to the music. How a call begins when nobody says anything stands in [Call](./index.md). The one exception on hold is the goodbye when the waiting time is over or the hosted service has gone: it is said once, whatever plays, and then Bluebox hangs up. When nobody in this call has heard the first sentence yet, there is no goodbye either, as [Who talks when](./talk.md) says. When the ears or the brain fail in passing while nobody is there, nothing is said, because there is nobody to ask. When they fail three times in a row, the wait is over.

Soft music under somebody who talks, such as the radio in a shop, does not count as music while that person is there. Louder music does, because it means that the call was put on hold. In a loud bar the radio is nearly as loud as the person who picks up. So when only people have talked so far, music that is 3 decibels softer than their greeting still belongs to their room.

While Bluebox talks it goes on listening, to whoever talks and for music. When music that is not from their room plays for a second, nobody listens any more. Then Bluebox stops and waits on hold.

In a restaurant or a call centre other people talk behind the person. Bluebox goes by the voice of the person who picked up: whatever is clearly softer, 7 decibels or more, is somebody else and counts as quiet. Only a voice can be somebody else. When the line was as good as silent while the ears say that somebody talked, the ears were late, and the words are those of the person. So the person gets an answer although the room is never silent, and nobody else does. This is for people only. A recording has nobody behind it, so its short and soft words, such as "press two" after a loud sentence, are always its own and are heard like the rest. A person has finished when the ears say so, or when what they said may be complete and their own voice has been quiet for 0.8 seconds. When the ears give words while this voice still sounds, they are behind. Then what they give next belongs to the same sentence, however soft the line has become, and is never taken for somebody else. Where a song or many voices go on behind the person, the ears often find no end at all. So when the loudest voice has been gone for 1.5 seconds and only softer music or talk goes on without a pause, Bluebox asks the ears for the words they have.

Many phone systems say "Hello!" first and go on after a pause. So a single hello right after the pick-up is answered only when nothing has followed for 1.3 seconds.

```quint
type OnTheLine = PersonTalks | SomebodyTalks | RecordingTalks | HoldMusic | LineRings | QuietLine | LineDead

pure def maySpeak(line: OnTheLine, personIsThere: bool, menuWaits: bool): bool =
  line == QuietLine and (personIsThere or menuWaits)

pure def lawNothingIsSaidOnHold(line: OnTheLine, personIsThere: bool, menuWaits: bool): bool =
  (line == HoldMusic or line == RecordingTalks or line == LineRings) implies
    not(maySpeak(line, personIsThere, menuWaits))

pure def lawNobodyIsTalkedOver(line: OnTheLine, personIsThere: bool, menuWaits: bool): bool =
  maySpeak(line, personIsThere, menuWaits) implies line == QuietLine

pure def lawNobodyAsksSoNobodyIsAnswered(line: OnTheLine): bool =
  not(maySpeak(line, false, false))
```

### Every new person hears first for whom Bluebox calls, and it is not repeated while they talk

A new person hears the same first words as at the start of every call: for whom Bluebox calls, and then what the call is about. Whoever talks first after music, a recording, ringing or a promise to put the call through counts as a new person, and so does a voice after 20 quiet seconds. Bluebox cannot tell whether it is the same person who is back. So whoever comes later in the call hears that first sentence again, and then Bluebox goes on from what they just said: it answers them, or it says what the call is about when they do not know yet. As long as only machines have talked, nobody has heard anything yet. So whatever Bluebox has said into an announcement or a menu, the first person hears the whole first sentence with its question in one breath.

On a slow internet line the words of a new person can come many seconds late. Bluebox hears by itself that somebody has talked after the music, and it notices when the ears are late: a sign that it sends them every second has not been answered for 1.5 seconds, or a piece of sound is still with them. When the line has then been quiet for three seconds without a word from the ears, Bluebox does not let them wait any longer and says its first sentence. What they said before that is answered with it. Ears that are on time and write nothing down have heard music, and then nothing is said. While the same person goes on talking nothing is repeated. When somebody asks to wait, Bluebox keeps quiet and answers only when it stays quiet and no music starts. Whoever only says "one moment, please" before anybody has talked gets no answer at all: the wait goes on.

A person does not say the same sentence again and again. A sentence of more than three words that comes for the third time is a recording, however friendly it is, and is not answered again. A few unclear words, such as "Billing", are a person when the line then stays quiet for three seconds, and already after one and a half when it rang right before. Ears also make words out of music and noise. So while nobody is there, a lone "uh" or "thank you", and a note such as "*music*", is nobody, and Bluebox waits for the next words.

Many menus end with "stay on the line, and somebody will help you", and then somebody does. Whoever talks behind a menu is no longer the menu, and their words are judged by themselves. That is so after any ringing, after the pause that ends a menu, one second after a menu has asked to stay on the line, and already 0.7 seconds after the menu when the words are those of a person, such as "this is Priya" or "who am I speaking with". Without ringing, words that name keys and words of a recording still belong to the menu. A person behind a menu hears the first sentence like everybody else, and never a key or a few words that were meant for the machine.

The ears sometimes end a sentence one word too early, such as "How can I help", and give the last word a second later by itself: "you?". Up to three such words belong to the sentence before when nobody has begun to talk anew since and they say nothing new. They get no answer of their own, and what Bluebox is saying goes on. Words that say something new, such as "at nine", are always answered. When the first sentence of a person is plainly not finished yet, such as "May I have your", Bluebox waits for 1.6 quiet seconds instead of one. An offer of help is finished enough, because behind "How can I help" nothing comes that changes the answer, so it is answered as fast as a whole question.

When somebody puts the call on hold, any music that follows is hold music, however soft it is. A ring before they picked up is never taken for the sound of their room.

An answering machine gets the first words as a message, after its beep, or after four quiet seconds when no beep comes. Then Bluebox says goodbye, hangs up and tells the person "Left a message, nobody picked up". Some mailboxes only say names and "you know what to do". So a single beep within five seconds of the first words of a call makes a mailbox of them, unless these words are clearly those of a person or a menu, or music has played. Ringing and a busy tone are no such beep. A mailbox that is full or not set up gets nothing, and the person reads "The mailbox takes no message, nobody picked up". A machine that asks who is calling and why, before it rings anybody, hears the same first words, without a word about an AI. One that asks whether the caller is a robot, or wants a proof that it is none, has asked, and so it hears the truth: "I'm an AI, calling for Dave." and then the question. Bluebox never tells a machine that it is a person, not with words and not with a key.

```quint
pure val quietSecondsOfANewPerson = 20
pure val quietSecondsValues = Set(0, 1, 19, 20, 21, 600)

pure def isSomebodyNew(talkedBefore: bool, wasOnHold: bool, wasPassedOn: bool, quietSeconds: int): bool =
  not(talkedBefore) or wasOnHold or wasPassedOn or quietSeconds >= quietSecondsOfANewPerson

pure def lawAfterTheHoldEverybodyIsNew(talkedBefore: bool, wasPassedOn: bool, quietSeconds: int): bool =
  isSomebodyNew(talkedBefore, true, wasPassedOn, quietSeconds)

pure def lawTheFirstPersonIsNew(wasOnHold: bool, wasPassedOn: bool, quietSeconds: int): bool =
  isSomebodyNew(false, wasOnHold, wasPassedOn, quietSeconds)

pure def lawTheSamePersonHearsItOnce(quietSeconds: int): bool =
  quietSeconds < quietSecondsOfANewPerson implies not(isSomebodyNew(true, false, false, quietSeconds))

pure val mostLateLastWords = 3
pure val lateWordsValues = Set(1, 2, 3, 4, 12)

pure def isALateLastWord(newVoiceSince: bool, lateWords: int, saysSomethingNew: bool): bool =
  not(newVoiceSince) and not(saysSomethingNew) and lateWords <= mostLateLastWords

pure def lawWhatIsNewIsAlwaysAnswered(newVoiceSince: bool, lateWords: int): bool =
  not(isALateLastWord(newVoiceSince, lateWords, true))

pure def lawWhoBeginsAnewIsAlwaysAnswered(lateWords: int, saysSomethingNew: bool): bool =
  not(isALateLastWord(true, lateWords, saysSomethingNew))

pure val shortestVoiceMillis = 600
pure val mostQuietWithoutWordsMillis = 3000
pure val unheardVoiceMillisValues = Set(0, 599, 600, 4000)
pure val quietWithoutWordsValues = Set(0, 2999, 3000, 9000)

pure val earsAreLateAfterMillis = 1500

pure def somebodyIsWaiting(unheardVoiceMillis: int, quietWithoutWords: int, lineIsQuiet: bool, earsAreLate: bool): bool =
  lineIsQuiet and earsAreLate and unheardVoiceMillis >= shortestVoiceMillis and quietWithoutWords >= mostQuietWithoutWordsMillis

pure def lawNobodyWaitsForEarsThatAreStuck(unheardVoiceMillis: int): bool =
  unheardVoiceMillis >= shortestVoiceMillis implies somebodyIsWaiting(unheardVoiceMillis, mostQuietWithoutWordsMillis, true, true)

pure def lawMusicAndSilenceAreNobody(unheardVoiceMillis: int, quietWithoutWords: int, earsAreLate: bool): bool =
  not(somebodyIsWaiting(0, quietWithoutWords, true, earsAreLate)) and
  not(somebodyIsWaiting(unheardVoiceMillis, quietWithoutWords, false, earsAreLate)) and
  not(somebodyIsWaiting(unheardVoiceMillis, quietWithoutWords, true, false))

pure val personPauseMillis = 700
pure val lastSentencePauseMillis = 1000
pure val pauseMillisValues = Set(0, 699, 700, 999, 1000, 2599, 2600, 9000)

pure def isBehindTheMenu(hasRung: bool, soundsLikeAPerson: bool, saidToStay: bool, pauseMillis: int): bool =
  hasRung or pauseMillis >= menuPauseMillis or
  (soundsLikeAPerson and pauseMillis >= personPauseMillis) or
  (saidToStay and pauseMillis >= lastSentencePauseMillis)

pure def lawNobodyIsTheMenuAfterTheRinging(soundsLikeAPerson: bool, saidToStay: bool, pauseMillis: int): bool =
  isBehindTheMenu(true, soundsLikeAPerson, saidToStay, pauseMillis)

pure def lawAPersonIsHeardSoonerThanAMenuEnds(saidToStay: bool, pauseMillis: int): bool =
  pauseMillis >= personPauseMillis implies isBehindTheMenu(false, true, saidToStay, pauseMillis)

pure def lawAMenuMayTakeABreath(soundsLikeAPerson: bool, saidToStay: bool, pauseMillis: int): bool =
  pauseMillis < personPauseMillis implies not(isBehindTheMenu(false, soundsLikeAPerson, saidToStay, pauseMillis))
```

### Whoever talks while Bluebox speaks is heard from the first word

People do not wait until Bluebox has finished. They answer a little early, they begin in the same moment, or they say something in between. So the sound of the line goes to the ears all the time, also while Bluebox speaks. Live ears get it as it comes, and without them Bluebox cuts out each voice as always. A sentence that began just before Bluebox spoke, or that goes on when Bluebox has finished, stays one sentence with its first word in it. On a call through the iPhone such words can stop Bluebox, as [Answer At Once](./quick.md) says. On a phone account nothing stops it, and they get their answer when it has finished. There a mhm that is over before Bluebox has finished is only a nod and gets no answer. When at least three of Bluebox's own last words come back from a phone account while it speaks, that is an echo, and nobody has said anything.

Somebody who goes on after a short pause is not talked over either. The first sounds of their next sentence are never taken for other people behind them, and neither are words of theirs that Bluebox has just begun to speak over. Other people and music count as the sound of their room only while they go on. So hold music that has stopped is no longer in the room. Otherwise Bluebox would take the soft parts of their words for silence, begin too early and lose the beginning of a sentence.

On a busy Mac or a bad connection the sound of the line can come late and then all at once. That is no silence, and a gap in the middle of a word would make two sentences of one. So Bluebox takes it for silence only when nothing has come for more than a second, or for more than 0.4 seconds on a phone account.

```quint
type SaidOverUs = NotOverUs | PartlyOverUs | WhollyOverUs

pure val leastWordsOfAnEcho = 3
pure val lateOnTheMacMillis = 1000
pure val lateOnAPhoneAccountMillis = 400
pure val nothingCameForValues = Set(0, 200, 400, 401, 1000, 1001, 5000)

pure def isOnlyANod(over: SaidOverUs, isAMhm: bool): bool =
  over == WhollyOverUs and isAMhm

pure def soundIsOnlyLate(nothingCameFor: int, isOnTheMac: bool): bool =
  nothingCameFor <= (if (isOnTheMac) lateOnTheMacMillis else lateOnAPhoneAccountMillis)

pure def lawRealWordsAreNeverOnlyANod(over: SaidOverUs): bool =
  not(isOnlyANod(over, false))

pure def lawWhatGoesOnAfterBlueboxIsAnswered(isAMhm: bool): bool =
  not(isOnlyANod(PartlyOverUs, isAMhm)) and not(isOnlyANod(NotOverUs, isAMhm))

pure def lawSoundThatIsLateIsNoSilence(nothingCameFor: int, isOnTheMac: bool): bool =
  nothingCameFor <= lateOnAPhoneAccountMillis implies soundIsOnlyLate(nothingCameFor, isOnTheMac)

pure def lawALineThatSendsNothingIsQuiet(nothingCameFor: int, isOnTheMac: bool): bool =
  nothingCameFor > lateOnTheMacMillis implies not(soundIsOnlyLate(nothingCameFor, isOnTheMac))
```

### Only phone keys are pressed, at most 12 at a time, and never a number that nobody wrote

The brain may answer a menu with keys instead of words. Code checks this answer before a tone is made: only 0 to 9, `*` and `#`, at most 12 at a time, with commas as pauses, and nothing else in the answer. Keys next to words are not pressed, and they are not read out either. Keys are pressed for a menu and never while a person talks with Bluebox. A sentence of a person that only sounds like a menu, such as "Could you please say that again?", is not one. What Bluebox says to a machine that wants words has at most 16 words, and every number in it follows the same rules as the keys, also when it is said in words such as "forty-one". It never gives a machine the name of a person that stands neither in what the person wrote nor in what the machine said.

One key is pressed only when the words that were really heard name it, such as "press two" or "for service, two", or when this one digit is a number that stands in what the person wrote, such as the number of guests. Menus often say "press" only once, so a key also counts as named when it follows in the same sentence, such as "or two for no", "zero for the front desk" or "or the pound key to go back". A number that counts something, such as "orders of two or more" or "from 9 to 5", is no key. A key that no menu named is never tried, not even 0. When the brain wanted another key than the only one that was named, the one that is left is not pressed instead, because waiting is better than a wrong yes. Two digits or more are a number. A number is pressed only when it stands in what the person wrote for this call, or when the recording itself said it and it has at most 6 digits, such as an extension. So a card, a bank account, a PIN or an identity number is never pressed unless the person wrote it down for this call, and nobody gets one out of Bluebox digit by digit. Each tone lasts 160 thousandths of a second, because old systems miss tones under 100.

On a call through the iPhone a key that is only played as a sound does not arrive, because the phone network swallows it. So there Bluebox opens the keypad in the small window that macOS shows for this very call, presses the real keys one after the other and goes back. It knows the keypad by its keys, and the buttons by the words that macOS itself has for them in every language. It presses nothing in a window for another number, and hanging up works at any moment, also while the keypad is open. When there is no such keypad, the keys go out as a sound, and the log says so. A phone account always takes them as a sound. When Bluebox cannot tell whether a key was pressed, it does not press it a second time, neither there nor as a sound. The person reads the key only after it has gone out.

```quint
pure val mostKeysAtOnce = 12
pure val longestSaidNumber = 6
pure val toneMilliseconds = 160
pure val shortestToneMilliseconds = 100

pure val keyCountValues = Set(0, 1, 2, 6, 7, 12, 13)
pure val digitsValues = Set(0, 1, 2, 6, 7, 12)

pure def numberIsKnown(digits: int, isWritten: bool, isSaid: bool): bool =
  digits >= 1 and (isWritten or (digits > 1 and isSaid and digits <= longestSaidNumber))

pure def mayPress(menuWaits: bool, onlyPhoneKeys: bool, keyCount: int, isNamed: bool, digits: int, isWritten: bool, isSaid: bool): bool =
  menuWaits and onlyPhoneKeys and keyCount >= 1 and keyCount <= mostKeysAtOnce and
  ((keyCount == 1 and isNamed) or numberIsKnown(digits, isWritten, isSaid))

pure def lawNoKeyThatNobodyNamed(menuWaits: bool, onlyPhoneKeys: bool, isSaid: bool): bool =
  not(mayPress(menuWaits, onlyPhoneKeys, 1, false, 1, false, isSaid)) and not(mayPress(menuWaits, onlyPhoneKeys, 1, false, 0, false, isSaid))

pure def lawNoLongNumberThatNobodyWrote(menuWaits: bool, onlyPhoneKeys: bool, keyCount: int, digits: int, isSaid: bool): bool =
  (keyCount > 1 and digits > longestSaidNumber) implies not(mayPress(menuWaits, onlyPhoneKeys, keyCount, true, digits, false, isSaid))

pure def lawNoNumberOutOfNowhere(menuWaits: bool, onlyPhoneKeys: bool, keyCount: int, isNamed: bool, digits: int): bool =
  keyCount > 1 implies not(mayPress(menuWaits, onlyPhoneKeys, keyCount, isNamed, digits, false, false))

pure def lawAtMostTwelveKeys(menuWaits: bool, onlyPhoneKeys: bool, keyCount: int, isNamed: bool, digits: int, isWritten: bool, isSaid: bool): bool =
  mayPress(menuWaits, onlyPhoneKeys, keyCount, isNamed, digits, isWritten, isSaid) implies (keyCount >= 1 and keyCount <= mostKeysAtOnce)

type KeypadSays = AllPressed | NoKeypad | NotSure
type KeysWent = AsRealKeys | AsSound | NobodyKnows

pure def howTheKeysWent(says: KeypadSays): KeysWent =
  if (says == AllPressed) AsRealKeys
  else if (says == NoKeypad) AsSound
  else NobodyKnows

pure def mayNameTheKeys(went: KeysWent): bool = went != NobodyKnows

pure def lawNoKeyGoesOutTwice(says: KeypadSays): bool =
  howTheKeysWent(says) == AsSound implies says == NoKeypad

pure def lawOnlyKeysThatWentOutAreShown(says: KeypadSays): bool =
  mayNameTheKeys(howTheKeysWent(says)) iff says != NotSure

pure def lawNoKeysForAPerson(onlyPhoneKeys: bool, keyCount: int, isNamed: bool, digits: int, isWritten: bool, isSaid: bool): bool =
  not(mayPress(false, onlyPhoneKeys, keyCount, isNamed, digits, isWritten, isSaid))
```

### A menu is heard to its end before a key is pressed

Real ears write a menu down in pieces, one for each choice, and many menus pause between two choices or begin again without a pause. So a menu counts as heard only when it has been quiet for 2.6 seconds, or when it begins again. On a slow internet line the ears come late, so quiet on the line does not mean that they have heard everything. Bluebox measures how long they need to notice a voice, waits as much longer as they need more than a second, and lets them finish what they are still writing down. Only then may a key go out, and the brain has been given all the words of the menu together. Menus often ask first and name the keys a moment later, such as "Would you like to take part in a survey?" and then "Press one for yes". So what a recording said in the last five seconds before its keys is given to the brain with them. Nothing is ever decided by how a recording begins, because a new menu can begin with the same words as the old one.

When no choice is right yet, Bluebox waits for more. After 5 quiet seconds, or when the menu begins again, nothing more comes. When the recording has asked for words and the brain already gave some, they are said then. Otherwise the brain is asked once more and may also say in a few words what the caller wants, or stay on the line. An offer to call back, a survey and advertising are never taken, but a key that keeps the place in the line is pressed. That does not depend on the brain alone: a key whose own choice is a call back or a survey is not pressed, and neither is the one that says yes to such an offer in the sentence before.

After a key Bluebox waits for what the line does. No second key goes out while the first one is being pressed. What a recording said before the key belongs to the old menu, also when the ears write it down later, so it is never a reason for another key. Only a menu that is said after the key can ask for the next one.

Sometimes the ears miss what a key is for and write only "Press one. Press two.", or they miss the key itself, or give no words at all for a part in which somebody talked. Nothing is guessed then. Bluebox keeps the sound of the last 40 seconds, so it first listens to this menu once more, whole and out of this sound. When a key still has no meaning, it is not pressed, and Bluebox waits until the menu is said again. Many menus also name a key for hearing it again. This key is pressed when something was missed, or when nothing else in the menu fits after all of it was heard, and at most twice in a call.

A key disturbs nobody, so it may also go out while soft music plays under the menu or after it, and in the short gap after a sentence of a menu that has begun again. It never goes out while somebody is talking.

```quint
pure val menuPauseMillis = 2600
pure val nothingMoreMillis = 5000
pure val quietMillisValues = Set(0, 700, 2599, 2600, 4999, 5000)

pure def menuIsHeard(quietMillis: int, beginsAgain: bool): bool =
  beginsAgain or quietMillis >= menuPauseMillis

pure def nothingMoreComes(quietMillis: int, beginsAgain: bool): bool =
  beginsAgain or quietMillis >= nothingMoreMillis

pure def keyMayGoOut(quietMillis: int, beginsAgain: bool, somebodyTalks: bool): bool =
  menuIsHeard(quietMillis, beginsAgain) and not(somebodyTalks)

pure def mayPressAgain(wasSaidAfterTheLastKey: bool, isBeingPressed: bool): bool =
  wasSaidAfterTheLastKey and not(isBeingPressed)

pure val secondsOfSoundKept = 40
pure val mostTimesPlayedAgain = 2
pure val timesPlayedAgainValues = Set(0, 1, 2, 3)

pure def keyMayBeChosen(heardWhatItIsFor: bool, playsItAgain: bool, somethingWasMissed: bool, nothingElseFits: bool, timesPlayedAgain: int): bool =
  heardWhatItIsFor and
  (not(playsItAgain) or ((somethingWasMissed or nothingElseFits) and timesPlayedAgain < mostTimesPlayedAgain))

pure def lawOneKeyAndThenItWaits(isBeingPressed: bool): bool =
  not(mayPressAgain(false, isBeingPressed)) and not(mayPressAgain(true, true))

pure def lawNoKeyIsGuessed(playsItAgain: bool, somethingWasMissed: bool, nothingElseFits: bool, timesPlayedAgain: int): bool =
  not(keyMayBeChosen(false, playsItAgain, somethingWasMissed, nothingElseFits, timesPlayedAgain))

pure def lawAMenuThatWasUnderstoodIsNotPlayedAgain(heardWhatItIsFor: bool, timesPlayedAgain: int): bool =
  not(keyMayBeChosen(heardWhatItIsFor, true, false, false, timesPlayedAgain))

pure def lawNoMenuIsPlayedForEver(heardWhatItIsFor: bool, somethingWasMissed: bool, nothingElseFits: bool, timesPlayedAgain: int): bool =
  timesPlayedAgain >= mostTimesPlayedAgain implies not(keyMayBeChosen(heardWhatItIsFor, true, somethingWasMissed, nothingElseFits, timesPlayedAgain))

pure def lawNoKeyInTheMiddleOfAMenu(quietMillis: int, somebodyTalks: bool): bool =
  quietMillis < menuPauseMillis implies not(keyMayGoOut(quietMillis, false, somebodyTalks))

pure def lawNoKeyWhileSomebodyTalks(quietMillis: int, beginsAgain: bool): bool =
  not(keyMayGoOut(quietMillis, beginsAgain, true))

pure def lawTheEndComesAfterTheLastWords(quietMillis: int, beginsAgain: bool): bool =
  nothingMoreComes(quietMillis, beginsAgain) implies menuIsHeard(quietMillis, beginsAgain)
```

### The person chooses how long to wait, 20 minutes unless they say otherwise

The waiting time counts all the time without a person, from the moment somebody or something picks up. It stands still while a person is there. It is 20 minutes, or what the person chose from 1 to 25. Nothing longer is taken, because no call lasts longer than 30 minutes, whichever way it was placed, and 5 of them are kept for talking. When the time is over and somebody talks just then, or the music has just stopped, Bluebox finds out first who it is. Then it says one kind goodbye if somebody was there before, hangs up and tells the person "Waited 20 minutes, nobody came". After the goodbye it listens for 2 more seconds. When somebody talks then, it stays and greets them.

```quint
pure val usualHoldMinutes = 20
pure val mostHoldMinutes = 25
pure val minutesKeptForTalking = 5

pure val chosenValues = Set(-1, 0, 1, 20, 25, 26, 90)
pure val waitedSecondsValues = Set(0, 59, 60, 1199, 1200, 1500, 9000)

pure def holdMinutes(chosen: int): int =
  if (chosen < 1) usualHoldMinutes
  else if (chosen > mostHoldMinutes) mostHoldMinutes
  else chosen

pure def waitedLongEnough(waitedSeconds: int, chosen: int): bool =
  waitedSeconds >= holdMinutes(chosen) * 60

pure def lawNoWaitIsLongerThanAllowed(chosen: int): bool =
  holdMinutes(chosen) >= 1 and holdMinutes(chosen) <= mostHoldMinutes

pure def lawAWaitHasItsWholeTime(waitedSeconds: int, chosen: int): bool =
  waitedSeconds < holdMinutes(chosen) * 60 implies not(waitedLongEnough(waitedSeconds, chosen))

pure def lawEveryWaitEnds(waitedSeconds: int, chosen: int): bool =
  waitedSeconds >= mostHoldMinutes * 60 implies waitedLongEnough(waitedSeconds, chosen)

pure val listensAfterGoodbyeMillis = 2000
pure val sinceGoodbyeMillisValues = Set(0, 1999, 2000, 9000)

pure def mayHangUp(sinceGoodbyeMillis: int, somebodyTalks: bool): bool =
  sinceGoodbyeMillis >= listensAfterGoodbyeMillis and not(somebodyTalks)

pure def lawNobodyIsHungUpOnWhileTheyTalk(sinceGoodbyeMillis: int): bool =
  not(mayHangUp(sinceGoodbyeMillis, true))
```

### The ears are open whenever somebody may talk, and rest while the same sound goes on

Live ears cost a little for every second, so Bluebox takes the simple way: they are open whenever somebody may talk, and all the time while a person is there. It rather hears an announcement ten times than one person too late.

Bluebox knows the sound of the line by itself. Music, ringing, noise or silence that goes on as before lets the ears rest 3 seconds after the last new sound and 2 seconds after the last words. Every sound that is new, such as a voice or music that stops, opens them again, and in loud noise without music a small change is enough, and they also get the second before it, so no first word is lost. After 30 seconds of rest at most they listen for a moment, in case somebody sounds like the music. So music costs next to nothing, an announcement is paid each time it comes, and 20 minutes on hold with an announcement every 45 seconds are about 7 and a half minutes of listening.

When live ears are not open or go away in the middle of a call, Bluebox cuts out each voice itself and sends it as a piece, as [The Ears](../cloud/ears.md) says. The words of a turn that was open then are sent again and not lost, and neither are words that were said while the live ears were still opening or while Bluebox spoke. Live ears hear whole sentences and pieces only parts of them, so Bluebox does not stay with the pieces for the whole call. It tries the live ears again after 4 seconds, then after 15 and then every minute, always in a moment when nobody talks. When they fail again, only the time until that is known is lost. So after the third failure in a row they are only tried again while nobody is there. Live ears that refuse, such as without money, are not tried again. The live line is opened with the first sound of the call, before anybody has picked up, so that it is ready for the first word. On the Mac the sound part is there earlier and gives silence while [the Call window](./index.md) still waits for somebody to press. So there the live line stays closed until Call was pressed or the End button shows. Before that nothing is asked of the hosted service, the waiting costs nothing, and it is no try of the [free call](../cloud/free.md). Until then nothing is sent and nothing is paid.

Thinking costs money, too. While nobody is there the brain is asked only about a menu, at most three times about the same one, and about a voice whose words do not say who it is. Such a question is asked at most 5 times and once more for each minute of waiting. Nothing is fetched from the hosted voice while Bluebox waits.

```quint
pure def opensTheEars(hasSound: bool, isOnItsWay: bool): bool =
  hasSound and isOnItsWay

pure def lawNothingIsAskedWhileTheWindowWaits(hasSound: bool): bool =
  not(opensTheEars(hasSound, false))

pure val firstQuestions = 5
pure val secondsAfterANewSound = 3
pure val secondsAfterWords = 2
pure val mostSecondsOfRest = 30
pure val askedValues = Set(0, 4, 5, 25, 30, 31)
pure val sinceNewSoundValues = Set(0, 2, 3, 29, 30, 600)
pure val sinceWordsValues = Set(0, 1, 2, 600)

pure def earsListen(personIsThere: bool, sinceNewSound: int, sinceWords: int): bool =
  personIsThere or sinceNewSound < secondsAfterANewSound or sinceWords < secondsAfterWords

pure def earsHaveRestedEnough(sinceNewSound: int): bool =
  sinceNewSound >= mostSecondsOfRest

pure val triesWhileSomebodyIsThere = 2
pure val failuresValues = Set(0, 1, 2, 3, 20)

pure def secondsUntilTheEarsAreTriedAgain(failuresBefore: int): int =
  if (failuresBefore <= 0) 4 else if (failuresBefore == 1) 15 else 60

pure def mayTryTheEarsAgain(failures: int, personIsThere: bool): bool =
  not(personIsThere) or failures <= triesWhileSomebodyIsThere

pure def lawTheLiveEarsComeBack(failuresBefore: int): bool =
  secondsUntilTheEarsAreTriedAgain(failuresBefore) >= 4 and secondsUntilTheEarsAreTriedAgain(failuresBefore) <= 60 and
  mayTryTheEarsAgain(failuresBefore, false)

pure def lawNobodyWaitsForEarsThatKeepFailing(failures: int): bool =
  failures > triesWhileSomebodyIsThere implies not(mayTryTheEarsAgain(failures, true))

pure def mayAskTheBrain(asked: int, waitedSeconds: int): bool =
  asked < firstQuestions + waitedSeconds / 60

pure def lawAPersonIsAlwaysHeard(sinceNewSound: int, sinceWords: int): bool =
  earsListen(true, sinceNewSound, sinceWords)

pure def lawANewSoundOpensTheEars(personIsThere: bool, sinceWords: int): bool =
  earsListen(personIsThere, 0, sinceWords)

pure def lawTheSameMusicIsNotPaid(sinceNewSound: int, sinceWords: int): bool =
  (sinceNewSound >= secondsAfterANewSound and sinceWords >= secondsAfterWords) implies not(earsListen(false, sinceNewSound, sinceWords))

pure def lawAWholeWaitNeedsFewQuestions(asked: int, waitedSeconds: int): bool =
  (asked >= firstQuestions + mostHoldMinutes and waitedSeconds < (mostHoldMinutes + 1) * 60) implies not(mayAskTheBrain(asked, waitedSeconds))
```

### The person reads in one line what happens on the line

The line says how long Bluebox has been waiting, which key it pressed and that somebody is there: "On hold for 6 minutes", "A menu: pressed 2", "Somebody is there". When a person picks up at once there is nothing to show. "A mailbox answers" and "A machine asks who is calling" are shown the same way. What a recording said is kept with the words of the call, each recording once and at most 12 of them, and is never counted as something a person said. When the line closes behind a recording and nobody ever came, the person reads what it said: "Only a recording answered". Started minutes are not counted. A number with more than two keys is not shown, only how many keys it had.

```quint
pure def wholeMinutes(waitedSeconds: int): int =
  if (waitedSeconds < 0) 0 else waitedSeconds / 60

pure def lawNoMinuteIsInvented(waitedSeconds: int): bool =
  waitedSeconds >= 0 implies (
    wholeMinutes(waitedSeconds) * 60 <= waitedSeconds and
    waitedSeconds < (wholeMinutes(waitedSeconds) + 1) * 60
  )
```
