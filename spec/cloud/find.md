# Finding a Number

A person who does not know a business's number writes its name, or what they need, and a town. Hosted Bluebox answers with up to five places to choose from. It is one address, `POST /v1/find`, for a program with a Bluebox key. The number of a business comes from a list of American places of the Overture Maps Foundation, kept in a database of its own. A web search stays closed in this version.

## Story: Find a business's number

> As a person with something to get done, I want to write "Luigi's in Dayton" or "hotels near me" and pick the right place from a short list with names, streets and numbers, so that I never have to search for a number myself and never call the wrong one.

### Finding alone calls nobody, and only the number that was found is called

Finding calls nobody and saves nothing. The name, the street, the town and the number stay together: when a [wish](../call/errand.md) with a place that was found goes out, the number that was found with this name is called, and no other one. From there it is a number like any other, by the rules in [Policy](../policy/). The person can always type a number instead.

```quint
pure val foundNumberValues = Set("+19375550101", "+19375550102")
pure val calledNumberValues = Set("+19375550101", "+19375550102")

pure def foundMayBeCalled(wentOut: bool, foundNumber: str, calledNumber: str): bool =
  wentOut and foundNumber == calledNumber

pure def lawFindingAloneCallsNobody(foundNumber: str, calledNumber: str): bool =
  not(foundMayBeCalled(false, foundNumber, calledNumber))

pure def lawAnotherNumberThanTheFoundOneIsNotCalled(foundNumber: str, calledNumber: str): bool =
  foundNumber != calledNumber implies not(foundMayBeCalled(true, foundNumber, calledNumber))
```

### Only ordinary American numbers are offered, never emergency, premium-rate or foreign ones

A number is offered only when its area code belongs to one of the fifty states or Washington, D.C., or is toll-free. The list below is the one of the North American Numbering Plan of December 31, 2026. Canada and the islands in the Caribbean also begin with +1, so that alone is not enough. Area code 900 and the numbers that begin with 976 after the area code cost extra and are never offered. Neither are numbers that have 11 there, such as 911, because no business has one.

Police, fire stations, ambulances, emergency rooms, dispatch centers and crisis lines are never offered, whatever their number is and however short they write their name, like SFPD or CHP. A business that only has such a word in its name is offered like any other: The Police Credit Union, a fire museum, a school for paramedics, a vet with emergency services.

```quint
pure val areasFrom200 = Set(
  201, 202, 203, 205, 206, 207, 208, 209, 210, 212, 213, 214, 215, 216, 217, 218, 219, 220, 223, 224, 225,
  227, 228, 229, 231, 234, 235, 239, 240, 248, 251, 252, 253, 254, 256, 260, 262, 267, 269, 270, 272, 274,
  276, 279, 281, 283
)
pure val areasFrom300 = Set(
  301, 302, 303, 304, 305, 307, 308, 309, 310, 312, 313, 314, 315, 316, 317, 318, 319, 320, 321, 323, 324,
  325, 326, 327, 329, 330, 331, 332, 334, 336, 337, 339, 341, 346, 347, 350, 351, 352, 353, 357, 360, 361,
  363, 364, 369, 380, 385, 386
)
pure val areasFrom400 = Set(
  401, 402, 404, 405, 406, 407, 408, 409, 410, 412, 413, 414, 415, 417, 419, 423, 424, 425, 430, 432, 434,
  435, 436, 440, 442, 443, 445, 447, 448, 451, 457, 458, 463, 464, 465, 469, 470, 471, 472, 475, 478, 479,
  480, 483, 484
)
pure val areasFrom500 = Set(
  501, 502, 503, 504, 505, 507, 508, 509, 510, 512, 513, 515, 516, 517, 518, 520, 530, 531, 534, 539, 540,
  541, 551, 557, 559, 561, 562, 563, 564, 565, 567, 570, 571, 572, 573, 574, 575, 580, 582, 585, 586
)
pure val areasFrom600 = Set(
  601, 602, 603, 605, 606, 607, 608, 609, 610, 612, 614, 615, 616, 617, 618, 619, 620, 621, 623, 624, 626,
  628, 629, 630, 631, 636, 640, 641, 645, 646, 650, 651, 656, 657, 659, 660, 661, 662, 667, 669, 678, 679,
  680, 681, 682, 686, 689
)
pure val areasFrom700 = Set(
  701, 702, 703, 704, 706, 707, 708, 712, 713, 714, 715, 716, 717, 718, 719, 720, 724, 725, 726, 727, 728,
  729, 730, 731, 732, 734, 737, 738, 740, 743, 747, 748, 754, 757, 760, 761, 762, 763, 765, 769, 770, 771,
  772, 773, 774, 775, 779, 781, 785, 786
)
pure val areasFrom800 = Set(
  801, 802, 803, 804, 805, 806, 808, 810, 812, 813, 814, 815, 816, 817, 818, 820, 821, 826, 828, 830, 831,
  832, 835, 837, 838, 839, 840, 843, 845, 847, 848, 850, 854, 856, 857, 858, 859, 860, 861, 862, 863, 864,
  865, 870, 872, 878
)
pure val areasFrom900 = Set(
  901, 903, 904, 906, 907, 908, 909, 910, 912, 913, 914, 915, 916, 917, 918, 919, 920, 924, 925, 928, 929,
  930, 931, 934, 936, 937, 938, 940, 941, 943, 945, 947, 948, 949, 951, 952, 954, 956, 959, 970, 971, 972,
  973, 975, 978, 979, 980, 983, 984, 985, 986, 989
)
pure val tollFreeAreas = Set(800, 833, 844, 855, 866, 877, 888)

pure val areaValues = Set(0, 200, 415, 416, 800, 809, 900, 937, 911)
pure val exchangeValues = Set(0, 199, 200, 411, 555, 911, 976, 999)

pure def isAmericanArea(area: int): bool =
  if (area < 300) areasFrom200.contains(area)
  else if (area < 400) areasFrom300.contains(area)
  else if (area < 500) areasFrom400.contains(area)
  else if (area < 600) areasFrom500.contains(area)
  else if (area < 700) areasFrom600.contains(area)
  else if (area < 800) areasFrom700.contains(area)
  else if (area < 900) areasFrom800.contains(area)
  else areasFrom900.contains(area)

pure def mayBeOffered(area: int, exchange: int, isForEmergencies: bool): bool =
  not(isForEmergencies) and
  (isAmericanArea(area) or tollFreeAreas.contains(area)) and
  exchange >= 200 and
  exchange % 100 != 11 and
  exchange != 976

pure def lawEmergencyPlacesAreNeverOffered(area: int, exchange: int): bool =
  not(mayBeOffered(area, exchange, true))

pure def lawPremiumNumbersAreNeverOffered(area: int, exchange: int, isForEmergencies: bool): bool =
  (area == 900 or exchange == 976) implies not(mayBeOffered(area, exchange, isForEmergencies))

pure def lawForeignNumbersAreNeverOffered(exchange: int, isForEmergencies: bool): bool =
  not(mayBeOffered(416, exchange, isForEmergencies)) and not(mayBeOffered(809, exchange, isForEmergencies))
```

### Who looks for help in an emergency is told at once to call 911, however it is written

"911", "9-1-1", "nine one one", "911 in Dayton", "cops near me", "ER" and "ambulence" all mean the same. The answer is "call 911 yourself", before anything else is checked: no key, plan, money or limit stands in the way. Who tells what is happening gets the same answer, like "my dad collapsed", "i smell gas" or "someone is breaking in". Who writes about harming themselves is told to call or text 988, and 911 when in danger. What is long over, like a fire last year, is ordinary. A business that only has the word in its name, like "911 Restoration", "cops and doughnuts" or an emergency plumber, is looked up like any other. When nothing is found for a wish with 911 or "emergency" in it, the answer is again "call 911 yourself", unless it is the emergency service of a trade, like an emergency dentist.

Who looks for the help number of a company is in no danger. "Facebook help number" and "delta help line" ask for the company, also when a town is called Delta. So the words beside a place count as a cry for help only when that place was clearly said as a place, and never when the words name a company or a public office.

Fixed words can never know every sentence of somebody in need. So a wish on the call page or from an AI app is first read by the brain, which answers only one thing: is [somebody in danger now](../call/errand.md)? These rules are the net below it, and the only help for a search that no brain reads. They miss many sentences. So every answer without a sure place, which is a question back, nothing found or only a guess, also says: "In an emergency call 911 yourself."

```quint
pure def isRemindedOf911(answer: FindAnswer, isAGuess: bool): bool =
  answer != PlacesFound or isAGuess

pure def lawAnAnswerWithoutPlacesComesWithTheLine(answer: FindAnswer, isAGuess: bool): bool =
  answer != PlacesFound implies isRemindedOf911(answer, isAGuess)

pure def lawAGuessComesWithTheLine(answer: FindAnswer): bool =
  isRemindedOf911(answer, true)

pure def isToldToCall911(asksForHelp: bool, saysTheWord: bool, found: int): bool =
  asksForHelp or (saysTheWord and found <= 0)

pure def lawWhoAsksForHelpIsAlwaysToldSo(saysTheWord: bool, found: int): bool =
  isToldToCall911(true, saysTheWord, found)

pure def lawAWishWith911NeverEndsWithNothingFound(asksForHelp: bool): bool =
  isToldToCall911(asksForHelp, true, 0)

pure def lawABusinessWith911InItsNameIsShown(found: int): bool =
  found > 0 implies not(isToldToCall911(false, true, found))
```

### The helpline of a known company is shown only with a local number and their own website, and otherwise nobody else is shown

Some entries look like the customer service of an airline, a bank or a maker of printers, and a stranger picks up who wants money. An entry with the name of a known company and words like customer service, booking, reservation, support, refund or helpline stays in the list only when it has a local number and the website in this entry belongs to that company. The website alone proves nothing: in the list of December 2026 the same toll-free number stood behind three airlines, each time with the airline's real address. So a toll-free number, or one from another state, never stays with such a name. A company without branches, like a maker of software or an online bank, never stays with such a number, whatever the entry calls itself. Without a known company it stays when the website is its own.

The number of an airline or a travel company under its plain name can be false, too, but its right one stands in many entries. So a toll-free number, or one from another state, stays with such a company only when at least a fifth as many entries carry it as carry its most common one, and when no other company carries it as often.

Who searches for the customer service of a known company, and the list has no such entry, reads: "Take the number from their own website or the back of your card." No branch and no other business is shown instead, because that would be a guess. The same is said when a known company is searched by its name alone and no place of this name is found.

No list of companies is ever complete. So the same holds for a company that Bluebox does not know: whoever writes customer service, helpline or help number behind a name sees only places with this name, and otherwise the sentence above. Slips like "custmer service" and "airlnes" change nothing, and "customer" is never read as "custom".

```quint
type CompanyAnswer = ShowTheirOwn | AskTheCompany | SearchAsUsual

pure val ofTheirOwnValues = Set(0, 1, 5)

pure def mayStandInTheList(namesACompany: bool, saysHelpline: bool, isFarAway: bool, isTheirWebsite: bool): bool =
  if (not(saysHelpline)) true
  else if (namesACompany) isTheirWebsite and not(isFarAway)
  else isTheirWebsite or not(isFarAway)

pure val carryingItValues = Set(0, 1, 9, 10, 50)
pure val mostCarryingOneValues = Set(1, 9, 10, 50)
pure val othersCarryingItValues = Set(0, 1, 10)

pure def isTheirUsualNumber(carryingIt: int, mostCarryingOne: int, othersCarryingIt: int): bool =
  carryingIt * 5 >= mostCarryingOne and carryingIt > othersCarryingIt

pure def answerForACompany(isKnown: bool, asksForAHelpline: bool, ofTheirOwn: int, found: int): CompanyAnswer =
  if (asksForAHelpline) {
    if (ofTheirOwn > 0) ShowTheirOwn else AskTheCompany
  }
  else if (isKnown and found <= 0) AskTheCompany
  else SearchAsUsual

pure def lawTheHelplineOfAKnownCompanyNeedsItsOwnWebsite(isFarAway: bool): bool =
  not(mayStandInTheList(true, true, isFarAway, false))

pure def lawATollFreeHelplineOfAKnownCompanyIsNeverShown(isTheirWebsite: bool): bool =
  not(mayStandInTheList(true, true, true, isTheirWebsite))

pure def lawAHelplineFromFarAwayNeedsItsOwnWebsite(namesACompany: bool): bool =
  not(mayStandInTheList(namesACompany, true, true, false))

pure def lawTheMostCommonNumberStays(mostCarryingOne: int): bool =
  mostCarryingOne > 0 implies isTheirUsualNumber(mostCarryingOne, mostCarryingOne, 0)

pure def lawANumberThatAnotherCompanyCarriesAsOftenGoes(carryingIt: int, mostCarryingOne: int): bool =
  not(isTheirUsualNumber(carryingIt, mostCarryingOne, carryingIt))

pure def lawAPlaceThatIsNoHelplineStays(namesACompany: bool, isFarAway: bool, isTheirWebsite: bool): bool =
  mayStandInTheList(namesACompany, false, isFarAway, isTheirWebsite)

pure def lawNobodyElseIsShownForAHelpline(isKnown: bool, found: int): bool =
  answerForACompany(isKnown, true, 0, found) == AskTheCompany
```

### A public office is shown only as the office itself, and otherwise its own website is named

People tell the IRS, Medicare or Social Security their tax and health data. Private firms use these names to sell something, and some want the data. So whoever looks for a public office sees only entries that the list calls a government office and that carry the office's own name, never a firm with such a name in it, and never a guess. When there is no such entry within 25 kilometers, the answer is: "Take the number from the office's own .gov website", with its address. This holds for the tax office IRS, Social Security, Medicare, Medicaid, the health insurance marketplace, immigration, passports, student aid, veterans, driver licenses, unemployment, food stamps, birth certificates, child support and the Small Business Administration, in English and in Spanish, also with a slip, with "help", "customer service" or a town beside it. Who wants a tax lawyer, a passport photo or a Medicare plan is looked up like anybody else.

A number of such an office that is toll-free or from another state stays in the list only under the same rule as the number of an airline: many entries of this office carry it. For an office of a state, only its own state is counted.

```quint
pure def mayStandForAnOffice(isAGovernmentOffice: bool, hasItsName: bool, soundsLikeAFirm: bool): bool =
  isAGovernmentOffice and hasItsName and not(soundsLikeAFirm)

pure def lawAPrivateFirmNeverStandsForAnOffice(hasItsName: bool, soundsLikeAFirm: bool): bool =
  not(mayStandForAnOffice(false, hasItsName, soundsLikeAFirm))

pure def lawAnotherNameNeverStandsForAnOffice(isAGovernmentOffice: bool, soundsLikeAFirm: bool): bool =
  not(mayStandForAnOffice(isAGovernmentOffice, false, soundsLikeAFirm))
```

### At most one question comes back, and only when nobody could know the place

"Near me" and words without a place mean the person's own town, which the program at home sends along when it knows it. That town is asked for once and kept only on the person's own computer, with the full name that the list has for it. A town that the list does not know is never kept. The person can name another own town at any time, and that one step is enough. Without any place the answer asks for the town. A place that is not known asks for the town and the state. When a name stands for several places, those count that come first by the next rule, and of two that are less than 25 kilometers apart, like the two Kansas Cities, only the bigger one. When the biggest of them is not at least ten times as big as the next, the answer names up to five of them, and the person picks one. Otherwise the biggest is meant, and the answer says which one that was.

```quint
type FindAnswer = NeedsTown | UnknownTown | WhichTown | NothingFound | PlacesFound

pure val clearlyBigger = 10

pure val fittingValues = Set(0, 1, 2)
pure val biggestValues = Set(0, 9, 10, 100)
pure val nextBiggestValues = Set(0, 1, 10)
pure val foundValues = Set(0, 1, 5)

pure def isClear(fitting: int, biggest: int, nextBiggest: int): bool =
  fitting == 1 or (fitting > 1 and biggest > 0 and biggest >= nextBiggest * clearlyBigger)

pure def findAnswer(saysWhere: bool, fitting: int, biggest: int, nextBiggest: int, found: int): FindAnswer =
  if (not(saysWhere)) NeedsTown
  else if (fitting <= 0) UnknownTown
  else if (not(isClear(fitting, biggest, nextBiggest))) WhichTown
  else if (found <= 0) NothingFound
  else PlacesFound

pure def lawPlacesAreShownOnlyForAClearTown(saysWhere: bool, fitting: int, biggest: int, nextBiggest: int, found: int): bool =
  findAnswer(saysWhere, fitting, biggest, nextBiggest, found) == PlacesFound implies
    (saysWhere and isClear(fitting, biggest, nextBiggest) and found > 0)

pure def lawOnePlaceIsNeverAskedAbout(biggest: int, nextBiggest: int, found: int): bool =
  findAnswer(true, 1, biggest, nextBiggest, found) != WhichTown
```

### A place is understood however it is written, and the person's own state comes first

The place can stand anywhere in the words, with or without "in", "near" or a comma: "hotels near Union Square, San Francisco", "pizza dayton", "dayton ohio pizza". Known short names count, like SF, NYC, LA and KC, and so do Saint and St., Fort and Ft., a state in letters or in full, and a ZIP code of the list. A place near a business or a sight that is in the list, like "hotels near the art institute", is found around it. A town of which one letter is missing, wrong, doubled or swapped is still that town, unless the words fit something as they are. A name that has "City", or North, South, East or West in it is that town and not its bigger neighbor: "dentist south sf" means South San Francisco.

Somebody can also write a whole sentence, like "book a table at Zuni Cafe for Friday", "my sink is leaking" or "plomero en Dallas". Then the name or the kind and the town are taken out of it, and only these are searched. A business whose whole name is the sentence still comes first. This holds for the call page, for a direct search and for every AI app. A kind is known in everyday English and Spanish, also with two wrong letters. When a part of a town is not known, the kind is searched around the whole town. A small town of another state is meant only when the words say so, or when nothing but a kind stands beside it. A common word like "center" is never read as a far town called Center.

What was found only by such guessing is marked as a guess. A guess must share a real word with the wish. A word that only looks similar is not enough: "snow blower repair" never shows flower shops. A rare word counts as a slip, a common one does not.

When a name stands for several places, the person's own town counts first, then the towns in the person's own state, and all others only when there is none of these. So "dentist in Columbus" means Columbus, Nebraska for somebody who lives in Nebraska.

```quint
type WhoCounts = HomeTown | OwnState | Anywhere

pure val atHomeValues = Set(0, 1, 2)
pure val inOwnStateValues = Set(0, 1, 5)

pure def whoCounts(atHome: int, inOwnState: int): WhoCounts =
  if (atHome > 0) HomeTown
  else if (inOwnState > 0) OwnState
  else Anywhere

pure def lawAnotherStateNeverComesBeforeOnesOwn(atHome: int, inOwnState: int): bool =
  (atHome > 0 or inOwnState > 0) implies whoCounts(atHome, inOwnState) != Anywhere

pure def lawTheOwnTownAlwaysCountsFirst(inOwnState: int): bool =
  whoCounts(1, inOwnState) == HomeTown
```

### Up to five places are shown, the exact name first, then the surest and then the nearest, and equal names are marked

A place whose whole name is what the person wrote comes first, so it is always among the five. When the words only say a kind, a place that is simply called "Tacos" comes first only in the town itself. Then comes a place whose whole name is what is left without the town. Then come names that begin with those words or hold all of them, unless the words only say what kind of place it is, like "pizza". The list says of each place how sure it is that the place is still there. A place below 50 of 100 is not shown at all. Among equal names, places from 78 on come first, because 77 is what one source writes when it knows nothing. Then the nearest comes first, and nothing farther away than 25 kilometers is shown, with one exception. When a person names no town, nothing sure is near, and up to five places of exactly this name stand elsewhere in the person's own state, or none of this name but up to five that begin with it, these are shown as a guess with their towns, like Fallingwater in Mill Run for somebody in Pittsburgh. Then the person says whether that is the one. Each number is shown once. When two of the places that are shown have the same name, both are marked, so that the person looks at the street. A number with the area code of another state is marked, too. Whether a place is open now is said only when the source knows it. Each place says where its number comes from, and the answer says from which day the list is. The number can still be wrong, because a list is never perfect, and that is why a person picks.

```quint
pure val mostShown = 5
pure val leastSure = 50
pure val quiteSure = 78
pure val mostMetersAway = 25000
pure val exactName = 3

pure val fitValues = Set(0, 1, 2, 3)
pure val otherFitValues = Set(0, 1, 2, 3)
pure val sureValues = Set(49, 50, 77, 78, 100)
pure val otherSureValues = Set(49, 50, 77, 78, 100)
pure val metersValues = Set(0, 25000, 25001)
pure val otherMetersValues = Set(0, 25000, 25001)

pure def isShown(sure: int, meters: int): bool = sure >= leastSure and meters <= mostMetersAway

pure def comesFirst(fit: int, sure: int, meters: int, otherFit: int, otherSure: int, otherMeters: int): bool =
  if (fit != otherFit) fit > otherFit
  else if ((sure >= quiteSure) == (otherSure >= quiteSure)) meters < otherMeters
  else sure >= quiteSure

pure val thereValues = Set(0, 1, 5, 6)

pure def isShownFromFarther(saysATown: bool, found: int, isAGuess: bool, there: int): bool =
  not(saysATown) and (found <= 0 or isAGuess) and there > 0 and there <= mostShown

pure def lawASurePlaceNearbyIsNeverReplaced(saysATown: bool, found: int, there: int): bool =
  found > 0 implies not(isShownFromFarther(saysATown, found, false, there))

pure def lawATownThatWasSaidIsNeverLeft(found: int, isAGuess: bool, there: int): bool =
  not(isShownFromFarther(true, found, isAGuess, there))

pure def lawTwoPlacesNeverBothComeFirst(fit: int, sure: int, meters: int, otherFit: int, otherSure: int, otherMeters: int): bool =
  not(comesFirst(fit, sure, meters, otherFit, otherSure, otherMeters) and comesFirst(otherFit, otherSure, otherMeters, fit, sure, meters))

pure def lawDoubtfulPlacesNeverComeBeforeSureOnesOfTheSameName(fit: int, meters: int, otherMeters: int): bool =
  not(comesFirst(fit, quiteSure - 1, meters, fit, quiteSure, otherMeters))

pure def lawTheExactNameAlwaysComesFirst(sure: int, meters: int, otherFit: int, otherSure: int, otherMeters: int): bool =
  otherFit < exactName implies comesFirst(exactName, sure, meters, otherFit, otherSure, otherMeters)
```

### The owner picks the source, and it stays closed until that source is ready

The only source of this version is the list, picked as `overture`. While nothing is picked, or a name that is not known, finding stays closed. The list is ready when it is loaded and not older than 100 days. From 70 days on the owner finds a note on the desk that it is time for a new one.

A search on the web stays closed, also when the owner picks `web` and everything for it is there. It can show the number of a private person, a middleman or a false helpline as if it were the business. Its code is kept for later: it takes only records that call themselves a business, never a person, only from a website whose address has a word of the business's name in it, and only in the town and the state that were asked for.

```quint
pure val oldestListInDays = 100
pure val warnFromDays = 70

pure val sourceValues = Set("", "overture", "web", "Overture", "another")
pure val listDaysValues = Set(0, 69, 70, 100, 101)

pure def pickedSourceIsReady(source: str, listIsThere: bool, listDays: int): bool =
  source == "overture" and listIsThere and listDays <= oldestListInDays

pure def ownerIsWarned(listIsThere: bool, listDays: int): bool = listIsThere and listDays >= warnFromDays

pure def lawWithoutAPickNothingIsSearched(source: str, listIsThere: bool, listDays: int): bool =
  source != "overture" implies not(pickedSourceIsReady(source, listIsThere, listDays))

pure def lawTheWebStaysClosed(listIsThere: bool, listDays: int): bool =
  not(pickedSourceIsReady("web", listIsThere, listDays))

pure def lawTheOwnerIsWarnedBeforeAnOldListCloses(listDays: int): bool =
  not(pickedSourceIsReady("overture", true, listDays)) implies ownerIsWarned(true, listDays)
```

### The list is one month of Overture, and a broken or half loaded one never opens

A place gets into the list when it is in one of the fifty states or Washington, D.C., is not closed, for now or for good, and has a number that may be offered. It is closed when it is marked so or when its own name says so, like "Closed", "Sergio's Trattoria - CLOSED" or "We've moved to 12 Main Street". Cash machines, test entries, known jokes and doubles are left out, but every branch of a chain stays. So is an entry that is only the name of a person, a couple, a family or a residence, without any kind of business: it can be a private home. A place below 77 needs a second word: another supplier names it too, or it is marked open. A number from another state counts as doubtful, unless many places around it have that area code. Such a place always comes after the sure ones, and without a second word it stays only from 90 on.

Some trades are full of invented names: locksmiths, garage doors, towing and addiction treatment. Behind many such names sits one call center that sends anybody and asks any price. So when four or more different names of such a trade share one number, and less than two thirds of them share a word of their own, all of them are left out. A real chain shares its name. A toll-free number of these trades counts as doubtful like one from another state, so the local ones come first.

A town that is written in two ways, like Coeur d'Alene and Coeur D Alene, SLC and Salt Lake City, or W Hollywood and West Hollywood, is one town. A list in which the full name of a town leads to a question back, or to another town, never opens.

Every release is a new database beside the old one, with the whole number of the release in its name, also when two come on the same day. Nothing is sent into a list that is open. A list opens only when all fifty-one have enough places, everything that was sent has arrived, and it has not lost a fifth or gained a half since the month before. What has arrived is counted in the database itself at that moment, and a note about an earlier sending counts only for the database it was written for. Until then the old one goes on answering. When it is not clear whether the newest list is open, because it did not answer, nothing is connected: a silent change to an older month would bring back numbers that are gone.

```quint
pure val enoughAlone = 77
pure val verySure = 90
pure val fewestPlaces = 5000000
pure val fewestInAState = 5000

pure val rawSureValues = Set(0, 49, 50, 76, 77, 78, 89, 90, 100)
pure val placesValues = Set(0, 4999999, 5000000, 10000000)
pure val smallestStateValues = Set(0, 4999, 5000)
pure val arrivedValues = Set(0, 5000000, 9999999, 10000000)
pure val placesBeforeValues = Set(0, 5000000, 6000000, 6666666, 10000000, 12500000, 12500001)

pure val namesOnItValues = Set(0, 1, 3, 4, 6, 42)
pure val sharingAWordValues = Set(0, 1, 3, 4, 42)

pure def isTheNumberOfAFarm(namesOnIt: int, sharingAWord: int): bool =
  namesOnIt >= 4 and sharingAWord * 3 < namesOnIt * 2

pure def lawAChainKeepsItsNumber(namesOnIt: int): bool =
  not(isTheNumberOfAFarm(namesOnIt, namesOnIt))

pure def lawFourInventedNamesAreAFarm(namesOnIt: int): bool =
  namesOnIt >= 4 implies isTheNumberOfAFarm(namesOnIt, 1)

pure def sureInList(rawSure: int, isMarkedClosed: bool, hasSecondWord: bool, isLocalNumber: bool): int =
  if (isMarkedClosed or rawSure < leastSure) 0
  else if (isLocalNumber) {
    if (rawSure >= enoughAlone or hasSecondWord) rawSure else 0
  }
  else if (not(hasSecondWord) and rawSure < verySure) 0
  else if (rawSure >= quiteSure) quiteSure - 1
  else rawSure

type ListAnswer = ListOpen | ListClosed | NoListAnswer
type ListPick = ConnectIt | LookAtTheMonthBefore | StopThePublish

pure def pickOfAList(answer: ListAnswer): ListPick =
  if (answer == ListOpen) ConnectIt
  else if (answer == ListClosed) LookAtTheMonthBefore
  else StopThePublish

pure def mayBeSentInto(answer: ListAnswer): bool = answer == ListClosed

pure def listMayOpen(places: int, smallestState: int, arrived: int, placesBefore: int): bool =
  places >= fewestPlaces and
  smallestState >= fewestInAState and
  arrived == places and
  (placesBefore == 0 or (places * 5 >= placesBefore * 4 and places * 2 <= placesBefore * 3))

pure def lawClosedPlacesStayOut(rawSure: int, hasSecondWord: bool, isLocalNumber: bool): bool =
  sureInList(rawSure, true, hasSecondWord, isLocalNumber) == 0

pure def lawNumbersFromAnotherStateNeverComeFirst(rawSure: int, isMarkedClosed: bool, hasSecondWord: bool): bool =
  sureInList(rawSure, isMarkedClosed, hasSecondWord, false) < quiteSure

pure def lawAHalfLoadedListNeverOpens(places: int, smallestState: int, arrived: int, placesBefore: int): bool =
  arrived < places implies not(listMayOpen(places, smallestState, arrived, placesBefore))

pure def lawAListWithoutAStateNeverOpens(places: int, arrived: int, placesBefore: int): bool =
  not(listMayOpen(places, 0, arrived, placesBefore))

pure def lawNoAnswerNeverMeansAnOlderMonth(answer: ListAnswer): bool =
  answer == NoListAnswer implies pickOfAList(answer) == StopThePublish

pure def lawOnlyAnOpenListIsConnected(answer: ListAnswer): bool =
  pickOfAList(answer) == ConnectIt iff answer == ListOpen

pure def lawNothingIsSentIntoAnOpenList(answer: ListAnswer): bool =
  mayBeSentInto(answer) implies answer != ListOpen
```

### Finding needs an open plan with calls or the free call, costs nothing extra and has a limit for each day

It is open while speaking is open, because a found number is there to be called. A person needs the open plan, or the [free call](./free.md) that is still there, and pays nothing for a look-up. Each account can look up 50 times a day, and everybody together 5,000 times, so that nobody copies the list through Bluebox. A question back and a search that did not answer do not count as one of the 50, but nobody sends more than 300 wishes a day in all, so that they cannot be repeated without end. An AI app that a person let in looks up for this person, with the same plan and within the same limits, and the free call is not for it. The service keeps the number of look-ups of a day, and never what was looked for or found. The words are not in the address of the request, not in a log and not in an error.

```quint
pure val findsADay = 50
pure val wishesADay = 300
pure val houseFindsADay = 5000

pure val voicesInPlanValues = Set(0, 1, 10)
pure val usedValues = Set(0, 49, 50)
pure val houseUsedValues = Set(0, 4999, 5000)

pure def findingIsOpen(speakingIsOpen: bool, sourceIsReady: bool): bool = speakingIsOpen and sourceIsReady

pure def planMayFind(planIsOpen: bool, voicesInPlan: int): bool = planIsOpen and voicesInPlan > 0

pure def mayFind(planIsOpen: bool, voicesInPlan: int, freeCallIsThere: bool): bool =
  freeCallIsThere or planMayFind(planIsOpen, voicesInPlan)

pure def hasFindsLeft(used: int, houseUsed: int): bool = used < findsADay and houseUsed < houseFindsADay

pure def lawNobodyFindsWithoutAPlanWithCalls(voicesInPlan: int): bool =
  not(planMayFind(false, voicesInPlan)) and not(planMayFind(true, 0))

pure def lawOnlyTheFreeCallFindsWithoutAPlan(voicesInPlan: int, freeCallIsThere: bool): bool =
  mayFind(false, voicesInPlan, freeCallIsThere) iff freeCallIsThere

pure def lawNobodyPassesTheLimitOfADay(houseUsed: int): bool =
  not(hasFindsLeft(findsADay, houseUsed))
```
