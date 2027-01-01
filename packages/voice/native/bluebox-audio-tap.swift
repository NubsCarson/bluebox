import CoreAudio
import Darwin
import Foundation

private struct TapConfig {
    var processNames: Set<String> = ["Phone", "FaceTime", "avconferenced", "callservicesd"]
    var muteWhenTapped: Bool = true
    var listProcesses: Bool = false
    var onlyAsksMacOS: Bool = false
}

private struct TapError: Error {
    let message: String
    let code: Int32
}

private func fail(_ text: String, code: Int32 = 1) -> Never {
    FileHandle.standardError.write(Data((text + "\n").utf8))
    exit(code)
}

private func check(_ code: OSStatus, _ operation: String) throws {
    if code != noErr {
        throw TapError(message: "\(operation): OSStatus \(code)", code: 1)
    }
}

private func property(_ selector: AudioObjectPropertySelector) -> AudioObjectPropertyAddress {
    AudioObjectPropertyAddress(
        mSelector: selector,
        mScope: kAudioObjectPropertyScopeGlobal,
        mElement: kAudioObjectPropertyElementMain
    )
}

/// What macOS has written down for this program: yes, no, or notAsked. Looking never makes macOS ask.
private func mayHear() -> String {
    typealias Look = @convention(c) (CFString, CFDictionary?) -> Int
    guard let tcc = dlopen("/System/Library/PrivateFrameworks/TCC.framework/Versions/A/TCC", RTLD_NOW), let look = dlsym(tcc, "TCCAccessPreflight") else { return "notAsked" }
    return switch unsafeBitCast(look, to: Look.self)("kTCCServiceAudioCapture" as CFString, nil) {
    case 0: "yes"
    case 1: "no"
    default: "notAsked"
    }
}

/// macOS asks when this program begins to listen. So it listens for a moment, keeps nothing, and goes when the answer is there.
private func leaveWhenAnswered() {
    let until = Date.now.addingTimeInterval(120)
    Thread.detachNewThread {
        while mayHear() == "notAsked", Date.now < until { Thread.sleep(forTimeInterval: 0.5) }
        exit(0)
    }
}

private func parseArgs() -> TapConfig {
    var config = TapConfig()
    let args = Array(CommandLine.arguments.dropFirst())
    var i = 0
    while i < args.count {
        let arg = args[i]
        switch arg {
        case "--processes":
            guard i + 1 < args.count else {
                fail("Missing value for --processes", code: 2)
            }
            let raw = args[i + 1]
                .split(separator: ",")
                .map { $0.trimmingCharacters(in: .whitespacesAndNewlines) }
                .filter { !$0.isEmpty }
            if raw.isEmpty {
                fail("--processes must specify at least one process name", code: 2)
            }
            config.processNames = Set(raw)
            i += 2
        case "--no-mute":
            config.muteWhenTapped = false
            i += 1
        case "--mute-tapped":
            config.muteWhenTapped = true
            i += 1
        case "--list-processes":
            config.listProcesses = true
            i += 1
        case "--may-hear":
            print("{\"mayHear\":\"\(mayHear())\"}")
            exit(0)
        case "--ask-to-hear":
            config.onlyAsksMacOS = true
            i += 1
        case "--help", "-h":
            let usage = """
            Usage: bluebox-audio-tap [--processes Name1,Name2,...] [--no-mute] [--list-processes] [--may-hear] [--ask-to-hear]
            """
            FileHandle.standardError.write(Data((usage + "\n").utf8))
            exit(0)
        default:
            fail("Unknown argument: \(arg)", code: 2)
        }
    }
    return config
}

private func enumerateAudioProcesses() throws -> [(objectId: AudioObjectID, pid: pid_t, name: String)] {
    var address = property(kAudioHardwarePropertyProcessObjectList)
    var size: UInt32 = 0
    try check(
        AudioObjectGetPropertyDataSize(AudioObjectID(kAudioObjectSystemObject), &address, 0, nil, &size),
        "process list size"
    )
    let count = Int(size) / MemoryLayout<AudioObjectID>.size
    if count == 0 {
        return []
    }
    var objects = [AudioObjectID](repeating: 0, count: count)
    try check(
        AudioObjectGetPropertyData(AudioObjectID(kAudioObjectSystemObject), &address, 0, nil, &size, &objects),
        "process list"
    )
    var entries: [(objectId: AudioObjectID, pid: pid_t, name: String)] = []
    for object in objects {
        var pidProp = property(kAudioProcessPropertyPID)
        var pid: pid_t = 0
        var length = UInt32(MemoryLayout<pid_t>.size)
        guard AudioObjectGetPropertyData(object, &pidProp, 0, nil, &length, &pid) == noErr else {
            continue
        }
        var buffer = [CChar](repeating: 0, count: Int(MAXPATHLEN))
        guard proc_pidpath(pid, &buffer, UInt32(buffer.count)) > 0 else {
            continue
        }
        let name = URL(fileURLWithPath: String(cString: buffer)).lastPathComponent
        entries.append((objectId: object, pid: pid, name: name))
    }
    return entries
}

private func writeAllAligned(_ ptr: UnsafeRawPointer, count: Int) -> Bool {
    var offset = 0
    while offset < count {
        let written = Darwin.write(STDOUT_FILENO, ptr.advanced(by: offset), count - offset)
        if written > 0 {
            offset += written
            continue
        }
        if written < 0 && errno == EINTR {
            continue
        }
        return false
    }
    return true
}

private func run() throws {
    let config = parseArgs()
    let allProcesses = try enumerateAudioProcesses()

    if config.listProcesses {
        let payload: [[String: Any]] = allProcesses.map { entry in
            [
                "objectId": Int(entry.objectId),
                "pid": Int(entry.pid),
                "name": entry.name,
            ]
        }
        let data = try JSONSerialization.data(withJSONObject: payload, options: [.sortedKeys])
        if let text = String(data: data, encoding: .utf8) {
            print(text)
        }
        return
    }

    let selected = allProcesses
        .filter { config.processNames.contains($0.name) }
        .map { $0.objectId }

    if config.onlyAsksMacOS { leaveWhenAnswered() }
    guard config.onlyAsksMacOS || !selected.isEmpty else {
        let targetList = config.processNames.sorted().joined(separator: ",")
        throw TapError(message: "No eligible CoreAudio processes found matching: \(targetList)", code: 3)
    }

    let description = config.onlyAsksMacOS ? CATapDescription(monoGlobalTapButExcludeProcesses: []) : CATapDescription(monoMixdownOfProcesses: selected)
    description.isPrivate = true
    description.muteBehavior = config.muteWhenTapped && !config.onlyAsksMacOS ? .mutedWhenTapped : .unmuted

    var tap = AudioObjectID(kAudioObjectUnknown)
    try check(AudioHardwareCreateProcessTap(description, &tap), "create audio tap")
    defer { AudioHardwareDestroyProcessTap(tap) }

    let uid = "bluebox.tap.\(UUID().uuidString)"
    let options: [String: Any] = [
        kAudioAggregateDeviceNameKey: "Bluebox Call Output Tap",
        kAudioAggregateDeviceUIDKey: uid,
        kAudioAggregateDeviceIsPrivateKey: true,
        kAudioAggregateDeviceTapAutoStartKey: true,
        kAudioAggregateDeviceTapListKey: [
            [
                kAudioSubTapUIDKey: description.uuid.uuidString,
                kAudioSubTapDriftCompensationKey: true,
            ]
        ],
    ]
    var device = AudioObjectID(kAudioObjectUnknown)
    try check(AudioHardwareCreateAggregateDevice(options as CFDictionary, &device), "create aggregate device")
    defer { AudioHardwareDestroyAggregateDevice(device) }

    var format = AudioStreamBasicDescription()
    var formatSize = UInt32(MemoryLayout<AudioStreamBasicDescription>.size)
    var formatAddress = property(kAudioTapPropertyFormat)
    try check(AudioObjectGetPropertyData(tap, &formatAddress, 0, nil, &formatSize, &format), "read tap format")
    guard format.mChannelsPerFrame == 1 && format.mBitsPerChannel == 32 else {
        throw TapError(
            message: "Unexpected tap sample format: channels=\(format.mChannelsPerFrame) bits=\(format.mBitsPerChannel)",
            code: 1
        )
    }

    let shutdownSemaphore = DispatchSemaphore(value: 0)
    var stopSignaled = false
    let signalQueue = DispatchQueue(label: "bluebox.audio.tap.signal")

    let requestShutdown: () -> Void = {
        signalQueue.async {
            if !stopSignaled {
                stopSignaled = true
                shutdownSemaphore.signal()
            }
        }
    }

    signal(SIGINT, SIG_IGN)
    signal(SIGTERM, SIG_IGN)
    signal(SIGPIPE, SIG_IGN)

    let sigIntSource = DispatchSource.makeSignalSource(signal: SIGINT, queue: signalQueue)
    sigIntSource.setEventHandler(handler: requestShutdown)
    sigIntSource.resume()
    defer { sigIntSource.cancel() }

    let sigTermSource = DispatchSource.makeSignalSource(signal: SIGTERM, queue: signalQueue)
    sigTermSource.setEventHandler(handler: requestShutdown)
    sigTermSource.resume()
    defer { sigTermSource.cancel() }

    var proc: AudioDeviceIOProcID?
    try check(
        AudioDeviceCreateIOProcIDWithBlock(&proc, device, nil) { _, input, _, _, _ in
            let buffer = input.pointee.mBuffers
            if config.onlyAsksMacOS { return }
            guard let bytes = buffer.mData, buffer.mDataByteSize > 0 else { return }
            let alignedCount = Int(buffer.mDataByteSize) - (Int(buffer.mDataByteSize) % 4)
            guard alignedCount > 0 else { return }
            if !writeAllAligned(bytes, count: alignedCount) {
                requestShutdown()
            }
        },
        "create io proc"
    )
    guard let proc else {
        throw TapError(message: "Failed to initialize CoreAudio IO callback", code: 1)
    }
    defer { AudioDeviceDestroyIOProcID(device, proc) }

    try check(AudioDeviceStart(device, proc), "start aggregate device")
    defer { AudioDeviceStop(device, proc) }

    FileHandle.standardError.write(Data(("BLUEBOX_AUDIO \(Int(format.mSampleRate))\n").utf8))
    shutdownSemaphore.wait()
}

/// macOS asks for the permission to hear the call in the name of the app that started this program: a terminal, or an agent
/// app such as Claude or Codex. Many of those never get it, and then the call is pure silence. So this program starts itself
/// again on its own account, and macOS asks once, for Bluebox.
private func standOnOwnAccount() {
    let mark = "BLUEBOX_TAP_OWN_ACCOUNT"
    guard getenv(mark) == nil, let found = dlsym(UnsafeMutableRawPointer(bitPattern: -2), "responsibility_spawnattrs_setdisclaim") else { return }
    typealias Disclaim = @convention(c) (UnsafeMutablePointer<posix_spawnattr_t?>, Int32) -> Int32
    var attributes: posix_spawnattr_t?
    guard posix_spawnattr_init(&attributes) == 0 else { return }
    defer { posix_spawnattr_destroy(&attributes) }
    guard posix_spawnattr_setflags(&attributes, Int16(POSIX_SPAWN_SETEXEC)) == 0, unsafeBitCast(found, to: Disclaim.self)(&attributes, 1) == 0 else { return }
    var size = UInt32(0)
    _NSGetExecutablePath(nil, &size)
    var path = [CChar](repeating: 0, count: Int(size))
    // The real place, not a link to it: macOS keeps the permission for the app this program lies in.
    guard _NSGetExecutablePath(&path, &size) == 0, let real = realpath(path, nil) else { return }
    defer { free(real) }
    setenv(mark, "1", 1)
    // With SETEXEC this only comes back when it failed. Then the program goes on as it was.
    var pid = pid_t(0)
    posix_spawn(&pid, real, nil, &attributes, CommandLine.unsafeArgv, environ)
}

do {
    standOnOwnAccount()
    try run()
} catch let err as TapError {
    fail(err.message, code: err.code)
} catch {
    fail("Unexpected CoreAudio tap failure: \(error)", code: 1)
}
