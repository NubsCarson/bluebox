// spec/mac/index.md, "Story: Get this Mac ready without Terminal / One step is open at a time"
import CoreGraphics
import Foundation
import Testing

@testable import BlueboxKit

@Suite struct TheOrderOfTheSteps {
    @Test func oneStepIsOpenAndItIsTheFirstOneMissing() {
        var facts = SetUpFacts()
        #expect(facts.openStep == .account)
        facts.account = .paid
        #expect(facts.openStep == .iPhone)
        facts.iPhoneShares = true
        #expect(facts.openStep == .sound)
        facts.hasSound = true
        #expect(facts.openStep == .sound)
        facts.mayHear = .yes
        #expect(facts.openStep == .pressing)
        facts.mayPress = true
        #expect(facts.openStep == nil && facts.stepsLeft == 0)
    }

    @Test func theWordOfThePersonDoesNotBeatAnOffSwitchOnThisMac() {
        var facts = SetUpFacts()
        facts.saidIPhoneIsOn = true
        #expect(facts.isDone(.iPhone))
        facts.macSharesCalls = false
        #expect(!facts.isDone(.iPhone))
        facts.macSharesCalls = true
        facts.sameAppleAccount = false
        #expect(!facts.isDone(.iPhone))
    }

    @Test func theMenuCountsWhatIsLeft() {
        #expect(SetUpWords.menu(stepsLeft: 0) == nil)
        #expect(SetUpWords.menu(stepsLeft: 1) == "One step left")
        #expect(SetUpWords.menu(stepsLeft: 2) == "Two steps left")
    }
}

@Suite struct TheWholeWay {
    @Test func theOrdinaryWayEndsReadyAndNothingDialsByItself() {
        var walk = SetUpWalk()
        #expect(walk.tour.scene == .wish)
        walk.go(to: .ready)
        #expect(walk.tour.scene == .ready)
        #expect(walk.tour.line.to == 1)
        walk.wait(60)
        #expect(walk.end == nil)
        walk.press(.go)
        #expect(walk.end == .go(SetUpWords.examples[0].wish))
        #expect(walk.orders.contains(.keep("")))
    }

    @Test func onlyGoEverEndsInACall() {
        for scene in SetUpScene.allCases {
            for press in SetUpPress.allCases where press != .go {
                var walk = SetUpWalk.to(scene)
                walk.press(press)
                walk.wait(1)
                if case .go = walk.end { Issue.record("\(press) in \(scene) dials") }
            }
            guard scene != .ready else { continue }
            var walk = SetUpWalk.to(scene)
            walk.press(.go)
            #expect(walk.end == nil, "Go in \(scene)")
        }
    }

    @Test(arguments: SetUpScene.allCases) func everySceneCanBeReachedInTheTry(scene: SetUpScene) {
        #expect(SetUpWalk.to(scene).tour.scene == scene)
    }

    @Test func whatIsDoneAlreadyIsNeverAsked() {
        var walk = SetUpWalk(.everythingIsThere)
        walk.write("Call Luigi's")
        walk.press(.takeWish)
        #expect(walk.tour.scene == .ready)
        #expect(walk.orders == [.keep("Call Luigi's")])
    }

    @Test func aStepThatIsLeftForLaterKeepsTheWish() {
        var walk = SetUpWalk.toACard(of: .pressingOpen)
        walk.press(.later)
        #expect(walk.end == .later(SetUpWords.examples[0].wish))
        #expect(walk.orders.contains(.putListAway) && walk.orders.contains(.comeBack))
        #expect(walk.tour.help == nil && walk.mac.window == nil)
        #expect(walk.mac.facts.stepsLeft == 1)
    }

    @Test func aWishThatWaitedOpensTheFirstMissingStep() {
        let walk = SetUpWalk(.onlyTheAllow, wish: "Call Luigi's")
        #expect(walk.tour.scene == .account)
        #expect(walk.tour.hasWish)
    }

    @Test func theLineRisesOnceAndGrowsByAQuarterWithEachTick() {
        var walk = SetUpWalk()
        #expect(walk.tour.rise.value(at: walk.time) == 0 && walk.tour.line.value(at: walk.time) == 1)
        walk.wait(4)
        #expect(walk.tour.rise.value(at: walk.time) > 0.99 && walk.tour.line.value(at: walk.time) < 0.01)
        var seen: [Double] = [walk.tour.line.to]
        for scene in [SetUpScene.account, .iPhone, .sound, .pressing, .ready] {
            walk.go(to: scene)
            seen.append(walk.tour.line.to)
            #expect(walk.tour.rise.to == 1)
        }
        #expect(seen == [0, 0, 0.25, 0.5, 0.75, 1])
    }

    @Test func theExampleIsPlayedOnlyWhenItsSoundIsThere() {
        #expect(SetUpTour(facts: SetUpFacts(), at: 0).scene == .wish)
        #expect(SetUpTour(facts: SetUpFacts(), hasExample: true, at: 0).scene == .hello)
    }
}

@Suite struct TheWindowStepsAside {
    private static let cards: [(SetUpScene, SetUpHelp)] = [
        (.accountWaits, .browser), (.accountPlans, .plan), (.macSwitchOpen, .phoneMenu), (.twoAccountsOpen, .account), (.soundPassword, .password), (.soundAllow, .allow), (.soundList, .hearing), (.pressingOpen, .pull),
    ]

    @Test func whileAnotherWindowIsOpenOnlyTheSmallOneSpeaks() {
        for (scene, help) in Self.cards {
            let walk = SetUpWalk.toACard(of: scene)
            #expect(walk.tour.isAway && walk.tour.card == help, "\(scene)")
            #expect(walk.tour.awayShare(at: walk.time + 1) == 1)
        }
    }

    @Test func untilItIsOpenTheButtonShowsThatItWorks() {
        var walk = SetUpWalk.to(.pressing)
        walk.press(.openList)
        #expect(walk.tour.scene == .pressingOpen && walk.tour.page == .pressing)
        #expect(walk.tour.isBusy && !walk.tour.isAway && walk.tour.card == nil)
        walk.wait(0.6)
        #expect(walk.tour.isAway && !walk.tour.isBusy)
    }

    @Test func aBrowserThatIsGoneBringsTheWordsBackAndForgetsNothing() {
        var walk = SetUpWalk.toACard(of: .accountWaits)
        walk.person(does: .close)
        walk.wait(3)
        #expect(!walk.tour.isAway && walk.tour.scene == .accountWaits && walk.tour.page == .accountWaits)
        #expect(SetUpWords.of(walk.tour.page).quiet.first?.press == .openBrowserAgain)
        walk.press(.openBrowserAgain)
        walk.wait(1)
        #expect(walk.tour.card == .browser)
    }

    @Test func aQuestionThatIsNotRecognisedStillGetsItsWords() {
        var tour = SetUpWalk.to(.sound).tour
        _ = tour.press(.goAhead, at: 2000)
        _ = tour.pass(at: 2001)
        #expect(tour.card == nil)
        _ = tour.pass(at: 2003)
        #expect(tour.card == .password)
    }

    @Test func noPageIsShownForASceneThatHasNone() {
        for scene in SetUpScene.allCases { #expect(!SetUpWalk.toACard(of: scene).tour.page.isElsewhere) }
    }
}

@Suite struct TheAccount {
    /// The first call needs no plan, so nobody is asked for one before it.
    @Test func aNewPersonIsNeverSentToThePlansBeforeTheFirstCall() {
        var walk = SetUpWalk()
        walk.go(to: .ready)
        #expect(walk.mac.facts.account == .free)
        #expect(!walk.scenes.contains(.accountPlans) && !walk.scenes.contains(.accountNoPlan))
        #expect(!walk.orders.contains(.showPlans))
        #expect(SetUpWords.of(.account).text?.contains("Your first call is free. Then $9.99 a month (planned).") == true)
    }

    @Test func theExamplesAreMeantForThePersonAndNameNobody() {
        for example in SetUpWords.examples.map(\.wish) + Desk.examples { #expect(example.contains(" my "), "\(example)") }
    }

    @Test func afterYesTheSameTabGoesOnToThePlansWhenTheFreeCallIsUsed() {
        var walk = SetUpWalk(.freeCallIsUsed, wish: "x")
        walk.go(to: .accountWaits)
        walk.waitForTheCard()
        #expect(walk.tour.word == "RIVER" && walk.mac.page == .email)
        walk.person(does: .typeEmail)
        walk.wait(0.5)
        #expect(walk.mac.page == .code && walk.tour.card == .browser)
        walk.person(does: .typeCode)
        walk.wait(0.5)
        #expect(walk.mac.page == .yes)
        walk.person(does: .sayYes)
        walk.wait(1)
        #expect(walk.mac.page == .plans && walk.tour.scene == .accountPlans && walk.tour.card == .plan)
        #expect(walk.orders.count { $0 == .openBrowser || $0 == .showPlans } == 1)
        #expect(walk.tour.tick == nil)
    }

    @Test func whoPaidIsBroughtBackFromTheBrowserThatStaysOpen() {
        var walk = SetUpWalk.toACard(of: .accountPlans)
        walk.person(does: .pickPlan)
        walk.wait(0.6)
        #expect(walk.tour.tick != nil && walk.tour.card == .done)
        #expect(walk.mac.window == .browser && !walk.mac.facts.isInFront && !walk.orders.contains(.comeBack))
        walk.wait(1.2)
        #expect(walk.orders.suffix(2) == [.putListAway, .comeBack])
        #expect(walk.mac.behind == .browser && walk.mac.facts.isInFront)
        #expect(walk.tour.scene == .iPhone && walk.tour.card == nil)
    }

    @Test func whenMacOSRefusesThereIsAButtonBack() {
        var walk = SetUpWalk(.staysBehind, wish: "x")
        walk.go(to: .iPhone)
        #expect(!walk.mac.facts.isInFront && walk.tour.card == nil)
        walk.wait(1.4)
        #expect(walk.tour.card == .back)
        #expect(SetUpHelpWords.of(.back, .init(walk.tour, side: .corner, at: walk.time)).head == "You're in.")
        walk.press(.comeBack)
        walk.wait(0.2)
        #expect(walk.mac.facts.isInFront && walk.tour.card == nil)
    }

    @Test func thePageChangesOnlyWhenTheBrowserReallyOpened() {
        var walk = SetUpWalk(.noBrowser, wish: "x")
        walk.press(.openBrowser)
        #expect(walk.tour.scene == .account && walk.tour.isBusy)
        walk.wait(1)
        #expect(walk.tour.scene == .accountNoBrowser && !walk.tour.isBusy)
        #expect(SetUpWords.of(.accountNoBrowser).main?.press == .openBrowser)
        var silent = SetUpWalk(wish: "x").tour
        _ = silent.press(.openBrowser, at: 1000)
        _ = silent.pass(at: 1007)
        #expect(silent.scene == .account)
        _ = silent.pass(at: 1008.1)
        #expect(silent.scene == .accountNoBrowser)
    }

    @Test func aSilentServiceIsSaidAfterFiveSecondsAndComesBackByItself() {
        var walk = SetUpWalk(.noInternet, wish: "x")
        walk.wait(4)
        #expect(walk.tour.scene == .account)
        walk.wait(2)
        #expect(walk.tour.scene == .accountNoAnswer)
        walk.press(.lookAgain)
        #expect(walk.tour.scene == .accountNoAnswer && walk.tour.isLooking(at: walk.time))
        walk.person(does: .internetIsBack)
        #expect(walk.tour.scene == .account)
    }

    @Test func aPersonWithoutAPlanWhoComesBackLaterStartsAtThePlans() {
        let walk = SetUpWalk.to(.accountNoPlan)
        #expect(!walk.tour.isAway && SetUpWords.of(.accountNoPlan).main?.press == .showPlans)
    }
}

@Suite struct TheIPhone {
    @Test func itTicksItselfWhenItSharesItsCalls() {
        var facts = SetUpFacts()
        facts.account = .paid
        var tour = SetUpTour(wish: "x", facts: facts, at: 0)
        #expect(tour.scene == .iPhone)
        facts.macSharesCalls = true
        facts.iPhoneShares = true
        #expect(tour.see(facts, at: 1).isEmpty)
        #expect(tour.tick == 1 && tour.isIPhoneProven)
    }

    @Test(arguments: [SetUpPretendMac.Turn.ordinary, .iPhoneIsHidden]) func whatCannotBeSeenIsNeverCalledSeen(turn: SetUpPretendMac.Turn) {
        var walk = SetUpWalk(turn, wish: "x")
        walk.go(to: .iPhone)
        walk.press(.itIsOn)
        #expect(walk.tour.scene == .iPhoneUnseen && walk.tour.tick == nil)
        walk.wait(10)
        #expect(walk.tour.scene == .iPhoneUnseen)
        walk.press(.showAgain)
        #expect(walk.tour.scene == .iPhone && walk.tour.phone.now(at: walk.time).page == 0)
        walk.press(.itIsOn)
        walk.press(.goOnAnyway)
        #expect(walk.orders.last == .rememberIPhoneIsOn && walk.tour.tick != nil && !walk.tour.isIPhoneProven)
    }

    @Test func thePagesTurnSlowlyAndWaitForWhoTurnsThem() {
        var walk = SetUpWalk(wish: "x")
        walk.go(to: .iPhone)
        #expect(walk.tour.phone.now(at: walk.time + 1).page == 0)
        #expect(walk.tour.phone.now(at: walk.time + SetUpPhoneShow.each + 0.5).page == 1)
        #expect(!walk.tour.phone.hasRun(at: walk.time + 10))
        #expect(walk.tour.phone.hasRun(at: walk.time + SetUpPhoneShow.each * 5))
        walk.press(.nextPage)
        #expect(walk.tour.phone.now(at: walk.time + 60).page == 1)
        #expect(!walk.tour.phone.hasRun(at: walk.time + 60))
        for _ in 0..<9 { walk.press(.nextPage) }
        #expect(walk.tour.phone.now(at: walk.time + 60).page == 4 && walk.tour.phone.hasRun(at: walk.time))
        walk.press(.earlierPage)
        #expect(walk.tour.phone.now(at: walk.time).page == 3 && walk.tour.phone.hasRun(at: walk.time))
    }

    @Test func theButtonIsQuietUntilThePictureRanOnce() {
        var setting = SetUpWords.Setting()
        #expect(SetUpWords.of(.iPhone, setting).mainIsQuiet)
        setting.hasSeenThePhone = true
        #expect(!SetUpWords.of(.iPhone, setting).mainIsQuiet)
    }

    @Test func thePhoneAppIsTwoStepsAndTheBoxIsNamedOnlyWhenItIsThere() {
        var walk = SetUpWalk(.macSwitchIsOff, wish: "x")
        walk.go(to: .macSwitch)
        walk.press(.openPhone)
        walk.waitForTheCard()
        #expect(walk.tour.card == .phoneMenu && walk.mac.window == .phoneApp)
        #expect(!SetUpHelpWords.of(.phoneMenu).all.joined().contains("Calls from iPhone"))
        walk.wait(3)
        #expect(walk.tour.card == .phoneMenu)
        var byHand = walk
        byHand.press(.settingsAreOpen)
        #expect(byHand.tour.card == .phone)
        walk.person(does: .openPhoneSettings)
        #expect(walk.tour.card == .phone)
        walk.person(does: .tickPhone)
        #expect(walk.tour.card == .done && walk.tour.tick == nil && walk.mac.window == .phoneSettings)
        walk.wait(1.1)
        #expect(walk.tour.scene == .iPhone && walk.tour.card == nil)
        #expect(walk.orders.suffix(2) == [.putListAway, .comeBack])
    }

    @Test func twoAccountsSayWhichOneToChangeAndOpenThePlace() {
        var walk = SetUpWalk(.twoAccounts, wish: "x")
        walk.go(to: .twoAccounts)
        let words = SetUpWords.of(.twoAccounts)
        #expect(words.text?.contains("on this Mac") == true && words.small?.contains("photos") == true)
        walk.press(.openAccount)
        #expect(walk.orders.last == .openAccount)
        walk.waitForTheCard()
        #expect(walk.tour.card == .account)
        walk.person(does: .useOneAccount)
        walk.wait(1.1)
        #expect(walk.tour.scene == .iPhone && walk.mac.window == nil)
    }
}

@Suite struct TheSound {
    @Test func itAsksForThePasswordThenForOneAllowThenHearsItself() {
        var walk = SetUpWalk(wish: "x")
        walk.go(to: .sound)
        walk.go(to: .pressing)
        let orders = walk.orders.filter { [.addSound, .askToHear, .hearMyself].contains($0) }
        #expect(orders == [.addSound, .askToHear, .hearMyself])
        #expect(walk.scenes.filter { $0.step == .sound } == [.sound, .soundPassword, .soundComing, .soundAllow, .soundTries, .soundTalks])
    }

    @Test func asSoonAsThePasswordIsGivenThePageStopsAskingForIt() {
        var walk = SetUpWalk.toACard(of: .soundPassword)
        walk.person(does: .givePassword)
        #expect(walk.tour.scene == .soundComing && walk.tour.page == .soundComing && walk.tour.card == nil)
        let since = walk.tour.since
        walk.hear(.sound(.added))
        #expect(walk.tour.since == since)
        walk.hear(.sound(.notNow))
        #expect(walk.tour.scene == .soundNotAdded)
    }

    @Test func aClosedPasswordWindowSaysWhatIsMissing() {
        var walk = SetUpWalk.toACard(of: .soundPassword)
        walk.person(does: .close)
        #expect(walk.tour.scene == .soundNotAdded)
        #expect(SetUpWords.of(.soundNotAdded).head == "No password, no sound.")
        walk.press(.goAhead)
        #expect(walk.tour.scene == .soundPassword)
    }

    @Test func aCallIsNeverCutOff() {
        var walk = SetUpWalk(.inACall, wish: "x")
        walk.go(to: .soundInACall)
        #expect(!walk.orders.contains(.addSound))
        walk.person(does: .endTheCall)
        #expect(walk.tour.scene == .sound)
    }

    @Test func fifteenSecondsAreCountedOnceThenItNeedsARestart() {
        var walk = SetUpWalk(.soundNeedsARestart, wish: "x")
        walk.go(to: .soundPassword)
        walk.waitForTheCard()
        walk.person(does: .givePassword)
        walk.wait(14.5)
        #expect(walk.tour.scene == .soundComing)
        walk.wait(1)
        #expect(walk.tour.scene == .soundRestart && walk.orders.last == .openAfterRestart)
        walk.press(.restart)
        #expect(walk.orders.last == .restart)
    }

    @Test func aRestartThatIsRefusedSaysHowToDoItByHand() {
        var walk = SetUpWalk(.restartIsRefused, wish: "x")
        walk.go(to: .soundComing)
        walk.wait(for: .soundRestart)
        #expect(!walk.tour.cannotRestart)
        walk.press(.restart)
        walk.wait(1)
        #expect(walk.tour.cannotRestart && walk.tour.scene == .soundRestart)
        var setting = SetUpWords.Setting()
        setting.cannotRestart = true
        #expect(SetUpWords.of(.soundRestart, setting).text?.contains("top left") == true)
    }

    @Test func aSoundThatIsThereWhileThePasswordWindowIsStillClosingGoesOnAtOnce() {
        let walk = SetUpWalk.toACard(of: .soundPassword)
        var tour = walk.tour
        var facts = tour.facts
        facts.hasSound = true
        #expect(tour.see(facts, at: walk.time) == [.askToHear])
        #expect(tour.see(facts, at: walk.time + 0.5).isEmpty)
        #expect(tour.hear(.sound(.added), at: walk.time + 1).isEmpty && tour.scene == .soundAllow)
        var other = walk.tour
        _ = other.hear(.sound(.needsARestart), at: walk.time)
        #expect(other.scene == .soundRestart)
    }

    @Test func dontAllowLeadsToTheListAndTheSwitchLeadsBack() {
        var walk = SetUpWalk.to(.soundNo)
        #expect(walk.mac.window == nil)
        walk.press(.openList)
        #expect(walk.orders.last == .openList(.hearing))
        walk.waitForTheCard()
        #expect(walk.tour.card == .hearing)
        walk.person(does: .flipHearing)
        #expect(walk.tour.card == .done && walk.mac.window == .hearingList)
        walk.wait(1.1)
        #expect(walk.tour.scene == .soundTries && walk.mac.window == nil && walk.mac.facts.isInFront)
        walk.wait(5)
        #expect(walk.tour.scene == .pressing)
    }

    @Test func aQuestionThatIsNotSeenCanBeAskedAgain() {
        for (scene, order) in [(SetUpScene.soundPassword, SetUpOrder.showPassword), (.soundAllow, .askToHear)] {
            var walk = SetUpWalk.toACard(of: scene)
            walk.person(does: .loseTheQuestion)
            walk.wait(8)
            #expect(!walk.tour.offersTheQuestionAgain(at: walk.time))
            walk.wait(3)
            #expect(walk.tour.offersTheQuestionAgain(at: walk.time) && walk.tour.card != nil)
            walk.press(.noQuestion)
            #expect(walk.orders.last == order)
            walk.wait(1)
            #expect(walk.mac.question != nil && walk.tour.scene == scene)
        }
    }

    @Test func aQuestionThatIsOverIsSaid() {
        var walk = SetUpWalk.toACard(of: .soundAllow)
        walk.person(does: .loseTheQuestion)
        walk.wait(121)
        #expect(walk.tour.scene == .soundGone && walk.tour.card == nil)
        #expect(SetUpWords.of(.soundGone).main?.words == "Ask me again")
        walk.press(.tryAgain)
        #expect(walk.tour.scene == .soundAllow)
        var other = SetUpWalk.toACard(of: .soundAllow)
        other.hear(.questionIsOver)
        #expect(other.tour.scene == .soundGone)
    }

    @Test func itNeverSaysThatItHearsBeforeItHeard() {
        var walk = SetUpWalk.to(.soundTries)
        walk.wait(1)
        #expect(walk.tour.scene == .soundTries && walk.tour.tick == nil)
        var deaf = walk.tour
        _ = deaf.hear(.heardMyself(false), at: walk.time)
        #expect(deaf.scene == .soundSilent && deaf.tick == nil)
        walk.wait(3)
        #expect(walk.scenes.contains(.soundTalks))
    }

    @Test func afterTheSecondTryThereIsSomebodyToAsk() {
        for turn in [SetUpPretendMac.Turn.soundFails, .soundIsSilent] {
            var walk = SetUpWalk(turn, wish: "x")
            let scene = turn == .soundFails ? SetUpScene.soundFailed : .soundSilent
            walk.go(to: scene)
            var setting = SetUpWords.Setting()
            setting.tries = walk.tour.tries
            let first = SetUpWords.of(scene, setting)
            #expect(walk.tour.tries == 1 && first.main?.press == .tryAgain)
            walk.press(.tryAgain)
            walk.wait(for: turn == .soundFails ? .soundPassword : .soundTries, most: 1)
            walk.wait(for: scene)
            setting.tries = walk.tour.tries
            let second = SetUpWords.of(scene, setting)
            #expect(walk.tour.tries == 2 && second.main?.press == .getHelp && second.head != first.head && second.text != first.text)
            walk.press(.getHelp)
            #expect(walk.orders.last == .getHelp)
        }
    }

    @Test func aVersionWithoutItsSoundSaysSoAtOnce() {
        let walk = SetUpWalk.to(.soundNotOffered)
        #expect(walk.tour.tries == 0 && SetUpWords.of(.soundNotOffered).main?.press == .getHelp)
    }

    @Test func withoutTheReportOfMacOSTheEarDecides() {
        let walk = SetUpWalk.toACard(of: .soundAllow)
        var tour = walk.tour
        _ = tour.hear(.heardMyself(true), at: walk.time)
        #expect(tour.tick != nil && tour.scene == .soundTalks)
        tour = walk.tour
        _ = tour.hear(.heardMyself(false), at: walk.time)
        #expect(tour.scene == .soundNo)
    }
}

@Suite struct ThePulling {
    @Test func aPullBesideTheBoxIsSaidAndTriedAgain() {
        var walk = SetUpWalk.toACard(of: .pressingOpen)
        walk.person(does: .dropBeside)
        #expect(walk.tour.card == .almost && walk.tour.shookAt == walk.time && !walk.tour.leftACopy)
        walk.person(does: .dropOnTheDesktop)
        #expect(walk.tour.card == .almost && walk.tour.leftACopy)
        walk.person(does: .dropInTheBox)
        #expect(walk.tour.card == .dropped)
        walk.person(does: .giveFinger)
        #expect(walk.tour.card == .done && walk.mac.window == .pressingList)
        walk.wait(1.1)
        #expect(walk.tour.scene == .ready && walk.tour.card == nil && walk.mac.window == nil)
    }

    @Test func aDropCountsOnlyInsideTheWindow() {
        let window = CGRect(x: 100, y: 100, width: 723, height: 560)
        #expect(SetUpNews.Drop(at: CGPoint(x: 400, y: 300), wasTaken: true, window: window) == .inTheBox)
        #expect(SetUpNews.Drop(at: CGPoint(x: 400, y: 300), wasTaken: false, window: window) == .beside)
        #expect(SetUpNews.Drop(at: CGPoint(x: 40, y: 300), wasTaken: true, window: window) == .copied)
        #expect(SetUpNews.Drop(at: CGPoint(x: 40, y: 300), wasTaken: false, window: window) == .beside)
        #expect(SetUpNews.Drop(at: CGPoint(x: 40, y: 300), wasTaken: true, window: nil) == .copied)
    }

    @Test func whoClosesThePasswordGetsTheIconBack() {
        var walk = SetUpWalk.toACard(of: .pressingOpen)
        walk.person(does: .dropInTheBox)
        walk.wait(20)
        #expect(walk.tour.card == .dropped)
        walk.person(does: .refuseFinger)
        walk.wait(1.5)
        #expect(walk.tour.card == .dropped)
        walk.wait(0.8)
        #expect(walk.tour.card == .pull && walk.tour.hasNoPassword)
        #expect(SetUpHelpWords.of(.pull, .init(walk.tour, side: .right, at: walk.time)).text == "No password yet? Drag it once more.")
        var tour = SetUpWalk.toACard(of: .pressingOpen).tour
        _ = tour.hear(.dropped(.inTheBox), at: 3000)
        _ = tour.pass(at: 3014)
        #expect(tour.card == .dropped)
        _ = tour.pass(at: 3015.1)
        #expect(tour.card == .pull)
    }

    @Test(arguments: [SetUpPretendMac.Act.openTheList, .deny]) func theWayWithoutDraggingIsThereFromTheStart(act: SetUpPretendMac.Act) {
        var walk = SetUpWalk.toACard(of: .pressingOpen)
        #expect(SetUpHelpWords.of(.pull).quiet.contains { $0.press == .withoutPulling })
        walk.press(.withoutPulling)
        #expect(walk.orders.last == .askToPress && walk.tour.card == .asked)
        walk.wait(1)
        #expect(walk.mac.question == .control && walk.tour.card == .asked)
        walk.person(does: act)
        walk.wait(0.6)
        #expect(walk.tour.card == .flip && walk.mac.window == .pressingList && walk.mac.isListed)
        walk.person(does: .flipPressing)
        #expect(walk.tour.tick != nil && walk.tour.card == .done)
    }

    @Test func aMacThatDoesNotAskOpensTheListAnyway() {
        var tour = SetUpWalk.toACard(of: .pressingOpen).tour
        let time = 3000.0
        _ = tour.press(.withoutPulling, at: time)
        var facts = tour.facts
        facts.isListOpen = false
        _ = tour.see(facts, at: time + 1)
        #expect(tour.card == .asked)
        #expect(tour.see(facts, at: time + 4.1) == [.openList(.pressing)] && tour.card == .flip)
    }

    @Test func aClosedListTakesTheHelperAwayAfterTwoSeconds() {
        var walk = SetUpWalk.toACard(of: .pressingOpen)
        walk.wait(1)
        walk.person(does: .close)
        walk.wait(1.9)
        #expect(walk.tour.card == .pull)
        walk.wait(0.4)
        #expect(walk.tour.card == nil && walk.tour.scene == .pressingClosed && !walk.tour.isAway)
        walk.press(.showAgain)
        walk.waitForTheCard()
        #expect(walk.tour.card == .pull && walk.mac.window == .pressingList)
    }

    @Test func theTickIsSeenBesideTheListBeforeBothGo() {
        var walk = SetUpWalk.toACard(of: .pressingOpen)
        walk.person(does: .dropInTheBox)
        let orders = walk.orders.count
        walk.person(does: .giveFinger)
        #expect(walk.orders.count == orders && walk.tour.card == .done && walk.mac.window == .pressingList)
        walk.wait(0.8)
        #expect(walk.orders.count == orders && walk.tour.isAway)
        walk.wait(0.3)
        #expect(walk.orders.suffix(2) == [.putListAway, .comeBack] && !walk.tour.isAway)
    }

    @Test func aHelperThatHasGoodNewsShowsOverEveryApp() {
        for help in SetUpHelp.allCases {
            let isAlways = help == .done || help == .back
            #expect(help.mayShow(isInFront: false, other: "com.apple.mail", list: SetUpWay.settings) == isAlways, "\(help)")
            #expect(help.mayShow(isInFront: false, other: SetUpWay.settings, list: SetUpWay.settings))
            #expect(help.mayShow(isInFront: true, other: nil, list: nil))
            #expect(help.mayShow(isInFront: false, other: nil, list: SetUpWay.settings))
            for asker in SetUpWay.askers { #expect(help.mayShow(isInFront: false, other: asker, list: SetUpWay.settings)) }
        }
    }

    @Test func systemSettingsGoesAwayUnlessItWasThereBefore() {
        var keeper = SetUpKeeper()
        #expect(!keeper.mayPutAway(SetUpWay.settings))
        keeper.opens(SetUpWay.settings, isVisible: false)
        keeper.opens(SetUpWay.settings, isVisible: true)
        #expect(keeper.mayPutAway(SetUpWay.settings))
        var other = SetUpKeeper()
        other.opens(SetUpWay.settings, isVisible: true)
        other.opens(SetUpWay.settings, isVisible: false)
        #expect(!other.mayPutAway(SetUpWay.settings))
    }

    @Test func theNewestMacOSIsNotOfferedBeforeSomebodyWentThroughIt() {
        #expect(!SetUpWay(major: 27, minor: 3).isProven && SetUpWay(major: 27, minor: 2).isProven)
        let walk = SetUpWalk(.macOS27NotYet, wish: "x")
        #expect(walk.tour.scene == .tooNew)
        #expect(walk.orders.isEmpty)
    }

    @Test func theNewestMacOSShowsOneClickAtATime() {
        var walk = SetUpWalk(.macOS27, wish: "x")
        walk.go(to: .pressing)
        walk.press(.goAhead)
        #expect(walk.orders.last == .askForThreeApps && walk.tour.scene == .pressingOpen)
        walk.waitForTheCard()
        #expect(walk.tour.card == .threeApps)
        var other = walk
        walk.wait(1)
        walk.person(does: .flipPressing)
        #expect(walk.tour.tick != nil)
        other.wait(10)
        #expect(other.tour.offersTheQuestionAgain(at: other.time))
        other.person(does: .loseTheQuestion)
        other.press(.noQuestion)
        #expect(other.tour.way.pressing == .plus && other.orders.last == .openList(.pressing))
        other.wait(1)
        var seen = [other.tour.card]
        for _ in 0..<4 {
            other.press(.nextClick)
            seen.append(other.tour.card)
        }
        #expect(seen == [.plus1, .plus2, .plus3, .plus4, .plus4])
        other.person(does: .giveFinger)
        other.wait(2)
        #expect(other.tour.scene == .ready)
    }

    @Test func eachMacOSHasItsOwnNames() {
        #expect(SetUpWay(major: 14, minor: 4).phoneApp.name == "FaceTime")
        #expect(SetUpWay(major: 26, minor: 6).phoneApp.name == "Phone")
        #expect(SetUpWay(major: 26, minor: 6).pressing == .pull)
        #expect(SetUpWay(major: 26, minor: 6).listName == "Accessibility")
        #expect(SetUpWay(major: 27, minor: 2).pressing == .pull)
        #expect(SetUpWay(major: 27, minor: 2).listName == "Device Control and Data Access")
        #expect(SetUpWay(major: 27, minor: 3).pressing == .threeApps)
    }
}

@Suite struct TheWords {
    private static let sides: [SetUpPlace.Side] = [.right, .left, .below, .corner]

    private static let settings: [SetUpWords.Setting] = [SetUpWay(major: 14, minor: 4), SetUpWay(major: 26, minor: 0), SetUpWay(major: 27, minor: 3, isProven: true), plus].flatMap { way in
        [false, true].flatMap { yes in
            [false, true].flatMap { sees in
                [0, 1, 2].map { tries in
                    var one = SetUpWords.Setting(way: way, hasSound: yes, hasWish: tries == 1, canSpeak: yes)
                    (one.word, one.seesPicture, one.tries, one.cannotRestart, one.hasSeenThePhone, one.isIPhoneProven) = ("RIVER", sees, tries, yes, yes, sees)
                    return one
                }
            }
        }
    }

    private static var plus: SetUpWay {
        var way = SetUpWay(major: 27, minor: 3, isProven: true)
        way.useThePlus()
        return way
    }

    private static var helps: [SetUpHelpWords] {
        SetUpHelp.allCases.flatMap { help in
            sides.flatMap { side in
                [false, true].map { yes in
                    var now = SetUpHelpWords.Setting()
                    (now.side, now.word, now.offersTheQuestionAgain, now.hasNoPassword, now.leftACopy, now.doneStep) = (side, "RIVER", yes, yes, yes, yes ? .account : nil)
                    return SetUpHelpWords.of(help, now)
                }
            }
        }
    }

    private static func sentences(_ all: [String]) -> [String] {
        all.flatMap { SetUpWords.plain($0).components(separatedBy: CharacterSet(charactersIn: ".,:?")) }.map { $0.trimmingCharacters(in: .whitespaces).lowercased() }.filter { !$0.isEmpty }
    }

    @Test(arguments: SetUpScene.allCases) func nothingIsSaidTwiceOnOneScreen(scene: SetUpScene) {
        for setting in Self.settings {
            let bar = scene.step == nil ? [] : [SetUpWords.change]
            for back in [[], SetUpHelpWords.of(.back).all] {
                let all = Self.sentences(SetUpWords.of(scene, setting).all + bar + back)
                #expect(Set(all).count == all.count, "\(scene): \(all)")
            }
        }
    }

    @Test func nothingIsSaidTwiceInTheSmallWindow() {
        for words in Self.helps {
            let all = Self.sentences(words.all)
            #expect(Set(all).count == all.count, "\(all)")
        }
    }

    @Test func everythingThatWaitsForAPersonHasAButtonAndSoonOneThatHelps() {
        for scene in SetUpScene.allCases where !scene.goesOnByItself && scene != .ready {
            let walk = SetUpWalk.toACard(of: scene)
            let now = walk.time + 11
            let buttons = if let card = walk.tour.card {
                SetUpHelpWords.of(card, .init(walk.tour, side: .right, at: now)).quiet
            } else {
                [SetUpWords.of(scene).main].compactMap { $0 } + SetUpWords.of(scene).quiet
            }
            #expect(!buttons.isEmpty, "\(scene)")
            if scene != .soundInACall { #expect(buttons.contains { $0.press != .later }, "\(scene)") }
        }
        for help in SetUpHelp.allCases where help != .done {
            var now = SetUpHelpWords.Setting()
            now.offersTheQuestionAgain = true
            let words = SetUpHelpWords.of(help, now)
            #expect(words.main != nil || words.quiet.contains { $0.press != .later }, "\(help)")
            if help != .back { #expect(words.quiet.last?.press == .later, "\(help)") }
        }
    }

    @Test func aSentenceIsShort() {
        for scene in SetUpScene.allCases {
            for setting in Self.settings {
                let words = SetUpWords.of(scene, setting)
                #expect(words.head.count <= 36, "\(words.head)")
                #expect(SetUpWords.plain(words.text ?? "").count <= (setting.seesPicture ? 100 : 140), "\(words.text ?? "")")
                #expect(!words.all.joined().contains("\u{2014}"))
            }
        }
        for words in Self.helps { #expect(SetUpWords.plain(words.head).count <= 64 && SetUpWords.plain(words.text ?? "").count <= 116, "\(words)") }
    }

    @Test func aWordFromAScreenIsAlwaysMarked() {
        let names = [
            "Calls from iPhone", "Calls on Other Devices", "System Audio Recording Only", "Open System Settings", "At Any Time", "Ask First", "Sign Out", "Override System Protections", "Allow", "RIVER",
        ]
        let all = SetUpScene.allCases.flatMap { scene in Self.settings.flatMap { now -> [String?] in [SetUpWords.of(scene, now).text, SetUpWords.of(scene, now).small] } }.compactMap { $0 }
            + Self.helps.flatMap { [$0.head, $0.text].compactMap { $0 } } + (0..<SetUpPhoneShow.pages).map { SetUpWords.phoneLine($0, macName: "Ann's MacBook") }
        for words in all {
            #expect(words.count { $0 == "*" }.isMultiple(of: 2), "\(words)")
            let bare = SetUpWords.parts(words).filter { !$0.isOnAScreen }.map(\.words).joined(separator: "|")
            for name in names { #expect(!bare.contains(name), "\(name) is not marked in: \(words)") }
        }
    }

    @Test func theSideOfTheWindowIsSaidRight() {
        for (side, word) in [(SetUpPlace.Side.right, "on the left"), (.left, "on the right"), (.below, "above")] {
            var now = SetUpHelpWords.Setting()
            now.side = side
            for help in [SetUpHelp.pull, .flip, .hearing, .phone] { #expect(SetUpHelpWords.of(help, now).all.joined(separator: " ").contains(word), "\(help) \(side)") }
        }
        #expect(SetUpHelpWords.of(.pull).head.contains("box"))
        #expect(!Self.helps.flatMap(\.all).contains { $0.contains("the names") })
    }

    @Test(arguments: SetUpScene.allCases) func withoutThePictureTheWordsSayWhatItShows(scene: SetUpScene) {
        guard let picture = scene.picture else { return }
        for var setting in Self.settings {
            setting.seesPicture = false
            let words = SetUpWords.of(scene, setting)
            let all = [words.head, words.text, words.small].compactMap { $0 }.joined(separator: " ")
            for name in SetUpWords.neededWithout(picture, setting) { #expect(all.contains(name), "\(scene) does not say \(name): \(all)") }
        }
    }

    @Test func thePriceIsTheOneOfThePlansAndIsSaidOnce() throws {
        var folder = URL(filePath: #filePath)
        for _ in 0..<5 { folder.deleteLastPathComponent() }
        let plans = try String(contentsOf: folder.appending(path: "spec/core/plans.md"), encoding: .utf8)
        #expect(plans.contains("`Bluebox` is \(SetUpWords.price) a month"))
        let withPrice = SetUpScene.allCases.filter { SetUpWords.of($0).all.joined().contains(SetUpWords.price) }
        #expect(withPrice == [.account, .accountNoPlan, .accountPlans])
        #expect(!Self.helps.flatMap(\.all).joined().contains(SetUpWords.price))
    }
}

@Suite struct ThePlaces {
    private let screens = [CGRect(x: 0, y: 25, width: 1470, height: 860), CGRect(x: 0, y: 25, width: 2560, height: 1340), CGRect(x: 0, y: 25, width: 1280, height: 720)]
    private let size = CGSize(width: SetUpPlace.width, height: 230)

    @Test func theHelperStandsBesideTheListAndNeverOnIt() {
        for screen in screens {
            for x in stride(from: screen.minX, through: screen.maxX - 723, by: 40) {
                let window = CGRect(x: x, y: 90, width: 723, height: 560)
                let place = SetUpPlace.beside(window, on: screen, size: size)
                #expect(screen.contains(place.frame) && screen.contains(place.withTie))
                if place.side != .corner { #expect(!place.frame.intersects(window) && !place.withTie.insetBy(dx: 1, dy: 1).intersects(window)) }
            }
        }
    }

    @Test func rightThenLeftThenBelowThenTheCorner() {
        let screen = screens[0]
        func place(_ window: CGRect?) -> SetUpPlace { SetUpPlace.beside(window, on: screen, size: size) }
        #expect(place(CGRect(x: 100, y: 60, width: 723, height: 560)).side == .right && place(CGRect(x: 100, y: 60, width: 723, height: 560)).isTied)
        #expect(place(CGRect(x: 740, y: 60, width: 723, height: 560)).side == .left)
        #expect(place(CGRect(x: 370, y: 60, width: 723, height: 560)).side == .right && !place(CGRect(x: 370, y: 60, width: 723, height: 560)).isTied)
        #expect(place(CGRect(x: 200, y: 40, width: 1100, height: 500)).side == .below)
        #expect(place(CGRect(x: 100, y: 40, width: 1300, height: 800)).side == .corner)
        #expect(place(nil).side == .corner)
    }

    @Test func theWordsNeverLieOnTheQuestion() {
        for screen in screens {
            for y in stride(from: 40.0, through: screen.maxY - 300, by: 30) {
                let question = CGRect(x: screen.midX - 130, y: y, width: 260, height: 300)
                let place = SetUpPlace.near(question, on: screen, size: size)
                #expect(screen.contains(place.frame))
                if place.side != .corner { #expect(!place.frame.intersects(question)) }
            }
            #expect(screen.contains(SetUpPlace.near(nil, on: screen, size: size).frame))
        }
        #expect(SetUpPlace.near(CGRect(x: 600, y: 200, width: 260, height: 300), on: screens[0], size: size).side == .below)
    }

    @Test func everythingSharesTheSameEdgesAndNothingTouches() {
        for width in stride(from: 700.0, through: 2000, by: 50) {
            for height in stride(from: 500.0, through: 1300, by: 50) {
                for scale in [1.0, 1.25, 1.5] {
                    let layout = SetUpLayout(CGSize(width: width, height: height), scale: scale)
                    #expect(layout.words.minX == layout.bar.minX && layout.wishBar().minX == layout.bar.minX && layout.wishBar().width == layout.bar.width)
                    #expect(abs(layout.plate.maxX - layout.bar.maxX) < 0.01)
                    if layout.showsPicture { #expect(!layout.words.intersects(layout.plate)) }
                    #expect(layout.plate.maxY < layout.bar.minY && layout.line + 12 < layout.plate.minY && layout.line + 12 < layout.words.minY)
                    #expect(layout.bar.maxY < height && layout.left >= 48)
                }
            }
        }
    }

    @Test func thePicturesCanBeReadInTheSmallestWindow() {
        let smallest = SetUpLayout(SetUpLayout.smallest)
        #expect(16.5 * smallest.pictureScale >= 13)
        #expect(SetUpLayout(CGSize(width: 1180, height: 760)).pictureScale >= 1)
    }

    @Test func aFrameTurnedTwiceIsTheSame() {
        let frame = CGRect(x: 10, y: 20, width: 300, height: 200)
        #expect(SetUpPlace.flipped(SetUpPlace.flipped(frame, height: 900), height: 900) == frame)
    }
}

@Suite struct TheMotion {
    @Test func springsBeginAtNothingAndEndWhereTheyShould() {
        for spring in [SetUpSpring.smooth, .snappy, .soft] {
            #expect(spring.value(after: 0) == 0)
            #expect(abs(spring.value(after: spring.length) - 1) < 0.02)
        }
    }

    @Test func oldWordsAreGoneBeforeNewOnesCome() {
        for step in 0...200 {
            let time = Double(step) / 100
            #expect(SetUpMotion.leaving(after: time) < 0.001 || SetUpMotion.coming(after: time) < 0.001)
        }
    }

    @Test func nothingMovesWhenNothingHappens() {
        var walk = SetUpWalk(wish: "x")
        walk.wait(5)
        #expect(!walk.tour.isMoving(at: walk.time))
        walk.press(.openBrowser)
        #expect(walk.tour.isMoving(at: walk.time))
    }

    @Test func theExampleCallFitsInItsFifteenSeconds() {
        let talk = SetUpTalk.example
        #expect(talk.length == 15)
        #expect(zip(talk.lines, talk.lines.dropFirst()).allSatisfy { $0.to < $1.from })
        #expect((talk.lines.last?.to ?? 99) < talk.length)
        #expect(talk.lines[0].words.joined(separator: " ").contains("I'm calling for Ann"))
        #expect(talk.loudness(at: 3).bluebox > 0.2 && talk.loudness(at: 3).them == 0)
    }
}

@Suite struct TheNote {
    private func folder(_ work: (URL) throws -> Void) rethrows {
        let folder = FileManager.default.temporaryDirectory.appending(path: "bluebox-setup-\(UUID().uuidString)", directoryHint: .isDirectory)
        defer { try? FileManager.default.removeItem(at: folder) }
        try work(folder)
    }

    @Test func theWishOutlivesTheAppAndOnlyThisPersonCanReadIt() throws {
        try folder { folder in
            #expect(SetUpNote.read(from: folder) == nil)
            SetUpNote.keep("Call Luigi's", in: folder)
            #expect(SetUpNote.read(from: folder)?.wish == "Call Luigi's")
            SetUpNote.opensOnce(true, in: folder)
            #expect(SetUpNote.read(from: folder) == SetUpNote(wish: "Call Luigi's", opensOnce: true))
            let rights = try FileManager.default.attributesOfItem(atPath: folder.appending(path: "mac-setup.json").path)[.posixPermissions] as? Int
            #expect(rights == 0o600)
        }
    }

    @Test func aWordThatWasNotProvenLeadsBackWhenTheFirstCallFindsNoIPhone() {
        folder { folder in
            SetUpNote.believeTheIPhone(isProven: false, in: folder)
            #expect(Notebook.read(from: folder).saidIPhoneIsReady == true)
            #expect(SetUpNote.aCallDidNotFindTheIPhone(in: folder))
            #expect(Notebook.read(from: folder).saidIPhoneIsReady == nil)
            #expect(!SetUpNote.aCallDidNotFindTheIPhone(in: folder))
        }
        folder { folder in
            SetUpNote.believeTheIPhone(isProven: false, in: folder)
            SetUpNote.aCallWentOut(in: folder)
            #expect(!SetUpNote.aCallDidNotFindTheIPhone(in: folder) && Notebook.read(from: folder).saidIPhoneIsReady == true)
        }
        folder { folder in
            SetUpNote.believeTheIPhone(isProven: true, in: folder)
            #expect(!SetUpNote.aCallDidNotFindTheIPhone(in: folder))
        }
    }

    @Test func everyWayOutOfAStepKeepsTheWish() {
        for scene in SetUpScene.allCases where scene.step != nil && scene != .soundTalks {
            var walk = SetUpWalk.toACard(of: scene)
            if scene.goesOnByItself { walk = SetUpWalk.to(scene) }
            #expect(walk.orders.contains(.keep(SetUpWords.examples[0].wish)), "\(scene)")
            walk.write("Something else")
            walk.press(.later)
            #expect(walk.orders.contains(.keep("Something else")), "\(scene)")
        }
    }
}

@Suite struct TheTry {
    private var setUp: URL {
        var folder = URL(filePath: #filePath)
        for _ in 0..<3 { folder.deleteLastPathComponent() }
        return folder.appending(path: "Sources/Bluebox/SetUp")
    }

    private func code(_ name: String) throws -> String { try String(contentsOf: setUp.appending(path: name), encoding: .utf8) }

    @Test func itNeedsNoAddressAndNoWindowOfTheRealMac() throws {
        for name in try FileManager.default.contentsOfDirectory(atPath: setUp.path) where name.contains("Pretend") || name.contains("Shots") {
            let code = try code(name)
            for word in ["NSWorkspace", "x-apple", "AXIsProcess", "TCCAccess", "SoundPart", "Process()", "URL(string"] { #expect(!code.contains(word), "\(name) has \(word)") }
        }
    }

    @Test func theSmallWindowDrawsNoSwitchThatDoesNothing() throws {
        let code = try code("SetUpHelper.swift") + code("SetUpCard.swift")
        #expect(!code.contains("SetUpSwitch(") && !code.contains("SetUpKeyPicture("))
    }
}
