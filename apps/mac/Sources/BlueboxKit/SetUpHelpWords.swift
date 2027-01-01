// spec/mac/index.md, "Story: Get this Mac ready without Terminal / One step is open at a time"

public struct SetUpHelpWords: Equatable, Sendable {
    public struct Setting: Equatable, Sendable {
        public var side = SetUpPlace.Side.right
        public var doneStep: SetUpStep?
        public var word: String?
        public var phoneApp = "Phone"
        public var offersTheQuestionAgain = false
        public var hasNoPassword = false
        public var leftACopy = false

        public init() {}

        public init(_ tour: SetUpTour, side: SetUpPlace.Side, at time: Double) {
            (self.side, doneStep, word, phoneApp) = (side, tour.doneStep, tour.word, tour.way.phoneApp.name)
            (offersTheQuestionAgain, hasNoPassword, leftACopy) = (tour.offersTheQuestionAgain(at: time), tour.hasNoPassword, tour.leftACopy)
        }
    }

    public let head: String
    public var text: String?
    public var main: SetUpWords.Button?
    public var quiet: [SetUpWords.Button] = []

    private static func place(_ side: SetUpPlace.Side) -> String {
        switch side {
        case .right: " on the left"
        case .left: " on the right"
        case .below: " above"
        case .corner: ""
        }
    }

    public static func of(_ help: SetUpHelp, _ now: Setting = Setting()) -> SetUpHelpWords {
        typealias Button = SetUpWords.Button
        let (later, there) = (Button.later, place(now.side))
        let question = now.offersTheQuestionAgain ? [Button.noQuestion, later] : [later]
        let next = [Button(.nextClick, "Next"), later]
        return switch help {
        case .browser: SetUpHelpWords(head: "Type your email.", text: "We send you a code. After that, press *Yes* when you see *\(now.word ?? "the same word as here")*.", quiet: [Button(.openBrowserAgain, "Open it again"), later])
        case .plan: SetUpHelpWords(head: "Now pick a plan.", text: "I notice when it's done.", quiet: [Button(.showPlans, "Show me the plans"), later])
        case .phoneMenu: SetUpHelpWords(head: "Click *\(now.phoneApp)* at the top left of your screen, then *Settings*.", quiet: [Button(.settingsAreOpen, "I'm there"), later])
        case .phone: SetUpHelpWords(head: "Tick *Calls from iPhone*.", text: "It is on the first page, in the window\(there).", quiet: [.again, later])
        case .account: SetUpHelpWords(head: "Sign in with the account of your iPhone.", text: "First press *Sign Out*, at the bottom. Not sure which account? Your iPhone shows it at the top of *Settings*.", quiet: [.again, later])
        case .password: SetUpHelpWords(head: "Your Mac's password.", text: "The one you unlock it with. I never see it.", quiet: question)
        case .allow: SetUpHelpWords(head: "Press *Allow*.", quiet: question)
        case .hearing: SetUpHelpWords(head: "Turn on Bluebox.", text: "In the list\(there), under *System Audio Recording Only*: the switch next to *Bluebox*.", quiet: [.again, later])
        case .pull: SetUpHelpWords(head: "Drag this into the box\(there).", text: now.hasNoPassword ? "No password yet? Drag it once more." : "Already in there? Turn on its switch.", quiet: [.again, Button(.withoutPulling, "Without dragging"), later])
        case .almost: SetUpHelpWords(head: "Almost. Let go inside the box.", text: now.leftACopy ? "A second Bluebox lies where you let go. You can throw that one away." : nil, quiet: [.again, Button(.withoutPulling, "Without dragging"), later])
        case .dropped: SetUpHelpWords(head: "Now your finger or your password.", quiet: [.again, later])
        case .asked: SetUpHelpWords(head: "If your Mac asks, press *Open System Settings*.", quiet: [.again, later])
        case .flip: SetUpHelpWords(head: "Turn on Bluebox.", text: "In the box\(there), the switch next to *Bluebox*.", quiet: [.again, later])
        case .threeApps: SetUpHelpWords(head: "Choose *At Any Time*, three times.", text: "With *Ask First* your Mac stops me in the middle of a call.", quiet: question)
        case .plus1: SetUpHelpWords(head: "A few clicks.", text: "Press *+* under the box.", quiet: next)
        case .plus2: SetUpHelpWords(head: "A few clicks.", text: "Pick *Bluebox*.", quiet: next)
        case .plus3: SetUpHelpWords(head: "A few clicks.", text: "Press *Override System Protections*.", quiet: next)
        case .plus4: SetUpHelpWords(head: "A few clicks.", text: "Press *OK* until it stops asking, then *Allow*.", quiet: [.again, later])
        case .done: SetUpHelpWords(head: now.doneStep == .account ? "You're in." : "That's it.")
        case .back: SetUpHelpWords(head: now.doneStep == .account ? "You're in." : "That's it.", main: Button(.comeBack, "Back to Bluebox"))
        }
    }

    public var all: [String] { [head, text, main?.words].compactMap { $0 } + quiet.map(\.words) }
}
