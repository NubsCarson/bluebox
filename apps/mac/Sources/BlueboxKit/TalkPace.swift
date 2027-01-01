// spec/mac/index.md, "Story: Use Bluebox like any other app / The words of a call come one by one"
import Foundation

/// The program gives whole sentences. This says how many of their words are out, and who is speaking right now.
public struct TalkPace: Equatable, Sendable {
    static let wordsASecond = 3.3
    private var begins: [String: Date] = [:]
    private var over = Date.distantPast

    public init() {}

    /// What was said before anybody looked stands there at once. A new sentence begins when the one before is out.
    public mutating func take(_ said: [Said], at time: Date) {
        let isFirstLook = begins.isEmpty
        for one in said where begins[one.id] == nil {
            guard !isFirstLook || said.count == 1 else {
                begins[one.id] = .distantPast
                continue
            }
            let begin = max(time, over)
            begins[one.id] = begin
            over = begin.addingTimeInterval(TalkPace.length(one.words))
        }
    }

    static func length(_ words: String) -> TimeInterval { Double(words.split(separator: " ").count) / wordsASecond }

    /// How many words are out. The part behind the point is how clear the next one is already.
    public func out(_ one: Said, at time: Date) -> Double {
        guard let begin = begins[one.id] else { return 0 }
        return begin == .distantPast ? .infinity : max(0, time.timeIntervalSince(begin)) * TalkPace.wordsASecond
    }

    public func isSpeaking(at time: Date) -> Bool { time < over }

    /// Loud on a word, softer between two.
    public func loudness(_ said: [Said], at time: Date) -> (bluebox: Double, them: Double) {
        guard isSpeaking(at: time), let now = said.last(where: { (begins[$0.id] ?? .distantFuture) <= time && out($0, at: time) < Double($0.words.split(separator: " ").count) }) else { return (0, 0) }
        let level = 0.55 + 0.45 * abs(sin(out(now, at: time) * 2.3))
        return now.speaker == .bluebox ? (level, 0) : (0, level)
    }
}
