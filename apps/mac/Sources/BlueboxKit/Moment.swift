// spec/console/calls.md, "Story: Call somebody from my own phone / The page never says that a call is over before the line is closed"
import Foundation

/// Where the person is between a wish and its answer. There is always exactly one, and only the Switchboard changes it.
public enum Moment: Equatable, Sendable {
    case writing(Trouble?)
    case reading
    case choosing(Choice, Trouble?)
    case asking(Question, Trouble?)
    case refused(Refusal)
    /// Go was pressed. Names and numbers stand there, and it dials when the time is up.
    case counting(Check, until: Date)
    /// The program has it. With "Ask me before each call" the Mac asks for the finger now.
    case going(Check)
    /// Go was pressed and nobody was called. Everything is still there.
    case notCalled(Check, Trouble)
    case calling(LiveCall)
    case lookAtYourIPhone(Doubt, Trouble?)
    case writingAnswer(Errand)
    case answered(Errand, Outcome)
    case gone(Gone)

    /// The line on top, the same few words everywhere.
    public var topLine: String {
        switch self {
        case .writing, .reading, .choosing, .asking, .refused, .notCalled: "Nobody is called yet."
        case let .counting(check, _), let .going(check): "Calling \(check.who)"
        case .calling: "On the phone now."
        case .lookAtYourIPhone: "Please look at your iPhone."
        case .writingAnswer, .answered: "The call is over."
        case .gone(.cannotStart): "Bluebox can't start."
        case .gone(.doesNotAnswer): "Bluebox does not answer."
        }
    }

    public var isGoing: Bool { if case .going = self { true } else { false } }

    var isAboutTheWish: Bool {
        switch self {
        case .writing, .reading, .choosing, .asking, .refused, .counting, .notCalled: true
        case .going, .calling, .lookAtYourIPhone, .writingAnswer, .answered, .gone: false
        }
    }
}

public enum Gone: Equatable, Sendable {
    case cannotStart
    case doesNotAnswer
}

/// The app can't tell whether somebody is on the line. Only the iPhone shows it.
public enum Doubt: Equatable, Sendable {
    /// The hang-up was not proved. The person can say that it is over.
    case notProved(PhoneCall)
    /// The program stopped in the middle of a call.
    case lostTouch(who: String)
    /// The yes was given, and then the program stopped.
    case unsureIfItCalled(who: String)

    public var who: String {
        switch self {
        case let .notProved(call): call.who
        case let .lostTouch(who), let .unsureIfItCalled(who): who
        }
    }
}

/// The first waiting wish, and what it needs from the person. `step` is where it would stand if it were in the bar.
public struct Stuck: Equatable, Sendable {
    public let wish: Wish
    public let step: Moment
}

public struct LineNote: Equatable, Sendable {
    public let words: String
    public let at: Date

    /// "On hold for 9 minutes" goes on where "On hold for 1 minute" was.
    func isTheSame(as next: String) -> Bool {
        func kind(_ words: String) -> String { words.filter { !$0.isNumber }.replacing("minutes", with: "minute") }
        return words == next || next.hasPrefix("On hold") && words.hasPrefix("On hold") || kind(words) == kind(next) && !words.hasPrefix("A menu: ")
    }
}

/// The call that runs, or the moment between two places of one errand.
public struct LiveCall: Equatable, Sendable {
    public let call: PhoneCall?
    public let errand: Errand?
    public let said: [Said]
    public let nowOnTheLine: String?
    /// What the line did before a person was there, and when it began: a menu, music, a mailbox.
    public let onTheWay: [LineNote]
    public let startedAt: Date?
    public let isHangingUp: Bool

    /// The place on the line, or the one that comes next.
    public var place: CalledPlace? {
        guard let places = errand?.places else { return nil }
        if let call { return places.first { $0.callId == call.id } }
        return places.first { $0.state == .calling } ?? places.first { $0.state == .waiting }
    }

    public var who: String {
        [place?.name, call?.who, place?.number].compactMap(\.self).first { !$0.isEmpty } ?? "somebody"
    }

    /// "2 of 4", only when there is more than one.
    public var position: String? {
        guard let errand, errand.places.count > 1, let place, let at = errand.places.firstIndex(of: place) else { return nil }
        return "\(at + 1) of \(errand.places.count)"
    }

    public var isRinging: Bool { call != nil && said.isEmpty && nowOnTheLine == nil }

    /// Music or a menu: a person may still come. A mailbox is the end of the way.
    public var staysOn: Bool { nowOnTheLine.map { $0.hasPrefix("On hold") || $0.hasPrefix("A menu") } ?? false }
}

// spec/console/calls.md, "Story: Call somebody from my own phone / The answer is the headline, and a good one needs a sentence of the other side"
public enum Outcome: Equatable, Sendable {
    case gotIt
    case theySaidNo
    case nobodyCouldSay
    case nobodyPickedUp
    case youHungUp
    case noPhone
    case notPressed
    case noMoney
    case freeCallOver
    case tooLong
    case brokeOff

    /// A good answer and a no stand for themselves. For the rest, how the last call ended says more than "nobody could say".
    init(_ errand: Errand, wasStopped: Bool, ends: [String: CallEnd]) {
        let end = wasStopped ? .youHungUp : errand.places.compactMap(\.callId).last.flatMap { ends[$0] }
        self = switch (errand.ending, end) {
        case (.gotIt, _): errand.proof == nil ? .nobodyCouldSay : .gotIt
        case (.theySaidNo, _): .theySaidNo
        case (_, .youHungUp): .youHungUp
        case (_, .noPhone): .noPhone
        case (_, .notPressed): .notPressed
        case (_, .noMoney): .noMoney
        case (_, .freeCallOver): .freeCallOver
        case (.nobodyCouldSay, _): .nobodyCouldSay
        case (.nobodyPickedUp, _), (nil, .noAnswer), (nil, .nobodyCame): .nobodyPickedUp
        case (nil, .tooLong): .tooLong
        case (nil, .theyHungUp), (nil, .saidGoodbye): .nobodyCouldSay
        case (nil, .failed), (nil, nil): .brokeOff
        }
    }

    public var words: String {
        switch self {
        case .gotIt: "Got it"
        case .theySaidNo: "They said no"
        case .nobodyCouldSay: "Nobody could say"
        case .nobodyPickedUp: "Nobody picked up"
        case .youHungUp: "You ended the call"
        case .noPhone: "Your Mac can't reach your iPhone"
        case .notPressed: "Nobody was called"
        case .noMoney: "Your minutes ran out"
        case .freeCallOver: "The 3 free minutes were over"
        case .tooLong: "The call took too long"
        case .brokeOff: "The call broke off"
        }
    }

    /// A second sentence when there is no answer to show.
    public var more: String {
        switch self {
        case .gotIt, .theySaidNo: ""
        case .nobodyCouldSay: "What they said is still there."
        case .nobodyPickedUp: "This is not a no. Try again a little later."
        case .youHungUp: "Nobody else is called."
        case .noPhone: "Bring it close, and put both on the same Wi-Fi."
        case .notPressed: "Nobody pressed Call in the small window at the top right of your Mac. Try again, and press it there."
        case .noMoney: "Bluebox said goodbye and hung up."
        case .freeCallOver: "What they said until then is still there."
        case .tooLong: "It reached 30 minutes, the longest a call can last. Bluebox said goodbye."
        case .brokeOff: "This is what they said until then."
        }
    }

    /// Nothing came out of it, so the main thing is another try. Somebody who hung up is done with it.
    public var triesAgainFirst: Bool { [.nobodyPickedUp, .noPhone, .notPressed, .brokeOff, .tooLong].contains(self) }
    public var isWorthAnotherTry: Bool { ![.gotIt, .noMoney, .freeCallOver].contains(self) }
}

extension Errand {
    /// The biggest words on the screen.
    public func headline(_ outcome: Outcome) -> String {
        switch outcome {
        case .youHungUp, .noPhone, .notPressed, .noMoney: outcome.words
        case .nobodyCouldSay where ending == .gotIt: "It is not clear what came out"
        default: answer ?? outcome.words
        }
    }
}
