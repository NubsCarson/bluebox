// spec/mac/index.md, "Story: Use Bluebox like any other app / One sentence stands on top, and it is always true"
import Foundation

public struct Headline: Equatable, Sendable {
    public let line: String
    public let below: String

    public init(_ line: String, _ below: String) { (self.line, self.below) = (line, below) }
}

extension Trouble {
    /// What stands on top when Go was pressed and nobody was called.
    public var headline: Headline {
        switch code {
        case "no_phone", "wifi_off", "calls_from_iphone_off": words.inTwo.map { Headline($0, "\($1) Nobody was called.") } ?? Headline(words, Trouble.stillHere)
        case "NO_ANSWER": Headline("No internet right now.", Trouble.stillHere)
        case "NO_MONEY": Headline("No minutes left.", Trouble.stillHere)
        case "NO_PLAN": Headline("Now you need a plan.", "\(SetUpWords.price) a month. \(Trouble.stillHere)")
        case Trouble.freeCallIsUsed: Headline("Your free call is used.", "Calls go on for \(SetUpWords.price) a month. Nobody was called. Your wish waits here.")
        case Trouble.freeTriesAreUsed: Headline("Your three free tries are used.", "Calls go on for \(SetUpWords.price) a month. Nobody was called. Your wish waits here.")
        case "FREE_LIMIT": Headline("Free calls are used up for today.", "Try tomorrow, or start for \(SetUpWords.price). \(Trouble.stillHere)")
        case "FREE_BUSY": Headline("Many free calls are running right now.", "Try again in ten minutes, or start for \(SetUpWords.price). \(Trouble.stillHere)")
        case "minutes_are_there", "still_waiting", "ready_now": words.inTwo.map { Headline($0, $1) } ?? Headline(words, "")
        case "NO_KEY", "SIGN_IN": Headline("Sign in first.", Trouble.stillHere)
        case "NO_VOICE", "NOT_FOUND": Headline("I have no voice yet.", "Pick one, and I call. What you wrote is still here.")
        case "person_required": Headline("No yes, no call.", Trouble.stillHere)
        case "audio_lease_busy": Headline("Your line is busy.", "Nobody was called. End the other call first. What you wrote is still here.")
        case "cannot_hang_up": Headline("I'm not allowed to hang up.", "Nobody was called. I call nobody when I can't end the call.")
        case "no_answer", "nobody_was_called": Headline("I stopped for a moment.", Trouble.stillHere)
        case "stopped": Headline("I stopped for a moment.", "What you wrote is still here.")
        case "too_old", "locked": Headline("Open me again.", words)
        case "too_long": Headline("Shorter, please.", words)
        case "nothing_written": Headline("Who should I call, and what for?", words)
        case "no_task": Headline("And what for?", "Nobody is called yet.")
        default: Headline("That didn't work.", words.contains("Nobody was called") ? words : "Nobody was called. \(words)")
        }
    }

    private static let stillHere = "Nobody was called. What you wrote is still here."

    /// The one button that helps.
    public var button: String {
        switch help {
        case .openPage: Trouble.pages[code] ?? "Open my account"
        case .getThisMacReady: "Show me"
        case .lookAtTheIPhone: "Look again"
        case .writeAgain, .pressAgain: ["minutes_are_there": "Go", "still_waiting": "Call now", "ready_now": "Call now"][code] ?? "Try again"
        }
    }
}

extension Trouble {
    private static let pages = [
        "NO_KEY": "Sign in", "SIGN_IN": "Sign in", "NO_VOICE": "Pick a voice", "NOT_FOUND": "Pick a voice",
        "NO_MONEY": "Get more", "NO_PLAN": "Get the plan", freeCallIsUsed: "Get the plan", freeTriesAreUsed: "Get the plan", "FREE_LIMIT": "See the price",
    ]
}

extension Errand {
    /// Everything above "nobody picked up" is said without a joke.
    func below(_ outcome: Outcome, asked: Wish) -> String {
        switch outcome {
        case .nobodyPickedUp where places.count == 1 && answer.moreThanNobody != nil: "That's not a no."
        case .nobodyPickedUp: places.count == 1 ? "Thirty seconds of ringing. That's not a no, just a lonely phone." : "That's not a no. Just \(countWords(places.count).lowercased()) lonely phones."
        case .youHungUp: "The line is closed."
        case .gotIt, .theySaidNo, .nobodyCouldSay: asked.sentence.closed
        case .noPhone: aboutTheIPhone?.1 ?? outcome.more
        default: outcome.more
        }
    }

    public func bigWords(_ outcome: Outcome) -> String {
        switch outcome {
        case .nobodyPickedUp: (places.count == 1 ? answer.moreThanNobody : nil)?.closed ?? "Nobody picked up."
        case .youHungUp: "You hung up."
        case .noMoney: "Your minutes ran out."
        case .freeCallOver: "The 3 free minutes were over, so Bluebox said goodbye."
        case .noPhone: aboutTheIPhone?.0 ?? outcome.words.closed
        case .notPressed: "Nobody was called."
        case .tooLong: "The call took too long."
        case .brokeOff: "The call broke off."
        case .nobodyCouldSay where answer == nil || ending == .gotIt: "Nobody could say."
        case .gotIt, .theySaidNo, .nobodyCouldSay: (answer ?? outcome.words).closed
        }
    }
}

extension Errand {
    /// Below everything that belongs to the answer, and never bigger than it.
    public var freeCallWords: String? {
        guard let free else { return nil }
        if free.wasUsed { return "That was your free call. \(SetUpWords.fromPrice)" }
        if free.triesLeft < 1 { return "Your three free tries are used. \(SetUpWords.fromPrice)" }
        return "That did not use up your free call. You have \(free.triesLeft) \(free.triesLeft == 1 ? "try" : "tries") left."
    }

    /// What is wrong with the iPhone, and then what helps.
    private var aboutTheIPhone: (String, String)? { places.last { $0.state == .done }?.answer?.inTwo }
}

extension String? {
    /// What was written down when it says more than that nobody picked up: a message was left, the mailbox was full, nobody came after the music.
    public var moreThanNobody: String? {
        guard let self, !self.isEmpty, self.closed != "Nobody picked up." else { return nil }
        return self
    }
}

extension String {
    /// With a full stop at the end, if it has none.
    public var closed: String { last.map { ".!?…”".contains($0) } ?? true ? self : self + "." }

    /// The first sentence, and the rest.
    var inTwo: (String, String)? { firstRange(of: ". ").map { (self[..<$0.lowerBound] + ".", String(self[$0.upperBound...])) } }

    /// A long name would push everything else down. The whole one stands right below.
    var onTop: String { count <= 22 ? self : short }

    /// "Luigi's" for "Luigi's Pretty Good Pizza": whole words, as many as fit beside a talk.
    public var short: String {
        if count <= 15 { return self }
        var words = split(separator: " ")
        if words.count > 1, words[0].lowercased() == "the" { words.removeFirst() }
        var kept: [Substring] = []
        for word in words {
            // "Hotel" alone is no name.
            let isOnlyAKind = kept.count == 1 && ["hotel", "restaurant", "cafe", "café", "bar", "clinic", "office", "dr.", "main"].contains(kept[0].lowercased())
            if !kept.isEmpty, !isOnlyAKind, (kept + [word]).joined(separator: " ").count > 13 { break }
            kept.append(word)
        }
        while kept.count > 1, let last = kept.last, ["and", "or", "of", "the", "at", "&", "for", "in"].contains(last.lowercased()) { kept.removeLast() }
        return kept.joined(separator: " ")
    }
}

/// "Luigi's, table for 4": the name a wish gets when it is saved with one press.
public func nameToSave(_ wish: Wish, places: [String]) -> String {
    let start = #"^(?:please )?(?:ask|call|tell|find)(?: them| him| her)?(?: (?:for|if|whether|about|to|and))*(?: an?| the)? "#
    let words = wish.what.replacing(try! Regex(start).ignoresCase(), with: "", maxReplacements: 1)
    let first = words.prefix { !",.?!;\n".contains($0) }.split(separator: " ").prefix(5).joined(separator: " ")
    let who = places.count == 1 ? places[0].short : ""
    let name = [who, first].filter { !$0.isEmpty }.joined(separator: ", ")
    return String((name.isEmpty ? "Call" : name.prefix(1).uppercased() + name.dropFirst()).prefix(60))
}

extension Stuck {
    /// What needs the person, and which wish it is about.
    public var headline: Headline {
        switch step {
        case .choosing: Headline("Which one?", wish.sentence)
        case let .asking(question, _): Headline(question.words, wish.sentence)
        case let .refused(refusal): Headline("I can't do that one.", [refusal.reason, refusal.instead].compactMap(\.self).joined(separator: " "))
        case let .writing(trouble?), let .notCalled(_, trouble): trouble.headline
        default: Headline("Not called yet.", wish.sentence)
        }
    }

    /// The one button that helps. A choice has its places instead, and after a no there is nothing to press.
    public var button: String? {
        switch step {
        case .choosing, .refused: nil
        case .asking: "Answer"
        case let .writing(trouble?), let .notCalled(_, trouble): trouble.button
        default: "Call now"
        }
    }

    public var choice: Choice? { if case let .choosing(choice, _) = step { choice } else { nil } }
    public var trouble: Trouble? {
        switch step {
        case let .writing(trouble): trouble
        case let .notCalled(_, trouble): trouble
        default: nil
        }
    }

    /// Stop was pressed, and the wish only waits for another press.
    public var wasStopped: Bool { step == .writing(nil) }
}

extension Switchboard {
    /// The title, the status and the empty text in one. Nothing else repeats it.
    public func headline(at time: Date = .now) -> Headline {
        let nobodyYet = "Nobody is called yet."
        switch moment {
        case let .writing(trouble?): return trouble.headline
        case .writing(nil): return restingHeadline
        case .reading: return Headline("Looking up the number.", nobodyYet)
        case .choosing: return Headline("Which one?", "Press one, and I call it.")
        case let .asking(question, _): return Headline(question.words, nobodyYet)
        case let .refused(refusal): return Headline("I can't do that one.", [refusal.reason, refusal.instead].compactMap(\.self).joined(separator: " "))
        case let .counting(check, until):
            return Headline("Calling \(calledWords(check.places.map(\.name))) in \(max(1, Int(until.timeIntervalSince(time).rounded(.up)))).", check.task.closed)
        case let .going(check):
            return asksFirst ? Headline("Your finger is the yes.", "Your Mac asks for it now. You wanted me to ask before each call.") : Headline("Calling \(calledWords(check.places.map(\.name))).", check.task.closed)
        case let .notCalled(_, trouble): return trouble.headline
        case let .calling(live): return headline(of: live)
        case let .lookAtYourIPhone(doubt, trouble): return Headline("Look at your iPhone.", trouble?.words ?? doubt.words)
        case .writingAnswer: return Headline("Writing it down.", "The call is over.")
        case let .answered(errand, outcome): return Headline(errand.bigWords(outcome), errand.below(outcome, asked: asked(errand)))
        case .gone(.cannotStart): return Headline("I can't start.", "Nobody is called. Press the button, or open me again.")
        case .gone(.doesNotAnswer): return Headline("I stopped for a moment.", wish.isEmpty ? "Nobody is called." : "Nobody is called. What you wrote is still here.")
        }
    }

    private var restingHeadline: Headline {
        if partToChange != nil { return Headline("Is that still right?", "Change the blue part, then press Return.") }
        if let stuck, !stuck.wasStopped { return stuck.headline }
        if wasLeft { return Headline("This one was still waiting.", "Press Return to call.") }
        let count = unseen
        if count > 0 { return Headline("\(count < 10 ? countWords(count) : "\(count)") \(count == 1 ? "answer" : "answers") for you.", "You didn't have to say a word.") }
        if errands.isEmpty, saved.isEmpty { return Headline("Who should I call, and what for?", "One sentence is enough. I call from your number and tell you what they said.") }
        return Headline("Nobody to call.", today.isEmpty ? "Enjoy it while it lasts." : "The line is free.")
    }

    private func headline(of live: LiveCall) -> Headline {
        let below = (live.errand?.task ?? "").closed
        if live.call == nil { return Headline("Next is \(live.who.onTop).", below) }
        return Headline(live.isRinging ? "Calling \(live.who.onTop)." : "On the phone with \(live.who.onTop).", below)
    }

    private func calledWords(_ names: [String]) -> String { names.count == 1 ? names[0].onTop : "\(countWords(names.count).lowercased()) places" }

    /// Nothing to show yet: the bar stands in the middle, right under the question.
    public var isBare: Bool {
        switch moment {
        case .writing, .reading, .choosing, .asking, .refused, .gone: today.isEmpty && queue.isEmpty
        default: false
        }
    }
}

extension Doubt {
    var words: String {
        switch self {
        case .notProved: "I hung up, but I can't prove it. If the call still runs, end it there."
        case let .lostTouch(who): "I lost touch in the call with \(who). If it still runs, end it there."
        case let .unsureIfItCalled(who): "I stopped right after your Go. If a call with \(who) runs, it is there."
        }
    }
}
