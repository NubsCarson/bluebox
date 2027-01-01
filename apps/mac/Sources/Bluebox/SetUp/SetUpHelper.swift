// spec/mac/index.md, "Story: Get this Mac ready without Terminal"
import AppKit
import BlueboxKit
import SwiftUI

final class SetUpPanel: NSPanel {
    var onEscape: () -> Void = {}

    init() {
        super.init(contentRect: .zero, styleMask: [.borderless, .nonactivatingPanel], backing: .buffered, defer: true)
        level = .floating
        isOpaque = false
        backgroundColor = .clear
        hasShadow = false
        hidesOnDeactivate = false
        isReleasedWhenClosed = false
        becomesKeyOnlyIfNeeded = true
        animationBehavior = .none
        collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary, .ignoresCycle]
        appearance = NSAppearance(named: .darkAqua)
    }

    override var canBecomeKey: Bool { true }
    override var canBecomeMain: Bool { false }
    override func cancelOperation(_: Any?) { onEscape() }
}

private final class SetUpPanelHost: NSHostingView<AnyView> {
    override func acceptsFirstMouse(for _: NSEvent?) -> Bool { true }
}

@MainActor
final class SetUpHelperDesk {
    static let room = 28.0

    private let desk: SetUpDesk
    private let panel = SetUpPanel()
    private let host = SetUpPanelHost(rootView: AnyView(EmptyView()))
    private let flight = SetUpFlight()
    private var shown: Shown?
    private var place: SetUpPlace?
    private var lastFrame: CGRect?
    private var movedAt = 0.0
    private var icon = CGRect.zero
    private var height = 0.0
    private var watching: Task<Void, Never>?
    private let isHidden: Bool

    private struct Shown: Equatable {
        var tour: SetUpTour
        var place: SetUpPlace
        var hidesTheIcon: Bool
    }

    private struct Target { let frame: CGRect? }

    init(_ desk: SetUpDesk, isHidden: Bool = false) {
        (self.desk, self.isHidden) = (desk, isHidden)
        panel.contentView = host
        panel.onEscape = { [desk] in desk.press(.later) }
    }

    func watch() {
        guard watching == nil else { return }
        watching = Task { [weak self] in
            while !Task.isCancelled {
                guard let self else { return }
                follow()
                try? await Task.sleep(for: .milliseconds(shown == nil ? 100 : 66))
            }
        }
    }

    func stop() {
        watching?.cancel()
        watching = nil
        hide()
    }

    // MARK: Beside the other window

    private func follow() {
        let tour = desk.tour
        guard let help = tour.card, desk.doors.mayShow(help), let screens = Screens(), let target = target(for: help) else { return hide() }
        let now = SetUpDesk.now
        if let lastFrame, let frame = target.frame, frame != lastFrame, help != .done { movedAt = now }
        lastFrame = target.frame
        if now - movedAt < 0.25 { return fade(to: 0, 0.09) }
        let screen = target.frame == nil && help == .back ? screens.withTheMouse : screens.around(target.frame)
        let scale = desk.scale
        height = cardHeight(tour, side: place?.side ?? .right, scale: scale)
        let size = CGSize(width: SetUpCard.width(scale), height: height)
        let next = help == .back ? SetUpPlace.corner(of: screen, size: size) : help.isBesideAQuestion ? SetUpPlace.near(target.frame, on: screen, size: size) : SetUpPlace.beside(target.frame, on: screen, size: size)
        let isNew = shown == nil
        if isNew, help == .pull, let from = desk.iconOnTheScreen?(), !isStill { flight.prepare(from: from, isHidden: isHidden) }
        draw(Shown(tour: tour, place: next, hidesTheIcon: flight.isInTheAir))
        put(next, height: screens.height)
        if isNew, flight.isInTheAir { flight.go { [weak self] in self?.iconOnTheScreen } landed: { [weak self] in self?.follow() } }
    }

    private func target(for help: SetUpHelp) -> Target? {
        if help == .back { return Target(frame: nil) }
        if help.isBesideAQuestion { return desk.doors.questionFrame().map { Target(frame: $0) } ?? (help == .asked ? desk.doors.listFrame().map { Target(frame: $0) } : Target(frame: nil)) }
        return desk.doors.listFrame().map { Target(frame: $0) } ?? (help == .done ? Target(frame: lastFrame) : nil)
    }

    private func cardHeight(_ tour: SetUpTour, side: SetUpPlace.Side, scale: Double) -> Double {
        if let shown, shown.tour.card == tour.card, shown.tour.helpSince == tour.helpSince, height > 0, SetUpDesk.now - tour.helpSince > 1 { return height }
        let still = SetUpCard(tour: tour, side: side).environment(\.setUpStill, true).environment(\.setUpNow, SetUpDesk.now).environment(\.setUpDrawn, true).environment(\.setUpScale, scale)
        return NSHostingView(rootView: still).fittingSize.height
    }

    private func draw(_ next: Shown) {
        guard next != shown else { return }
        shown = next
        let stage = SetUpStage(
            tour: next.tour, place: next.place, hidesTheIcon: next.hidesTheIcon, press: { [desk] in desk.press($0) },
            dropped: { [weak self] in self?.dropped(at: $0, wasTaken: $1) }, iconMoved: { [weak self] in self?.icon = $0 }
        )
        host.rootView = AnyView(stage.environment(\.setUpScale, desk.scale).padding(Self.room).frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading))
    }

    private func dropped(at point: CGPoint, wasTaken: Bool) {
        guard let height = NSScreen.screens.first?.frame.height else { return }
        desk.hear(.dropped(SetUpNews.Drop(at: CGPoint(x: point.x, y: height - point.y), wasTaken: wasTaken, window: desk.doors.listFrame())))
    }

    private var iconOnTheScreen: CGRect? {
        icon == .zero ? nil : CGRect(x: panel.frame.minX + icon.minX, y: panel.frame.maxY - icon.maxY, width: icon.width, height: icon.height)
    }

    private func put(_ next: SetUpPlace, height screenHeight: Double) {
        let whole = next.withTie
        let isGrowing = SetUpDesk.now - desk.tour.helpSince < SetUpSpring.snappy.length + 0.1
        let high = max(whole.height, isGrowing ? panel.frame.height - 2 * Self.room : 0, SetUpTie.high)
        let frame = SetUpPlace.flipped(CGRect(x: whole.minX, y: whole.minY, width: whole.width, height: high).insetBy(dx: -Self.room, dy: -Self.room), height: screenHeight)
        if panel.frame != frame { panel.setFrame(frame, display: true) }
        place = next
        if !panel.isVisible {
            panel.alphaValue = 0
            panel.orderFrontRegardless()
        }
        fade(to: 1, 0.2)
    }

    private var isStill: Bool { NSWorkspace.shared.accessibilityDisplayShouldReduceMotion }
    private var wanted = 0.0

    private func fade(to share: Double, _ seconds: Double) {
        guard share != wanted else { return }
        wanted = share
        NSAnimationContext.runAnimationGroup { $0.duration = isStill ? 0 : seconds; panel.animator().alphaValue = isHidden ? 0 : share }
    }

    private func hide() {
        guard shown != nil else { return }
        (shown, place, lastFrame, icon, wanted) = (nil, nil, nil, .zero, 0)
        flight.stop()
        NSAnimationContext.runAnimationGroup { change in
            change.duration = isStill ? 0 : 0.16
            panel.animator().alphaValue = 0
        } completionHandler: { [weak self] in MainActor.assumeIsolated { if self?.shown == nil { self?.panel.orderOut(nil) } } }
    }

    private struct Screens {
        let height: Double
        let all: [CGRect]
        let main: CGRect
        let withTheMouse: CGRect

        @MainActor init?() {
            guard let first = NSScreen.screens.first else { return nil }
            let height = first.frame.height
            self.height = height
            all = NSScreen.screens.map { SetUpPlace.flipped($0.visibleFrame, height: height) }
            main = SetUpPlace.flipped((NSScreen.main ?? first).visibleFrame, height: height)
            let mouse = NSEvent.mouseLocation
            withTheMouse = SetUpPlace.flipped((NSScreen.screens.first { $0.frame.contains(mouse) } ?? first).visibleFrame, height: height)
        }

        func around(_ frame: CGRect?) -> CGRect {
            guard let frame else { return main }
            return all.max { $0.intersection(frame).size.area < $1.intersection(frame).size.area } ?? main
        }
    }
}

private extension CGSize {
    var area: Double { width * height }
}

// MARK: The icon flies from the big window into the small one

@MainActor
final class SetUpFlight {
    private let panel = SetUpPanel()
    private let picture = NSImageView()
    private var task: Task<Void, Never>?
    private var from = CGRect.zero
    private(set) var isInTheAir = false

    init() {
        panel.level = .statusBar
        panel.ignoresMouseEvents = true
        picture.imageScaling = .scaleProportionallyUpOrDown
        panel.contentView = picture
    }

    static func share(_ time: Double) -> Double { SetUpSpring.snappy.value(after: time) }

    static func between(_ from: CGRect, _ to: CGRect, _ time: Double) -> CGRect {
        let share = share(time)
        let side = from.width + (to.width - from.width) * share
        let lift = 46 * sin(.pi * min(1, max(0, share)))
        return CGRect(x: from.midX + (to.midX - from.midX) * share - side / 2, y: from.midY + (to.midY - from.midY) * share - side / 2 + lift, width: side, height: side)
    }

    func prepare(from: CGRect, isHidden: Bool) {
        stop()
        (self.from, isInTheAir) = (from, true)
        picture.image = SetUpAppIcon.image
        move(to: from)
        panel.alphaValue = isHidden ? 0 : 1
        panel.orderFrontRegardless()
    }

    func go(to: @escaping () -> CGRect?, landed: @escaping () -> Void) {
        task = Task { [weak self] in
            let start = SetUpDesk.now
            while !Task.isCancelled, SetUpDesk.now - start < SetUpSpring.snappy.length * 0.8 {
                guard let self else { return }
                if let to = to() { move(to: Self.between(from, to, SetUpDesk.now - start)) }
                try? await Task.sleep(for: .milliseconds(8))
            }
            self?.stop()
            landed()
        }
    }

    func stop() {
        task?.cancel()
        (task, isInTheAir) = (nil, false)
        panel.orderOut(nil)
    }

    private func move(to frame: CGRect) {
        let side = frame.width / SetUpAppIcon.filled
        panel.setFrame(CGRect(x: frame.midX - side / 2, y: frame.midY - side / 2, width: side, height: side), display: true)
    }
}
