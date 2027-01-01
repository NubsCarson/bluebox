// spec/mac/index.md, "Story: Get this Mac ready without Terminal"

public struct SetUpWalk: Equatable, Sendable {
    public private(set) var tour: SetUpTour
    public private(set) var mac: SetUpPretendMac
    public private(set) var time: Double
    public private(set) var orders: [SetUpOrder] = []
    public private(set) var scenes: [SetUpScene]
    public private(set) var heardSince: Double?

    static let pace = 0.05

    public init(_ turn: SetUpPretendMac.Turn = .ordinary, wish: String? = nil, at time: Double = 1000) {
        mac = SetUpPretendMac(turn)
        tour = SetUpTour(wish: wish, facts: mac.facts, way: mac.way, hasExample: mac.hasExample, at: time)
        self.time = time
        scenes = [tour.scene]
    }

    public var end: SetUpEnd? {
        for case let .finish(end) in orders { return end }
        return nil
    }

    public mutating func write(_ wish: String) { tour.wish = wish }

    public mutating func press(_ press: SetUpPress) {
        take(tour.press(press, at: time))
        note()
    }

    public mutating func person(does act: SetUpPretendMac.Act) {
        for news in mac.person(does: act, at: time) { take(tour.hear(news, at: time)) }
        look()
    }

    public mutating func hear(_ news: SetUpNews) {
        take(tour.hear(news, at: time))
        note()
    }

    public mutating func wait(_ seconds: Double) {
        let until = time + seconds
        while time < until - SetUpWalk.pace / 2 {
            time += SetUpWalk.pace
            for news in mac.pass(at: time) { take(tour.hear(news, at: time)) }
            look()
            take(tour.pass(at: time))
            note()
        }
    }

    public mutating func wait(for scene: SetUpScene, most seconds: Double = 40) { wait(most: seconds) { $0.tour.scene == scene } }
    public mutating func waitForTheCard(_ help: SetUpHelp? = nil) { wait(most: 6) { $0.tour.card != nil && (help == nil || $0.tour.card == help) } }

    public mutating func wait(most seconds: Double, until isThere: (SetUpWalk) -> Bool) {
        let until = time + seconds
        while !isThere(self), time < until { wait(SetUpWalk.pace) }
    }

    private mutating func look() {
        take(tour.see(mac.facts, at: time))
        note()
    }

    private mutating func take(_ new: [SetUpOrder]) {
        orders += new
        for order in new {
            if order == .hearMyself { heardSince = time }
            mac.carryOut(order, at: time)
        }
    }

    private mutating func note() { if scenes.last != tour.scene { scenes.append(tour.scene) } }
}

extension SetUpWalk {
    public static func turn(for scene: SetUpScene) -> SetUpPretendMac.Turn {
        switch scene {
        case .hello, .helloPlays, .helloAnswer: .withExample
        case .tooNew: .macOS27NotYet
        case .accountNoPlan, .accountPlans: .freeCallIsUsed
        case .accountNoAnswer: .noInternet
        case .accountNoBrowser: .noBrowser
        case .macSwitch, .macSwitchOpen: .macSwitchIsOff
        case .twoAccounts, .twoAccountsOpen: .twoAccounts
        case .soundInACall: .inACall
        case .soundRestart: .soundNeedsARestart
        case .soundFailed: .soundFails
        case .soundNotOffered: .soundIsNotOffered
        case .soundSilent: .soundIsSilent
        default: .ordinary
        }
    }

    public static func to(_ scene: SetUpScene) -> SetUpWalk {
        var walk = SetUpWalk(turn(for: scene))
        walk.go(to: scene)
        return walk
    }

    public static func toACard(of scene: SetUpScene) -> SetUpWalk {
        var walk = to(scene)
        walk.waitForTheCard()
        return walk
    }

    public mutating func go(to scene: SetUpScene) {
        for _ in 0..<120 where tour.scene != scene {
            walkOn(towards: scene)
            if tour.scene != scene { wait(SetUpWalk.pace) }
        }
    }

    private mutating func walkOn(towards goal: SetUpScene) {
        switch tour.scene {
        case .hello: press(goal == .helloPlays || goal == .helloAnswer ? .playCall : .skip)
        case .helloPlays: wait(for: .helloAnswer)
        case .helloAnswer: press(.myTurn)
        case .wish:
            write(SetUpWords.examples[0].wish)
            press(.takeWish)
        case .account:
            if goal == .accountNoAnswer { return wait(for: goal) }
            press(.openBrowser)
            wait(for: goal == .accountNoBrowser ? goal : .accountWaits, most: 9)
        case .accountWaits:
            if goal == .accountNoPlan {
                person(does: .sayYes)
                wait(for: .accountPlans)
                person(does: .close)
                return
            }
            waitForTheCard()
            for act in [SetUpPretendMac.Act.typeEmail, .typeCode, .sayYes] {
                person(does: act)
                wait(0.5)
            }
            if mac.turn == .freeCallIsUsed { wait(for: .accountPlans) } else { leave(.account) }
        case .accountPlans:
            if goal == .accountNoPlan { return tour = SetUpTour(wish: tour.wish, facts: mac.facts, way: mac.way, at: time) }
            person(does: .pickPlan)
            leave(.account)
        case .accountNoPlan: press(.showPlans)
        case .iPhone: press(.itIsOn)
        case .iPhoneUnseen:
            press(.goOnAnyway)
            leave(.iPhone)
        case .macSwitch: press(.openPhone)
        case .macSwitchOpen:
            waitForTheCard()
            person(does: .openPhoneSettings)
            wait(0.3)
            person(does: .tickPhone)
            wait(for: .iPhone, most: 4)
        case .twoAccounts: press(.openAccount)
        case .sound: press(.goAhead)
        case .soundPassword:
            wait(most: 4) { $0.mac.question == .password || $0.tour.scene != .soundPassword }
            if mac.question == .password { person(does: goal == .soundNotAdded ? .refusePassword : .givePassword) }
        case .soundComing: wait(for: goal == .soundRestart ? .soundRestart : .soundAllow, most: 20)
        case .soundAllow:
            wait(most: 4) { $0.mac.question == .allow }
            if goal == .soundGone { return hear(.questionIsOver) }
            person(does: [.soundNo, .soundList].contains(goal) ? .dontAllow : .allow)
            wait(most: 2) { $0.tour.scene != .soundAllow }
        case .soundTries: wait(for: goal == .soundSilent ? .soundSilent : .soundTalks, most: 6)
        case .soundTalks: leave(.sound)
        case .soundNo: press(.openList)
        case .pressing: press(.openList)
        case .pressingOpen:
            waitForTheCard()
            if goal == .pressingClosed {
                person(does: .close)
                wait(for: .pressingClosed)
            } else {
                person(does: .dropInTheBox)
                wait(0.4)
                person(does: .giveFinger)
                leave(.pressing)
            }
        default: wait(1)
        }
        note()
    }

    private mutating func leave(_ step: SetUpStep) { wait(most: 10) { $0.tour.scene.step != step } }
}
