// spec/core/home.md, "Story: Pick who speaks for me and see what I have left"
import Foundation

public struct Voice: Equatable, Identifiable, Sendable {
    public let id: String
    public let name: String
    public let line: String
    public let isOwn: Bool
    public let isChosen: Bool

    public init(id: String, name: String, line: String, isOwn: Bool, isChosen: Bool) {
        (self.id, self.name, self.line, self.isOwn, self.isChosen) = (id, name, line, isOwn, isChosen)
    }
}

public struct Voices: Equatable, Sendable {
    public let all: [Voice]
    public let ownAllowed: Int
    public let ownUsed: Int
    public let whyNoOwn: String?

    public init(all: [Voice], ownAllowed: Int, ownUsed: Int, whyNoOwn: String?) {
        (self.all, self.ownAllowed, self.ownUsed, self.whyNoOwn) = (all, ownAllowed, ownUsed, whyNoOwn)
    }
}

public struct VoiceSample: Equatable, Sendable {
    public let sound: Data
    public let said: String

    public init(sound: Data, said: String) { (self.sound, self.said) = (sound, said) }
}

/// What is read out loud: first the yes with words that are new every time, then a few easy lines.
public struct PageToRead: Equatable, Sendable {
    public let sentenceId: String
    public let words: String
    public let page: String

    public init(sentenceId: String, words: String, page: String) { (self.sentenceId, self.words, self.page) = (sentenceId, words, page) }

    public var parts: [String] { [words] + page.components(separatedBy: "\n\n").filter { !$0.isEmpty } }
    public var count: Int { parts.reduce(0) { $0 + $1.split(separator: " ").count } }
}

public protocol VoiceService: Sendable {
    func voices() async throws -> Voices
    func choose(voice id: String) async throws -> Voices
    func sample(of id: String) async throws -> VoiceSample
    func newPage() async throws -> PageToRead
    /// Takes up to three minutes: the Mac asks for the finger, then the voice is made.
    func make(from sound: Data, sentenceId: String, name: String, replaces: String?) async throws -> Voice
    func rename(voice id: String, to name: String) async throws -> Voices
    func delete(voice id: String) async throws -> Voices
}

private func readVoice(_ row: Fields) throws -> Voice {
    guard let id = row.textIfAny("voiceId"), let name = row.textIfAny("name") else { throw NotUnderstood() }
    return Voice(id: id, name: name, line: row.text("line"), isOwn: row.text("kind") == "own", isChosen: row.isTrue("isChosen"))
}

public func readVoices(_ data: Data) throws -> Voices {
    let answer = try Fields(data)
    guard answer.names.contains("voices") else { throw NotUnderstood() }
    return try Voices(
        all: answer.rows("voices").map(readVoice), ownAllowed: Int(answer.number("ownAllowed") ?? 0), ownUsed: Int(answer.number("ownUsed") ?? 0),
        whyNoOwn: answer.textIfAny("whyNoOwn")
    )
}

func readSample(_ data: Data) throws -> VoiceSample {
    let answer = try Fields(data)
    guard let sound = Data(base64Encoded: answer.text("sound")), !sound.isEmpty else { throw NotUnderstood() }
    return VoiceSample(sound: sound, said: answer.text("said"))
}

func readPage(_ data: Data) throws -> PageToRead {
    let answer = try Fields(data)
    guard let id = answer.textIfAny("sentenceId"), let words = answer.textIfAny("words") else { throw NotUnderstood() }
    return PageToRead(sentenceId: id, words: words, page: answer.text("page"))
}

extension HomeErrands: VoiceService {
    public func voices() async throws -> Voices { try await understand(ask("voices", waits: Wait.work), readVoices) }

    public func choose(voice id: String) async throws -> Voices {
        try await understand(ask("voices/choose", "POST", ["voiceId": id], waits: Wait.work), readVoices)
    }

    public func sample(of id: String) async throws -> VoiceSample {
        try await understand(ask("voices/try", "POST", ["voiceId": id], waits: Wait.person), readSample)
    }

    public func newPage() async throws -> PageToRead { try await understand(ask("voices/sentence", "POST", [:], waits: Wait.work), readPage) }

    public func make(from sound: Data, sentenceId: String, name: String, replaces: String?) async throws -> Voice {
        var body: [String: any Sendable] = ["sentenceId": sentenceId, "name": name, "sound": sound.base64EncodedString()]
        if let replaces { body["replaces"] = replaces }
        return try await understand(ask("voices", "POST", body, waits: Wait.copying)) { try readVoice(Fields($0)) }
    }

    public func rename(voice id: String, to name: String) async throws -> Voices {
        try await understand(ask("voices/rename", "POST", ["voiceId": id, "name": name], waits: Wait.work), readVoices)
    }

    public func delete(voice id: String) async throws -> Voices { try await understand(ask("voices/\(id)", "DELETE", waits: Wait.work), readVoices) }
}
