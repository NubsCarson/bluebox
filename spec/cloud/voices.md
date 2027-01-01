# Copied Voices

A person copies their own voice once, and after that it says what they type. The copy is made and spoken by one voice service, which the owner picks: Cartesia, or a server that Bluebox runs itself. Hosted Bluebox speaks only with copied voices and has no stock voices.

## Story: Speak with my own copied voice

> As a customer, I want to copy my own voice by reading a sentence out loud, use it alone and remove it for good, so that nobody can copy me without asking and nobody else can speak as me.

### A voice is copied only after the person reads a fresh sentence out loud and agrees

The service makes a sentence with three random plain words in it, for example: "My name is my own, this is my voice, and I agree that Bluebox makes a copy of it. My words are apple, river, seven." It lives 15 minutes and makes at most one voice. The person reads it at the start of one recording of 8 to 90 seconds, and says that they are 18 or older and that it is their own voice. The service listens first. All three words must be there in order, and at least 70 of every 100 words of the sentence. Only then the recording goes to the voice service. When the sentence was not heard, or the voice service did not answer, no voice is made and the same sentence can be read again while it lives. The service keeps the sentence, the time and the name of the copy at the voice service. It never keeps the recording in its database.

```quint
type CopyStatus = VoiceLive | VoiceRemoved | VoiceGone

type ReadSentence = {
  account: str,
  expiresAt: int,
  used: bool
}

type CopiedVoice = {
  account: str,
  sentenceId: str,
  createdAt: int,
  status: CopyStatus
}

type Voices = {
  clock: int,
  sentenceIds: Set[str],
  sentences: str -> ReadSentence,
  voiceIds: Set[str],
  voices: str -> CopiedVoice
}

pure val sentenceSeconds = 900
pure val shortestClipMillis = 8000
pure val longestClipMillis = 90000
pure val wordsHeardOfHundred = 70

pure val initial: Voices = {
  clock: 1,
  sentenceIds: Set(),
  sentences: Map(),
  voiceIds: Set(),
  voices: Map()
}

pure val noSentence: ReadSentence = { account: "", expiresAt: 0, used: true }
pure val noVoice: CopiedVoice = { account: "", sentenceId: "", createdAt: 0, status: VoiceGone }

pure val sentenceIdValues = Set("sentence-1", "sentence-2")
pure val voiceIdValues = Set("voice-1", "voice-2")
pure val accountValues = Set("ann", "ben")
pure val allowedValues = Set(1, 3)
pure val nextClockValues = Set(1, 2, 900, 901, 604801, 2593000)
pure val clipMillisValues = Set(0, 7999, 8000, 90000, 90001)
pure val heardWordsValues = Set(0, 16, 17, 24)
pure val allWordsValues = Set(0, 24)
pure val replacedIdValues = Set("", "voice-1", "voice-2")

pure def sentenceOf(s: Voices, sentenceId: str): ReadSentence = s.sentences.getOr(sentenceId, noSentence)
pure def voiceOf(s: Voices, voiceId: str): CopiedVoice = s.voices.getOr(voiceId, noVoice)

pure def isLive(s: Voices, voiceId: str): bool =
  s.voiceIds.contains(voiceId) and voiceOf(s, voiceId).status == VoiceLive

pure def liveVoices(s: Voices, account: str): int =
  s.voiceIds.filter(id => isLive(s, id) and voiceOf(s, id).account == account).size()

pure def clipFits(clipMillis: int): bool =
  clipMillis >= shortestClipMillis and clipMillis <= longestClipMillis

pure def sentenceHeard(randomWordsInOrder: bool, heardWords: int, allWords: int): bool =
  randomWordsInOrder and allWords > 0 and heardWords * 100 >= allWords * wordsHeardOfHundred

pure def lawTheRandomWordsAreAlwaysNeeded(heardWords: int, allWords: int): bool =
  not(sentenceHeard(false, heardWords, allWords))

pure def canAskSentence(s: Voices, sentenceId: str, account: str): bool =
  sentenceId != "" and account != "" and not(s.sentenceIds.contains(sentenceId))

pure def askSentence(s: Voices, sentenceId: str, account: str): Voices =
  {
    ...s,
    sentenceIds: s.sentenceIds.union(Set(sentenceId)),
    sentences: s.sentences.put(sentenceId, {
      account: account,
      expiresAt: s.clock + sentenceSeconds,
      used: false
    })
  }

pure def takesThePlaceOf(s: Voices, replacedId: str, account: str): bool =
  isLive(s, replacedId) and voiceOf(s, replacedId).account == account

pure def canCopyVoice(
  s: Voices,
  voiceId: str,
  sentenceId: str,
  account: str,
  allowed: int,
  heard: bool,
  agreed: bool,
  replacedId: str
): bool = {
  val sentence = sentenceOf(s, sentenceId)
  voiceId != "" and
  not(s.voiceIds.contains(voiceId)) and
  s.sentenceIds.contains(sentenceId) and
  sentence.account == account and
  not(sentence.used) and
  sentence.expiresAt > s.clock and
  heard and
  agreed and
  (takesThePlaceOf(s, replacedId, account) or liveVoices(s, account) < allowed)
}

pure def copyVoice(
  s: Voices,
  voiceId: str,
  sentenceId: str,
  account: str,
  allowed: int,
  heard: bool,
  agreed: bool,
  replacedId: str
): Voices = {
  val others =
    if (takesThePlaceOf(s, replacedId, account))
      s.voices.put(replacedId, { ...voiceOf(s, replacedId), status: VoiceRemoved })
    else s.voices
  {
    ...s,
    sentences: s.sentences.put(sentenceId, { ...sentenceOf(s, sentenceId), used: true }),
    voiceIds: s.voiceIds.union(Set(voiceId)),
    voices: others.put(voiceId, {
      account: account,
      sentenceId: sentenceId,
      createdAt: s.clock,
      status: VoiceLive
    })
  }
}

pure def canAdvanceClock(s: Voices, nextClock: int): bool = nextClock > s.clock
pure def advanceClock(s: Voices, nextClock: int): Voices = { ...s, clock: nextClock }

pure def alwaysEveryVoiceHasItsOwnReadSentence(s: Voices): bool =
  s.voiceIds.forall(id =>
    id != "" and
    s.sentenceIds.contains(voiceOf(s, id).sentenceId) and
    sentenceOf(s, voiceOf(s, id).sentenceId).used and
    sentenceOf(s, voiceOf(s, id).sentenceId).account == voiceOf(s, id).account
  ) and
  s.voiceIds.forall(id =>
    s.voiceIds.forall(other => voiceOf(s, id).sentenceId == voiceOf(s, other).sentenceId implies id == other)
  )

pure def stepAUsedSentenceStaysUsed(before: Voices, after: Voices): bool =
  before.sentenceIds.forall(id =>
    after.sentenceIds.contains(id) and
    sentenceOf(after, id).account == sentenceOf(before, id).account and
    (sentenceOf(before, id).used implies sentenceOf(after, id).used)
  )

pure def stepAVoiceStartsOnlyWithAFreshSentence(before: Voices, via: str, after: Voices): bool =
  after.voiceIds.forall(id =>
    before.voiceIds.contains(id) or (
      via == "copyVoice" and
      not(sentenceOf(before, voiceOf(after, id).sentenceId).used) and
      sentenceOf(before, voiceOf(after, id).sentenceId).expiresAt > before.clock
    )
  )

pure def sometimesASentenceRunsOut(s: Voices): bool =
  s.sentenceIds.exists(id => not(sentenceOf(s, id).used) and sentenceOf(s, id).expiresAt <= s.clock)

pure def sometimesAPersonHasTwoVoices(s: Voices): bool = liveVoices(s, "ann") == 2

pure val eval_witness_sometimesASentenceRunsOut = (
  ("askSentence", "sentence-1", "ann"),
  ("advanceClock", 901)
)

pure val eval_witness_sometimesAPersonHasTwoVoices = (
  ("askSentence", "sentence-1", "ann"),
  ("copyVoice", "voice-1", "sentence-1", "ann", 1, true, true, ""),
  ("askSentence", "sentence-2", "ann"),
  ("copyVoice", "voice-2", "sentence-2", "ann", 3, true, true, "")
)
```

### A new recording takes the place of the old voice in one step

"Record again" sends the new recording with the name of the voice that it replaces. The old voice works until the new one is there, and then both change in the same moment. When the sentence is not heard, a limit is reached or the voice service fails, the old voice stays as it was. Such an exchange needs no free place, so it also works before paying and after a change to a smaller plan. The old copy is then removed like every other one.

```quint
pure def stepTheOldVoiceGoesOnlyWhenTheNewOneIsThere(before: Voices, via: str, after: Voices): bool =
  (via == "copyVoice" and before.voiceIds.exists(id => isLive(before, id) and not(isLive(after, id)))) implies
    after.voiceIds.exists(id => not(before.voiceIds.contains(id)) and isLive(after, id))

pure def sometimesANewVoiceTookThePlace(s: Voices): bool =
  s.voiceIds.exists(id => voiceOf(s, id).status == VoiceRemoved) and liveVoices(s, "ann") == 1

pure val eval_witness_sometimesANewVoiceTookThePlace = (
  ("askSentence", "sentence-1", "ann"),
  ("copyVoice", "voice-1", "sentence-1", "ann", 1, true, true, ""),
  ("askSentence", "sentence-2", "ann"),
  ("copyVoice", "voice-2", "sentence-2", "ann", 1, true, true, "voice-1")
)
```

### A copied voice belongs to one account, and a removed voice never comes back

Only the account that made a voice sees it, speaks with it or removes it. A voice of somebody else gets exactly the same answer as a voice that does not exist. Removing a voice works at once and is final. The service first marks it as removed, then deletes the copy at the voice service, and tries again every few minutes until the voice service says that it is gone. A copy is asked for only at the voice service that made it, so another service can never say that it is gone. Deleting the account removes all its voices in the same way.

```quint
pure def maySpeakWith(s: Voices, voiceId: str, account: str): bool =
  isLive(s, voiceId) and voiceOf(s, voiceId).account == account

pure def canRemoveVoice(s: Voices, voiceId: str, account: str): bool = maySpeakWith(s, voiceId, account)

pure def removeVoice(s: Voices, voiceId: str, account: str): Voices =
  { ...s, voices: s.voices.put(voiceId, { ...voiceOf(s, voiceId), status: VoiceRemoved }) }

pure def canConfirmGone(s: Voices, voiceId: str): bool =
  s.voiceIds.contains(voiceId) and voiceOf(s, voiceId).status == VoiceRemoved

pure def confirmGone(s: Voices, voiceId: str): Voices =
  { ...s, voices: s.voices.put(voiceId, { ...voiceOf(s, voiceId), status: VoiceGone }) }

pure def stepAVoiceNeverChangesHandsOrComesBack(before: Voices, after: Voices): bool =
  before.voiceIds.forall(id =>
    after.voiceIds.contains(id) and
    voiceOf(after, id).account == voiceOf(before, id).account and
    voiceOf(after, id).sentenceId == voiceOf(before, id).sentenceId and
    voiceOf(after, id).createdAt == voiceOf(before, id).createdAt and
    (voiceOf(before, id).status != VoiceLive implies voiceOf(after, id).status != VoiceLive) and
    (voiceOf(before, id).status == VoiceGone implies voiceOf(after, id).status == VoiceGone)
  )

pure def stepAVoiceIsGoneOnlyAfterItWasRemoved(before: Voices, after: Voices): bool =
  before.voiceIds.forall(id =>
    voiceOf(before, id).status == VoiceLive implies voiceOf(after, id).status != VoiceGone
  )

pure def sometimesARemovedVoiceIsGone(s: Voices): bool =
  s.voiceIds.exists(id => voiceOf(s, id).status == VoiceGone)

pure val eval_witness_sometimesARemovedVoiceIsGone = (
  ("askSentence", "sentence-1", "ann"),
  ("copyVoice", "voice-1", "sentence-1", "ann", 1, true, true, ""),
  ("removeVoice", "voice-1", "ann"),
  ("confirmGone", "voice-1")
)
```

### Before paying a person has one voice and one fixed sentence, and a plan with money opens the rest

Before paying, the voice can say only this: "Hi, it's me. I never said this out loud. I just typed it." It costs the person nothing. Typing, saving a sound and using a key need an open plan that includes a voice, and money in the wallet. An open plan says how many voices fit. Without one, one voice fits. Voices that no longer fit after a change of plan stay, and no new one can be added. A `Link` plan includes no voice, so it opens no typing.

Copying and speaking are open while the owner has speaking switched on and nothing is stopped. An account can make 3 copies, send 10 recordings to be checked and play the fixed sentence 10 times a day. All accounts together can make 300 copies a day.

```quint
pure val copiesADay = 3
pure val checksADay = 10
pure val previewsADay = 10
pure val houseCopiesADay = 300

pure val includedValues = Set(0, 1, 3, 10)
pure val moneyLeftValues = Set(-1, 0, 100)

pure def voicesAllowed(hasOpenPlan: bool, included: int): int =
  if (hasOpenPlan and included > 1) included else 1

pure def voicesAreOpen(stopped: bool, speakingOpen: bool): bool = not(stopped) and speakingOpen

pure def maySpeakAnything(hasOpenPlan: bool, included: int, moneyLeft: int): bool =
  hasOpenPlan and included > 0 and moneyLeft > 0

pure def maySay(isFixedSentence: bool, hasOpenPlan: bool, included: int, moneyLeft: int): bool =
  isFixedSentence or maySpeakAnything(hasOpenPlan, included, moneyLeft)

pure def lawBeforePayingOneVoiceFits(included: int): bool =
  voicesAllowed(false, included) == 1

pure def lawNobodyTypesWithoutAPlan(included: int, moneyLeft: int): bool =
  not(maySay(false, false, included, moneyLeft))

pure def lawNobodyTypesWithoutMoney(hasOpenPlan: bool, included: int, moneyLeft: int): bool =
  moneyLeft <= 0 implies not(maySay(false, hasOpenPlan, included, moneyLeft))

pure def lawAStoppedServiceCopiesNothing(speakingOpen: bool): bool =
  not(voicesAreOpen(true, speakingOpen))
```

### A voice stays seven days without a plan and thirty days after the last paid day

A voice is kept for seven days after it was made, and until 30 days after the paid time of a plan ends. After that the service removes it by itself, in the same final way. So a person who only tried it leaves no copy behind, and a person whose card failed has a month to come back.

```quint
pure val trialKeptSeconds = 604800
pure val planKeptSeconds = 2592000

pure val paidUntilValues = Set(0, 1000)
pure val createdAtValues = Set(1, 1000)
pure val nowValues = Set(1, 604800, 604801, 2592999, 2593000)

pure def isKept(createdAt: int, paidUntil: int, now: int): bool =
  now < createdAt + trialKeptSeconds or (paidUntil > 0 and now < paidUntil + planKeptSeconds)

pure def lawAPaidVoiceIsKept(createdAt: int, paidUntil: int, now: int): bool =
  (paidUntil > 0 and now <= paidUntil) implies isKept(createdAt, paidUntil, now)

pure def lawAnUnpaidVoiceIsNotKeptAfterAWeek(createdAt: int, now: int): bool =
  now >= createdAt + trialKeptSeconds implies not(isKept(createdAt, 0, now))

pure def canExpireVoice(s: Voices, voiceId: str, paidUntil: int): bool =
  isLive(s, voiceId) and not(isKept(voiceOf(s, voiceId).createdAt, paidUntil, s.clock))

pure def expireVoice(s: Voices, voiceId: str, paidUntil: int): Voices =
  { ...s, voices: s.voices.put(voiceId, { ...voiceOf(s, voiceId), status: VoiceRemoved }) }

pure def stepNoVoiceEndsByItselfInTheFirstWeek(before: Voices, via: str, after: Voices): bool =
  via == "expireVoice" implies before.voiceIds.forall(id =>
    voiceOf(after, id).status != voiceOf(before, id).status implies
      before.clock >= voiceOf(before, id).createdAt + trialKeptSeconds
  )
```

### Only the person and their own Mac look after the voices, and no agent ever makes one

A voice is made, renamed and removed by the signed-in person on our pages, or by Bluebox on their own Mac. The service knows that Mac by the [key that it got with a short code](./access.md), which a person agreed to who had signed in within the last hour. A key that was copied from a page, for an agent or another program, can list the voices and speak with them, and nothing more. The key of a link and the key of an agent over a link open none of this, whatever was allowed to that agent. The list of voices says of each one whether it is a ready or an own one.

Everything else stays the same, whoever asks: the fresh sentence with its three words, the yes, the limits of a day, the places of the plan, one account for one voice and the final end of a removed voice. The Mac never says yes for the person. Before a recording leaves the Mac, the Mac's own window asks for a fingerprint or the password and says what that means: I am 18 or older, and this is my own voice. A page, an agent or a program over a link cannot answer that window. Without a yes nothing is sent. The recording itself is never written to the disk of the Mac.

This has a limit. The key lies in a file on the Mac that only this person can read. A program that runs as this person and takes the key from there gets around the window, but not around the sentence, the limits of a day and the one account. Removing the key ends that at once.

Which voice speaks for the person is [picked on the Mac](../core/home.md) and never known to the service.

```quint
type VoiceMaker = PersonOnOurPages | TheirOwnMac | CopiedKey | AgentOverALink

pure def mayLookAfterVoices(who: VoiceMaker): bool = who == PersonOnOurPages or who == TheirOwnMac

pure def mayMakeVoice(who: VoiceMaker, heard: bool, agreed: bool): bool =
  mayLookAfterVoices(who) and heard and agreed

pure def lawNoAgentEverMakesAVoice(heard: bool, agreed: bool): bool =
  not(mayMakeVoice(AgentOverALink, heard, agreed)) and not(mayMakeVoice(CopiedKey, heard, agreed))

pure def lawNobodyMakesAVoiceWithoutTheSentence(who: VoiceMaker, agreed: bool): bool =
  not(mayMakeVoice(who, false, agreed))

pure def lawNobodyMakesAVoiceWithoutTheYes(who: VoiceMaker, heard: bool): bool =
  not(mayMakeVoice(who, heard, false))
```
