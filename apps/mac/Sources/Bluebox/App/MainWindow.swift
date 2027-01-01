// spec/mac/index.md, "Story: Use Bluebox like any other app"
import AppKit
import BlueboxKit
import SwiftUI

/// What every view of the app gets around it, whichever window it lies in.
struct Around<Content: View>: View {
    let dictation: Dictation
    let doors: Doors
    @ViewBuilder let content: Content

    var body: some View {
        content
            .environment(dictation)
            .environment(doors)
            .environment(\.textScale, Around.scale)
            .tint(Ink.blue)
    }

    /// 13 is what macOS uses when nobody changed anything.
    static var scale: Double { LargeText.inATry ?? min(1.9, max(1, NSFont.preferredFont(forTextStyle: .body).pointSize / 13)) }
}

/// So large in a try. Everywhere else the setting of macOS counts.
enum LargeText { nonisolated(unsafe) static var inATry: Double? }

/// macOS pulls every window with a title onto a screen. One that is meant to stay away does not let it.
private final class Frame: NSWindow {
    var isAway = false
    override func constrainFrameRect(_ wanted: NSRect, to screen: NSScreen?) -> NSRect { isAway ? wanted : super.constrainFrameRect(wanted, to: screen) }
}

/// Without the front, only buttons hear the first click. For tries everything has to.
private final class HearsEveryClick<Content: View>: NSHostingView<Content> {
    override func acceptsFirstMouse(for _: NSEvent?) -> Bool { true }
}

@MainActor
final class MainWindow: NSObject, NSWindowDelegate {
    var onClose: () -> Void = {}
    var onOpen: () -> Void = {}
    /// The person can see it, or not any more.
    var onSeen: (Bool) -> Void = { _ in }
    /// A try lies outside of every screen, where macOS says that nobody can see it. So it says itself when something covers it.
    var isCoveredInATry = false { didSet { lookIfItIsSeen() } }
    private var looking: Task<Void, Never>?
    private let window: Frame
    private let isAway: Bool

    nonisolated static let size = NSSize(width: 1180, height: 760)
    nonisolated static let smallest = NSSize(width: 900, height: 560)

    /// `isAway`: far outside of every screen, for pictures and tries that nobody should see.
    init(name: String, isAway: Bool = false) {
        self.isAway = isAway
        window = Frame(contentRect: NSRect(origin: .zero, size: MainWindow.size), styleMask: [.titled, .closable, .miniaturizable, .resizable, .fullSizeContentView], backing: .buffered, defer: false)
        super.init()
        window.title = name
        window.titleVisibility = .hidden
        window.titlebarAppearsTransparent = true
        window.titlebarSeparatorStyle = .none
        // Nothing is in it. It gives the window the round corners and the wide top of macOS 26.
        window.toolbar = NSToolbar()
        window.toolbarStyle = .unified
        window.contentMinSize = MainWindow.smallest
        window.isReleasedWhenClosed = false
        window.tabbingMode = .disallowed
        window.collectionBehavior = [.fullScreenPrimary]
        window.backgroundColor = NSColor(name: nil) { $0.bestMatch(from: [.aqua, .darkAqua]) == .darkAqua ? NSColor(srgbRed: 0.039, green: 0.039, blue: 0.047, alpha: 1) : NSColor(srgbRed: 0.988, green: 0.988, blue: 0.984, alpha: 1) }
        window.delegate = self
        if isAway {
            window.isAway = true
            window.alphaValue = 0
            window.ignoresMouseEvents = true
            window.setFrameOrigin(NSPoint(x: -20000, y: -20000))
        } else {
            window.center()
            window.setFrameAutosaveName(name)
        }
        for name in [NSApplication.didHideNotification, NSApplication.didUnhideNotification] {
            NotificationCenter.default.addObserver(self, selector: #selector(somethingChanged), name: name, object: nil)
        }
    }

    /// Open, not hidden, not in the Dock, on this desktop and not wholly behind something else.
    var isSeen: Bool {
        guard window.isVisible, !window.isMiniaturized, !NSApp.isHidden else { return false }
        return isAway ? !isCoveredInATry : window.occlusionState.contains(.visible)
    }

    @objc private func somethingChanged() { lookIfItIsSeen() }
    func windowDidChangeOcclusionState(_: Notification) { lookIfItIsSeen() }
    func windowDidMiniaturize(_: Notification) { lookIfItIsSeen() }
    func windowDidDeminiaturize(_: Notification) { lookIfItIsSeen() }

    /// Another window that only passes over it takes nothing away.
    private func lookIfItIsSeen() {
        looking?.cancel()
        if isSeen { return onSeen(true) }
        looking = Task {
            try? await Task.sleep(for: .milliseconds(300))
            if !Task.isCancelled { onSeen(isSeen) }
        }
    }

    var isOnAScreen: Bool { window.screen != nil }
    /// For windows that lie around it.
    var itself: NSWindow { window }

    var isOpen: Bool { window.isVisible }
    var isInFront: Bool { window.isKeyWindow && NSApp.isActive }

    func put(_ view: some View) {
        let host = isAway ? HearsEveryClick(rootView: view) : NSHostingView(rootView: view)
        host.sizingOptions = []
        window.contentView = host
    }

    func open() {
        if isAway {
            window.orderFrontRegardless()
            if isOnAScreen { window.orderOut(nil) }
        } else {
            NSApp.setActivationPolicy(.regular)
            window.makeKeyAndOrderFront(nil)
            NSApp.activate()
        }
        onOpen()
        // macOS needs a moment to say whether anybody can see it.
        looking?.cancel()
        looking = Task {
            try? await Task.sleep(for: .seconds(1))
            if !Task.isCancelled { onSeen(isSeen) }
        }
    }

    func openBehindOthers() {
        window.orderBack(nil)
        onOpen()
    }

    func close() { window.performClose(nil) }

    func ask(_ question: NSAlert) async -> NSApplication.ModalResponse {
        if let before = window.attachedSheet { window.endSheet(before, returnCode: .cancel) }
        return await question.beginSheetModal(for: window)
    }

    func windowWillClose(_: Notification) {
        if !isAway { NSApp.setActivationPolicy(.accessory) }
        onClose()
    }

    func picture() -> Data? {
        guard let view = window.contentView, let place = view.bitmapImageRepForCachingDisplay(in: view.bounds) else { return nil }
        view.cacheDisplay(in: view.bounds, to: place)
        return place.representation(using: .png, properties: [:])
    }
}
