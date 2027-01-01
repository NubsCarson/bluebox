import AVFoundation
import CoreAudio
import Foundation

let words = Array(CommandLine.arguments.dropFirst())

func stop(_ text: String, _ code: Int32) -> Never {
    print(text)
    exit(code)
}

func find(_ uid: String) -> AudioObjectID? {
    var address = SoundService.address(kAudioHardwarePropertyTranslateUIDToDevice), text = uid as CFString, id = AudioObjectID(kAudioObjectUnknown)
    var size = UInt32(MemoryLayout<AudioObjectID>.size)
    let status = withUnsafeMutablePointer(to: &text) { AudioObjectGetPropertyData(SoundService.system, &address, UInt32(MemoryLayout<CFString>.size), $0, &size, &id) }
    return status == noErr && id != kAudioObjectUnknown ? id : nil
}

func chosen(_ selector: AudioObjectPropertySelector) -> SoundDevice? {
    let id: AudioObjectID? = SoundService.value(of: SoundService.system, selector)
    return id.flatMap(SoundService.device)
}

func counted(_ id: AudioObjectID, _ name: String) -> Int? {
    var address = SoundService.address(0x6262_6374), size = UInt32(MemoryLayout<Unmanaged<CFPropertyList>?>.size), list: Unmanaged<CFPropertyList>?
    guard AudioObjectGetPropertyData(id, &address, 0, nil, &size, &list) == noErr else { return nil }
    return (list?.takeRetainedValue() as? [String: Any])?[name] as? Int
}

func mayListen() -> Bool {
    if AVCaptureDevice.authorizationStatus(for: .audio) != .notDetermined { return AVCaptureDevice.authorizationStatus(for: .audio) == .authorized }
    let answered = DispatchSemaphore(value: 0)
    AVCaptureDevice.requestAccess(for: .audio) { _ in answered.signal() }
    _ = answered.wait(timeout: .now() + 90)
    return AVCaptureDevice.authorizationStatus(for: .audio) == .authorized
}

final class Tape: @unchecked Sendable {
    let sound: UnsafeMutablePointer<Float>
    let room: Int
    var count = 0
    init(room: Int) { (sound, self.room) = (.allocate(capacity: room), room) }
    var all: [Float] { Array(UnsafeBufferPointer(start: sound, count: count)) }
}

func start(_ id: AudioObjectID, _ work: @escaping AudioDeviceIOBlock) -> () -> Void {
    var proc: AudioDeviceIOProcID?
    guard AudioDeviceCreateIOProcIDWithBlock(&proc, id, nil, work) == noErr, AudioDeviceStart(id, proc) == noErr else { stop("The sound could not start.", 1) }
    return {
        AudioDeviceStop(id, proc)
        if let proc { AudioDeviceDestroyIOProcID(id, proc) }
    }
}

struct Heard {
    let seconds: Double
    let loudness: Double
    let gaps: Int
    let noise: Double
    let isQuietAround: Bool
    let pieces: Int
}

func measure(_ sound: [Float], pitch: Double, rate: Double) -> Heard {
    guard let first = sound.firstIndex(where: { $0 != 0 }), let last = sound.lastIndex(where: { $0 != 0 }), last - first > 2000 else {
        return Heard(seconds: 0, loudness: 0, gaps: 0, noise: 1, isQuietAround: true, pieces: 0)
    }
    let tone = Array(sound[first...last]), piece = 480
    var gaps = 0, wrong = 0.0, all = 0.0, loudest = 0.0, pieces = 0, silent = 0
    for value in tone { silent = value == 0 ? silent + 1 : 0; if silent == 8 { gaps += 1 } }
    for from in stride(from: 0, to: tone.count - piece, by: piece) {
        var ss = 0.0, cc = 0.0, sc = 0.0, xs = 0.0, xc = 0.0
        for at in 0..<piece {
            let turn = 2 * Double.pi * pitch * Double(from + at) / rate, s = sin(turn), c = cos(turn), x = Double(tone[from + at])
            ss += s * s; cc += c * c; sc += s * c; xs += x * s; xc += x * c
        }
        let base = ss * cc - sc * sc, a = (xs * cc - xc * sc) / base, b = (xc * ss - xs * sc) / base
        for at in 0..<piece {
            let turn = 2 * Double.pi * pitch * Double(from + at) / rate, x = Double(tone[from + at]), off = x - a * sin(turn) - b * cos(turn)
            wrong += off * off; all += x * x
        }
        loudest = max(loudest, (a * a + b * b).squareRoot())
        pieces += 1
    }
    return Heard(seconds: Double(tone.count) / rate, loudness: loudest, gaps: gaps, noise: (wrong / max(all, 1e-12)).squareRoot(), isQuietAround: first > 480 && sound.count - last > 480, pieces: pieces)
}

func playAndListen(microphone: String, innerEnd: String) -> Never {
    guard let mic = find(microphone), let far = find(innerEnd) else { stop("The two ends are not there.", 1) }
    let pitch = 440.0, loudness = 0.25, seconds = 2.0
    let rate: Double = SoundService.value(of: far, kAudioDevicePropertyNominalSampleRate) ?? 0
    let other: Double = SoundService.value(of: mic, kAudioDevicePropertyNominalSampleRate) ?? 0
    guard rate == other, rate > 0 else { stop("The two ends run at different rates: \(other) and \(rate).", 1) }
    let isAllowed = mayListen()
    let before = (counted(far, "spoken") ?? 0, counted(far, "heard") ?? 0)
    let tape = Tape(room: Int(rate * (seconds + 4))), total = Int(rate * seconds)
    let endListening = start(mic) { _, input, _, _, _ in
        guard let first = UnsafeMutableAudioBufferListPointer(UnsafeMutablePointer(mutating: input)).first, let data = first.mData, first.mNumberChannels > 0 else { return }
        let channels = Int(first.mNumberChannels), values = data.assumingMemoryBound(to: Float.self)
        for frame in 0..<(Int(first.mDataByteSize) / 4 / channels) where tape.count < tape.room {
            tape.sound[tape.count] = values[frame * channels]
            tape.count += 1
        }
    }
    usleep(700_000)
    let place = Tape(room: 1)
    var small = UInt32(128), size = SoundService.address(kAudioDevicePropertyBufferFrameSize)
    guard AudioObjectSetPropertyData(far, &size, 0, nil, UInt32(MemoryLayout<UInt32>.size), &small) == noErr else { stop("The size of the pieces could not be set.", 1) }
    let endSpeaking = start(far) { _, _, _, output, _ in
        for buffer in UnsafeMutableAudioBufferListPointer(output) {
            guard let data = buffer.mData, buffer.mNumberChannels > 0 else { continue }
            let channels = Int(buffer.mNumberChannels), values = data.assumingMemoryBound(to: Float.self)
            for frame in 0..<(Int(buffer.mDataByteSize) / 4 / channels) {
                let at = place.count + frame
                let value = at < total ? Float(loudness * cos(2 * Double.pi * pitch * Double(at) / rate)) : 0
                for channel in 0..<channels { values[frame * channels + channel] = value }
            }
            place.count += Int(buffer.mDataByteSize) / 4 / channels
        }
    }
    usleep(UInt32((seconds + 0.5) * 1_000_000))
    endSpeaking()
    usleep(500_000)
    endListening()
    let spoken = (counted(far, "spoken") ?? 0) - before.0, heard = (counted(far, "heard") ?? 0) - before.1
    let result = measure(tape.all, pitch: pitch, rate: rate)
    FileHandle.standardError.write(Data("tone: \(result), rate \(rate), recorded \(tape.count), spoken \(spoken), heard \(heard), may listen \(isAllowed)\n".utf8))
    if !isAllowed {
        if Double(heard) > Double(total) * 0.95 { stop("The sound went through, the part itself counted it. This Terminal may not use the microphone, so nobody listened to it.", 2) }
        stop("The part counted only \(heard) of \(total) pieces of sound.", 1)
    }
    if result.pieces == 0 { stop("Nothing came out at the other end.", 1) }
    if abs(result.seconds - seconds) > 0.05 || result.gaps > 0 { stop("The tone came out with \(result.gaps) gaps, \(String(format: "%.2f", result.seconds)) seconds long.", 1) }
    if result.noise > 0.01 { stop("The tone came out damaged, \(String(format: "%.1f", result.noise * 100)) percent noise.", 1) }
    if abs(result.loudness - loudness) > 0.01 { stop("The tone came out with another loudness: \(String(format: "%.2f", result.loudness)) for \(loudness).", 1) }
    if !result.isQuietAround { stop("It was not silent before and after the tone.", 1) }
    stop("The tone came out clean: right pitch, right loudness, no gap, and silence before and after it.", 0)
}

switch words.first {
case "tone":
    alarm(150)
    playAndListen(microphone: words.count == 3 ? words[1] : "dev.bluebox.sound", innerEnd: words.count == 3 ? words[2] : "dev.bluebox.sound.far")
case "may-listen":
    stop(["not asked", "restricted", "denied", "authorized"][AVCaptureDevice.authorizationStatus(for: .audio).rawValue], 0)
default: alarm(4)
}

switch words.first {
case "listed": stop(find("dev.bluebox.sound") != nil && SoundService.devices().contains { $0.uid == "dev.bluebox.sound" } ? "yes" : "no", 0)
case "chosen":
    guard let mic = chosen(kAudioHardwarePropertyDefaultInputDevice), let speakers = chosen(kAudioHardwarePropertyDefaultOutputDevice) else { exit(1) }
    stop("\(mic.uid)\n\(mic.name)\n\(speakers.uid)\n\(speakers.name)", 0)
case "choose":
    guard words.count == 2, let id = find(words[1]) else { exit(1) }
    var address = SoundService.address(kAudioHardwarePropertyDefaultInputDevice), wanted = id
    exit(AudioObjectSetPropertyData(SoundService.system, &address, 0, nil, UInt32(MemoryLayout<AudioObjectID>.size), &wanted) == noErr ? 0 : 1)
default:
    guard let question = words.first.flatMap(SoundQuestion.init), let answer = SoundService.answer(to: question) else { exit(1) }
    stop(answer, 0)
}
