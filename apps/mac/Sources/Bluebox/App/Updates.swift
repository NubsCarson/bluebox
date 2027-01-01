// spec/mac/updates.md, "Story: Stay fresh without thinking about it"
import AppKit
import BlueboxKit
#if canImport(Sparkle)
import Sparkle

/// A build without the key for updates, such as a trial build, never looks for anything.
@MainActor
final class Updates: NSObject, SPUUpdaterDelegate {
    private var controller: SPUStandardUpdaterController?
    private var goIn: (() -> Void)?
    private var personSaidNow = false
    private var quietSince: Date?
    private var lastTry = Date.distantPast

    var isReady: Bool { goIn != nil }
    var isInside: Bool { controller != nil }

    func start() {
        guard let key = Bundle.main.object(forInfoDictionaryKey: "SUPublicEDKey") as? String, !key.isEmpty else { return }
        controller = SPUStandardUpdaterController(startingUpdater: true, updaterDelegate: self, userDriverDelegate: nil)
    }

    @objc func askNow(_ sender: Any?) { controller?.checkForUpdates(sender) }

    func goInNow() { personSaidNow = true }

    /// Comes at every look at the line. A silent program counts as a line that is not quiet.
    func look(lineIsQuiet: Bool, missionGoesOn: Bool, windowIsOpen: Bool, now: Date = .now) {
        quietSince = lineIsQuiet && !missionGoesOn ? quietSince ?? now : nil
        guard let goIn, now.timeIntervalSince(lastTry) > 60 else { return }
        let quietMinutes = Int(now.timeIntervalSince(quietSince ?? now) / 60)
        let answer = updateAnswer(lineIsQuiet: lineIsQuiet, missionGoesOn: missionGoesOn, personSaidNow: personSaidNow, windowIsOpen: windowIsOpen, quietMinutes: quietMinutes)
        guard answer == .goesInNow else { return }
        lastTry = now
        goIn()
    }

    // MARK: Asked by Sparkle

    func updater(_: SPUUpdater, willInstallUpdateOnQuit _: SUAppcastItem, immediateInstallationBlock handler: @escaping () -> Void) -> Bool {
        goIn = handler
        return true
    }

    func updater(_: SPUUpdater, shouldPostponeRelaunchForUpdate _: SUAppcastItem, untilInvokingBlock handler: @escaping () -> Void) -> Bool {
        goIn = handler
        personSaidNow = true
        return true
    }

    func allowedChannels(for _: SPUUpdater) -> Set<String> {
        UserDefaults.standard.bool(forKey: "early") ? ["early"] : []
    }
}
#else

/// A build for trying out has no updater inside.
@MainActor
final class Updates: NSObject {
    let isReady = false
    let isInside = false

    func start() {}
    func askNow(_: Any?) {}
    func goInNow() {}
    func look(lineIsQuiet _: Bool, missionGoesOn _: Bool, windowIsOpen _: Bool) {}
}
#endif
