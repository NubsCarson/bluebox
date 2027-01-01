// spec/mac/index.md, "Story: Get this Mac ready without Terminal"

public struct SetUpPretendMac: Equatable, Sendable {
    public enum Turn: String, CaseIterable, Sendable {
        case ordinary
        case withExample
        case freeCallIsUsed
        case everythingIsThere
        case onlyTheAllow
        case noInternet
        case noBrowser
        case slowAnswers
        case iPhoneIsHidden
        case macSwitchIsOff
        case twoAccounts
        case inACall
        case soundNeedsARestart
        case restartIsRefused
        case soundFails
        case soundIsNotOffered
        case soundIsSilent
        case emptyList
        case staysBehind
        case macOS27
        case macOS27NotYet
        case macOS14
    }

    public enum Window: String, CaseIterable, Sendable {
        case browser
        case hearingList
        case pressingList
        case accountPage
        case phoneApp
        case phoneSettings
        case password
        case allow
        case control
        case finger
        case threeApps

        public var isAQuestion: Bool { [.password, .allow, .control, .finger, .threeApps].contains(self) }
    }

    public enum Page: String, CaseIterable, Sendable {
        case email
        case code
        case yes
        case plans
        case paid
        case free
    }

    public enum Act: String, CaseIterable, Sendable {
        case typeEmail
        case typeCode
        case sayYes
        case pickPlan
        case pressBack
        case givePassword
        case refusePassword
        case allow
        case dontAllow
        case flipHearing
        case dropInTheBox
        case dropBeside
        case dropOnTheDesktop
        case giveFinger
        case refuseFinger
        case openTheList
        case deny
        case flipPressing
        case openPhoneSettings
        case tickPhone
        case endTheCall
        case useOneAccount
        case internetIsBack
        case loseTheQuestion
        case close
    }

    public private(set) var facts = SetUpFacts()
    public private(set) var window: Window?
    public private(set) var question: Window?
    public private(set) var behind: Window?
    public private(set) var page = Page.email
    public private(set) var isListed = false
    public let turn: Turn
    private var later: [Later] = []
    private var refusals: Int

    private struct Later: Equatable, Sendable {
        let at: Double
        let then: Then
    }

    private enum Then: Equatable, Sendable {
        case account(SetUpFacts.Account)
        case page(Page)
        case sound
        case hears
        case tells(SetUpNews)
        case opens(Window)
    }

    public init(_ turn: Turn = .ordinary) {
        self.turn = turn
        refusals = turn == .staysBehind ? 1 : 0
        facts.macSharesCalls = turn != .macSwitchIsOff
        facts.sameAppleAccount = turn != .twoAccounts
        facts.iPhoneShares = [.iPhoneIsHidden, .macSwitchIsOff].contains(turn) ? false : nil
        facts.isInACall = turn == .inACall
        if turn == .noInternet { facts.account = .noAnswer }
        if turn == .onlyTheAllow { facts.hasSound = true }
        if turn == .everythingIsThere {
            facts.account = .paid
            facts.iPhoneShares = true
            facts.hasSound = true
            facts.mayHear = .yes
            facts.mayPress = true
        }
    }

    public var way: SetUpWay {
        switch turn {
        case .macOS27: SetUpWay(major: 27, minor: 3, isProven: true)
        case .macOS27NotYet: SetUpWay(major: 27, minor: 3, isProven: false)
        case .macOS14: SetUpWay(major: 14, minor: 4)
        default: SetUpWay(major: 26, minor: 0)
        }
    }

    public var hasExample: Bool { turn == .withExample }
    public var hasOtherApps: Bool { turn != .emptyList }
    private var patience: Double { turn == .slowAnswers ? 6 : 0.35 }

    // MARK: What the app orders

    public mutating func carryOut(_ order: SetUpOrder, at time: Double) {
        switch order {
        case .openBrowser:
            if turn == .noBrowser { return after(patience, .tells(.browser(opened: false)), time) }
            after(patience, .tells(.word("RIVER")), time)
            after(patience, .tells(.browser(opened: true)), time)
            after(patience, .opens(.browser), time)
        case .showPlans:
            page = .plans
            open(.browser)
        case .openPhone: after(patience, .opens(.phoneApp), time)
        case .openAccount: after(patience, .opens(.accountPage), time)
        case .addSound, .showPassword: addSound(at: time)
        case .askToHear: after(patience, .opens(.allow), time)
        case .hearMyself: after(2.4, .tells(.heardMyself(turn != .soundIsSilent)), time)
        case .openList(.hearing): after(patience, .opens(.hearingList), time)
        case .openList(.pressing): after(patience, .opens(.pressingList), time)
        case .askToPress: after(patience, .opens(.control), time)
        case .askForThreeApps: after(patience, .opens(.threeApps), time)
        case .putListAway: if window != .browser { window = nil }
        case .comeBack: comeBack()
        case .restart: after(patience, turn == .restartIsRefused ? .tells(.cannotRestart) : .sound, time)
        case .rememberIPhoneIsOn: facts.saidIPhoneIsOn = true
        case .playCall, .stopCall, .keep, .openAfterRestart, .getHelp, .look, .finish: break
        }
        note()
    }

    private mutating func addSound(at time: Double) {
        switch turn {
        case .soundFails: after(1, .tells(.sound(.failed)), time)
        case .soundIsNotOffered: after(patience, .tells(.sound(.notOffered)), time)
        default: after(patience, .opens(.password), time)
        }
    }

    private mutating func comeBack() {
        if refusals > 0 { return refusals -= 1 }
        facts.isInFront = true
        if let window { (behind, self.window) = (window, nil) }
    }

    // MARK: What the person does in a pretend window

    public mutating func person(does act: Act, at time: Double) -> [SetUpNews] {
        defer { note() }
        switch act {
        case .typeEmail: after(patience, .page(.code), time)
        case .typeCode: after(patience, .page(.yes), time)
        case .sayYes:
            after(patience, .page(turn == .freeCallIsUsed ? .plans : .free), time)
            after(patience, .account(turn == .freeCallIsUsed ? .noPlan : .free), time)
        case .pickPlan:
            page = .paid
            after(patience, .account(.paid), time)
        case .pressBack:
            refusals = 0
            comeBack()
        case .givePassword:
            answered()
            if turn != .soundNeedsARestart, turn != .restartIsRefused {
                after(turn == .slowAnswers ? 9 : 2.6, .sound, time)
                after(turn == .slowAnswers ? 9 : 2.6, .tells(.sound(.added)), time)
            }
            return [.sound(.passwordGiven)]
        case .refusePassword:
            answered()
            return [.sound(.notNow)]
        case .allow:
            answered()
            after(patience, .hears, time)
        case .dontAllow:
            answered()
            facts.mayHear = .no
        case .flipHearing: facts.mayHear = .yes
        case .dropInTheBox:
            question = .finger
            return [.dropped(.inTheBox)]
        case .dropBeside: return [.dropped(.beside)]
        case .dropOnTheDesktop: return [.dropped(.copied)]
        case .giveFinger:
            question = nil
            isListed = true
            facts.mayPress = true
        case .refuseFinger: question = nil
        case .openTheList:
            question = nil
            isListed = true
            open(.pressingList)
        case .deny:
            question = nil
            isListed = true
        case .flipPressing:
            facts.mayPress = true
            question = nil
        case .openPhoneSettings: open(.phoneSettings)
        case .tickPhone:
            facts.macSharesCalls = true
            facts.iPhoneShares = nil
        case .endTheCall: facts.isInACall = false
        case .useOneAccount: facts.sameAppleAccount = true
        case .internetIsBack: facts.account = .signedOut
        case .loseTheQuestion: question = nil
        case .close: return close()
        }
        return []
    }

    private mutating func close() -> [SetUpNews] {
        switch question {
        case .password:
            answered()
            return [.sound(.notNow)]
        case .allow:
            answered()
            facts.mayHear = .no
        case nil: window = nil
        default: question = nil
        }
        return []
    }

    public mutating func pass(at time: Double) -> [SetUpNews] {
        let due = later.filter { $0.at <= time }
        later.removeAll { $0.at <= time }
        defer { note() }
        return due.compactMap { one in
            switch one.then {
            case let .account(account): facts.account = account
            case let .page(page): self.page = page
            case .sound: facts.hasSound = true
            case .hears: facts.mayHear = .yes
            case let .tells(news): return news
            case let .opens(window): open(window)
            }
            return nil
        }
    }

    private mutating func open(_ next: Window) {
        if next.isAQuestion { return question = next }
        window = next
        behind = behind == next ? nil : behind
        facts.isInFront = false
    }

    private mutating func answered() {
        question = nil
        if window == nil { facts.isInFront = true }
    }

    private mutating func note() {
        facts.isListOpen = window != nil
        facts.isQuestionOpen = question != nil
        facts.isPhoneSettingsOpen = window == .phoneSettings
    }

    private mutating func after(_ seconds: Double, _ then: Then, _ time: Double) { later.append(Later(at: time + seconds, then: then)) }
}
