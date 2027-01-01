// spec/core/home.md, "Story: Pick who speaks for me and see what I have left"; spec/cloud/voices.md, "Story: Speak with my own copied voice"
import Foundation
import Observation

/// Plays a short sound. The level goes from 0 to 1, the share says how far it is.
@MainActor
public protocol Mouth: AnyObject {
    /// Comes back when it is over or was stopped.
    func play(_ sound: Data, each: @escaping @MainActor (_ level: Double, _ share: Double) -> Void) async
    func stop()
}

public enum EarTrouble: Error, Equatable, Sendable {
    case isOff
    case broke
}

/// The real microphone. It listens only between start and stop.
@MainActor
public protocol Ear: AnyObject {
    func start(each: @escaping @MainActor (_ level: Double) -> Void) async throws(EarTrouble)
    /// What was heard, as a WAV file.
    func stop() -> Data
}

@MainActor
@Observable
public final class VoiceRoom {
    public struct Playing: Equatable, Sendable {
        public let id: String
        public let words: [String]
        public var out: Int
    }

    public enum Trouble: Equatable, Sendable {
        case notHeard(String)
        case earIsOff
        case noAnswer(String)
    }

    /// Read, hear, done.
    public struct Own: Equatable, Sendable {
        public enum Step: Equatable, Sendable {
            case read
            case finger
            case hear(Voice)
        }

        public var step = Step.read
        public var page: PageToRead?
        public var isOn = false
        public var out = 0
        public var seconds = 0.0
        public var trouble: Trouble?
        public var hasHeard = false
        public let replaces: Voice?
        /// Who spoke before, for the way back.
        public let before: String?
    }

    public private(set) var voices: [Voice] = []
    public private(set) var whyNoOwn: String?
    public private(set) var mayMakeOne = false
    public private(set) var isStuck = false
    public private(set) var hasLooked = false
    public private(set) var playing: Playing?
    public private(set) var loading: String?
    public private(set) var own: Own?
    /// A call runs or is about to. It would hear every sound of this Mac, and it has the microphone.
    public private(set) var isCallOn = false
    /// How loud a wire is right now. Read on every frame.
    @ObservationIgnored public private(set) var levels: [String: Double] = [:]
    @ObservationIgnored public private(set) var earLevel = 0.0
    @ObservationIgnored public private(set) var plucks: [String: Date] = [:]

    @ObservationIgnored private var service: (any HomeService)?
    @ObservationIgnored private let bin: Bin
    @ObservationIgnored private let mouth: any Mouth
    @ObservationIgnored private let ear: any Ear
    @ObservationIgnored private var turn = 0
    @ObservationIgnored private var spokenFor = 0.0
    @ObservationIgnored private var lastLevel: Date?
    @ObservationIgnored private var gone: Set<String> = []
    @ObservationIgnored public var callerName: () -> String = { "" }

    /// How fast people read a page out loud.
    static let wordsASecond = 2.6
    static let leastSeconds = 9.0
    static let mostSeconds = 85.0

    public init(bin: Bin, mouth: any Mouth, ear: any Ear) {
        (self.bin, self.mouth, self.ear) = (bin, mouth, ear)
    }

    public var speaker: Voice? { voices.first(where: \.isChosen) }

    /// Where the arrow keys are.
    public private(set) var nearId: String?
    public var near: Voice? { voices.first { $0.id == nearId } ?? speaker ?? voices.first }

    public func walk(_ steps: Int) {
        guard let now = near, let at = voices.firstIndex(of: now) else { return }
        nearId = voices[min(voices.count - 1, max(0, at + steps))].id
    }

    // MARK: Looking

    @discardableResult
    public func reached(_ service: (any HomeService)?) -> Task<Void, Never> {
        self.service = service
        return look()
    }

    @discardableResult
    public func look() -> Task<Void, Never> {
        guard let service else { return Task {} }
        return Task {
            do { take(try await service.voices()) } catch { isStuck = voices.isEmpty }
            hasLooked = true
        }
    }

    private func take(_ next: Voices) {
        isStuck = false
        voices = next.all.filter { !gone.contains($0.id) }
        whyNoOwn = next.whyNoOwn
        mayMakeOne = next.whyNoOwn == nil && next.ownUsed < max(1, next.ownAllowed)
    }

    private func change(_ work: @escaping @Sendable (any HomeService) async throws -> Voices) async -> Bool {
        guard let service else { return false }
        do {
            take(try await work(service))
            return true
        } catch {
            bin.say(words(of: error, otherwise: "That didn't work. Try it again in a moment."))
            return false
        }
    }

    private func words(of error: any Error, otherwise: String) -> String {
        if case let .refused(_, words) = error as? HomeTrouble, !words.isEmpty { words } else { otherwise }
    }

    /// Everything here is silent until the call is over.
    public func callIs(on isOn: Bool) {
        guard isOn != isCallOn else { return }
        isCallOn = isOn
        guard isOn else { return }
        if own?.isOn == true, own?.step == .read { return stopReading() }
        guard playing != nil || loading != nil || own?.isOn == true else { return }
        beQuiet()
        own?.isOn = false
    }

    private var mayMakeASound: Bool {
        if isCallOn { bin.say("After the call.") }
        return !isCallOn
    }

    // MARK: Hearing and choosing

    @discardableResult
    public func hear(_ voice: Voice) -> Task<Void, Never> {
        guard mayMakeASound else { return Task {} }
        if playing?.id == voice.id || loading == voice.id {
            beQuiet()
            return Task {}
        }
        beQuiet()
        guard let service else { return Task {} }
        let mine = turn
        loading = voice.id
        return Task {
            do {
                let sample = try await service.sample(of: voice.id)
                guard mine == turn else { return }
                loading = nil
                await play(sample, as: voice.id, mine)
            } catch {
                guard mine == turn else { return }
                loading = nil
                bin.say(words(of: error, otherwise: "I can't play \(voice.name) right now."))
            }
        }
    }

    private func play(_ sample: VoiceSample, as id: String, _ mine: Int) async {
        let words = sample.said.split(separator: " ").map(String.init)
        playing = Playing(id: id, words: words, out: 0)
        await mouth.play(sample.sound) { [weak self] level, share in
            guard let self, mine == turn else { return }
            levels[id] = level
            let out = min(words.count, Int((share * Double(words.count) + 0.6).rounded(.up)))
            if playing?.out != out { playing?.out = out }
        }
        guard mine == turn else { return }
        playing = nil
        levels[id] = 0
        pluck(id)
    }

    public func beQuiet() {
        turn += 1
        mouth.stop()
        if let playing { levels[playing.id] = 0 }
        (playing, loading) = (nil, nil)
    }

    public func pluck(_ id: String) { plucks[id] = .now }

    /// The new voice speaks from the next call on.
    @discardableResult
    public func choose(_ id: String) -> Task<Void, Never> {
        guard speaker?.id != id else { return Task {} }
        let before = voices
        voices = voices.map { Voice(id: $0.id, name: $0.name, line: $0.line, isOwn: $0.isOwn, isChosen: $0.id == id) }
        pluck(id)
        return Task { if await !change({ try await $0.choose(voice: id) }) { voices = before } }
    }

    public func rename(_ voice: Voice, to name: String) {
        let name = name.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !name.isEmpty, name != voice.name else { return }
        Task { _ = await change { try await $0.rename(voice: voice.id, to: name) } }
    }

    public func delete(_ voice: Voice) {
        guard let service, voice.isOwn else { return }
        beQuiet()
        let before = voices
        gone.insert(voice.id)
        voices.removeAll { $0.id == voice.id }
        if voice.isChosen, let first = voices.first {
            voices[0] = Voice(id: first.id, name: first.name, line: first.line, isOwn: first.isOwn, isChosen: true)
        }
        bin.put("\(voice.name) is deleted.") { [weak self] in
            self?.gone.remove(voice.id)
            self?.voices = before
        } forGood: { [weak self] in
            defer { self?.gone.remove(voice.id) }
            do {
                self?.take(try await service.delete(voice: voice.id))
                return nil
            } catch {
                self?.voices = before
                return "\(voice.name) could not be deleted. It is still there."
            }
        }
    }

    // MARK: My own voice

    public func startOwn(replaces: Voice? = nil) {
        guard mayMakeASound else { return }
        beQuiet()
        own = Own(replaces: replaces, before: speaker?.id)
        turnThePage()
    }

    /// Every try gets words of its own, so an old recording can't be used again.
    private func turnThePage() {
        guard let service else { return }
        let mine = turn
        Task {
            do {
                let page = try await service.newPage()
                if mine == turn { own?.page = page }
            } catch {
                guard mine == turn else { return }
                own?.trouble = .noAnswer(words(of: error, otherwise: "I can't open the page right now. Try it again in a moment."))
            }
        }
    }

    /// Leaves without a new voice. When one was made already, the one from before speaks again.
    public func leaveOwn() {
        guard let own else { return }
        if own.isOn, own.step == .read { _ = ear.stop() }
        beQuiet()
        earLevel = 0
        self.own = nil
        if case .hear = own.step, let before = own.before { choose(before) }
        look()
    }

    @discardableResult
    public func startReading() -> Task<Void, Never> {
        guard let now = own, now.step == .read, !now.isOn, mayMakeASound else { return Task {} }
        guard now.page != nil else {
            own?.trouble = nil
            turnThePage()
            return Task {}
        }
        beQuiet()
        let mine = turn
        (spokenFor, lastLevel) = (0, nil)
        own?.trouble = nil
        own?.isOn = true
        own?.out = 0
        own?.seconds = 0
        return Task { [weak self] in
            guard let self else { return }
            do throws(EarTrouble) {
                try await ear.start { [weak self] level in self?.heard(level, mine) }
            } catch {
                guard mine == turn else { return }
                own?.isOn = false
                own?.trouble = error == .isOff ? .earIsOff : .noAnswer("The microphone did not start. Is another app using it?")
            }
        }
    }

    /// The words light up while somebody speaks, and wait while nobody does.
    private func heard(_ level: Double, _ mine: Int, at time: Date = .now) {
        guard mine == turn, var now = own, now.isOn, let page = now.page else { return }
        let passed = min(0.3, max(0, lastLevel.map { time.timeIntervalSince($0) } ?? 0))
        lastLevel = time
        earLevel = level
        now.seconds += passed
        if level > 0.06 { spokenFor += passed }
        now.out = min(page.count, Int(spokenFor * VoiceRoom.wordsASecond))
        own = now
        if now.seconds >= VoiceRoom.mostSeconds { finishReading() }
    }

    public var mayFinishReading: Bool { (own?.seconds ?? 0) >= VoiceRoom.leastSeconds }

    /// Then the Mac asks for the finger, because nobody else may make a voice here.
    @discardableResult
    public func finishReading() -> Task<Void, Never> {
        guard let now = own, now.isOn, now.step == .read, let page = now.page, let service else { return Task {} }
        let sound = ear.stop()
        earLevel = 0
        own?.isOn = false
        own?.out = page.count
        own?.step = .finger
        let mine = turn
        let name = now.replaces?.name ?? (callerName().isEmpty ? "My voice" : callerName())
        return Task {
            do {
                let voice = try await service.make(from: sound, sentenceId: page.sentenceId, name: name, replaces: now.replaces?.id)
                guard mine == turn else { return }
                own?.step = .hear(voice)
                await look().value
            } catch {
                guard mine == turn else { return }
                own?.step = .read
                own?.out = 0
                own?.page = nil
                own?.trouble = .notHeard(words(of: error, otherwise: "I didn't get an answer. Nothing was made. Read it once more."))
                turnThePage()
            }
        }
    }

    public func stopReading() {
        guard let now = own, now.isOn, now.step == .read else { return }
        _ = ear.stop()
        turn += 1
        earLevel = 0
        own?.isOn = false
        own?.out = 0
        own?.seconds = 0
    }

    @discardableResult
    public func hearOwn() -> Task<Void, Never> {
        guard let now = own, case let .hear(voice) = now.step, now.isOn || mayMakeASound else { return Task {} }
        if now.isOn {
            beQuiet()
            own?.isOn = false
            return Task {}
        }
        beQuiet()
        guard let service else { return Task {} }
        let mine = turn
        own?.isOn = true
        return Task {
            do {
                let sample = try await service.sample(of: voice.id)
                guard mine == turn else { return }
                await play(sample, as: voice.id, mine)
                guard mine == turn else { return }
                own?.hasHeard = true
            } catch {
                if mine == turn { bin.say(words(of: error, otherwise: "I can't play it right now.")) }
            }
            if mine == turn { own?.isOn = false }
        }
    }

    /// "That's me."
    public func keepOwn() {
        guard case let .hear(voice) = own?.step else { return }
        beQuiet()
        own = nil
        pluck(voice.id)
        look()
    }

    public func readAgain() {
        guard case let .hear(voice) = own?.step else { return }
        let before = own?.before
        beQuiet()
        own = Own(replaces: voice, before: before == voice.id ? nil : before)
        turnThePage()
    }
}

/// A WAV file of one voice, 16 bit.
public func wavFile(_ samples: [Int16], rate: Int) -> Data {
    func little(_ value: UInt32, _ bytes: Int) -> Data { Data((0..<bytes).map { UInt8(truncatingIfNeeded: value >> ($0 * 8)) }) }
    let size = UInt32(samples.count * 2)
    var file = Data("RIFF".utf8) + little(36 + size, 4) + Data("WAVEfmt ".utf8) + little(16, 4) + little(1, 2) + little(1, 2)
    file += little(UInt32(rate), 4) + little(UInt32(rate * 2), 4) + little(2, 2) + little(16, 2) + Data("data".utf8) + little(size, 4)
    samples.withUnsafeBytes { file.append(contentsOf: $0) }
    return file
}
