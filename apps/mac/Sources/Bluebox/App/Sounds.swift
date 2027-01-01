// spec/mac/index.md, "Story: See and manage everything without the website"
import AVFoundation
import AppKit
import BlueboxKit

/// Plays the voices. The wire swings with the real loudness of the sound.
@MainActor
final class Speaker: NSObject, Mouth, AVAudioPlayerDelegate {
    private var player: AVAudioPlayer?
    private var over: CheckedContinuation<Void, Never>?

    func play(_ sound: Data, each: @escaping @MainActor (_ level: Double, _ share: Double) -> Void) async {
        stop()
        guard let next = try? AVAudioPlayer(data: sound), next.duration > 0 else { return }
        next.isMeteringEnabled = true
        next.delegate = self
        player = next
        guard next.play() else { return }
        let looking = Task { [weak self] in
            while !Task.isCancelled, let self, player === next {
                next.updateMeters()
                let loud = pow(10, Double(next.averagePower(forChannel: 0)) / 20)
                each(min(1, loud * 4.5), next.currentTime / next.duration)
                try? await Task.sleep(for: .milliseconds(33))
            }
        }
        await withCheckedContinuation { over = $0 }
        looking.cancel()
        each(0, 1)
    }

    func stop() {
        player?.stop()
        player = nil
        over?.resume()
        over = nil
    }

    nonisolated func audioPlayerDidFinishPlaying(_: AVAudioPlayer, successfully _: Bool) {
        Task { @MainActor in stop() }
    }
}

/// Records the page that somebody reads out loud. The sound lives in memory until it was sent.
@MainActor
final class Recorder: Ear {
    private let rate = 24_000
    private var microphone: Microphone?
    private var samples: [Int16] = []

    func start(each: @escaping @MainActor (_ level: Double) -> Void) async throws(EarTrouble) {
        guard await AVAudioApplication.requestRecordPermission() else { throw .isOff }
        guard let format = AVAudioFormat(commonFormat: .pcmFormatInt16, sampleRate: Double(rate), channels: 1, interleaved: true) else { throw .broke }
        samples = []
        let next = Microphone()
        do {
            try next.start(as: format) { [weak self] piece in
                guard let data = piece.sound.int16ChannelData?[0] else { return }
                let heard = Array(UnsafeBufferPointer(start: data, count: Int(piece.sound.frameLength)))
                let level = piece.loudness
                Task { @MainActor in
                    self?.samples += heard
                    each(level)
                }
            }
        } catch { throw .broke }
        microphone = next
    }

    func stop() -> Data {
        microphone?.stop()
        microphone = nil
        defer { samples = [] }
        return wavFile(samples, rate: rate)
    }
}

/// All that is heard and felt, in one place.
@MainActor
enum Feel {
    /// One sound when an answer came. Never while somebody may be on the line, and never twice.
    static func answer(isLoud: Bool, line: Line) {
        guard isLoud, line == .quiet else { return }
        NSSound(named: "Glass")?.play()
    }

    static func press() { NSHapticFeedbackManager.defaultPerformer.perform(.levelChange, performanceTime: .default) }
}
