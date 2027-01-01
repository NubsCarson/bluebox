# Bluebox Console

The pages of Bluebox, owned by `apps/console`: the website where a person copies their own voice and types what it says, and the control panel of a Bluebox on a person's own computer.

The same built pages are served in three places: by `bluebox serve` on a person's own computer, on the public site, and by the hosted service.

- [Calls from your own phone](./calls.md)

## Story: Choose between running Bluebox myself and paying for hosting

> As a visitor, I want to see plainly what Bluebox costs before I pay, and still find how to run it myself, so that I am never charged by surprise.

### Only the hosted service sells, and a copy on my own computer never calls it

The first page offers the hosted service. How to run Bluebox yourself is on the page for developers. A copy on a person's own computer shows no buying button and makes no request to the hosted service. It links to a person's account there in one case only: a [call](./calls.md) needs a key, a voice, a plan or money that is missing. The public site shows the prices and at most one link to the hosted service, and only when that address was given when the site was built. Buying buttons appear only on the hosted service, and only for what it offers right now.

```quint
type Place = OwnComputer | PublicSite | HostedService

pure def callsHosted(place: Place): bool = place == HostedService

pure def linksToHosted(place: Place, hostedAddressKnown: bool): bool =
  place == PublicSite and hostedAddressKnown

pure def sells(place: Place, offered: bool): bool =
  place == HostedService and offered

pure def lawAnOwnCopyNeverSellsCallsOrLinks(offered: bool, hostedAddressKnown: bool): bool =
  not(callsHosted(OwnComputer)) and
  not(sells(OwnComputer, offered)) and
  not(linksToHosted(OwnComputer, hostedAddressKnown))

pure def lawNothingIsSoldThatIsNotOffered(place: Place): bool =
  not(sells(place, false))
```

### An address the pages do not know counts as the person's own computer

The pages ask their own address two things: whether a Bluebox runs there, and what is for sale there. A Bluebox that answers wins, so a person's own copy never even asks what is for sale. Only an address that answers with a complete offer is the hosted service. Without both answers the pages show the public site on our known public addresses, and treat every other address as a person's own computer, where nothing is sold.

```quint
pure def placeOf(blueboxAnswers: bool, offerAnswers: bool, knownPublicAddress: bool): Place =
  if (blueboxAnswers) OwnComputer
  else if (offerAnswers) HostedService
  else if (knownPublicAddress) PublicSite
  else OwnComputer

pure def lawNothingIsSoldWithoutAnAnsweredOffer(blueboxAnswers: bool, knownPublicAddress: bool): bool =
  not(sells(placeOf(blueboxAnswers, false, knownPublicAddress), true))

pure def lawARunningBlueboxIsAlwaysOnesOwn(offerAnswers: bool, knownPublicAddress: bool): bool =
  placeOf(true, offerAnswers, knownPublicAddress) == OwnComputer
```

## Story: Make my own voice in the browser

> As a person who never used such a tool, I want to read a few lines out loud and hear my own voice say something I never said, so that I know it works before I pay.

### One thing is asked at a time, and payment is asked only after the voice was heard

First the person signs in with an email address, because a copied voice belongs to somebody. Then the page shows a sentence to read out loud and a short friendly text after it. The microphone is on only while a recording runs. A microphone can need a moment to start, so the page asks to read only once sound arrives, and its clock counts only what was recorded. The recording stays in the browser until the person has listened to it, ticked that it is their own voice and that they are 18 or older, and pressed the button. Then the page plays one fixed sentence in the new voice. Only after that it asks for a plan. A person whose plan is already open goes on to typing.

```quint
type VoiceStep = SignInStep | RecordStep | HearStep | PayStep | TypeStep

pure def nextStep(signedIn: bool, hasVoice: bool, maySpeak: bool, heardIt: bool): VoiceStep =
  if (not(signedIn)) SignInStep
  else if (not(hasVoice)) RecordStep
  else if (maySpeak) TypeStep
  else if (not(heardIt)) HearStep
  else PayStep

pure def maySendRecording(listened: bool, agreed: bool, sending: bool): bool =
  listened and agreed and not(sending)

pure def lawNothingIsRecordedBeforeSignIn(hasVoice: bool, maySpeak: bool, heardIt: bool): bool =
  nextStep(false, hasVoice, maySpeak, heardIt) == SignInStep

pure def lawPaymentComesAfterHearing(signedIn: bool, hasVoice: bool, maySpeak: bool, heardIt: bool): bool =
  nextStep(signedIn, hasVoice, maySpeak, heardIt) == PayStep implies (hasVoice and heardIt)

pure def lawAnOpenPlanIsNotAskedToPayAgain(signedIn: bool, hasVoice: bool, heardIt: bool): bool =
  nextStep(signedIn, hasVoice, true, heardIt) != PayStep

pure def lawNoRecordingLeavesWithoutAYes(listened: bool, sending: bool): bool =
  not(maySendRecording(listened, false, sending))
```

## Story: Type words and hear them in my voice

> As a customer, I want to type anything, hear it in my own voice and keep the sound, so that I can use my voice without speaking.

### One text at a time is spoken, when it fits and the plan allows it

A text has 1 to 2,000 letters. The button waits while a text is being spoken. The sound starts while the rest is still being made, and the person can stop it, play it again and save it as a file. The page shows about how many minutes are left. When the plan is closed or the money is used up, the page says so and leads to the plans. When something fails, it says that nothing was charged.

```quint
pure val mostLetters = 2000
pure val lettersValues = Set(0, 1, 2000, 2001)

pure def maySendText(letters: int, maySpeak: bool, speaking: bool): bool =
  letters > 0 and letters <= mostLetters and maySpeak and not(speaking)

pure def lawATextThatDoesNotFitIsNotSent(letters: int, maySpeak: bool, speaking: bool): bool =
  (letters <= 0 or letters > mostLetters) implies not(maySendText(letters, maySpeak, speaking))

pure def lawNothingIsSpokenWithoutAPlanAndMoney(letters: int, speaking: bool): bool =
  not(maySendText(letters, false, speaking))
```
