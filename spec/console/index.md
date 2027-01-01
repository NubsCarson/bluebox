# Bluebox Console

Local browser console and operator UI owned by `apps/console`.

The same built pages are served in three places: by `bluebox serve` on a person's own computer, on the public site, and by the hosted service.

## Story: Choose between running Bluebox myself and paying for hosting

> As a visitor, I want to see plainly what I can run myself for free and what I can pay to have hosted, so that I can start with either one and never be charged by surprise.

### Only the hosted service sells, and a copy on my own computer never calls it

A copy on a person's own computer shows no buying button and makes no request to the hosted service. The public site shows the prices and links to the hosted service only at the one address that was given when the site was built, and not at all when none was given. Buying buttons appear only on the hosted service, and only for what it offers right now.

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

## Story: Start calling as myself from any page

> As a person who would rather not make a phone call, I want every page to send me to the one place where I can start here, so that I can try my free minutes and clone my voice without finding my way first.

### The start button leads to the one place that can start a person here

Every public page has the same start button. On a person's own computer it opens the Control Panel of that copy and leaves the computer for nothing. On the hosted service it opens the sign-in page there. The public site sends a person to sign in at the hosted service only when it was told that address when it was built, and to the prices on the front page in every other case.

```quint
type Start = OpenControlPanel | SignInHere | SignInAtHosted | SeePrices

pure def startsAt(place: Place, hostedAddressKnown: bool): Start =
  if (place == OwnComputer) OpenControlPanel
  else if (place == HostedService) SignInHere
  else if (hostedAddressKnown) SignInAtHosted
  else SeePrices

pure def lawStartLeavesOnlyWhereThePagesMayLink(place: Place, hostedAddressKnown: bool): bool =
  (startsAt(place, hostedAddressKnown) == SignInAtHosted) == linksToHosted(place, hostedAddressKnown)

pure def lawAnOwnCopyStartsInItsOwnControlPanel(hostedAddressKnown: bool): bool =
  startsAt(OwnComputer, hostedAddressKnown) == OpenControlPanel
```

### An address without a page says so and is never listed

An address that has no page shows a page that says it was not found, with the same start button, instead of the front page. The public site and the hosted service answer it as not found. Search engines are offered only the pages that anyone may read, so never an address without a page and never a page of an account.

```quint
pure def isListed(addressHasPage: bool, anyoneMayReadThePage: bool): bool =
  addressHasPage and anyoneMayReadThePage

pure def lawAnAddressWithoutAPageIsNeverListed(anyoneMayReadThePage: bool): bool =
  not(isListed(false, anyoneMayReadThePage))

pure def lawAnAccountPageIsNeverListed(addressHasPage: bool): bool =
  not(isListed(addressHasPage, false))
```

### A page held back from the launch stays readable and is never offered

The owner can hold a public page back. Anyone who has its address can still read it, and it keeps the same start button. Search engines are asked to leave it out, and the sitemap, the feed, the file for language models, the blog and the footer do not name it. No page that is offered leads to it.

```quint
pure def isOffered(listed: bool, heldBack: bool): bool =
  listed and not(heldBack)

pure def lawAHeldBackPageIsNeverOffered(listed: bool): bool =
  not(isOffered(listed, true))

pure def lawOnlyAListedPageIsOffered(heldBack: bool): bool =
  not(isOffered(false, heldBack))
```

### Visits are counted only on the public pages, and never against a person's wish

The pages count visits only on a page that anyone may read, such as the front page, a guide or the prices, and never on a page of an account. They count only when a measurement id was given when they were built, the address is the public site or the hosted service, and the browser did not ask not to be tracked. A copy on a person's own computer is never counted.

```quint
pure def countsVisits(place: Place, anyoneMayReadThePage: bool, measurementIdGiven: bool, askedNotToBeTracked: bool): bool =
  place != OwnComputer and anyoneMayReadThePage and measurementIdGiven and not(askedNotToBeTracked)

pure def lawAnOwnCopyIsNeverCounted(anyoneMayReadThePage: bool, measurementIdGiven: bool, askedNotToBeTracked: bool): bool =
  not(countsVisits(OwnComputer, anyoneMayReadThePage, measurementIdGiven, askedNotToBeTracked))

pure def lawAWishNotToBeTrackedIsKept(place: Place, anyoneMayReadThePage: bool, measurementIdGiven: bool): bool =
  not(countsVisits(place, anyoneMayReadThePage, measurementIdGiven, true))

pure def lawAnAccountPageIsNeverCounted(place: Place, measurementIdGiven: bool, askedNotToBeTracked: bool): bool =
  not(countsVisits(place, false, measurementIdGiven, askedNotToBeTracked))
```
