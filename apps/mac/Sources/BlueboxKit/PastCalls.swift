// spec/core/home.md, "Story: Look back at my calls"
import Foundation

public struct PastCall: Equatable, Identifiable, Sendable {
    public let id: String
    public let errandId: String?
    public let name: String
    public let number: String
    public let startedAt: Date
    public let seconds: Int
    public let ending: Ending?
    public let answer: String?
    public let proof: String?
    /// The sentence in which the searched word was said.
    public let found: Spoken?

    public init(id: String, errandId: String? = nil, name: String, number: String, startedAt: Date, seconds: Int, ending: Ending?, answer: String?, proof: String? = nil, found: Spoken? = nil) {
        (self.id, self.errandId, self.name, self.number, self.startedAt) = (id, errandId, name, number, startedAt)
        (self.seconds, self.ending, self.answer, self.proof, self.found) = (seconds, ending, answer, proof, found)
    }

    public var headline: String {
        if ending == .nobodyPickedUp { return answer.moreThanNobody?.closed ?? "Nobody picked up." }
        return answer ?? (ending == nil ? "Writing it down." : "Nobody could say.")
    }
}

public struct Spoken: Equatable, Sendable {
    public let isBluebox: Bool
    public let words: String
    public let at: Date

    public init(isBluebox: Bool, words: String, at: Date) {
        (self.isBluebox, self.words, self.at) = (isBluebox, words, at)
    }
}

public struct WholeCall: Equatable, Sendable {
    public let call: PastCall
    public let task: String
    public let turns: [Spoken]

    public init(call: PastCall, task: String, turns: [Spoken]) {
        (self.call, self.task, self.turns) = (call, task, turns)
    }

    public func second(of turn: Spoken) -> TimeInterval { max(0, turn.at.timeIntervalSince(call.startedAt)) }

    /// The sentence that proves the answer, as it stands in the talk.
    public var proofTurn: Int? {
        guard let proof = call.proof else { return nil }
        return turns.firstIndex { !$0.isBluebox && $0.words == proof } ?? turns.firstIndex { !$0.isBluebox && $0.words.contains(proof) }
    }
}

public struct CallPage: Equatable, Sendable {
    public let calls: [PastCall]
    public let next: String?

    public init(calls: [PastCall], next: String?) { (self.calls, self.next) = (calls, next) }
}

public protocol CallsService: Sendable {
    func calls(search: String, before: String?) async throws -> CallPage
    func call(_ callId: String) async throws -> WholeCall
    func forgetAllCalls() async throws
}

private func readSpoken(_ row: Fields) -> Spoken? {
    guard let words = row.textIfAny("text"), let at = row.time("at") else { return nil }
    return Spoken(isBluebox: row.text("who") == "bluebox", words: words, at: at)
}

private func readCall(_ row: Fields) throws -> PastCall {
    guard let id = row.textIfAny("callId"), let startedAt = row.time("startedAt") else { throw NotUnderstood() }
    let number = row.text("number")
    return PastCall(
        id: id, errandId: row.textIfAny("errandId"), name: row.textIfAny("name") ?? phoneWords(number), number: number, startedAt: startedAt,
        seconds: Int(row.number("seconds") ?? 0), ending: Ending(rawValue: row.text("ending")), answer: row.textIfAny("answer"), proof: row.textIfAny("proof"),
        found: readSpoken(row.inside("found"))
    )
}

public func readCallPage(_ data: Data) throws -> CallPage {
    let answer = try Fields(data)
    guard answer.names.contains("calls") else { throw NotUnderstood() }
    return try CallPage(calls: answer.rows("calls").map(readCall), next: answer.textIfAny("next"))
}

public func readWholeCall(_ data: Data) throws -> WholeCall {
    let answer = try Fields(data)
    return try WholeCall(call: readCall(answer), task: answer.text("task"), turns: answer.rows("turns").compactMap(readSpoken))
}

extension HomeErrands: CallsService {
    public func calls(search: String, before: String?) async throws -> CallPage {
        let asked = [("search", search), ("before", before ?? "")].filter { !$0.1.isEmpty }.map { URLQueryItem(name: $0.0, value: $0.1) }
        return try await understand(ask("calls", search: asked, waits: Wait.work), readCallPage)
    }

    public func call(_ callId: String) async throws -> WholeCall { try await understand(ask("calls/\(callId)", waits: Wait.work), readWholeCall) }

    public func forgetAllCalls() async throws { _ = try await ask("forget-all", "POST", [:], waits: Wait.work) }
}

/// (615) 555-0142. Numbers of other countries stay as they are.
public func phoneWords(_ number: String) -> String {
    let digits = number.filter(\.isNumber)
    guard number.hasPrefix("+1"), digits.count == 11 else { return number }
    let own = Array(digits.dropFirst())
    return "(\(String(own[0..<3]))) \(String(own[3..<6]))-\(String(own[6...]))"
}

/// 22 seconds, 1 min 4 s
public func lengthWords(_ seconds: Int) -> String {
    seconds == 1 ? "1 second" : seconds < 60 ? "\(max(0, seconds)) seconds" : "\(seconds / 60) min \(seconds % 60) s"
}
