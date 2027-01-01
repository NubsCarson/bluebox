// spec/mac/index.md, "Story: Get this Mac ready without Terminal"

public enum SetUpScene: String, CaseIterable, Sendable {
    case hello
    case helloPlays
    case helloAnswer
    case wish
    case tooNew
    case account
    case accountNoBrowser
    case accountWaits
    case accountNoPlan
    case accountPlans
    case accountNoAnswer
    case iPhone
    case iPhoneUnseen
    case macSwitch
    case macSwitchOpen
    case twoAccounts
    case twoAccountsOpen
    case sound
    case soundPassword
    case soundComing
    case soundAllow
    case soundTries
    case soundTalks
    case soundNotAdded
    case soundGone
    case soundInACall
    case soundRestart
    case soundFailed
    case soundNotOffered
    case soundNo
    case soundList
    case soundSilent
    case pressing
    case pressingOpen
    case pressingClosed
    case ready

    public var step: SetUpStep? {
        switch self {
        case .hello, .helloPlays, .helloAnswer, .wish, .tooNew, .ready: nil
        case .account, .accountNoBrowser, .accountWaits, .accountNoPlan, .accountPlans, .accountNoAnswer: .account
        case .iPhone, .iPhoneUnseen, .macSwitch, .macSwitchOpen, .twoAccounts, .twoAccountsOpen: .iPhone
        case .sound, .soundPassword, .soundComing, .soundAllow, .soundTries, .soundTalks, .soundNotAdded, .soundGone, .soundInACall, .soundRestart, .soundFailed, .soundNotOffered, .soundNo, .soundList, .soundSilent: .sound
        case .pressing, .pressingOpen, .pressingClosed: .pressing
        }
    }

    public var isHello: Bool { [.hello, .helloPlays, .helloAnswer].contains(self) }
    public var asksForAWish: Bool { self == .wish || self == .ready }

    public var isElsewhere: Bool { asksAQuestion || [.macSwitchOpen, .twoAccountsOpen, .soundList, .pressingOpen].contains(self) }
    public var asksAQuestion: Bool { self == .soundPassword || self == .soundAllow }
    public var isInTheBrowser: Bool { self == .accountWaits || self == .accountPlans }
    public var goesOnByItself: Bool { [.soundComing, .soundTries, .soundTalks].contains(self) }

    public var picture: SetUpPicture? {
        switch self {
        case .account, .accountNoBrowser: .browser
        case .accountWaits: .browserAsks
        case .accountNoPlan, .accountPlans: .plans
        case .accountNoAnswer: .noInternet
        case .iPhone, .iPhoneUnseen: .iPhone
        case .macSwitch: .macSwitch
        case .twoAccounts: .twoAccounts
        case .sound, .soundNotAdded, .soundGone, .soundFailed: .questions
        case .soundInACall: .inACall
        case .soundRestart: .restart
        case .soundNo: .hearingList
        case .pressing, .pressingClosed: .pressingList
        default: nil
        }
    }
}

public enum SetUpPicture: String, CaseIterable, Sendable {
    case browser
    case browserAsks
    case plans
    case noInternet
    case iPhone
    case macSwitch
    case twoAccounts
    case questions
    case inACall
    case restart
    case hearingList
    case pressingList
}

public enum SetUpHelp: String, CaseIterable, Sendable {
    case browser
    case plan
    case phoneMenu
    case phone
    case account
    case password
    case allow
    case hearing
    case pull
    case almost
    case dropped
    case asked
    case flip
    case threeApps
    case plus1
    case plus2
    case plus3
    case plus4
    case done
    case back

    public var isBesideAQuestion: Bool { [.password, .allow, .asked, .threeApps].contains(self) }
    public var standsAlone: Bool { self == .back }
    public var isPlus: Bool { [.plus1, .plus2, .plus3, .plus4].contains(self) }
    public var hasTheGrip: Bool { self == .pull || self == .almost }
}

public enum SetUpPress: String, CaseIterable, Sendable {
    case playCall
    case skip
    case myTurn
    case takeWish
    case keepWish
    case setUpFirst
    case openBrowser
    case openBrowserAgain
    case showPlans
    case itIsOn
    case goOnAnyway
    case earlierPage
    case nextPage
    case openPhone
    case settingsAreOpen
    case openAccount
    case lookAgain
    case goAhead
    case tryAgain
    case noQuestion
    case openList
    case showAgain
    case withoutPulling
    case nextClick
    case comeBack
    case restart
    case getHelp
    case later
    case go
}

public enum SetUpOrder: Equatable, Sendable {
    case playCall
    case stopCall
    case openBrowser
    case showPlans
    case openPhone
    case openAccount
    case addSound
    case showPassword
    case askToHear
    case hearMyself
    case openList(SetUpWay.Page)
    case askToPress
    case askForThreeApps
    case putListAway
    case comeBack
    case rememberIPhoneIsOn
    case keep(String)
    case openAfterRestart
    case restart
    case getHelp
    case look
    case finish(SetUpEnd)
}

public enum SetUpEnd: Equatable, Sendable {
    case go(String)
    case later(String)
}

public enum SetUpNews: Equatable, Sendable {
    public enum Sound: Sendable {
        case passwordGiven
        case added
        case notNow
        case inACall
        case failed
        case notOffered
        case needsARestart
    }

    public enum Drop: Sendable {
        case inTheBox
        case beside
        case copied
    }

    case word(String)
    case browser(opened: Bool)
    case sound(Sound)
    case heardMyself(Bool)
    case questionIsOver
    case dropped(Drop)
    case cannotRestart
}
