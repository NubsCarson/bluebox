// spec/mac/index.md, "Story: Get this Mac ready without Terminal / A word of the person is believed until the first call"
import AVFoundation
import AppKit
import BlueboxKit
import ServiceManagement

@MainActor
final class SetUpMacDoors: SetUpDoors {
    let way = SetUpWay()
    let macName = MacState.computerName
    let hasExample: Bool
    let canSpeak: Bool
    let shortcut: String
    var tell: (SetUpNews) -> Void = { _ in }

    private let home: () -> Home?
    private let dataDir: URL
    private let listenerProgram: URL
    private let work = SoundPartWork()
    private let hearing = Hearing()
    private var facts = SetUpFacts()
    private var accountAsked = 0.0
    private var callAsked = 0.0
    private var asked: Task<Void, Never>?
    private var keeper = SetUpKeeper()
    private var website = "https://app.blueboxphone.com"
    private var listApp: String?
    private var followed: CGWindowID?
    private var phoneWindows: Set<CGWindowID>?
    private var passwordWasSeen = false
    private var hadSound = false
    private var question: CGRect?
    private var player: AVAudioPlayer?

    private static let asks = "AXTrustedCheckOptionPrompt"
    private static let example = Bundle.main.url(forResource: "setup-call", withExtension: "m4a")
    private static let hello = Bundle.main.url(forResource: "setup-hello", withExtension: "m4a")

    init(dataDir: URL, listenerProgram: URL, shortcut: String = "Option Space", home: @escaping () -> Home?) {
        (self.dataDir, self.listenerProgram, self.shortcut, self.home) = (dataDir, listenerProgram, shortcut, home)
        (hasExample, canSpeak) = (Self.example != nil, Self.hello != nil)
        work.hasOwnCall = { if let home = home() { (try? await home.line()) != .quiet } else { false } }
        if SetUpNote.read(from: dataDir)?.opensOnce == true {
            try? SMAppService.mainApp.unregister()
            SetUpNote.opensOnce(false, in: dataDir)
        }
    }

    static func useOneName() {
        let pressing = Bundle.main.bundleURL.appending(path: "Contents/Helpers/bluebox-phone-ui")
        guard Bundle.main.object(forInfoDictionaryKey: "NSAudioCaptureUsageDescription") != nil, FileManager.default.isExecutableFile(atPath: pressing.path) else { return }
        setenv("BLUEBOX_TAP_OWN_ACCOUNT", "1", 1)
        setenv("BLUEBOX_PHONE_UI", pressing.path, 1)
    }

    // MARK: Looking

    func look(at step: SetUpStep?) async -> SetUpFacts {
        if step == nil || step == .account { await lookAtTheAccount() }
        let calls = SetUpMacDoors.callFlags()
        facts.macSharesCalls = calls.mac
        facts.iPhoneShares = calls.iPhone
        facts.sameAppleAccount = calls.account
        facts.saidIPhoneIsOn = Notebook.read(from: dataDir).saidIPhoneIsReady == true
        facts.mayHear = SetUpMacDoors.mayHear()
        if step == nil || step == .sound { await lookAtTheSound() }
        if step == nil || step == .pressing { facts.mayPress = await mayPress() }
        lookAtTheWindows()
        return facts
    }

    private func lookAtTheWindows() {
        question = Self.question()
        facts.isListOpen = listFrame() != nil
        facts.isQuestionOpen = question != nil
        facts.isPhoneSettingsOpen = hasPhoneSettings()
        facts.isInFront = NSApp.isActive
        guard work.state == .working else { return passwordWasSeen = false }
        if question != nil { passwordWasSeen = true }
        if passwordWasSeen, question == nil || work.isThere && !hadSound { tell(.sound(.passwordGiven)) }
    }

    private func lookAtTheAccount() async {
        guard SetUpDesk.now - accountAsked >= 2 else { return }
        accountAsked = SetUpDesk.now
        facts.account = await home()?.setUpAccount() ?? .noAnswer
    }

    private func lookAtTheSound() async {
        work.look()
        facts.hasSound = work.need == .nothing
        guard !facts.hasSound else { return facts.isInACall = false }
        guard SetUpDesk.now - callAsked >= 2 else { return }
        callAsked = SetUpDesk.now
        facts.isInACall = await work.callHasSound()
    }

    private func mayPress() async -> Bool {
        guard SetUpMacDoors.isTrusted(way) else { return false }
        return (try? await home()?.setUp().mayHangUp) ?? false
    }

    private static func isTrusted(_ way: SetUpWay) -> Bool {
        if #available(macOS 27.3, *), way.pressing != .pull {
            return AXIsProcessTrustedWithOptions([kAXTrustedCheckOptionTargetBundleIdentifier as String: SetUpWay.pressedApps] as CFDictionary)
        }
        return AXIsProcessTrusted()
    }

    private static func mayHear() -> SetUpFacts.Answer {
        typealias Ask = @convention(c) (CFString, CFDictionary?) -> Int
        guard let tcc = dlopen("/System/Library/PrivateFrameworks/TCC.framework/Versions/A/TCC", RTLD_NOW), let ask = dlsym(tcc, "TCCAccessPreflight") else { return .notAsked }
        return switch unsafeBitCast(ask, to: Ask.self)("kTCCServiceAudioCapture" as CFString, nil) {
        case 0: .yes
        case 1: .no
        default: .notAsked
        }
    }

    private static func callFlags() -> (mac: Bool?, iPhone: Bool?, account: Bool?) {
        guard dlopen("/System/Library/PrivateFrameworks/TelephonyUtilities.framework/TelephonyUtilities", RTLD_NOW) != nil, let source = NSClassFromString("TUCallCapabilities") else { return (nil, nil, nil) }
        func flag(_ name: String) -> Bool? {
            typealias Ask = @convention(c) (AnyClass, Selector) -> Bool
            let selector = NSSelectorFromString(name)
            guard let method = class_getClassMethod(source, selector) else { return nil }
            return unsafeBitCast(method_getImplementation(method), to: Ask.self)(source, selector)
        }
        return (flag("isRelayCallingEnabled"), flag("supportsRelayCalling"), flag("accountsMatchForSecondaryCalling"))
    }

    // MARK: Doing

    func carryOut(_ order: SetUpOrder) {
        switch order {
        case .playCall: play(Self.example)
        case .stopCall: player?.stop()
        case .openBrowser: signIn()
        case .showPlans:
            follow(browser)
            go(to: "\(website)/plans?from=mac")
        case .openPhone:
            follow(way.phoneApp.id)
            phoneWindows = nil
            if let app = NSWorkspace.shared.urlForApplication(withBundleIdentifier: way.phoneApp.id) { NSWorkspace.shared.open(app) }
        case .openAccount:
            follow(SetUpWay.settings)
            go(to: SetUpWay.accountPage)
        case .addSound: addSound()
        case .showPassword: if work.state == .working { bring("com.apple.SecurityAgent") } else { addSound() }
        case .askToHear:
            if question != nil { return bring("com.apple.UserNotificationCenter") }
            listen(seconds: SetUpTour.questionLasts) { [weak self] heard in self?.tell(heard ? .heardMyself(true) : .questionIsOver) }
        case .hearMyself:
            play(Self.hello)
            listen(seconds: 6) { [weak self] in self?.tell(.heardMyself($0)) }
        case let .openList(page):
            follow(SetUpWay.settings)
            go(to: page.address)
        case .askToPress:
            follow(SetUpWay.settings)
            _ = AXIsProcessTrustedWithOptions([Self.asks: true] as CFDictionary)
        case .askForThreeApps: askForThreeApps()
        case .putListAway: putListAway()
        case .comeBack: comeBack()
        case .rememberIPhoneIsOn: SetUpNote.believeTheIPhone(isProven: facts.iPhoneIsProven, in: dataDir)
        case let .keep(wish): SetUpNote.keep(wish, in: dataDir)
        case .openAfterRestart:
            guard SMAppService.mainApp.status != .enabled, (try? SMAppService.mainApp.register()) != nil else { return }
            SetUpNote.opensOnce(true, in: dataDir)
        case .restart: Task { if !(await Self.askForARestart()) { tell(.cannotRestart) } }
        case .getHelp: go(to: "\(website)/calls")
        case .look, .finish: break
        }
    }

    @discardableResult private func go(to address: String) -> Bool { URL(string: address).map { NSWorkspace.shared.open($0) } ?? false }

    private func signIn() {
        Task {
            guard let start = await home()?.startSignIn(), let url = URL(string: start.address), url.scheme == "https" else { return tell(.browser(opened: false)) }
            website = "https://\(url.host() ?? "app.blueboxphone.com")"
            tell(.word(start.word))
            follow(browser)
            tell(.browser(opened: NSWorkspace.shared.open(url)))
        }
    }

    private var browser: String? {
        URL(string: website).flatMap { NSWorkspace.shared.urlForApplication(toOpen: $0) }.flatMap { Bundle(url: $0)?.bundleIdentifier }
    }

    private func addSound() {
        Task {
            guard work.isOffered else { return tell(.sound(.notOffered)) }
            hadSound = work.isThere
            await work.add()
            tell(.sound(work.state == .needsARestart || work.need == .restart ? .needsARestart : work.news))
        }
    }

    private static func askForARestart() async -> Bool {
        await Task.detached {
            let event = NSAppleEventDescriptor(
                eventClass: AEEventClass(kCoreEventClass), eventID: AEEventID(kAEShowRestartDialog), targetDescriptor: NSAppleEventDescriptor(bundleIdentifier: "com.apple.loginwindow"),
                returnID: AEReturnID(kAutoGenerateReturnID), transactionID: AETransactionID(kAnyTransactionID)
            )
            return (try? event.sendEvent(options: [.waitForReply], timeout: 60)) != nil
        }.value
    }

    // MARK: To the front, and away

    private func follow(_ app: String?) {
        (listApp, followed) = (app, nil)
        if let app { keeper.opens(app, isVisible: Self.window(of: app) != nil) }
    }

    private func putListAway() {
        defer { (listApp, followed) = (nil, nil) }
        guard let listApp, [SetUpWay.settings, way.phoneApp.id].contains(listApp), keeper.mayPutAway(listApp) else { return }
        NSRunningApplication.runningApplications(withBundleIdentifier: listApp).first?.hide()
    }

    private func bring(_ app: String) { NSRunningApplication.runningApplications(withBundleIdentifier: app).first?.activate() }

    private func comeBack() {
        NSApp.activate()
        Task {
            try? await Task.sleep(for: .milliseconds(350))
            guard !NSApp.isActive else { return }
            let settings = NSWorkspace.OpenConfiguration()
            settings.activates = true
            _ = try? await NSWorkspace.shared.openApplication(at: Bundle.main.bundleURL, configuration: settings)
        }
    }

    private func listen(seconds: TimeInterval, then: @escaping (Bool) -> Void) {
        asked?.cancel()
        asked = Task {
            let heard = await hearing.check(with: listenerProgram, seconds: seconds)
            if !Task.isCancelled { then(heard) }
        }
    }

    private func askForThreeApps() {
        guard #available(macOS 27.3, *) else { return }
        _ = AXIsProcessTrustedWithOptions([Self.asks: true, kAXTrustedCheckOptionTargetBundleIdentifier as String: SetUpWay.pressedApps] as CFDictionary)
    }

    // MARK: Sound that can be seen

    private func play(_ file: URL?) {
        guard let file, let next = try? AVAudioPlayer(contentsOf: file) else { return }
        next.isMeteringEnabled = true
        next.play()
        player = next
    }

    func hum(at _: Double) -> SetUpHum {
        guard let player, player.isPlaying else { return .quiet }
        player.updateMeters()
        return SetUpHum(bluebox: min(1, pow(10, Double(player.averagePower(forChannel: 0)) / 20) * 3))
    }

    // MARK: Where the other window is

    func mayShow(_ help: SetUpHelp) -> Bool {
        let front = NSWorkspace.shared.frontmostApplication
        return help.mayShow(isInFront: NSApp.isActive, other: front?.activationPolicy == .regular ? front?.bundleIdentifier ?? "" : nil, list: listApp)
    }

    func listFrame() -> CGRect? {
        guard let listApp, let owner = NSRunningApplication.runningApplications(withBundleIdentifier: listApp).first, !owner.isHidden else { return nil }
        if let followed, let frame = Self.frame(of: followed) { return frame }
        followed = Self.windows(of: listApp).first?.id
        return followed.flatMap(Self.frame)
    }

    func questionFrame() -> CGRect? { question.flatMap { _ in Self.question() } }

    private func hasPhoneSettings() -> Bool {
        guard listApp == way.phoneApp.id else { return false }
        let now = Self.windows(of: way.phoneApp.id, wide: 260, high: 120).map(\.id)
        guard let known = phoneWindows else {
            if !now.isEmpty { phoneWindows = Set(now) }
            return false
        }
        guard let new = now.first(where: { !known.contains($0) }) else { return false }
        followed = new
        return true
    }

    private static func question() -> CGRect? {
        let askers = Set(SetUpWay.askers.flatMap { NSRunningApplication.runningApplications(withBundleIdentifier: $0) }.map(\.processIdentifier))
        return askers.isEmpty ? nil : windows().first { askers.contains($0.owner) && $0.frame.width > 200 && $0.frame.height > 100 }?.frame
    }

    private static func window(of app: String) -> CGRect? { windows(of: app).first?.frame }

    private static func windows(of app: String, wide: Double = 300, high: Double = 200) -> [Seen] {
        guard let owner = NSRunningApplication.runningApplications(withBundleIdentifier: app).first else { return [] }
        return windows().filter { $0.owner == owner.processIdentifier && $0.layer == 0 && $0.frame.width > wide && $0.frame.height > high }
    }

    private struct Seen {
        let id: CGWindowID
        let owner: Int32
        let layer: Int
        let frame: CGRect
    }

    private static func windows() -> [Seen] {
        let all = CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements], kCGNullWindowID) as? [[String: Any]] ?? []
        return all.compactMap { one in
            guard let id = one[kCGWindowNumber as String] as? CGWindowID, let owner = one[kCGWindowOwnerPID as String] as? Int32, let layer = one[kCGWindowLayer as String] as? Int, let frame = bounds(of: one) else { return nil }
            return Seen(id: id, owner: owner, layer: layer, frame: frame)
        }
    }

    private static func frame(of window: CGWindowID) -> CGRect? {
        var list = [UnsafeRawPointer(bitPattern: UInt(window))]
        guard let ids = CFArrayCreate(nil, &list, 1, nil), let seen = (CGWindowListCreateDescriptionFromArray(ids) as? [[String: Any]])?.first, seen[kCGWindowIsOnscreen as String] as? Bool == true else { return nil }
        return bounds(of: seen)
    }

    private static func bounds(of window: [String: Any]) -> CGRect? {
        (window[kCGWindowBounds as String] as? NSDictionary).flatMap { CGRect(dictionaryRepresentation: $0) }
    }
}
