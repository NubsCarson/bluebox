// spec/mac/index.md, "Story: Get this Mac ready without Terminal / One step is open at a time"

public struct SetUpWords: Equatable, Sendable {
    public struct Button: Equatable, Sendable {
        public let press: SetUpPress
        public let words: String

        init(_ press: SetUpPress, _ words: String) { (self.press, self.words) = (press, words) }

        static let later = Button(.later, "Later")
        static let again = Button(.showAgain, "Show me again")
        static let noQuestion = Button(.noQuestion, "I see no question")
        static let help = Button(.getHelp, "Get help")
    }

    public struct Setting: Sendable {
        public var way: SetUpWay
        public var macName: String
        public var hasSound: Bool
        public var hasWish: Bool
        public var canSpeak: Bool
        public var shortcut: String
        public var word: String?
        public var seesPicture = true
        public var hasSeenThePhone = false
        public var isIPhoneProven = true
        public var tries = 0
        public var cannotRestart = false
        /// The first call needs no plan, and it is over after three minutes.
        public var isFree = false
        public var mayBeFree = true

        public init(way: SetUpWay = SetUpWay(major: 26, minor: 0), macName: String = "Ann's MacBook", hasSound: Bool = false, hasWish: Bool = true, canSpeak: Bool = false, shortcut: String = "Option Space") {
            (self.way, self.macName, self.hasSound, self.hasWish, self.canSpeak, self.shortcut) = (way, macName, hasSound, hasWish, canSpeak, shortcut)
        }

        public init(_ tour: SetUpTour, macName: String = "Ann's MacBook", canSpeak: Bool = false, shortcut: String = "Option Space", hasSeenThePhone: Bool) {
            self.init(way: tour.way, macName: macName, hasSound: tour.facts.hasSound, hasWish: tour.hasWish, canSpeak: canSpeak, shortcut: shortcut)
            (word, tries, cannotRestart, isFree) = (tour.word, tour.tries, tour.cannotRestart, tour.facts.account == .free)
            mayBeFree = ![.paid, .noPlan].contains(tour.facts.account)
            (isIPhoneProven, self.hasSeenThePhone) = (tour.isIPhoneProven, hasSeenThePhone)
        }
    }

    public let head: String
    public var text: String?
    public var main: Button?
    public var mainIsQuiet = false
    public var quiet: [Button] = []
    public var small: String?

    public static let price = "$9.99"
    public static let freeNow = "Your first call is free. At most 3 minutes, and hold music counts."
    public static let fromPrice = "\(price) a month."
    public static let firstIsFree = "Your first call is free. Then \(price) a month."
    public static let placeholder = "Table for 4 at Luigi's, Friday at 7"
    public static let examples = [
        (name: "Move my dentist", wish: "Move my dentist to next week"),
        (name: "Open on Sunday?", wish: "Ask my pharmacy if they are open on Sunday"),
        (name: "My dog at the gym", wish: "Ask my gym if I can bring my dog"),
    ]
    public static let goOn = "Go on"
    public static let change = "Change"
    public static let keep = "Keep it"
    public static let tryOne = "Try"
    public static let go = "Go"
    public static let livesHere = "I live up here."
    public static let comesAnywhere = "brings me up anywhere"

    public static func count(_ step: SetUpStep) -> String { "\(step.number) of \(SetUpStep.allCases.count)" }

    public static func menu(stepsLeft: Int) -> String? {
        switch stepsLeft {
        case ...0: nil
        case 1: "One step left"
        case 2: "Two steps left"
        case 3: "Three steps left"
        default: "Four steps left"
        }
    }

    public static func plain(_ words: String) -> String { words.replacing("*", with: "") }

    public static func parts(_ words: String) -> [(words: String, isOnAScreen: Bool)] {
        words.split(separator: "*", omittingEmptySubsequences: false).enumerated().filter { !$1.isEmpty }.map { (String($1), $0 % 2 == 1) }
    }

    public static func phoneLine(_ page: Int, macName: String) -> String {
        switch page {
        case 0: "Open *Settings*. All the way down, tap *Apps*."
        case 1: "Scroll down to P. Tap *Phone*."
        case 2: "Tap *Calls on Other Devices*."
        case 3: "Switch on *Allow Calls on Other Devices*."
        default: "Now switch on this Mac."
        }
    }

    public static func seen(_ picture: SetUpPicture, _ now: Setting = Setting()) -> String {
        switch picture {
        case .browser: "A page in your browser. First your email, then the code from the mail, then a button that says yes."
        case .browserAsks: "Your browser and Bluebox show the same word."
        case .plans: "The price in your browser, \(price) a month."
        case .noInternet: "The browser is empty."
        case .iPhone: "On your iPhone: Settings, all the way down to Apps, Phone, Calls on Other Devices, then switch on \(now.macName)."
        case .macSwitch: "The menu \(now.way.phoneApp.name) at the top left, Settings, then the box Calls from iPhone."
        case .twoAccounts: "On the iPhone your name stands at the top of Settings. On this Mac it stands at the top left of System Settings."
        case .questions: "First the question for your password, then the question with Allow."
        case .inACall: "A call is running."
        case .restart: "The Apple menu at the top left, with Restart."
        case .hearingList: "The list System Audio Recording Only. The switch at Bluebox goes on."
        case .pressingList: "The list called \(now.way.listName). Bluebox is dragged into the box and its switch goes on."
        }
    }

    public static func neededWithout(_ picture: SetUpPicture, _ now: Setting) -> [String] {
        switch picture {
        case .browser: ["email"]
        case .browserAsks: ["Yes", now.word ?? ""]
        case .iPhone: ["Settings", "Apps", "Phone", "Calls on Other Devices", now.macName]
        case .macSwitch: [now.way.phoneApp.name, "Calls from iPhone"]
        case .twoAccounts: ["iPhone", "this Mac"]
        case .questions: now.hasSound ? ["Allow"] : ["password", "Allow"]
        case .restart: ["top left", "Restart"]
        case .plans, .noInternet, .inACall, .hearingList, .pressingList: []
        }
    }

    public static func of(_ scene: SetUpScene, _ now: Setting = Setting()) -> SetUpWords {
        let later = Button.later
        let phone = now.way.phoneApp.name
        switch scene {
        case .hello:
            return SetUpWords(head: "I make your phone calls.", text: "Listen to an example. 15 seconds.", main: Button(.playCall, "Play it"), quiet: [Button(.skip, "Skip")])
        case .helloPlays:
            return SetUpWords(head: "I make your phone calls.", quiet: [Button(.skip, "Skip")])
        case .helloAnswer:
            return SetUpWords(head: SetUpTalk.example.answer, text: "That's all you hear about it. You never touched the phone.", main: Button(.myTurn, "My turn"))
        case .wish:
            return SetUpWords(head: "Who should I call, and what for?", text: "One sentence is enough. I call from your number and tell you what they said.", quiet: [Button(.setUpFirst, "Set up first")], small: now.mayBeFree ? freeNow : nil)
        case .tooNew:
            return SetUpWords(head: "Your macOS is newer than I am.", text: "\(now.way.name) changed how an app may press buttons. I have to learn that first.", main: .help, quiet: [later])
        case .account:
            return SetUpWords(head: "First, your account.", text: "No password, just your email. \(firstIsFree)", main: Button(.openBrowser, "Open my browser"), quiet: [later])
        case .accountNoBrowser:
            return SetUpWords(head: "I could not open your browser.", text: "Open it yourself once, then try again. All I need there is your email.", main: Button(.openBrowser, "Try again"), quiet: [later])
        case .accountWaits:
            let whenSeen = now.seesPicture ? "when you see this word" : "when you see *\(now.word ?? "the same word")*"
            return SetUpWords(head: "Type your email.", text: "We send you a code. After that, press *Yes* \(whenSeen).", quiet: [Button(.openBrowserAgain, "Open it again"), later])
        case .accountNoPlan:
            return SetUpWords(head: "One thing left: the plan.", text: "\(price) a month. You pay in your browser, and I notice when it's done.", main: Button(.showPlans, "Show me"), quiet: [later])
        case .accountPlans:
            return SetUpWords(head: "One thing left: the plan.", text: "\(price) a month. You pay in your browser, and I notice when it's done.", quiet: [Button(.showPlans, "Show me"), later])
        case .accountNoAnswer:
            return SetUpWords(head: "I can't reach your account.", text: "Is the internet on? I keep trying.", main: Button(.lookAgain, "Look again"), quiet: [later])
        case .iPhone:
            let goal = "so I can use your number."
            let text = now.seesPicture ? "Switch on *\(now.macName)* there, \(goal)" : "*Settings*, *Apps*, *Phone*, *Calls on Other Devices*. Switch on *\(now.macName)*, \(goal)"
            return SetUpWords(head: "Now your iPhone.", text: text, main: Button(.itIsOn, "I switched it on"), mainIsQuiet: now.seesPicture && !now.hasSeenThePhone, quiet: [later], small: "Older iPhone? *Phone* is right in *Settings*.")
        case .iPhoneUnseen:
            let way = now.seesPicture ? "" : " *Settings*, *Apps*, *Phone*, *Calls on Other Devices*."
            return SetUpWords(head: "I can't see it from here.", text: "On your iPhone, is *\(now.macName)* switched on?\(way)", main: Button(.goOnAnyway, "It is on, go on"), quiet: [.again, later])
        case .macSwitch:
            return SetUpWords(head: "One checkbox on this Mac.", text: "It is called *Calls from iPhone*, in the settings of *\(phone)*.", main: Button(.openPhone, "Open \(phone)"), quiet: [later])
        case .twoAccounts:
            return SetUpWords(head: "Two different Apple accounts.", text: "Sign in on this Mac with the account of your iPhone.", main: Button(.openAccount, "Open Apple Account"), quiet: [later], small: "That changes the photos and messages on this Mac, too.")
        case .sound:
            let text = now.hasSound ? "Your Mac asks one question. Press *Allow*." : "Your Mac asks for its password, then one question. Press *Allow* there."
            return SetUpWords(head: "Let me speak and listen.", text: text, main: Button(.goAhead, "Go ahead"), quiet: [later])
        case .soundComing:
            return SetUpWords(head: "One moment.", text: "All sound on your Mac stops for a second or two.")
        case .soundTries:
            return SetUpWords(head: "Can I hear myself?", text: now.canSpeak ? "I say something and listen." : "I whisper, too soft for your ears.")
        case .soundTalks:
            return SetUpWords(head: "I can hear myself.", text: "We're good.")
        case .soundNotAdded:
            let rest = now.seesPicture ? "" : " After the password, press *Allow*."
            return SetUpWords(head: "No password, no sound.", text: "Without it I can't talk on the phone.\(rest)", main: Button(.goAhead, "Ask me again"), quiet: [later])
        case .soundGone:
            let rest = now.seesPicture ? "" : now.hasSound ? " Press *Allow* this time." : " It wants your password, then one *Allow*."
            return SetUpWords(head: "The question is gone.", text: "No harm done.\(rest)", main: Button(.tryAgain, "Ask me again"), quiet: [later])
        case .soundInACall:
            return SetUpWords(head: "You're on the phone.", text: "I'll wait. My sound would cut you off.", quiet: [later])
        case .soundRestart:
            let after = now.hasWish ? "Your call waits here, and I open by myself." : "I open by myself afterwards."
            let byHand = "click the apple at the top left, then *Restart*."
            if now.cannotRestart { return SetUpWords(head: "Restart your Mac once.", text: "I can't do it from here. Please \(byHand)", main: Button(.restart, "Try again"), quiet: [later], small: after) }
            return SetUpWords(head: "Restart your Mac once.", text: "Save your open work first. \(after)", main: Button(.restart, "Restart now"), quiet: [later], small: "Or \(byHand)")
        case .soundFailed:
            let rest = now.seesPicture ? "" : now.hasSound ? " Press *Allow* when your Mac asks." : " Your Mac asks for your password, then for one *Allow*."
            if now.tries < SetUpTour.triesBeforeHelp { return SetUpWords(head: "That didn't work.", text: "Nothing on your Mac has changed.\(rest)", main: Button(.tryAgain, "Try again"), quiet: [later]) }
            return SetUpWords(head: "It still doesn't work.", text: "Another program may hold on to the sound. Quit what you don't need.\(rest)", main: .help, quiet: [Button(.tryAgain, "Try again"), later])
        case .soundNotOffered:
            return SetUpWords(head: "My sound isn't ready yet.", text: "This version of me can't add it. Nothing on your Mac has changed.", main: .help, quiet: [later])
        case .soundNo:
            return SetUpWords(head: "I can't hear a call yet.", text: "One switch is missing, in the list that opens.", main: Button(.openList, "Open the list"), quiet: [later])
        case .soundSilent:
            if now.tries < SetUpTour.triesBeforeHelp { return SetUpWords(head: "I can't hear myself.", text: "A second try often helps.", main: Button(.tryAgain, "Try again"), quiet: [later]) }
            return SetUpWords(head: "I still can't hear myself.", text: "Is the sound of your Mac off, or does another program use it?", main: .help, quiet: [Button(.tryAgain, "Try again"), later])
        case .pressing:
            let head = "Let me press Call and End."
            let only = "I press only these two, in your phone calls."
            return switch now.way.pressing {
            case .pull: SetUpWords(head: head, text: "Your Mac calls that \"control your computer\". \(only)", main: Button(.openList, "Open the list"), quiet: [later])
            case .threeApps: SetUpWords(head: head, text: "Your Mac asks about three apps. \(only)", main: Button(.goAhead, "Go ahead"), quiet: [later])
            case .plus: SetUpWords(head: head, text: "Your Mac warns you in red. \(only)", main: Button(.openList, "Open the list"), quiet: [later])
            }
        case .pressingClosed:
            return SetUpWords(head: "Let me press Call and End.", text: "The list is closed. Nothing is lost.", main: .again, quiet: [later])
        case .ready:
            let text = !now.hasWish ? "Who is first?" : now.isIPhoneProven ? "Press *Go*, and I start dialing." : "Press *Go*. The first call shows if your iPhone is on."
            return SetUpWords(head: "Your line is ready.", text: now.isFree ? "\(text) \(freeNow)" : text)
        case .macSwitchOpen, .twoAccountsOpen, .soundPassword, .soundAllow, .soundList, .pressingOpen:
            return SetUpWords(head: "")
        }
    }

    public var all: [String] { [head, text, main?.words, small].compactMap { $0 }.filter { !$0.isEmpty } + quiet.map(\.words) }
}
