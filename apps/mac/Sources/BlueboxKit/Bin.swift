// spec/mac/index.md, "Story: See and manage everything without the website / What was deleted can come back for a few seconds"
import Foundation
import Observation

/// Holds the last thing that was deleted. It goes for good when its time is up, when the next one comes, or when the app quits.
@MainActor
@Observable
public final class Bin {
    public struct Note: Equatable, Sendable {
        public let id: Int
        public let words: String
        public let canComeBack: Bool
    }

    public private(set) var note: Note?

    @ObservationIgnored private var back: (() -> Void)?
    @ObservationIgnored private var forGood: (() async -> String?)?
    @ObservationIgnored private var count = 0
    /// Short words that came while something could still come back.
    @ObservationIgnored private var later: String?
    @ObservationIgnored private let wait: @Sendable (TimeInterval) async -> Void

    public static let time: TimeInterval = 6.5

    public init(wait: @escaping @Sendable (TimeInterval) async -> Void = { try? await Task.sleep(for: .seconds($0)) }) {
        self.wait = wait
    }

    public func put(_ words: String, back: @escaping () -> Void, forGood: @escaping () async -> String?) {
        letGo()
        later = nil
        let mine = show(words, canComeBack: true)
        (self.back, self.forGood) = (back, forGood)
        Task {
            await wait(Bin.time)
            if mine == count { await empty() }
        }
    }

    /// Only words, for a moment. They wait until nothing can come back any more.
    public func say(_ words: String) {
        if forGood != nil { return later = words }
        let mine = show(words, canComeBack: false)
        Task {
            await wait(3)
            if mine == count { note = nil }
        }
    }

    /// Something newer comes. What lies in here goes for good without a word, except when it can't.
    private func letGo() {
        guard let forGood else { return }
        (back, self.forGood) = (nil, nil)
        Task { if let trouble = await forGood() { say(trouble) } }
    }

    private func show(_ words: String, canComeBack: Bool) -> Int {
        count += 1
        note = Note(id: count, words: words, canComeBack: canComeBack)
        return count
    }

    public func bringBack() {
        guard let back else { return }
        count += 1
        (note, self.back, forGood) = (nil, nil, nil)
        back()
        sayWhatWaited()
    }

    private func sayWhatWaited() {
        guard let words = later else { return }
        later = nil
        say(words)
    }

    public func empty() async {
        guard let forGood else { return }
        let mine = count
        (self.back, self.forGood) = (nil, nil)
        let trouble = await forGood()
        if mine == count { note = nil }
        if let trouble { later = nil; say(trouble) } else if mine == count { sayWhatWaited() }
    }
}
