# Bluebox Console

Local browser console and operator UI owned by `apps/console`.

The same built pages are served in three places: by `bluebox serve` on a person's own computer, on the public site, and by the hosted service.

## Story: Choose between running Bluebox myself and paying for hosting

> As a visitor, I want to see plainly what I can run myself for free and what I can pay to have hosted, so that I can start with either one and never be charged by surprise.

### Only the hosted service sells, and a copy on my own computer never calls it

A copy on a person's own computer shows no buying button and makes no request to the hosted service. The public site shows the prices and at most one link to the hosted service, and only when that address was given when the site was built. Buying buttons appear only on the hosted service, and only for what it offers right now.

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
