// spec/mac/index.md, "Story: Ask for a call from wherever I am"
import AppKit
import BlueboxKit
import Observation
import SwiftUI

/// A window without a frame that keeps its size. Only the glass in it moves. It never takes the front away from another app.
@MainActor
final class FloatingWindow: NSObject, NSWindowDelegate {
    private final class Panel: NSPanel {
        var mayWrite = false
        override var canBecomeKey: Bool { mayWrite }
        override var canBecomeMain: Bool { false }
    }

    /// The first click already presses, although the window is not in front.
    private final class Host<Content: View>: NSHostingView<Content> {
        override func acceptsFirstMouse(for _: NSEvent?) -> Bool { true }
        required init(rootView: Content) {
            super.init(rootView: rootView)
            sizingOptions = []
        }

        @available(*, unavailable) required init?(coder _: NSCoder) { nil }
    }

    private let desk: Desk
    private let isAway: Bool
    private let panel: Panel
    private var goes: Task<Void, Never>?

    static let wide = 760.0

    init(_ desk: Desk, isAway: Bool = false, view: (_ screenHeight: Double) -> some View) {
        (self.desk, self.isAway) = (desk, isAway)
        panel = Panel(contentRect: .zero, styleMask: [.borderless, .nonactivatingPanel], backing: .buffered, defer: true)
        super.init()
        panel.isOpaque = false
        panel.backgroundColor = .clear
        panel.hasShadow = false
        panel.level = .floating
        panel.hidesOnDeactivate = false
        panel.isReleasedWhenClosed = false
        // Command H hides the window. Whoever is on the phone still needs the red button.
        panel.canHide = false
        panel.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary, .ignoresCycle, .stationary]
        panel.animationBehavior = .none
        panel.title = "Bluebox"
        panel.delegate = self
        let screen = NSScreen.main ?? NSScreen.screens.first
        panel.contentView = Host(rootView: AnyView(view(screen.map { Double($0.frame.height) } ?? 900)))
        follow()
    }

    private func follow() {
        let (shape, isWide) = withObservationTracking { (desk.floating, desk.isPillWide) } onChange: { [weak self] in
            Task { @MainActor in self?.follow() }
        }
        show(shape, mayWrite: shape == .panel || shape == .pill && isWide)
    }

    private func show(_ shape: Floating, mayWrite: Bool) {
        goes?.cancel()
        panel.mayWrite = mayWrite
        guard shape != .nothing else {
            panel.ignoresMouseEvents = true
            goes = Task {
                try? await Task.sleep(for: .milliseconds(420))
                if !Task.isCancelled { panel.orderOut(nil) }
            }
            return
        }
        panel.ignoresMouseEvents = false
        if !panel.isVisible { place() }
        if mayWrite, !isAway { panel.makeKeyAndOrderFront(nil) } else {
            if panel.isKeyWindow { panel.resignKey() }
            panel.orderFrontRegardless()
        }
    }

    private func place() {
        guard let screen = NSScreen.main ?? NSScreen.screens.first else { return }
        let high = min(screen.frame.height, 980)
        let frame = NSRect(x: screen.frame.midX - FloatingWindow.wide / 2, y: screen.frame.maxY - high, width: FloatingWindow.wide, height: high)
        panel.setFrame(isAway ? frame.offsetBy(dx: -30000, dy: -30000) : frame, display: false)
    }

    /// Somebody clicked elsewhere. What was written stays for the next time.
    func windowDidResignKey(_: Notification) { desk.panelLostTheKeys() }
}
