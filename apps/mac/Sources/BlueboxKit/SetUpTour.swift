// spec/mac/index.md, "Story: Get this Mac ready without Terminal / One step is open at a time"

public struct SetUpStretch: Equatable, Sendable {
    public private(set) var from: Double
    public private(set) var to: Double
    public private(set) var since = 0.0

    public init(_ start: Double = 0) { (from, to) = (start, start) }

    public func value(at time: Double) -> Double { from + (to - from) * SetUpSpring.soft.value(after: time - since) }

    mutating func reach(_ next: Double, at time: Double) { if next != to { (from, to, since) = (value(at: time), next, time) } }
}

public struct SetUpTour: Equatable, Sendable {
    public static let doneLasts = 0.95
    public static let goodNewsLasts = 1.8
    public static let soundComesWithin = 15.0
    public static let hearsWithin = 12.0
    public static let questionLasts = 120.0
    public static let questionIsMissedAfter = 10.0
    public static let questionShowsWithin = 2.5
    public static let passwordComesWithin = 15.0
    public static let passwordStaysGone = 2.0
    public static let browserOpensWithin = 8.0
    public static let listOpensWithin = 10.0
    public static let listStaysGone = 2.0
    public static let silentAfter = 5.0
    public static let comesBackWithin = 1.2
    public static let looksFor = 1.0
    public static let triesBeforeHelp = 2

    public private(set) var scene: SetUpScene
    public private(set) var since: Double
    public private(set) var page: SetUpScene
    public private(set) var pageBefore: SetUpScene?
    public private(set) var pageSince: Double
    public private(set) var isAway = false
    public private(set) var awaySince: Double
    public private(set) var help: SetUpHelp?
    public private(set) var helpBefore: SetUpHelp?
    public private(set) var helpSince: Double
    public private(set) var facts: SetUpFacts
    public private(set) var way: SetUpWay
    public private(set) var tick: Double?
    public private(set) var doneStep: SetUpStep?
    public private(set) var word: String?
    public private(set) var lookedAgain: Double?
    public private(set) var phone: SetUpPhoneShow
    public private(set) var line: SetUpStretch
    public private(set) var rise: SetUpStretch
    public private(set) var tries = 0
    public private(set) var hasNoPassword = false
    public private(set) var leftACopy = false
    public private(set) var cannotRestart = false
    public private(set) var shookAt: Double?
    public private(set) var isOver = false
    public var wish: String

    private enum Next: Equatable, Sendable {
        case page
        case listen
    }

    private struct Done: Equatable, Sendable {
        let since: Double
        let next: Next
    }

    private var done: Done?
    private var opening: Double?
    private var asked = 0.0
    private var otherWasSeen = false
    private var otherGone: Double?
    private var passwordWasSeen = false
    private var passwordGone: Double?
    private var silentSince: Double?
    private var comesBack: Double?

    public init(wish: String? = nil, facts: SetUpFacts, way: SetUpWay = SetUpWay(), hasExample: Bool = false, at time: Double) {
        (self.wish, self.facts, self.way) = (wish ?? "", facts, way)
        scene = hasExample ? .hello : .wish
        page = scene
        (since, pageSince, awaySince, helpSince) = (time, time, time - 100, time)
        phone = SetUpPhoneShow(at: time)
        (line, rise) = (SetUpStretch(1), SetUpStretch(0))
        if wish != nil {
            scene = first(facts.openStep)
            page = scene
            (line, rise) = (SetUpStretch(reach), SetUpStretch(1))
        } else if !hasExample {
            line.reach(0, at: time + 0.5)
            rise.reach(1, at: time + 0.5)
        }
    }

    // MARK: What a view needs to know

    public var hasWish: Bool { !wish.allSatisfy(\.isWhitespace) }
    public var card: SetUpHelp? { isAway || help?.standsAlone == true ? help : nil }
    public var isBusy: Bool { opening != nil || scene.isElsewhere && !isAway }
    public var isIPhoneProven: Bool { facts.iPhoneIsProven }

    public var reach: Double {
        if scene.isHello { return 1 }
        guard let step = scene.step else { return scene == .ready ? 1 : 0 }
        return Double(step.rawValue + (tick == nil ? 0 : 1)) / Double(SetUpStep.allCases.count)
    }

    public func isLooking(at time: Double) -> Bool { lookedAgain.map { time - $0 < SetUpTour.looksFor } ?? false }

    public func offersTheQuestionAgain(at time: Double) -> Bool {
        (scene.asksAQuestion || help == .threeApps) && time - since >= SetUpTour.questionIsMissedAfter
    }

    public func awayShare(at time: Double) -> Double {
        let share = SetUpMotion.ease((time - awaySince) / (isAway ? 0.22 : 0.34))
        return isAway ? share : 1 - share
    }

    public func isMoving(at time: Double) -> Bool {
        if isBusy || tick != nil || scene.goesOnByItself || scene == .helloPlays { return true }
        return time - max(since, pageSince, awaySince, line.since, rise.since, lookedAgain ?? 0) < SetUpMotion.settled
    }

    // MARK: A person presses

    public mutating func press(_ press: SetUpPress, at time: Double) -> [SetUpOrder] {
        if press == .comeBack, !isOver { return comeBack(at: time) }
        guard !isOver, done == nil else { return [] }
        defer { settle(at: time) }
        switch press {
        case .playCall:
            go(to: .helloPlays, at: time)
            return [.playCall]
        case .skip, .myTurn:
            go(to: .wish, at: time)
            return [.stopCall]
        case .takeWish, .setUpFirst:
            go(to: first(facts.openStep), at: time)
            return [.keep(wish)]
        case .keepWish: return [.keep(wish)]
        case .openBrowser, .openBrowserAgain:
            opening = time
            return [.openBrowser]
        case .showPlans:
            waitForOther(at: time)
            show(.plan, at: time)
            go(to: .accountPlans, at: time)
            return [.showPlans]
        case .itIsOn: go(to: .iPhoneUnseen, at: time)
        case .goOnAnyway:
            facts.saidIPhoneIsOn = true
            return [.rememberIPhoneIsOn] + (facts.isDone(.iPhone) ? ticked(at: time) : [])
        case .earlierPage: phone.turn(by: -1, at: time)
        case .nextPage: phone.turn(by: 1, at: time)
        case .openPhone: return open(.phoneMenu, .macSwitchOpen, .openPhone, at: time)
        case .settingsAreOpen: show(.phone, at: time)
        case .openAccount: return open(.account, .twoAccountsOpen, .openAccount, at: time)
        case .lookAgain:
            lookedAgain = time
            return [.look]
        case .goAhead: return scene.step == .pressing ? askForThreeApps(at: time) : speakAndListen(at: time)
        case .tryAgain: return speakAndListen(at: time)
        case .noQuestion: return askAgain(at: time)
        case .openList: return openList(at: time)
        case .showAgain: return showAgain(at: time)
        case .withoutPulling:
            (asked, otherWasSeen) = (time, false)
            show(.asked, at: time)
            return [.askToPress]
        case .nextClick: if let next = SetUpTour.nextClick(help) { show(next, at: time) }
        case .restart: return [.restart]
        case .getHelp: return [.getHelp]
        case .later: return finish(.later(wish))
        case .go: return scene == .ready && hasWish ? finish(.go(wish)) : []
        case .comeBack: break
        }
        return []
    }

    // MARK: The Mac answers

    public mutating func hear(_ news: SetUpNews, at time: Double) -> [SetUpOrder] {
        guard !isOver, done == nil else { return [] }
        defer { settle(at: time) }
        switch news {
        case let .word(word): self.word = word
        case let .browser(opened):
            guard opening != nil else { return [] }
            opening = nil
            if opened {
                waitForOther(at: time)
                show(.browser, at: time)
                go(to: .accountWaits, at: time)
            } else {
                help = nil
                go(to: .accountNoBrowser, at: time)
            }
        case let .sound(sound): return hear(sound, at: time)
        case let .heardMyself(yes): return heard(yes, at: time)
        case .questionIsOver: if scene == .soundAllow { leave(to: .soundGone, at: time) }
        case let .dropped(drop):
            guard help?.hasTheGrip == true else { return [] }
            hasNoPassword = false
            leftACopy = drop == .copied
            if drop != .inTheBox { shookAt = time }
            (passwordWasSeen, passwordGone) = (false, nil)
            show(drop == .inTheBox ? .dropped : .almost, at: time)
        case .cannotRestart: cannotRestart = true
        }
        return []
    }

    public mutating func see(_ now: SetUpFacts, at time: Double) -> [SetUpOrder] {
        let said = facts.saidIPhoneIsOn
        facts = now
        facts.saidIPhoneIsOn = said || now.saidIPhoneIsOn
        guard !isOver, done == nil, let step = scene.step else { return [] }
        defer { settle(at: time) }
        switch step {
        case .account: return seeAccount(at: time)
        case .iPhone: return seeIPhone(at: time)
        case .sound: return seeSound(at: time)
        case .pressing: return facts.mayPress ? ticked(at: time) : watchTheQuestion(at: time)
        }
    }

    // MARK: Time passes

    public mutating func pass(at time: Double) -> [SetUpOrder] {
        guard !isOver else { return [] }
        defer { settle(at: time) }
        if let done {
            guard time - done.since >= (scene == .soundTalks ? SetUpTour.goodNewsLasts : SetUpTour.doneLasts) else { return [] }
            return goOn(done.next, at: time)
        }
        watchTheWayBack(at: time)
        if let opening, time - opening >= SetUpTour.browserOpensWithin { return hear(.browser(opened: false), at: time) }
        switch scene {
        case .helloPlays where time - since >= SetUpTalk.example.length: go(to: .helloAnswer, at: time)
        case .soundComing where time - since >= SetUpTour.soundComesWithin: return askForARestart(at: time)
        case .soundTries where time - since >= SetUpTour.hearsWithin: return heard(false, at: time)
        case .soundAllow where time - asked >= SetUpTour.questionLasts: leave(to: .soundGone, at: time)
        case .macSwitchOpen, .twoAccountsOpen, .soundList, .pressingOpen: watchTheList(at: time)
        default: break
        }
        if help == .dropped, passwordIsMissing(at: time) {
            hasNoPassword = true
            show(.pull, at: time)
        }
        return help == .asked ? watchTheQuestion(at: time) : []
    }

    // MARK: Each step

    private func first(_ step: SetUpStep?) -> SetUpScene {
        if step != nil, !way.isProven, !facts.mayPress { return .tooNew }
        return switch step {
        case nil: .ready
        case .account: facts.account == .noPlan ? .accountNoPlan : .account
        case .iPhone: facts.macSharesCalls == false ? .macSwitch : facts.sameAppleAccount == false ? .twoAccounts : .iPhone
        case .sound: !facts.hasSound && facts.isInACall ? .soundInACall : facts.hasSound && facts.mayHear == .no ? .soundNo : .sound
        case .pressing: .pressing
        }
    }

    private mutating func seeAccount(at time: Double) -> [SetUpOrder] {
        silentSince = facts.account == .noAnswer ? silentSince ?? time : nil
        switch facts.account {
        case .paid, .free: return ticked(at: time)
        case .noPlan where scene == .accountWaits:
            show(.plan, at: time)
            go(to: .accountPlans, at: time)
        case .noPlan: if scene != .accountPlans { go(to: .accountNoPlan, at: time) }
        case .signedOut: if [.accountNoPlan, .accountPlans, .accountNoAnswer].contains(scene) { leave(to: .account, at: time) }
        case .noAnswer: if let silentSince, time - silentSince >= SetUpTour.silentAfter { leave(to: .accountNoAnswer, at: time) }
        }
        return []
    }

    private mutating func seeIPhone(at time: Double) -> [SetUpOrder] {
        if facts.isDone(.iPhone) { return ticked(at: time) }
        let next = first(.iPhone)
        switch scene {
        case .macSwitchOpen where next == .macSwitch:
            if facts.isPhoneSettingsOpen, help == .phoneMenu { show(.phone, at: time) }
        case .twoAccountsOpen where next == .twoAccounts, .iPhoneUnseen where next == .iPhone: break
        case .macSwitchOpen, .twoAccountsOpen:
            doneStep = nil
            finishHelp(.page, at: time)
        default: go(to: next, at: time)
        }
        return []
    }

    private mutating func speakAndListen(at time: Double) -> [SetUpOrder] {
        if facts.hasSound { return listen(at: time) }
        if facts.isInACall {
            go(to: .soundInACall, at: time)
            return []
        }
        waitForOther(at: time)
        show(.password, at: time)
        go(to: .soundPassword, at: time)
        return [.addSound]
    }

    private mutating func hear(_ sound: SetUpNews.Sound, at time: Double) -> [SetUpOrder] {
        guard scene == .soundPassword || scene == .soundComing else { return [] }
        switch sound {
        case .passwordGiven, .added: leave(to: .soundComing, at: time)
        case .notNow: leave(to: .soundNotAdded, at: time)
        case .inACall: leave(to: .soundInACall, at: time)
        case .notOffered: leave(to: .soundNotOffered, at: time)
        case .failed:
            tries += 1
            leave(to: .soundFailed, at: time)
        case .needsARestart: return askForARestart(at: time)
        }
        return []
    }

    private mutating func listen(at time: Double) -> [SetUpOrder] {
        switch facts.mayHear {
        case .yes:
            leave(to: .soundTries, at: time)
            return [.hearMyself]
        case .notAsked:
            waitForOther(at: time)
            show(.allow, at: time)
            go(to: .soundAllow, at: time)
            return [.askToHear]
        case .no:
            leave(to: .soundNo, at: time)
            return []
        }
    }

    private mutating func heard(_ yes: Bool, at time: Double) -> [SetUpOrder] {
        guard scene == .soundAllow || scene == .soundTries else { return [] }
        if yes {
            leave(to: .soundTalks, at: time)
            (facts.mayHear, tries) = (.yes, 0)
            return ticked(at: time)
        }
        if scene == .soundAllow {
            leave(to: .soundNo, at: time)
        } else {
            tries += 1
            go(to: .soundSilent, at: time)
        }
        return []
    }

    private mutating func askForARestart(at time: Double) -> [SetUpOrder] {
        cannotRestart = false
        leave(to: .soundRestart, at: time)
        return [.openAfterRestart]
    }

    private mutating func seeSound(at time: Double) -> [SetUpOrder] {
        switch scene {
        case .soundInACall where !facts.isInACall: go(to: .sound, at: time)
        case .soundPassword where facts.hasSound, .soundComing where facts.hasSound, .soundRestart where facts.hasSound: return listen(at: time)
        case .soundAllow where facts.mayHear != .notAsked: return listen(at: time)
        case .soundNo where facts.mayHear == .yes: return listen(at: time)
        case .soundList where facts.mayHear == .yes:
            doneStep = nil
            finishHelp(.listen, at: time)
        default: break
        }
        return []
    }

    private mutating func askForThreeApps(at time: Double) -> [SetUpOrder] {
        open(.threeApps, .pressingOpen, .askForThreeApps, at: time)
    }

    // MARK: Questions of macOS

    private mutating func askAgain(at time: Double) -> [SetUpOrder] {
        if help == .threeApps {
            way.useThePlus()
            return openList(at: time)
        }
        asked = time
        return scene == .soundPassword ? [.showPassword] : scene == .soundAllow ? [.askToHear] : []
    }

    private mutating func passwordIsMissing(at time: Double) -> Bool {
        if facts.isQuestionOpen {
            (passwordWasSeen, passwordGone) = (true, nil)
        } else if passwordWasSeen {
            passwordGone = passwordGone ?? time
        }
        return passwordGone.map { time - $0 >= SetUpTour.passwordStaysGone } ?? (!passwordWasSeen && time - helpSince >= SetUpTour.passwordComesWithin)
    }

    private mutating func watchTheQuestion(at time: Double) -> [SetUpOrder] {
        guard help == .asked else { return [] }
        if facts.isQuestionOpen {
            otherWasSeen = true
            return []
        }
        guard otherWasSeen || time - asked >= 4 else { return [] }
        let isOpen = facts.isListOpen
        waitForOther(at: time)
        facts.isListOpen = isOpen
        show(.flip, at: time)
        return isOpen ? [] : [.openList(.pressing)]
    }

    // MARK: Windows of others

    private mutating func open(_ help: SetUpHelp, _ scene: SetUpScene, _ order: SetUpOrder, at time: Double) -> [SetUpOrder] {
        waitForOther(at: time)
        show(help, at: time)
        go(to: scene, at: time)
        return [order]
    }

    private mutating func openList(at time: Double) -> [SetUpOrder] {
        (hasNoPassword, leftACopy) = (false, false)
        if scene.step == .sound { return open(.hearing, .soundList, .openList(.hearing), at: time) }
        return open(way.pressing == .pull ? .pull : .plus1, .pressingOpen, .openList(.pressing), at: time)
    }

    private mutating func showAgain(at time: Double) -> [SetUpOrder] {
        switch scene {
        case .iPhoneUnseen:
            go(to: .iPhone, at: time)
            return []
        case .macSwitchOpen: return open(.phoneMenu, .macSwitchOpen, .openPhone, at: time)
        case .twoAccountsOpen: return open(.account, .twoAccountsOpen, .openAccount, at: time)
        case .pressingOpen where help == .flip || help == .dropped || help?.isPlus == true:
            waitForOther(at: time)
            return [.openList(.pressing)]
        default: return openList(at: time)
        }
    }

    private static func nextClick(_ help: SetUpHelp?) -> SetUpHelp? {
        switch help {
        case .plus1: .plus2
        case .plus2: .plus3
        case .plus3: .plus4
        default: nil
        }
    }

    private mutating func waitForOther(at time: Double) {
        (asked, otherWasSeen, otherGone) = (time, false, nil)
        (facts.isListOpen, facts.isQuestionOpen, facts.isPhoneSettingsOpen) = (false, false, false)
    }

    private mutating func watchTheList(at time: Double) {
        guard help != .asked else { return }
        if facts.isListOpen || facts.isQuestionOpen {
            (otherWasSeen, otherGone) = (true, nil)
        } else if otherWasSeen || time - asked >= SetUpTour.listOpensWithin {
            otherGone = otherGone ?? time
        }
        guard let gone = otherGone, time - gone >= SetUpTour.listStaysGone else { return }
        leave(to: scene == .soundList ? .soundNo : scene == .macSwitchOpen ? .macSwitch : scene == .twoAccountsOpen ? .twoAccounts : .pressingClosed, at: time)
    }

    // MARK: Done, and back to Bluebox

    private mutating func ticked(at time: Double) -> [SetUpOrder] {
        (tick, doneStep) = (time, scene.step)
        line.reach(reach, at: time)
        finishHelp(.page, at: time)
        return []
    }

    private mutating func finishHelp(_ next: Next, at time: Double) {
        done = Done(since: time, next: next)
        if isAway { show(.done, at: time) } else { help = nil }
    }

    private mutating func goOn(_ next: Next, at time: Double) -> [SetUpOrder] {
        let wasAway = isAway
        (done, tick) = (nil, nil)
        help = nil
        let orders = wasAway ? [.putListAway] + comeBack(at: time) : []
        if next == .listen { return orders + listen(at: time) }
        go(to: first(facts.openStep), at: time)
        return orders
    }

    private mutating func comeBack(at time: Double) -> [SetUpOrder] {
        comesBack = time
        if help == .back { help = nil }
        return facts.isInFront ? [] : [.comeBack]
    }

    private mutating func watchTheWayBack(at time: Double) {
        if facts.isInFront {
            comesBack = nil
            if help == .back { help = nil }
        } else if let since = comesBack, time - since >= SetUpTour.comesBackWithin, help == nil {
            show(.back, at: time)
        }
    }

    private mutating func finish(_ end: SetUpEnd) -> [SetUpOrder] {
        let wasAway = isAway
        (isOver, help) = (true, nil)
        let kept = if case .go = end { "" } else { wish }
        return (wasAway ? [.putListAway, .comeBack] : []) + [.stopCall, .keep(kept), .finish(end)]
    }

    private mutating func show(_ next: SetUpHelp, at time: Double) {
        guard help != next else { return }
        (helpBefore, help, helpSince) = (help, next, time)
    }

    // MARK: From scene to scene

    private mutating func settle(at time: Double) {
        if done != nil { return }
        let mayBeAway = help != nil && (scene.isElsewhere || scene.isInTheBrowser)
        let other = facts.isListOpen || facts.isQuestionOpen
        let next = mayBeAway && (other || scene.isElsewhere && isAway || scene.asksAQuestion && time - asked >= SetUpTour.questionShowsWithin)
        if next != isAway { (isAway, awaySince, helpSince) = (next, time, next ? time : helpSince) }
        if next, helpBefore != nil, awaySince == time { helpBefore = nil }
    }

    private mutating func leave(to next: SetUpScene, at time: Double) {
        if next != scene { help = nil }
        go(to: next, at: time)
    }

    private mutating func go(to next: SetUpScene, at time: Double) {
        guard next != scene else { return }
        (scene, since, lookedAgain, opening) = (next, time, nil, nil)
        if next == .iPhone { phone = SetUpPhoneShow(at: time) }
        if !next.isHello { rise.reach(1, at: time) }
        line.reach(reach, at: time)
        guard !next.isElsewhere, next != page else { return }
        (pageBefore, page, pageSince) = (isAway ? nil : page, next, time)
    }
}
