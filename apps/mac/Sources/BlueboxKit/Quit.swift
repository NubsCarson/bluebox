// spec/mac/index.md, "Story: Use Bluebox like any other app / Bluebox never quits while a call may still be on the line"

public enum QuitAnswer: Equatable, Sendable {
    case quit
    case hangUpFirst(PhoneCall)
    case settleFirst(PhoneCall)
    /// Nobody is on the line, but the next place of the same wish is about to be called.
    case stopFirst(String)
    /// Wishes that were sent still wait for their call.
    case wishesWait(Int, first: String)
    case personLooks(PhoneCall?)
}

/// `now` is nil when the program does not answer. Then the last thing it said counts, and a program that could have
/// begun a call since then is not trusted to be quiet.
public func mayQuit(now: Line?, before: Line, couldHoldACall: Bool, betweenTwo next: String? = nil, waiting: [String] = []) -> QuitAnswer {
    let quit = waiting.first.map { QuitAnswer.wishesWait(waiting.count, first: $0) } ?? .quit
    return switch now {
    case .quiet: next.map(QuitAnswer.stopFirst) ?? quit
    case let .onThePhone(call): .hangUpFirst(call)
    case let .maybeOnThePhone(call): .settleFirst(call)
    case nil: before == .quiet && !couldHoldACall ? quit : .personLooks(before.call)
    }
}
