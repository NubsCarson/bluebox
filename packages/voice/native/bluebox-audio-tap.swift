import CoreAudio
import Darwin
import Foundation

private struct TapConfig {
    var processNames: Set<String> = ["Phone", "FaceTime", "avconferenced", "callservicesd"]
    var muteWhenTapped: Bool = true
    var listProcesses: Bool = false
}

private func fail(_ text: String, code: Int32 = 1) -> Never {
    FileHandle.standardError.write(Data((text + "\n").utf8))
    exit(code)
}

private func check(_ code: OSStatus, _ operation: String) {
    if code != noErr {
        fail("\(operation): OSStatus \(code)")
    }
}

private func property(_ selector: AudioObjectPropertySelector) -> AudioObjectPropertyAddress {
    AudioObjectPropertyAddress(
        mSelector: selector,
        mScope: kAudioObjectPropertyScopeGlobal,
        mElement: kAudioObjectPropertyElementMain
    )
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
        case "--help", "-h":
            let usage = """
            Usage: bluebox-audio-tap [--processes Name1,Name2,...] [--no-mute] [--list-processes]
            """
            FileHandle.standardError.write(Data((usage + "\n").utf8))
            exit(0)
        default:
            fail("Unknown argument: \(arg)", code: 2)
        }
    }
    return config
}

private func enumerateAudioProcesses() -> [(objectId: AudioObjectID, pid: pid_t, name: String)] {
    var address = property(kAudioHardwarePropertyProcessObjectList)
    var size: UInt32 = 0
    check(
        AudioObjectGetPropertyDataSize(AudioObjectID(kAudioObjectSystemObject), &address, 0, nil, &size),
        "process list size"
    )
    let count = Int(size) / MemoryLayout<AudioObjectID>.size
    if count == 0 {
        return []
    }
    var objects = [AudioObjectID](repeating: 0, count: count)
    check(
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

private func run() {
    let config = parseArgs()
    let allProcesses = enumerateAudioProcesses()

    if config.listProcesses {
        let payload: [[String: Any]] = allProcesses.map { entry in
            [
                "objectId": Int(entry.objectId),
                "pid": Int(entry.pid),
                "name": entry.name,
            ]
        }
        do {
            let data = try JSONSerialization.data(withJSONObject: payload, options: [.sortedKeys])
            if let text = String(data: data, encoding: .utf8) {
                print(text)
            }
            exit(0)
        } catch {
            fail("Failed to encode process list: \(error)")
        }
    }

    let selected = allProcesses
        .filter { config.processNames.contains($0.name) }
        .map { $0.objectId }

    guard !selected.isEmpty else {
        let targetList = config.processNames.sorted().joined(separator: ",")
        fail("No eligible CoreAudio processes found matching: \(targetList)", code: 3)
    }

    let description = CATapDescription(monoMixdownOfProcesses: selected)
    description.isPrivate = true
    description.muteBehavior = config.muteWhenTapped ? .mutedWhenTapped : .unmuted

    var tap = AudioObjectID(kAudioObjectUnknown)
    check(AudioHardwareCreateProcessTap(description, &tap), "create audio tap")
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
    check(AudioHardwareCreateAggregateDevice(options as CFDictionary, &device), "create aggregate device")
    defer { AudioHardwareDestroyAggregateDevice(device) }

    var format = AudioStreamBasicDescription()
    var formatSize = UInt32(MemoryLayout<AudioStreamBasicDescription>.size)
    var formatAddress = property(kAudioTapPropertyFormat)
    check(AudioObjectGetPropertyData(tap, &formatAddress, 0, nil, &formatSize, &format), "read tap format")
    guard format.mChannelsPerFrame == 1 && format.mBitsPerChannel == 32 else {
        fail("Unexpected tap sample format: channels=\(format.mChannelsPerFrame) bits=\(format.mBitsPerChannel)")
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

    let sigTermSource = DispatchSource.makeSignalSource(signal: SIGTERM, queue: signalQueue)
    sigTermSource.setEventHandler(handler: requestShutdown)
    sigTermSource.resume()

    var proc: AudioDeviceIOProcID?
    check(
        AudioDeviceCreateIOProcIDWithBlock(&proc, device, nil) { _, input, _, _, _ in
            let buffer = input.pointee.mBuffers
            guard let bytes = buffer.mData, buffer.mDataByteSize > 0 else { return }
            let written = Darwin.write(STDOUT_FILENO, bytes, Int(buffer.mDataByteSize))
            if written < 0 && errno == EPIPE {
                requestShutdown()
            }
        },
        "create io proc"
    )
    guard let proc else {
        fail("Failed to initialize CoreAudio IO callback")
    }
    defer { AudioDeviceDestroyIOProcID(device, proc) }

    check(AudioDeviceStart(device, proc), "start aggregate device")
    defer { AudioDeviceStop(device, proc) }

    FileHandle.standardError.write(Data(("BLUEBOX_AUDIO \(Int(format.mSampleRate))\n").utf8))
    shutdownSemaphore.wait()

    sigIntSource.cancel()
    sigTermSource.cancel()
}

run()
