// spec/mac/index.md, "Story: Get this Mac ready without Terminal / One step is open at a time"

public enum SetUpStep: Int, CaseIterable, Sendable {
    case account
    case iPhone
    case sound
    case pressing

    public var number: Int { rawValue + 1 }
}

public struct SetUpFacts: Equatable, Sendable {
    public enum Account: Sendable {
        case noAnswer
        case signedOut
        case noPlan
        /// No plan, and the one free call is still there.
        case free
        case paid
    }

    public enum Answer: Sendable {
        case notAsked
        case yes
        case no
    }

    public var account = Account.signedOut
    public var macSharesCalls: Bool?
    public var sameAppleAccount: Bool?
    public var iPhoneShares: Bool?
    public var saidIPhoneIsOn = false
    public var hasSound = false
    public var mayHear = Answer.notAsked
    public var mayPress = false
    public var isInACall = false
    public var isListOpen = false
    public var isQuestionOpen = false
    public var isPhoneSettingsOpen = false
    public var isInFront = true

    public init() {}

    public func isDone(_ step: SetUpStep) -> Bool {
        switch step {
        case .account: account == .paid || account == .free
        case .iPhone: macSharesCalls != false && sameAppleAccount != false && (saidIPhoneIsOn || iPhoneShares == true)
        case .sound: hasSound && mayHear == .yes
        case .pressing: mayPress
        }
    }

    public var iPhoneIsProven: Bool { iPhoneShares == true }
    public var openStep: SetUpStep? { SetUpStep.allCases.first { !isDone($0) } }
    public var stepsLeft: Int { SetUpStep.allCases.count { !isDone($0) } }
}
