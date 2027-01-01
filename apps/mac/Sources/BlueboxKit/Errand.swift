// spec/call/errand.md, "Story: Say who, what and go, and read one answer / The places are called one after the other until the first good answer, or all of them when the wish asks for the best"
import Foundation

public enum Ending: String, Sendable {
    case gotIt = "GotIt"
    case theySaidNo = "TheySaidNo"
    case nobodyCouldSay = "NobodyCouldSay"
    case nobodyPickedUp = "NobodyPickedUp"
}

public struct CalledPlace: Equatable, Sendable {
    public enum State: String, Sendable {
        case waiting
        case calling
        case done
        case skipped
    }

    public let name: String
    public let number: String
    public let state: State
    public let callId: String?
    public let ending: Ending?
    public let answer: String?

    public init(name: String, number: String, state: State, callId: String? = nil, ending: Ending? = nil, answer: String? = nil) {
        self.name = name
        self.number = number
        self.state = state
        self.callId = callId
        self.ending = ending
        self.answer = answer
    }

    public var who: String { name.isEmpty ? number : name }
}

// spec/mac/index.md, "Story: Get this Mac ready without Terminal / The first call is free, and nobody is asked for a plan before it"
/// What the one free call came to. Only a call that reached somebody uses it up.
public struct FreeCall: Equatable, Sendable {
    public let wasUsed: Bool
    public let triesLeft: Int

    public init(wasUsed: Bool, triesLeft: Int) { (self.wasUsed, self.triesLeft) = (wasUsed, triesLeft) }
}

/// One yes, one errand, one answer, whether one place was called or five.
public struct Errand: Equatable, Identifiable, Sendable {
    public let id: String
    public let startedAt: Date
    public let task: String
    public let places: [CalledPlace]
    public let ending: Ending?
    public let answer: String?
    public let proof: String?
    public let isWritingAnswer: Bool
    /// Nil when a plan paid.
    public let free: FreeCall?

    public init(id: String, startedAt: Date, task: String, places: [CalledPlace], ending: Ending? = nil, answer: String? = nil, proof: String? = nil, isWritingAnswer: Bool = false, free: FreeCall? = nil) {
        self.id = id
        self.startedAt = startedAt
        self.task = task
        self.places = places
        self.ending = ending
        self.answer = answer
        self.proof = proof
        self.isWritingAnswer = isWritingAnswer
        self.free = free
    }

    public var who: String { inOneLine(places.map(\.who)) }

    var hasPlacesLeft: Bool { ending == nil && places.contains { $0.state == .calling || $0.state == .waiting } }
}

public struct Said: Equatable, Identifiable, Sendable {
    public enum Speaker: Sendable {
        case bluebox
        case them
        case note
    }

    public let id: String
    public let speaker: Speaker
    public let words: String
    public let at: Date?

    public init(id: String, speaker: Speaker, words: String, at: Date? = nil) {
        self.id = id
        self.speaker = speaker
        self.words = words
        self.at = at
    }
}

public struct SavedErrand: Equatable, Identifiable, Sendable {
    public let id: String
    public let name: String
    public let wish: Wish

    public init(id: String, name: String, wish: Wish) {
        self.id = id
        self.name = name
        self.wish = wish
    }
}

/// How a call ended, for the times when nobody gave an answer.
public enum CallEnd: String, Sendable {
    case theyHungUp = "TheyHungUp"
    case youHungUp = "YouHungUp"
    case saidGoodbye = "SaidGoodbye"
    case tooLong = "TooLong"
    case noMoney = "NoMoney"
    case freeCallOver = "FreeCallOver"
    case noAnswer = "NoAnswer"
    case noPhone = "NoPhone"
    case notPressed = "NotPressed"
    case nobodyCame = "NobodyCame"
    case failed = "Failed"
}

/// One look at the program: the phone line, the errands and what is being said.
public struct Seen: Equatable, Sendable {
    public var line = Line.quiet
    public var errands: [Errand] = []
    public var said: [String: [Said]] = [:]
    public var nowOnTheLine: [String: String] = [:]
    public var startedAt: [String: Date] = [:]
    public var ends: [String: CallEnd] = [:]
    /// Whom the calls are made for.
    public var callerName = ""
    /// The address book, sorted by name.
    public var numbers: [SavedNumber] = []
    public var asksFirst = false

    public init() {}
}

public struct SavedNumber: Equatable, Identifiable, Sendable {
    public let number: String
    public let name: String

    public init(number: String, name: String) {
        self.number = number
        self.name = name
    }

    public var id: String { number }
}

private let speakers: [String: Said.Speaker] = ["TurnAgent": .bluebox, "TurnCaller": .them]

public func readSeen(_ data: Data) throws -> Seen {
    var seen = Seen()
    seen.line = try readLine(data)
    let metadata = try Fields(data).inside("metadata")
    seen.errands = metadata.rows("errands").compactMap(readErrand)
    let (talks, lines, notes, ends) = (metadata.inside("transcripts"), metadata.inside("callLines"), metadata.inside("callNotes"), metadata.inside("callEnds"))
    for callId in talks.names {
        seen.said[callId] = talks.rows(callId).map {
            Said(id: $0.text("turnId"), speaker: speakers[$0.text("speaker")] ?? .note, words: $0.text("text"), at: readTime($0.text("timestamp")))
        }
    }
    for callId in lines.names { seen.nowOnTheLine[callId] = lines.textIfAny(callId) }
    for callId in notes.names { seen.startedAt[callId] = notes.inside(callId).time("startedAt") }
    for callId in ends.names { seen.ends[callId] = CallEnd(rawValue: ends.text(callId)) }
    seen.callerName = metadata.text("callerName")
    let (names, policy) = try (metadata.inside("names"), Fields(data).inside("policy"))
    seen.numbers = Set(policy.texts("addressBook") + names.names)
        .map { SavedNumber(number: $0, name: names.text($0)) }
        .sorted { $0.name.isEmpty == $1.name.isEmpty ? $0.name.localizedStandardCompare($1.name) == .orderedAscending || $0.name == $1.name && $0.number < $1.number : $1.name.isEmpty }
    seen.asksFirst = policy.isTrue("asksFirst")
    return seen
}

private func readErrand(_ row: Fields) -> Errand? {
    let places = row.rows("places").map {
        CalledPlace(
            name: $0.text("name"),
            number: $0.text("number"),
            state: CalledPlace.State(rawValue: $0.text("state")) ?? .done,
            callId: $0.textIfAny("callId"),
            ending: Ending(rawValue: $0.text("ending")),
            answer: $0.textIfAny("answer")
        )
    }
    guard let id = row.textIfAny("errandId"), !places.isEmpty else { return nil }
    return Errand(
        id: id,
        startedAt: row.time("startedAt") ?? .distantPast,
        task: row.text("task"),
        places: places,
        ending: Ending(rawValue: row.text("ending")),
        answer: row.textIfAny("answer"),
        proof: row.textIfAny("proof"),
        isWritingAnswer: row.isTrue("isWritingAnswer"),
        free: row.names.contains("free") ? row.inside("free").number("triesLeft").map { FreeCall(wasUsed: row.inside("free").isTrue("wasUsed"), triesLeft: Int($0)) } : nil
    )
}

private func readTime(_ words: String) -> Date? {
    try? Date(words, strategy: Date.ISO8601FormatStyle(includingFractionalSeconds: words.contains(".")))
}

public func readSaved(_ data: Data) throws -> [SavedErrand] {
    let answer = try JSONSerialization.jsonObject(with: data)
    guard let rows = (answer as? [String: Any])?["saved"] as? [Any] ?? answer as? [Any] else { throw NotUnderstood() }
    return rows.compactMap { $0 as? [String: Any] }.map(Fields.init).compactMap { row in
        guard let id = row.textIfAny("savedId"), let name = row.textIfAny("name") else { return nil }
        return SavedErrand(id: id, name: name, wish: Wish(who: row.text("who"), what: row.text("what")))
    }
}
