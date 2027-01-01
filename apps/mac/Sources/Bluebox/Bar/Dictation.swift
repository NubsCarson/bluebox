// spec/mac/index.md, "Story: Ask for a call from wherever I am / Every other door only fills in the bar"
import AVFoundation
import BlueboxKit
import Observation
import Speech
import SwiftUI

/// Say it instead of typing it. macOS writes the words down on this Mac, and they wait in the bar for Return.
@MainActor
@Observable
final class Dictation: Scribe {
    private(set) var isOn = false
    private(set) var isGettingReady = false
    private(set) var level = 0.0
    private(set) var isRefused = false
    /// False in the pretend app and on a Mac that can't do it.
    let isThere: Bool

    @ObservationIgnored private var before = ""
    @ObservationIgnored private var write: (String) -> Void = { _ in }
    @ObservationIgnored private var work: Task<Void, Never>?
    @ObservationIgnored private var microphone: Microphone?
    @ObservationIgnored private var isFinishing = false
    @ObservationIgnored private var turn = 0
    @ObservationIgnored private let pretends: Bool

    init(pretends: Bool = false) {
        self.pretends = pretends
        isThere = if pretends { true } else if #available(macOS 26, *) { SpeechTranscriber.isAvailable } else { false }
    }

    /// Never in a call: then the microphone of this Mac is the sound part, and it would write down the call.
    func start(with words: String, write: @escaping (String) -> Void) {
        guard !isOn, isThere else { return }
        (before, self.write) = (words, write)
        isOn = true
        let mine = turn
        work = Task {
            if pretends { await pretend() } else if #available(macOS 26, *) { await listen() }
            if mine == turn { off() }
        }
    }

    /// The microphone is off at once. What was said until then is still written down, but nobody waits for it longer than two seconds.
    func finish() async {
        guard isOn else { return }
        if isGettingReady { return off() }
        microphone?.stop()
        microphone = nil
        isFinishing = true
        let (work, mine) = (work, turn)
        let patience = Task {
            try? await Task.sleep(for: .seconds(2))
            if !Task.isCancelled, mine == turn { off() }
        }
        await work?.value
        patience.cancel()
        if mine == turn { off() }
    }

    /// The words stay.
    func stop() { if isOn { off() } }

    /// The words from before come back.
    func cancel() {
        guard isOn else { return }
        off()
        write(before)
    }

    private func off() {
        work?.cancel()
        microphone?.stop()
        (work, microphone, level) = (nil, nil, 0)
        (isOn, isGettingReady, isFinishing) = (false, false, false)
        turn += 1
    }

    private func put(_ heard: String) {
        guard isOn, !heard.isEmpty else { return }
        write([before, heard].filter { !$0.isEmpty }.joined(separator: " "))
    }

    private func pretend() async {
        var said = ""
        for word in "Ask the pharmacy if they are open on Sunday".split(separator: " ") {
            try? await Task.sleep(for: .milliseconds(210 + word.count * 22))
            if Task.isCancelled || !isOn { return }
            said += said.isEmpty ? String(word) : " \(word)"
            level = Double.random(in: 0.3...1)
            put(said)
            // The word that was being said is the last one.
            if isFinishing { return }
        }
        try? await Task.sleep(for: .milliseconds(500))
    }

    @available(macOS 26, *)
    private func listen() async {
        isRefused = await !AVAudioApplication.requestRecordPermission()
        guard !isRefused, !Task.isCancelled, !isFinishing, let locale = await SpeechTranscriber.supportedLocale(equivalentTo: .current) else { return }
        let writer = SpeechTranscriber(locale: locale, preset: .progressiveTranscription)
        do {
            if let missing = try await AssetInventory.assetInstallationRequest(supporting: [writer]) {
                isGettingReady = true
                try await missing.downloadAndInstall()
                isGettingReady = false
            }
            guard let format = await SpeechAnalyzer.bestAvailableAudioFormat(compatibleWith: [writer]), !Task.isCancelled, !isFinishing else { return }
            let analyzer = SpeechAnalyzer(modules: [writer])
            let (sounds, give) = AsyncStream<AnalyzerInput>.makeStream()
            let microphone = Microphone()
            try microphone.start(as: format) { [weak self] buffer in
                give.yield(AnalyzerInput(buffer: buffer.sound))
                let level = buffer.loudness
                Task { @MainActor in self?.level = level }
            } ended: { give.finish() }
            self.microphone = microphone
            try await analyzer.start(inputSequence: sounds)
            let ending = Task {
                while !Task.isCancelled, self.microphone != nil { try? await Task.sleep(for: .milliseconds(80)) }
                try? await analyzer.finalizeAndFinishThroughEndOfInput()
            }
            defer { ending.cancel() }
            var settled = ""
            for try await result in writer.results {
                let words = String(result.text.characters)
                if result.isFinal { settled += words }
                put((result.isFinal ? settled : settled + words).trimmingCharacters(in: .whitespaces))
            }
        } catch { return }
    }
}

/// The real microphone, turned into the format somebody wants. It runs only between start and stop.
final class Microphone: @unchecked Sendable {
    struct Piece: @unchecked Sendable {
        let sound: AVAudioPCMBuffer
        let loudness: Double
    }

    private let engine = AVAudioEngine()
    private var ended: () -> Void = {}
    private var isRunning = false

    func start(as format: AVAudioFormat, each: @escaping @Sendable (Piece) -> Void, ended: @escaping @Sendable () -> Void = {}) throws {
        let natural = engine.inputNode.outputFormat(forBus: 0)
        guard natural.sampleRate > 0, let turner = AVAudioConverter(from: natural, to: format) else { throw CocoaError(.featureUnsupported) }
        turner.primeMethod = .none
        self.ended = ended
        engine.inputNode.installTap(onBus: 0, bufferSize: 2048, format: natural) { buffer, _ in
            let room = AVAudioFrameCount((Double(buffer.frameLength) * format.sampleRate / natural.sampleRate).rounded(.up)) + 16
            guard let made = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: room) else { return }
            nonisolated(unsafe) var given = false
            nonisolated(unsafe) let source = buffer
            var failure: NSError?
            turner.convert(to: made, error: &failure) { _, status in
                status.pointee = given ? .noDataNow : .haveData
                defer { given = true }
                return given ? nil : source
            }
            if failure == nil, made.frameLength > 0 { each(Piece(sound: made, loudness: Microphone.loudness(buffer))) }
        }
        engine.prepare()
        try engine.start()
        isRunning = true
    }

    func stop() {
        guard isRunning else { return }
        isRunning = false
        engine.inputNode.removeTap(onBus: 0)
        engine.stop()
        ended()
    }

    private static func loudness(_ buffer: AVAudioPCMBuffer) -> Double {
        guard let data = buffer.floatChannelData?[0], buffer.frameLength > 0 else { return 0 }
        let sum = (0..<Int(buffer.frameLength)).reduce(Float(0)) { $0 + data[$1] * data[$1] }
        return min(1, Double((sum / Float(buffer.frameLength)).squareRoot()) * 9)
    }
}

/// It grows with the voice.
struct MicKey: View {
    let desk: Desk
    @Environment(Dictation.self) private var dictation
    @Environment(\.accessibilityReduceMotion) private var isStill

    var body: some View {
        if dictation.isThere, !desk.isCallOn {
            Button { press() } label: { Image(systemName: "mic").symbolVariant(dictation.isOn ? .fill : .none) }
                .buttonStyle(RoundKey(isOn: dictation.isOn, isBare: true))
                .background { Circle().fill(Ink.blue.opacity(0.28)).scaleEffect(dictation.isOn && !isStill ? 1 + 0.5 * dictation.level : 0.9).opacity(dictation.isOn ? 1 : 0) }
                .animation(.easeOut(duration: 0.12), value: dictation.level)
                .help(dictation.isRefused ? "The microphone is switched off for Bluebox" : "Say it")
                .accessibilityLabel(dictation.isOn ? "Stop listening" : "Say it instead of typing it")
        }
    }

    private func press() {
        if dictation.isOn {
            Task { await dictation.finish() }
            return
        }
        desk.bringCursor()
        dictation.start(with: desk.board.sentence) { desk.board.sentence = $0 }
    }
}
