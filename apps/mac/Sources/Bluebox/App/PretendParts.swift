import AppKit
import BlueboxKit
import Foundation

/// Reads the page out loud by itself. It never listens to a microphone.
@MainActor
final class PretendEar: Ear {
    private var work: Task<Void, Never>?

    func start(each: @escaping @MainActor (_ level: Double) -> Void) async throws(EarTrouble) {
        work = Task {
            while !Task.isCancelled {
                each(Double.random(in: 0.3...1))
                try? await Task.sleep(for: .milliseconds(90))
            }
        }
    }

    func stop() -> Data {
        work?.cancel()
        work = nil
        return PretendProgram.hum("A pretend recording")
    }
}

/// For pictures and tries: it moves like a sound and makes none.
@MainActor
final class SilentMouth: Mouth {
    private var isPlaying = false
    private let holds: Bool

    /// `holds`: it stays in the middle of a sentence.
    init(holds: Bool = false) { self.holds = holds }

    func play(_ sound: Data, each: @escaping @MainActor (_ level: Double, _ share: Double) -> Void) async {
        isPlaying = true
        for step in 1...10 where isPlaying {
            each(abs(sin(Double(step))), Double(step) / 10)
            while holds, step == 6, isPlaying { try? await Task.sleep(for: .milliseconds(100)) }
            try? await Task.sleep(for: .milliseconds(40))
        }
        isPlaying = false
    }

    func stop() { isPlaying = false }
}

/// The voices of the pretend app are those of macOS.
enum MacVoice {
    static func speak(_ voiceId: String, _ words: String) async -> Data {
        let names = ["nora": "Samantha", "sam": "Daniel", "june": "Karen", "otis": "Fred"]
        let file = FileManager.default.temporaryDirectory.appending(path: "bluebox-\(UUID().uuidString).wav")
        defer { try? FileManager.default.removeItem(at: file) }
        let child = Process()
        child.executableURL = URL(filePath: "/usr/bin/say")
        child.arguments = ["-v", names[voiceId] ?? "Samantha", "-o", file.path, "--file-format=WAVE", "--data-format=LEI16@24000", words]
        let isOver = await withCheckedContinuation { answer in
            child.terminationHandler = { answer.resume(returning: $0.terminationStatus == 0) }
            do { try child.run() } catch {
                child.terminationHandler = nil
                answer.resume(returning: false)
            }
        }
        return (isOver ? try? Data(contentsOf: file) : nil) ?? PretendProgram.hum(words)
    }
}
