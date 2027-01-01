import AVFoundation
import AudioToolbox
import CoreAudio
import CoreBluetooth
import Foundation
import IOBluetooth

private let wireRate = 16000.0
private let wireFrameBytes = 640
private let playoutLimitFrames = 160_000
private let handsFreeGateway: BluetoothSDPUUID16 = 0x111F

private let soundLimitMessage =
    "This Mac's Bluetooth did not hand over the call's sound, so Bluebox can place and end the call but can neither hear it nor speak on it. "
    + "This is a known limit on Macs with Apple chips. A USB audio adapter cabled to the phone's headset jack fixes it: "
    + "name it with --audio-device, or as audioDevice in phone.json."

private func log(_ message: String) {
    fputs("[handsfree] \(message)\n", stderr)
}

private let outputLock = NSLock()
private var outputLost = false
private var onOutputLost: (() -> Void)?

private func send(_ object: [String: Any]) {
    guard var line = try? JSONSerialization.data(withJSONObject: object, options: [.withoutEscapingSlashes]) else { return }
    line.append(0x0A)
    outputLock.lock()
    if outputLost {
        outputLock.unlock()
        return
    }
    var failed = false
    line.withUnsafeBytes { raw in
        guard let base = raw.baseAddress else { return }
        var at = 0
        while at < raw.count {
            let wrote = write(STDOUT_FILENO, base + at, raw.count - at)
            if wrote > 0 {
                at += wrote
            } else if errno == EINTR {
                continue
            } else if errno == EAGAIN {
                usleep(1000)
            } else {
                failed = true
                return
            }
        }
    }
    if failed { outputLost = true }
    outputLock.unlock()
    if failed {
        log("Nobody reads the events any more.")
        DispatchQueue.main.async { onOutputLost?() }
    }
}

private func sendError(_ message: String, fatal: Bool = false) {
    log(message)
    send(["event": "error", "message": message, "fatal": fatal])
}

private func normalAddress(_ text: String) -> String {
    text.uppercased().replacingOccurrences(of: "-", with: ":")
}

private func hex(_ status: Int32) -> String {
    "0x" + String(UInt32(bitPattern: status), radix: 16)
}

private func address(_ selector: AudioObjectPropertySelector, scope: AudioObjectPropertyScope = kAudioObjectPropertyScopeGlobal) -> AudioObjectPropertyAddress {
    AudioObjectPropertyAddress(mSelector: selector, mScope: scope, mElement: kAudioObjectPropertyElementMain)
}

private struct SoundDevice {
    let id: AudioObjectID
    let name: String
    let uid: String
    let transport: UInt32
    let inputs: Int
    let outputs: Int
}

private func deviceText(_ id: AudioObjectID, _ selector: AudioObjectPropertySelector) -> String? {
    var value: Unmanaged<CFString>?
    var size = UInt32(MemoryLayout<Unmanaged<CFString>?>.size)
    var addr = address(selector)
    guard AudioObjectGetPropertyData(id, &addr, 0, nil, &size, &value) == noErr, let value else { return nil }
    return value.takeRetainedValue() as String
}

private func deviceChannels(_ id: AudioObjectID, _ scope: AudioObjectPropertyScope) -> Int {
    var addr = address(kAudioDevicePropertyStreamConfiguration, scope: scope)
    var size: UInt32 = 0
    guard AudioObjectGetPropertyDataSize(id, &addr, 0, nil, &size) == noErr, size > 0 else { return 0 }
    let raw = UnsafeMutableRawPointer.allocate(byteCount: Int(size), alignment: MemoryLayout<AudioBufferList>.alignment)
    defer { raw.deallocate() }
    guard AudioObjectGetPropertyData(id, &addr, 0, nil, &size, raw) == noErr else { return 0 }
    return UnsafeMutableAudioBufferListPointer(raw.assumingMemoryBound(to: AudioBufferList.self)).reduce(0) { $0 + Int($1.mNumberChannels) }
}

private func soundDevices() -> [SoundDevice] {
    let system = AudioObjectID(kAudioObjectSystemObject)
    var addr = address(kAudioHardwarePropertyDevices)
    var size: UInt32 = 0
    guard AudioObjectGetPropertyDataSize(system, &addr, 0, nil, &size) == noErr, size > 0 else { return [] }
    var ids = [AudioObjectID](repeating: 0, count: Int(size) / MemoryLayout<AudioObjectID>.size)
    let status = ids.withUnsafeMutableBytes { AudioObjectGetPropertyData(system, &addr, 0, nil, &size, $0.baseAddress!) }
    guard status == noErr else { return [] }
    return ids.prefix(Int(size) / MemoryLayout<AudioObjectID>.size).compactMap { id in
        guard let name = deviceText(id, kAudioObjectPropertyName) else { return nil }
        var transport: UInt32 = 0
        var four = UInt32(MemoryLayout<UInt32>.size)
        var kind = address(kAudioDevicePropertyTransportType)
        AudioObjectGetPropertyData(id, &kind, 0, nil, &four, &transport)
        return SoundDevice(
            id: id,
            name: name,
            uid: deviceText(id, kAudioDevicePropertyDeviceUID) ?? String(id),
            transport: transport,
            inputs: deviceChannels(id, kAudioDevicePropertyScopeInput),
            outputs: deviceChannels(id, kAudioDevicePropertyScopeOutput)
        )
    }
}

private struct SoundPath {
    let input: SoundDevice
    let output: SoundDevice
}

private func soundPath(in matches: [SoundDevice]) -> SoundPath? {
    if let both = matches.first(where: { $0.inputs > 0 && $0.outputs > 0 }) { return SoundPath(input: both, output: both) }
    guard let input = matches.first(where: { $0.inputs > 0 }), let output = matches.first(where: { $0.outputs > 0 }) else { return nil }
    return SoundPath(input: input, output: output)
}

private func wiredDevices() -> [SoundDevice] {
    let left: Set<UInt32> = [
        kAudioDeviceTransportTypeBluetooth, kAudioDeviceTransportTypeBluetoothLE, kAudioDeviceTransportTypeVirtual, kAudioDeviceTransportTypeAggregate,
    ]
    return soundDevices().filter { !left.contains($0.transport) }
}

private func namedSoundPath(_ query: String) -> SoundPath? {
    let devices = wiredDevices()
    if let byId = soundPath(in: devices.filter { $0.uid == query }) { return byId }
    if let byName = soundPath(in: devices.filter { $0.name == query }) { return byName }
    let partly = devices.filter { $0.name.range(of: query, options: .caseInsensitive) != nil }
    guard Set(partly.map(\.name)).count == 1 else { return nil }
    return soundPath(in: partly)
}

private func callSounds() -> [[String: Any]] {
    let devices = wiredDevices()
    var found: [[String: Any]] = []
    var halves: [String: [SoundDevice]] = [:]
    var names: [String] = []
    for device in devices {
        if device.inputs > 0, device.outputs > 0 {
            found.append(["id": device.uid, "name": device.name, "input": true, "output": true])
        } else if device.inputs > 0 || device.outputs > 0 {
            if halves[device.name] == nil { names.append(device.name) }
            halves[device.name, default: []].append(device)
        }
    }
    for name in names where !devices.contains(where: { $0.name == name && $0.inputs > 0 && $0.outputs > 0 }) {
        let parts = halves[name] ?? []
        if parts.contains(where: { $0.inputs > 0 }), parts.contains(where: { $0.outputs > 0 }) {
            found.append(["id": name, "name": name, "input": true, "output": true])
        }
    }
    return found
}

private func sameNumber(_ shown: String, _ dialed: String) -> Bool? {
    let digits = [shown, dialed].map { $0.filter { ("0"..."9").contains($0) } }.sorted { $0.count < $1.count }
    let short = digits[0]
    let long = digits[1]
    guard !short.isEmpty else { return nil }
    let tail = String(short.drop { $0 == "0" })
    return tail.count >= 5 ? long.hasSuffix(tail) : short == long
}

private func bluetoothSoundPath(address phone: String, name: String) -> SoundPath? {
    let wanted = normalAddress(phone)
    let devices = soundDevices().filter { $0.transport == kAudioDeviceTransportTypeBluetooth }
    if let byAddress = soundPath(in: devices.filter { normalAddress($0.uid).contains(wanted) }) { return byAddress }
    return soundPath(in: devices.filter { $0.name == name })
}

private enum SoundFailure: Error {
    case noUnit
    case noFormat(String)
    case refused(OSStatus)
}

private final class CallSound {
    private let capture = AVAudioEngine()
    private let playback = AVAudioEngine()
    private let player = AVAudioPlayerNode()
    private let playFormat = AVAudioFormat(commonFormat: .pcmFormatFloat32, sampleRate: wireRate, channels: 1, interleaved: false)!
    private let wireFormat = AVAudioFormat(commonFormat: .pcmFormatInt16, sampleRate: wireRate, channels: 1, interleaved: true)!
    private let lock = NSLock()
    private var queued = 0
    private var generation = 0
    private var running = false
    private var overflowSaid = false
    private var carry = Data()
    private var converter: AVAudioConverter?
    private var watchers: [NSObjectProtocol] = []
    private let onChange: () -> Void

    init(onChange: @escaping () -> Void) {
        self.onChange = onChange
    }

    private func use(_ device: AudioObjectID, on unit: AudioUnit?) throws {
        guard let unit else { throw SoundFailure.noUnit }
        var id = device
        let status = AudioUnitSetProperty(unit, kAudioOutputUnitProperty_CurrentDevice, kAudioUnitScope_Global, 0, &id, UInt32(MemoryLayout<AudioObjectID>.size))
        if status != noErr { throw SoundFailure.refused(status) }
    }

    func start(_ path: SoundPath) throws {
        let input = capture.inputNode
        try use(path.input.id, on: input.audioUnit)
        let heard = input.outputFormat(forBus: 0)
        guard heard.sampleRate > 0, heard.channelCount > 0 else { throw SoundFailure.noFormat(path.input.name) }
        guard let converter = AVAudioConverter(from: heard, to: wireFormat) else { throw SoundFailure.noFormat(path.input.name) }
        if heard.channelCount > 1 { converter.channelMap = [0] }
        self.converter = converter
        input.installTap(onBus: 0, bufferSize: AVAudioFrameCount(heard.sampleRate / 50), format: heard) { [weak self] buffer, _ in
            self?.heard(buffer, rate: heard.sampleRate)
        }

        try use(path.output.id, on: playback.outputNode.audioUnit)
        guard playback.outputNode.inputFormat(forBus: 0).sampleRate > 0 else { throw SoundFailure.noFormat(path.output.name) }
        playback.attach(player)
        playback.connect(player, to: playback.mainMixerNode, format: playFormat)

        capture.prepare()
        playback.prepare()
        try capture.start()
        try playback.start()
        player.play()
        lock.lock()
        running = true
        lock.unlock()
        for engine in [capture, playback] {
            watchers.append(NotificationCenter.default.addObserver(forName: .AVAudioEngineConfigurationChange, object: engine, queue: nil) { [weak self] _ in
                self?.onChange()
            })
        }
    }

    func stop() {
        lock.lock()
        let wasRunning = running
        running = false
        generation += 1
        queued = 0
        lock.unlock()
        for watcher in watchers { NotificationCenter.default.removeObserver(watcher) }
        watchers = []
        capture.inputNode.removeTap(onBus: 0)
        if wasRunning { player.stop() }
        capture.stop()
        playback.stop()
    }

    private func heard(_ buffer: AVAudioPCMBuffer, rate: Double) {
        guard let converter, buffer.frameLength > 0 else { return }
        let room = AVAudioFrameCount(Double(buffer.frameLength) * wireRate / rate) + 64
        guard let out = AVAudioPCMBuffer(pcmFormat: wireFormat, frameCapacity: room) else { return }
        var given = false
        var problem: NSError?
        let status = converter.convert(to: out, error: &problem) { _, state in
            if given {
                state.pointee = .noDataNow
                return nil
            }
            given = true
            state.pointee = .haveData
            return buffer
        }
        guard status != .error, out.frameLength > 0, let samples = out.int16ChannelData else { return }
        carry.append(UnsafeBufferPointer(start: samples[0], count: Int(out.frameLength)))
        while carry.count >= wireFrameBytes {
            let piece = carry.prefix(wireFrameBytes)
            send(["event": "pcm", "data": piece.base64EncodedString()])
            carry.removeFirst(wireFrameBytes)
        }
    }

    func play(_ data: Data) {
        let frames = data.count / 2
        guard frames > 0, let buffer = AVAudioPCMBuffer(pcmFormat: playFormat, frameCapacity: AVAudioFrameCount(frames)), let out = buffer.floatChannelData else { return }
        lock.lock()
        guard running else {
            lock.unlock()
            return
        }
        if queued + frames > playoutLimitFrames {
            let say = !overflowSaid
            overflowSaid = true
            lock.unlock()
            if say { sendError("More than ten seconds of speech were waiting to be played into the call, so the newest part was dropped.") }
            return
        }
        overflowSaid = false
        queued += frames
        let mine = generation
        lock.unlock()
        data.withUnsafeBytes { raw in
            for frame in 0..<frames {
                let sample = Int16(littleEndian: raw.loadUnaligned(fromByteOffset: frame * 2, as: Int16.self))
                out[0][frame] = Float(sample) / 32768
            }
        }
        buffer.frameLength = AVAudioFrameCount(frames)
        player.scheduleBuffer(buffer, completionCallbackType: .dataConsumed) { [weak self] _ in
            guard let self else { return }
            self.lock.lock()
            if self.generation == mine { self.queued = max(0, self.queued - frames) }
            self.lock.unlock()
        }
    }

    func flush() {
        lock.lock()
        guard running else {
            lock.unlock()
            return
        }
        generation += 1
        queued = 0
        lock.unlock()
        player.stop()
        if playback.isRunning { player.play() }
    }
}

private enum Leaving {
    case no
    case hangingUp
    case rescuing
    case done
}

private final class Bridge: NSObject, IOBluetoothHandsFreeDeviceDelegate {
    private let phone: IOBluetoothDevice
    private let phoneAddress: String
    private let phoneName: String
    private let control: Bool
    private let wired: String?
    private var hf: IOBluetoothHandsFreeDevice?

    private var linked = false
    private var readySent = false
    private var callActive = false
    private var setup = 0
    private var number: String?
    private var reported: String?
    private var reportedNumber: String?
    private var ours = false
    private var foreign = false
    private var mineUntil: Date?
    private var pendingDial: String?
    private var dialedAs: String?
    private var stray: String?
    private var dialTimer: DispatchWorkItem?
    private var endCheck: DispatchWorkItem?
    private var connectTimer: DispatchWorkItem?

    private var sound: CallSound?
    private var soundOpening = false
    private var soundRetries = 0
    private var soundProblemSaid = false
    private var scoTries = 0
    private var scoTimer: DispatchWorkItem?

    private var leaving = Leaving.no
    private var exitCode: Int32 = 0
    private var leftAt = Date()
    private var hangupRepeated = false

    init(phone: IOBluetoothDevice, control: Bool, wired: String?) {
        self.phone = phone
        self.phoneAddress = normalAddress(phone.addressString ?? "")
        self.phoneName = phone.name ?? normalAddress(phone.addressString ?? "")
        self.control = control
        self.wired = wired
    }

    private var state: String? {
        if callActive { return "active" }
        switch setup {
        case 1: return "incoming"
        case 2: return "dialing"
        case 3: return "alerting"
        default: return nil
        }
    }

    private var ownCall: Bool {
        !foreign && (ours || pendingDial != nil)
    }

    private var mineWaiting: Bool {
        guard let until = mineUntil else { return false }
        return Date() < until
    }

    private var callToEnd: Bool {
        ownCall || (!foreign && mineWaiting)
    }

    private func later(_ seconds: Double, _ work: @escaping () -> Void) -> DispatchWorkItem {
        let item = DispatchWorkItem(block: work)
        DispatchQueue.main.asyncAfter(deadline: .now() + seconds, execute: item)
        return item
    }

    func start() {
        guard let device = IOBluetoothHandsFreeDevice(device: phone, delegate: self) else {
            return fatal("macOS could not open a hands-free link to \(phoneName).")
        }
        hf = device
        log("Connecting to \(phoneName) (\(phoneAddress)).")
        connectTimer = later(connectSeconds) { [weak self] in
            guard let self, !self.linked else { return }
            self.fatal("\(self.phoneName) did not answer over Bluetooth. Check that the phone is near, unlocked, and has Bluetooth on.")
        }
        device.connect()
    }

    func command(_ line: String) {
        guard leaving == .no else { return }
        guard let data = line.data(using: .utf8), let object = try? JSONSerialization.jsonObject(with: data) as? [String: Any], let name = object["cmd"] as? String else {
            if !line.trimmingCharacters(in: .whitespaces).isEmpty { sendError("A command was not understood: \(line.prefix(80))") }
            return
        }
        switch name {
        case "pcm":
            if let text = object["data"] as? String, let pcm = Data(base64Encoded: text) { sound?.play(pcm) }
        case "flush":
            sound?.flush()
        case "dial":
            dial(object["number"] as? String ?? "")
        case "answer":
            answer()
        case "hangup":
            hangup()
        case "mine":
            mine()
        case "quit":
            leave(code: 0)
        default:
            sendError("The command \(name) is not one this bridge knows.")
        }
    }

    private func mayControl(_ what: String) -> Bool {
        guard control else {
            sendError("This bridge carries sound only (--control none), so it cannot \(what).")
            return false
        }
        guard linked, hf != nil else {
            sendError("The phone's hands-free link is not up yet, so Bluebox cannot \(what).")
            return false
        }
        return true
    }

    private func dial(_ raw: String) {
        guard mayControl("dial") else { return }
        let digits = raw.filter { !" -().".contains($0) }
        guard digits.range(of: "^\\+?[0-9*#]{1,32}$", options: .regularExpression) != nil else {
            return sendError("\(raw.isEmpty ? "An empty number" : raw) is not a phone number the phone can dial.")
        }
        guard state == nil, pendingDial == nil else {
            return sendError("The phone is already on a call, so Bluebox did not dial \(digits).")
        }
        pendingDial = digits
        mineUntil = nil
        dialTimer?.cancel()
        dialTimer = later(20) { [weak self] in
            guard let self, self.pendingDial != nil, self.leaving == .no else { return }
            self.pendingDial = nil
            sendError("The phone did not start the call to \(digits). Check that it is unlocked, has signal, and lets this Mac make calls.")
        }
        log("Dialing \(digits).")
        hf?.dialNumber(digits)
    }

    private func answer() {
        guard mayControl("answer") else { return }
        guard state == "incoming" else { return sendError("There is no incoming call to answer.") }
        ours = true
        foreign = false
        hf?.acceptCall()
    }

    private func mine() {
        guard !ours else { return }
        if let now = state, now != "incoming" {
            ours = true
            foreign = false
            mineUntil = nil
            return refresh()
        }
        if state == nil, reported != nil {
            endCheck?.cancel()
            endCheck = nil
            ended()
        }
        mineUntil = Date().addingTimeInterval(20)
    }

    private func claim(_ now: String) {
        if let dialed = pendingDial {
            if now == "dialing" || now == "alerting" {
                pendingDial = nil
                dialTimer?.cancel()
                let seen = foreign ? nil : number
                let same = seen.flatMap { sameNumber($0, dialed) }
                if same == false {
                    ours = false
                    notOurs()
                    sendError("The phone is on a call that Bluebox did not place, so Bluebox did not dial \(dialed).")
                } else {
                    if seen == nil { number = dialed }
                    ours = true
                    foreign = false
                    dialedAs = same == true ? nil : dialed
                }
            } else if now == "active" {
                pendingDial = nil
                dialTimer?.cancel()
                ours = false
                notOurs()
                sendError("The phone is on a call that Bluebox did not place, so Bluebox did not dial \(dialed).")
            } else if reported == nil {
                notOurs()
            }
            return
        }
        guard !ours else { return }
        let fresh = reported == nil
        if mineWaiting, now != "incoming", fresh || (reported == "incoming" && now != "active") {
            mineUntil = nil
            ours = true
            foreign = false
        } else if fresh {
            notOurs()
        }
    }

    private func notOurs() {
        foreign = true
        dialedAs = nil
        scoTimer?.cancel()
        closeSound()
        if linked, hf?.isSCOConnected() == true { hf?.transferAudioToPhone() }
    }

    private func hangup() {
        guard mayControl("hang up") else { return }
        guard ownCall else { return log("No call of Bluebox's own is up, so nothing was hung up.") }
        log("Hanging up.")
        hf?.endCall()
    }

    private func refresh() {
        guard let now = state else {
            guard reported != nil else { return }
            if reported == "active" {
                ended()
            } else if endCheck == nil {
                endCheck = later(0.6) { [weak self] in
                    guard let self else { return }
                    self.endCheck = nil
                    if self.state == nil, self.reported != nil { self.ended() }
                }
            }
            return
        }
        endCheck?.cancel()
        endCheck = nil
        if ours, now == "incoming", let was = reported, was != "incoming" { ended() }
        claim(now)
        if now != reported || (number != nil && number != reportedNumber) {
            let first = reported == nil
            reported = now
            reportedNumber = number
            var event: [String: Any] = ["event": "call", "state": now]
            if let number { event["number"] = number }
            send(event)
            if linked, leaving == .no, first || number == nil || dialedAs != nil { hf?.currentCallList() }
        }
        if let dialed = stray {
            stray = nil
            return fatal("The call on the phone is not the one to \(dialed) that Bluebox dialed, so Bluebox left it alone and stopped. Nothing was called.")
        }
        if leaving == .hangingUp, now != "incoming", !foreign {
            hf?.endCall()
        } else if leaving == .no {
            wantSound()
        }
    }

    private func ended() {
        reported = nil
        reportedNumber = nil
        var event: [String: Any] = ["event": "call", "state": "ended"]
        if let number { event["number"] = number }
        number = nil
        ours = false
        foreign = false
        pendingDial = nil
        dialedAs = nil
        stray = nil
        dialTimer?.cancel()
        scoTimer?.cancel()
        closeSound()
        if wired == nil, linked, hf?.isSCOConnected() == true { hf?.disconnectSCO() }
        scoTries = 0
        soundRetries = 0
        soundProblemSaid = false
        send(event)
    }

    private func wantSound() {
        guard !foreign, sound == nil, !soundOpening, !soundProblemSaid, let now = state, now != "incoming", let hf else { return }
        if let wired {
            if hf.isSCOConnected() { hf.transferAudioToPhone() }
            guard let path = namedSoundPath(wired) else {
                soundProblemSaid = true
                return sendError("The sound device \"\(wired)\" is not connected to this Mac, or has no way in and out, so the call has no sound. Plug it in, or change --audio-device (audioDevice in phone.json).")
            }
            openSound(path, by: "the sound device \"\(wired)\"")
        } else if now == "active" {
            if hf.isSCOConnected() {
                bridgeBluetooth(until: Date().addingTimeInterval(3))
            } else if scoTries == 0 {
                scoTries = 1
                log("Asking the phone to move the call's sound to this Mac.")
                hf.transferAudioToComputer()
                waitForSco()
            }
        }
    }

    private func waitForSco() {
        scoTimer?.cancel()
        scoTimer = later(4) { [weak self] in
            guard let self, self.sound == nil, !self.soundOpening, self.state != nil else { return }
            log("No answer to the request for the call's sound.")
            self.scoFailed()
        }
    }

    private func scoFailed() {
        scoTimer?.cancel()
        guard !soundProblemSaid else { return }
        if scoTries == 1, state == "active", linked {
            scoTries = 2
            log("Asking again, with a plain sound link.")
            hf?.connectSCO()
            return waitForSco()
        }
        soundProblemSaid = true
        sendError(soundLimitMessage)
    }

    private func bridgeBluetooth(until deadline: Date) {
        guard !foreign, sound == nil, state != nil, leaving == .no else {
            soundOpening = false
            return
        }
        soundOpening = true
        if let path = bluetoothSoundPath(address: phoneAddress, name: phoneName) {
            soundOpening = false
            return openSound(path, by: "Bluetooth")
        }
        guard Date() < deadline else {
            soundOpening = false
            log("The sound link opened, but macOS made no sound device for it.")
            soundProblemSaid = true
            return sendError(soundLimitMessage)
        }
        _ = later(0.25) { [weak self] in self?.bridgeBluetooth(until: deadline) }
    }

    private func openSound(_ path: SoundPath, by route: String) {
        switch AVCaptureDevice.authorizationStatus(for: .audio) {
        case .authorized:
            startSound(path, by: route)
        case .notDetermined:
            soundOpening = true
            AVCaptureDevice.requestAccess(for: .audio) { [weak self] yes in
                DispatchQueue.main.async {
                    guard let self else { return }
                    self.soundOpening = false
                    if yes, self.state != nil, self.leaving == .no { self.startSound(path, by: route) } else if !yes { self.microphoneRefused() }
                }
            }
        default:
            microphoneRefused()
        }
    }

    private func microphoneRefused() {
        soundProblemSaid = true
        sendError(microphoneRefusedMessage)
    }

    private func startSound(_ path: SoundPath, by route: String) {
        guard sound == nil else { return }
        let next = CallSound { [weak self] in
            DispatchQueue.main.async { self?.soundChanged() }
        }
        do {
            try next.start(path)
        } catch {
            next.stop()
            soundProblemSaid = true
            log("Sound did not start on \(path.input.name) / \(path.output.name): \(error)")
            return sendError(wired == nil ? soundLimitMessage : "The sound device \"\(path.input.name)\" would not start, so the call has no sound. Unplug it and plug it in again.")
        }
        sound = next
        log("The call's sound runs over \(route): in \(path.input.name), out \(path.output.name).")
        send(["event": "audio", "open": true])
    }

    private func closeSound() {
        guard let old = sound else { return }
        sound = nil
        old.stop()
        send(["event": "audio", "open": false])
    }

    private func soundChanged() {
        guard sound != nil, leaving == .no else { return }
        log("The sound device changed.")
        closeSound()
        guard soundRetries < 3, state != nil else { return }
        soundRetries += 1
        _ = later(0.5) { [weak self] in
            guard let self, self.leaving == .no, self.sound == nil else { return }
            self.wantSound()
            if self.sound == nil, !self.soundOpening, !self.soundProblemSaid, self.wired == nil {
                self.soundProblemSaid = true
                sendError("The call's sound over Bluetooth stopped and did not come back. The call itself is still up.")
            }
        }
    }

    func fatal(_ message: String) {
        guard leaving == .no else { return log(message) }
        leave(code: 1)
        sendError(message, fatal: true)
    }

    func leave(code: Int32) {
        guard leaving == .no else { return }
        exitCode = code
        let hang = callToEnd
        let reach = hang && linked && hf != nil
        if reach {
            leaving = .hangingUp
            leftAt = Date()
            if ownCall { hf?.endCall() }
        }
        connectTimer?.cancel()
        dialTimer?.cancel()
        scoTimer?.cancel()
        closeSound()
        guard reach else {
            if hang { log("A call may still be up on the phone, and the link to end it is gone. End it on the phone.") }
            return finish()
        }
        log(ownCall ? "Ending the call before leaving." : "Waiting a moment for the call Bluebox placed to show, to end it before leaving.")
        watchHangup()
    }

    private func watchHangup() {
        _ = later(0.1) { [weak self] in
            guard let self, self.leaving == .hangingUp else { return }
            let waited = Date().timeIntervalSince(self.leftAt)
            let gone = self.foreign || (!self.callActive && self.setup == 0)
            let unseen = self.pendingDial != nil || self.mineWaiting
            let least = unseen ? 2.5 : 0.5
            if !self.linked || (gone && waited >= least) || waited >= 5 {
                if gone, unseen, !self.foreign, self.linked {
                    let message = "Bluebox was placing a call when it left, and the phone never showed that call over Bluetooth, so there was nothing to end. Look at the phone and end the call there if one is up."
                    log(message)
                    send(["event": "error", "message": message, "fatal": self.exitCode != 0])
                }
                if !gone {
                    let message = "The phone did not confirm that the call ended. Look at the phone and end the call there if it is still up."
                    log(message)
                    send(["event": "error", "message": message, "fatal": self.exitCode != 0])
                } else if self.reported != nil, !self.foreign {
                    self.endCheck?.cancel()
                    self.ended()
                }
                return self.finish()
            }
            if !gone, waited >= 1.5, !self.hangupRepeated {
                self.hangupRepeated = true
                self.hf?.endCall()
            }
            self.watchHangup()
        }
    }

    private func finish() {
        guard leaving != .done else { return }
        leaving = .done
        if linked { hf?.disconnect() }
        let code = exitCode
        _ = later(0.3) { exit(code) }
    }

    func handsFree(_ device: IOBluetoothHandsFree!, connected status: NSNumber!) {
        let code = status?.int32Value ?? -1
        connectTimer?.cancel()
        if leaving == .rescuing {
            guard code == 0 else { return finish() }
            linked = true
            leaving = .hangingUp
            leftAt = Date()
            hf?.endCall()
            return watchHangup()
        }
        guard leaving == .no else { return }
        guard code == 0 else {
            return fatal("\(phoneName) refused the hands-free link (\(hex(code))). On the phone, open Bluetooth, pick this Mac, and allow phone calls.")
        }
        linked = true
        guard !readySent else { return }
        if let wired, namedSoundPath(wired) == nil { return fatal(soundDeviceMissing(wired)) }
        readySent = true
        send(["event": "ready", "phone": ["address": phoneAddress, "name": phoneName], "canDial": control, "rate": Int(wireRate)])
        hf?.currentCallList()
    }

    func handsFree(_ device: IOBluetoothHandsFree!, disconnected status: NSNumber!) {
        let wasLinked = linked
        linked = false
        switch leaving {
        case .done, .rescuing:
            return
        case .hangingUp:
            return
        case .no:
            break
        }
        guard wasLinked else {
            return fatal("\(phoneName) closed the hands-free link before it was up. On the phone, open Bluetooth, pick this Mac, and allow phone calls.")
        }
        guard ownCall else { return fatal("The hands-free link to \(phoneName) closed.") }
        exitCode = 1
        leaving = .rescuing
        hf?.connect()
        sendError("The Bluetooth link to \(phoneName) dropped while a call was up. Bluebox is trying to reach the phone again to end the call. If the phone is still on the call, end it there.", fatal: true)
        closeSound()
        _ = later(8) { [weak self] in
            guard let self, self.leaving == .rescuing else { return }
            log("The phone could not be reached again. A call may still be up on it.")
            self.finish()
        }
    }

    func handsFree(_ device: IOBluetoothHandsFree!, scoConnectionOpened status: NSNumber!) {
        let code = status?.int32Value ?? -1
        scoTimer?.cancel()
        guard leaving == .no else { return }
        if wired != nil {
            if code == 0 { hf?.transferAudioToPhone() }
            return
        }
        guard code == 0, hf?.isSCOConnected() == true else {
            log("The phone's sound link did not open (\(hex(code))).")
            if state != nil, scoTries > 0 { scoFailed() }
            return
        }
        if state != nil, foreign || (!ours && pendingDial == nil) {
            log("The phone's sound link opened for a call that is not Bluebox's, so the sound goes back to the phone.")
            hf?.transferAudioToPhone()
            return
        }
        log("The phone's sound link is open.")
        if state != nil, sound == nil, !soundOpening, !soundProblemSaid { bridgeBluetooth(until: Date().addingTimeInterval(3)) }
    }

    func handsFree(_ device: IOBluetoothHandsFree!, scoConnectionClosed status: NSNumber!) {
        guard wired == nil, leaving == .no else { return }
        log("The phone's sound link closed.")
        closeSound()
    }

    func handsFree(_ device: IOBluetoothHandsFreeDevice!, isCallActive value: NSNumber!) {
        callActive = (value?.intValue ?? 0) != 0
        refresh()
    }

    func handsFree(_ device: IOBluetoothHandsFreeDevice!, callSetupMode value: NSNumber!) {
        setup = value?.intValue ?? 0
        refresh()
    }

    func handsFree(_ device: IOBluetoothHandsFreeDevice!, incomingCallFrom caller: String!) {
        if let caller, !caller.isEmpty, state == nil || state == "incoming" { number = caller }
        if state == nil { setup = 1 }
        refresh()
    }

    func handsFree(_ device: IOBluetoothHandsFreeDevice!, ringAttempt value: NSNumber!) {
        if state == nil { setup = 1 }
        refresh()
    }

    func handsFree(_ device: IOBluetoothHandsFreeDevice!, currentCall call: [AnyHashable: Any]!) {
        guard let call else { return }
        func whole(_ key: String) -> Int? {
            if let value = call[key] as? NSNumber { return value.intValue }
            if let value = call[key] as? String { return Int(value.trimmingCharacters(in: .whitespaces)) }
            return nil
        }
        guard let status = whole(IOBluetoothHandsFreeCallStatus), status != 5, (whole(IOBluetoothHandsFreeCallMode) ?? 0) == 0 else { return }
        let clean = (call[IOBluetoothHandsFreeCallNumber] as? String ?? "").trimmingCharacters(in: CharacterSet(charactersIn: "\" "))
        let placed = (whole(IOBluetoothHandsFreeCallDirection) ?? 0) == 0 && [0, 2, 3].contains(status)
        if ours, !foreign, state != nil, let dialed = dialedAs, placed, let same = sameNumber(clean, dialed) {
            if same {
                dialedAs = nil
            } else {
                ours = false
                number = clean
                notOurs()
                stray = dialed
            }
        } else if !clean.isEmpty, number == nil || state == nil {
            number = clean
        }
        if state == nil {
            switch status {
            case 0, 1: callActive = true
            case 2: setup = 2
            case 3: setup = 3
            case 4: setup = 1
            default: break
            }
        } else if status == 0 || status == 1, !callActive {
            callActive = true
        }
        refresh()
    }
}

private let connectSeconds = 15.0
private let microphoneRefusedMessage =
    "macOS has not let Bluebox use the microphone, and the call's sound reaches this Mac as one. Switch it on under System Settings, Privacy & Security, Microphone."
private let bluetoothRefusedMessage = "macOS has not let Bluebox use Bluetooth. Switch it on under System Settings, Privacy & Security, Bluetooth."
private let microphoneAskedMessage =
    "macOS is asking whether Bluebox may use the microphone, because the call's sound reaches this Mac as one. Answer the question on the screen, then start the call again if this one has given up."

private func soundDeviceMissing(_ name: String) -> String {
    "The sound device \"\(name)\" is not connected to this Mac, or has no way in and out, so a call would have no sound. Plug it in, or change the sound device of the call on the Setup page (audioDevice in phone.json)."
}

private func microphoneIsRefused() -> Bool {
    let answer = AVCaptureDevice.authorizationStatus(for: .audio)
    return answer == .denied || answer == .restricted
}

private func adapterState() -> String {
    guard let controller = IOBluetoothHostController.default() else { return "missing" }
    return controller.powerState == kBluetoothHCIPowerStateON ? "on" : "off"
}

private func bluetoothRefused() -> Bool {
    let answer = CBCentralManager.authorization
    return answer == .denied || answer == .restricted
}

private func isPhone(_ device: IOBluetoothDevice) -> Bool {
    device.getServiceRecord(for: IOBluetoothSDPUUID(uuid16: handsFreeGateway)) != nil || device.isHandsFreeAudioGateway
}

private func pairedDevices() -> [IOBluetoothDevice] {
    (IOBluetoothDevice.pairedDevices() ?? []).compactMap { $0 as? IOBluetoothDevice }
}

private func list() -> Never {
    var problems: [String] = []
    var stops: [String] = []
    let adapter = adapterState()
    if bluetoothRefused() {
        stops.append(bluetoothRefusedMessage)
        problems.append(bluetoothRefusedMessage)
    }
    if adapter == "missing" { problems.append("This Mac has no Bluetooth.") }
    if adapter == "off" { problems.append("Bluetooth is off on this Mac. Switch it on in System Settings, Bluetooth.") }
    if microphoneIsRefused() {
        stops.append(microphoneRefusedMessage)
        problems.append(microphoneRefusedMessage)
    }
    let paired = adapter == "missing" ? [] : pairedDevices()
    var phones: [[String: Any]] = []
    for device in paired {
        let name = device.name ?? normalAddress(device.addressString ?? "")
        if isPhone(device) {
            phones.append(["address": normalAddress(device.addressString ?? ""), "name": name, "connected": device.isConnected()])
        } else if device.deviceClassMajor == BluetoothDeviceClassMajor(kBluetoothDeviceClassMajorPhone) {
            problems.append("\(name) is paired, but this Mac has not yet seen that it can make calls. Connect it once from System Settings, Bluetooth, then look again.")
        }
    }
    if adapter == "on", phones.isEmpty, problems.allSatisfy({ $0 == microphoneRefusedMessage }) {
        problems.append("No paired phone offers calls over Bluetooth. Pair the phone with this Mac in System Settings, Bluetooth.")
    }
    let blocks = stops.flatMap { message in ["bluetooth", "adb"].map { ["message": message, "control": $0] } }
    send(["adapter": adapter, "phones": phones, "sounds": callSounds(), "problems": problems, "blocks": blocks])
    exit(0)
}

private func usage() -> Never {
    fputs(
        """
        Usage:
          bluebox-handsfree list
              Print the paired phones that offer calls over Bluetooth, as one JSON object.
          bluebox-handsfree run --phone <address> [--audio-device <name>] [--control none]
              Be the hands-free unit of that phone. Events leave on stdout and commands arrive on stdin, one JSON object per line.

        """,
        stderr
    )
    exit(2)
}

private func option(_ name: String, in args: [String]) -> String? {
    guard let at = args.firstIndex(of: name), at + 1 < args.count else { return nil }
    return args[at + 1]
}

private var bridge: Bridge?
private var signalSources: [DispatchSourceSignal] = []

private func run(_ args: [String]) -> Never {
    signal(SIGPIPE, SIG_IGN)
    let known: Set<String> = ["--phone", "--audio-device", "--control"]
    var at = 0
    while at < args.count {
        guard known.contains(args[at]), at + 1 < args.count else { usage() }
        at += 2
    }
    guard let wanted = option("--phone", in: args), !wanted.isEmpty else { usage() }
    let controlName = option("--control", in: args) ?? "bluetooth"
    guard controlName == "bluetooth" || controlName == "none" else { usage() }
    let wired = option("--audio-device", in: args).flatMap { $0.isEmpty ? nil : $0 }

    func refuse(_ message: String) -> Never {
        sendError(message, fatal: true)
        exit(1)
    }
    if bluetoothRefused() {
        refuse(bluetoothRefusedMessage)
    }
    switch adapterState() {
    case "missing": refuse("This Mac has no Bluetooth.")
    case "off": refuse("Bluetooth is off on this Mac. Switch it on in System Settings, Bluetooth.")
    default: break
    }
    if microphoneIsRefused() { refuse(microphoneRefusedMessage) }
    if let wired, namedSoundPath(wired) == nil { refuse(soundDeviceMissing(wired)) }
    let target = normalAddress(wanted)
    guard let phone = pairedDevices().first(where: { normalAddress($0.addressString ?? "") == target }) else {
        refuse("No paired phone has the address \(wanted). Pair the phone with this Mac in System Settings, Bluetooth, and choose it again.")
    }

    let made = Bridge(phone: phone, control: controlName == "bluetooth", wired: wired)
    bridge = made
    onOutputLost = { made.leave(code: 0) }
    for name in [SIGTERM, SIGINT, SIGHUP] {
        signal(name, SIG_IGN)
        let source = DispatchSource.makeSignalSource(signal: name, queue: .main)
        source.setEventHandler { made.leave(code: 0) }
        source.resume()
        signalSources.append(source)
    }
    Thread.detachNewThread {
        while let line = readLine(strippingNewline: true) {
            DispatchQueue.main.async { made.command(line) }
        }
        DispatchQueue.main.async { made.leave(code: 0) }
    }
    if AVCaptureDevice.authorizationStatus(for: .audio) == .notDetermined {
        sendError(microphoneAskedMessage)
        AVCaptureDevice.requestAccess(for: .audio) { yes in
            DispatchQueue.main.async {
                if yes { made.start() } else { made.fatal(microphoneRefusedMessage) }
            }
        }
    } else {
        made.start()
    }
    RunLoop.main.run()
    exit(0)
}

private func standOnOwnAccount() {
    let mark = "BLUEBOX_HANDSFREE_OWN_ACCOUNT"
    guard getenv(mark) == nil, let found = dlsym(UnsafeMutableRawPointer(bitPattern: -2), "responsibility_spawnattrs_setdisclaim") else { return }
    typealias Disclaim = @convention(c) (UnsafeMutablePointer<posix_spawnattr_t?>, Int32) -> Int32
    var attributes: posix_spawnattr_t?
    guard posix_spawnattr_init(&attributes) == 0 else { return }
    defer { posix_spawnattr_destroy(&attributes) }
    guard posix_spawnattr_setflags(&attributes, Int16(POSIX_SPAWN_SETEXEC)) == 0, unsafeBitCast(found, to: Disclaim.self)(&attributes, 1) == 0 else { return }
    var size = UInt32(0)
    _NSGetExecutablePath(nil, &size)
    var path = [CChar](repeating: 0, count: Int(size))
    guard _NSGetExecutablePath(&path, &size) == 0, let real = realpath(path, nil) else { return }
    defer { free(real) }
    setenv(mark, "1", 1)
    var pid = pid_t(0)
    posix_spawn(&pid, real, nil, &attributes, CommandLine.unsafeArgv, environ)
}

private let arguments = Array(CommandLine.arguments.dropFirst())
if arguments.first == "list" || arguments.first == "run" { standOnOwnAccount() }
switch arguments.first {
case "list" where arguments.count == 1:
    list()
case "run":
    run(Array(arguments.dropFirst()))
default:
    usage()
}
