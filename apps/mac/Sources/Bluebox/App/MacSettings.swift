// spec/mac/index.md, "Story: See and manage everything without the website / What belongs to this Mac stays on this Mac"
import AppKit
import BlueboxKit
import Observation
import ServiceManagement

/// What a person chose on this Mac. It lies beside the wish, readable only for them.
@MainActor
@Observable
final class MacSettings {
    private(set) var shortcut: Shortcut
    /// Another app holds the keys, so they would do nothing here.
    private(set) var isShortcutTaken = false
    private(set) var spareShortcut: Shortcut?
    private(set) var startsWithTheMac: Bool
    var isLoud: Bool { didSet { remember { $0.isQuiet = isLoud ? nil : true } } }
    let phoneName: String

    @ObservationIgnored var press: @MainActor () -> Void = {}
    @ObservationIgnored private let dataDir: URL?
    let isPretending: Bool
    @ObservationIgnored private var hotKey: GlobalShortcut?

    init(dataDir: URL?, isPretending: Bool) {
        (self.dataDir, self.isPretending) = (dataDir, isPretending)
        let notebook = dataDir.map(Notebook.read) ?? Notebook()
        shortcut = notebook.shortcut ?? .usual
        isLoud = notebook.isQuiet != true
        startsWithTheMac = !isPretending && SMAppService.mainApp.status == .enabled
        phoneName = isPretending ? "Rose's iPhone" : "Your iPhone"
    }

    private func remember(_ change: (inout Notebook) -> Void) {
        guard let dataDir else { return }
        var notebook = Notebook.read(from: dataDir)
        change(&notebook)
        try? notebook.write(to: dataDir)
    }

    // MARK: The shortcut

    func setShortcut(_ next: Shortcut) {
        shortcut = next
        remember { $0.shortcut = next == .usual ? nil : next }
        hotKey = nil
        isShortcutTaken = !GlobalShortcut.isFree(next)
        spareShortcut = isShortcutTaken ? Shortcut.spare(for: next, isFree: GlobalShortcut.isFree) : nil
        hotKey = GlobalShortcut(next) { [weak self] in self?.press() }
    }

    func pauseShortcut() { hotKey = nil }

    // MARK: Start with this Mac

    func setStartsWithTheMac(_ wanted: Bool) {
        if isPretending { return startsWithTheMac = wanted }
        do {
            if wanted { try SMAppService.mainApp.register() } else { try SMAppService.mainApp.unregister() }
        } catch {
            SMAppService.openSystemSettingsLoginItems()
        }
        if SMAppService.mainApp.status == .requiresApproval { SMAppService.openSystemSettingsLoginItems() }
        startsWithTheMac = SMAppService.mainApp.status == .enabled
    }
}
