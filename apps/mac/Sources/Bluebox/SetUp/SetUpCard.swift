// spec/mac/index.md, "Story: Get this Mac ready without Terminal"
import AppKit
import BlueboxKit
import SwiftUI

struct SetUpCard: View {
    let tour: SetUpTour
    let side: SetUpPlace.Side
    var hidesTheIcon = false
    var press: (SetUpPress) -> Void = { _ in }
    var dropped: (CGPoint, Bool) -> Void = { _, _ in }
    var iconMoved: (CGRect) -> Void = { _ in }
    @State private var poked: Double?
    @Environment(\.setUpIsStill) private var isStill
    @Environment(\.setUpDrawn) private var isDrawn
    @Environment(\.setUpScale) private var scale

    static func width(_ scale: Double) -> Double { SetUpPlace.width * min(scale, 1.25) }

    var body: some View {
        SetUpMoving { now in
            let time = isStill ? 9 : now - tour.helpSince
            SetUpGrow(share: tour.helpBefore == nil ? 1 : SetUpSpring.snappy.value(after: time)) {
                if let help = tour.card { content(help, now).modifier(SetUpComing(share: tour.helpBefore == nil ? 1 : SetUpMotion.coming(after: time))) }
                if let before = tour.helpBefore, time < SetUpSpring.snappy.length { content(before, now).opacity(SetUpMotion.leaving(after: time)).allowsHitTesting(false).accessibilityHidden(true) }
            }
            .frame(width: Self.width(scale), alignment: .topLeading)
            .clipShape(RoundedRectangle(cornerRadius: 26, style: .continuous))
            .setUpGlass(26, dark: true)
            .offset(x: shake(now))
        }
        .environment(\.colorScheme, .dark)
        .environment(\.setUpScale, min(scale, 1.25))
    }

    private func shake(_ now: Double) -> Double {
        guard let shook = tour.shookAt, now > shook, now - shook < 0.6, !isStill else { return 0 }
        return 9 * sin((now - shook) * 34) * exp(-6 * (now - shook))
    }

    // MARK: Words

    private func content(_ help: SetUpHelp, _ now: Double) -> some View {
        let words = SetUpHelpWords.of(help, SetUpHelpWords.Setting(tour, side: side, at: now))
        return VStack(alignment: .leading, spacing: 0) {
            HStack(alignment: .center, spacing: 13) {
                if help == .back || help == .done && !endsInTheRow { SetUpRoundTick(side: 32, share: help == .done ? tickShare(now) : 1) }
                if side == .below, help.isBesideAQuestion { arrow("arrow.up", now).frame(width: 20) }
                SetUpRich.text(words.head, weight: .heavy).setUpHeadline(20 * min(scale, 1.25)).foregroundStyle(SetUpInk.text).fixedSize(horizontal: false, vertical: true).accessibilityAddTraits(.isHeader).setUpMark("helper head")
                Spacer(minLength: 0)
            }
            sketch(help, now)
            if let text = words.text { SetUpRich.text(text).setUpText(14.5).lineSpacing(3).foregroundStyle(SetUpInk.soft).fixedSize(horizontal: false, vertical: true).setUpMark("helper text").padding(.top, 12) }
            if help.isPlus { clicks(help).padding(.top, 16) }
            if let main = words.main { Button(main.words) { press(main.press) }.buttonStyle(SetUpMainKey()).setUpMark("helper button", .button).padding(.top, 16) }
            if !words.quiet.isEmpty { row(words.quiet).padding(.top, 14) }
        }
        .padding(.horizontal, 20)
        .padding(.top, 20)
        .padding(.bottom, words.quiet.isEmpty ? 20 : 12)
        .frame(width: Self.width(scale), alignment: .topLeading)
    }

    private func row(_ quiet: [SetUpWords.Button]) -> some View {
        HStack(spacing: 4) {
            ForEach(quiet, id: \.press) { button in
                if button.press == .later, quiet.count > 1 { Spacer(minLength: 0) }
                Button(button.words) { press(button.press) }
                    .buttonStyle(SetUpWordKey(isStrong: button.press == quiet.first?.press && button.press != .later))
                    .setUpMark("helper \(button.words)", .button)
            }
        }
        .padding(.leading, -10)
        .padding(.trailing, -10)
    }

    private func clicks(_ help: SetUpHelp) -> some View {
        let all: [SetUpHelp] = [.plus1, .plus2, .plus3, .plus4]
        return HStack(spacing: 7) { ForEach(all, id: \.self) { one in Capsule().fill(one == help ? SetUpInk.blue : SetUpInk.strongFill).frame(width: one == help ? 22 : 8, height: 8) } }.accessibilityHidden(true)
    }

    // MARK: What stands under the headline

    private static let family: [SetUpHelp] = [.pull, .almost, .dropped, .flip, .hearing]
    private var endsInTheRow: Bool { tour.helpBefore.map(Self.family.contains) ?? false }

    @ViewBuilder private func sketch(_ help: SetUpHelp, _ now: Double) -> some View {
        switch help {
        case .pull, .almost: grip(now).padding(.top, 15)
        case .dropped: icon(now, finger: isStill ? 1 : SetUpMotion.between(now - tour.helpSince, 0.12, 0.42), tick: 0).padding(.top, 15)
        case .done where endsInTheRow: icon(now, finger: tour.helpBefore == .dropped ? 1 : 0, tick: tickShare(now)).padding(.top, 15)
        case .flip, .hearing: pointer(now).padding(.top, 15)
        case .phoneMenu: menu(now).padding(.top, 15)
        default: EmptyView()
        }
    }

    private func tickShare(_ now: Double) -> Double { isStill ? 1 : min(1, max(0, SetUpSpring.snappy.value(after: now - tour.helpSince - 0.12))) }

    private func plate(@ViewBuilder _ content: () -> some View) -> some View {
        HStack(spacing: 14) { content() }
            .padding(.horizontal, 17)
            .frame(maxWidth: .infinity, minHeight: 84, maxHeight: 84, alignment: .leading)
            .background { RoundedRectangle(cornerRadius: 18, style: .continuous).fill(.white.opacity(0.09)) }
    }

    private func grip(_ now: Double) -> some View {
        let breath = isStill ? 1 : 1 + 0.04 * SetUpLoop.breath(now, 2)
        return plate {
            if side == .right { arrows("chevron.left", now, isBack: true) }
            draggedIcon.scaleEffect(breath)
            Text("Bluebox").setUpText(17, .semibold).foregroundStyle(SetUpInk.text)
            Spacer(minLength: 0)
            if side == .left { arrows("chevron.right", now, isBack: false) }
            if side == .below { arrow("chevron.up", now) }
        }
        .overlay { RoundedRectangle(cornerRadius: 18, style: .continuous).strokeBorder(.white.opacity(0.24), style: StrokeStyle(lineWidth: 1.2, dash: [5, 5])) }
        .overlay { if !isDrawn { SetUpGrip(dropped: dropped) } }
        .setUpMark("helper grip", .picture)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("Bluebox")
        .accessibilityAction { press(.withoutPulling) }
    }

    private var draggedIcon: some View {
        SetUpAppIcon(side: 52)
            .opacity(hidesTheIcon ? 0 : 1)
            .onGeometryChange(for: CGRect.self) { (room: GeometryProxy) -> CGRect in room.frame(in: .global) } action: { (place: CGRect) in iconMoved(place) }
    }

    private func icon(_ now: Double, finger: Double, tick: Double) -> some View {
        plate {
            ZStack {
                SetUpAppIcon(side: 52).opacity(1 - max(finger, tick)).scaleEffect(1 - 0.25 * max(finger, tick))
                Image(systemName: "touchid").font(.system(size: 46)).foregroundStyle(SetUpInk.blue).scaleEffect(0.6 + 0.4 * finger).opacity(finger * (1 - min(1, tick * 2)))
                SetUpRoundTick(side: 52, share: tick)
            }
            .frame(width: 52, height: 52)
            Text("Bluebox").setUpText(17, .semibold).foregroundStyle(SetUpInk.text)
            Spacer(minLength: 0)
            Image(systemName: "keyboard").font(.system(size: 25)).foregroundStyle(SetUpInk.faint).opacity(finger * (1 - tick))
        }
        .setUpMark("helper finger", .picture)
        .accessibilityHidden(true)
    }

    private func leap(_ now: Double) -> Double {
        guard let poked, now > poked, now - poked < 0.8 else { return 0 }
        let since = now - poked
        return 16 * abs(sin(since * 11)) * exp(-3.2 * since)
    }

    private func pointer(_ now: Double) -> some View {
        let jump = leap(now)
        return plate {
            if side == .right { arrows("chevron.left", now, isBack: true).offset(x: -jump) }
            SetUpAppIcon(side: 42)
            Text("Bluebox").setUpText(17, .semibold).foregroundStyle(SetUpInk.text)
            Spacer(minLength: 0)
            if side == .left { arrows("chevron.right", now, isBack: false).offset(x: jump) }
            if side == .below { arrow("chevron.up", now).offset(y: -jump) }
        }
        .contentShape(Rectangle())
        .onTapGesture { poked = Date.now.timeIntervalSinceReferenceDate }
        .setUpMark("helper pointer", .picture)
        .accessibilityHidden(true)
    }

    private func menu(_ now: Double) -> some View {
        let loop = SetUpLoop.at(now - tour.helpSince, every: 4, isStill: isStill || isDrawn, showing: 2.4)
        let open = SetUpMotion.between(loop, 0.7, 0.95) - SetUpMotion.between(loop, 3.6, 3.9)
        let pick = SetUpMotion.between(loop, 1.2, 1.8) - SetUpMotion.between(loop, 3.6, 3.9)
        return ZStack(alignment: .topLeading) {
            SetUpMenuStrip(app: tour.way.phoneApp.name, isAppLit: open > 0.5, scale: 0.8)
            SetUpAt(x: 50, y: 42) { SetUpMenuDrop(rows: ["About \(tour.way.phoneApp.name)", "Settings\u{2026}"], lit: 1, share: pick, scale: 0.8, width: 230) }.opacity(open)
            SetUpHand(isPressed: loop > 0.6 && loop < 0.95 || loop > 1.95 && loop < 2.3, side: 25).offset(x: 84 + 40 * pick, y: 20 + 88 * pick).opacity(isStill ? 0 : 1)
        }
        .frame(maxWidth: .infinity, minHeight: 146, maxHeight: 146, alignment: .topLeading)
        .background(.white.opacity(0.05))
        .clipShape(RoundedRectangle(cornerRadius: 18, style: .continuous))
        .setUpMark("helper menu", .picture)
        .accessibilityHidden(true)
        .allowsHitTesting(false)
    }

    // MARK: Arrows

    private func arrow(_ name: String, _ now: Double) -> some View {
        Image(systemName: name).font(.system(size: 18, weight: .bold)).foregroundStyle(SetUpInk.blue).offset(y: isStill ? 0 : 2.5 - 5 * SetUpLoop.breath(now, 1.4))
    }

    private func arrows(_ name: String, _ now: Double, isBack: Bool) -> some View {
        HStack(spacing: 2) {
            ForEach(0..<3, id: \.self) { at in
                let place = isBack ? 2 - Double(at) : Double(at)
                Image(systemName: name).font(.system(size: 17, weight: .bold)).foregroundStyle(SetUpInk.blue).opacity(isStill ? 0.8 : 0.25 + 0.75 * SetUpLoop.breath(now - place * 0.18, 1.3))
            }
        }
    }
}

struct SetUpGrow: Layout {
    let share: Double

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache _: inout ()) -> CGSize {
        let sizes = subviews.map { $0.sizeThatFits(ProposedViewSize(width: proposal.width, height: nil)) }
        guard let next = sizes.first else { return .zero }
        guard let before = sizes.dropFirst().first else { return next }
        return CGSize(width: next.width, height: before.height + (next.height - before.height) * share)
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache _: inout ()) {
        for one in subviews { one.place(at: bounds.origin, anchor: .topLeading, proposal: ProposedViewSize(width: proposal.width ?? bounds.width, height: nil)) }
    }
}

struct SetUpWordKey: ButtonStyle {
    var isStrong = false
    @State private var isOver = false

    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .setUpText(13.5, .medium)
            .lineLimit(1)
            .fixedSize()
            .foregroundStyle(isOver || isStrong ? SetUpInk.text : SetUpInk.soft)
            .padding(.horizontal, 10)
            .frame(minHeight: 34)
            .background { Capsule().fill(.white.opacity(isOver ? 0.12 : 0)) }
            .opacity(configuration.isPressed ? 0.6 : 1)
            .contentShape(Capsule())
            .onHover { isOver = $0 }
    }
}

struct SetUpTie: View {
    let side: SetUpPlace.Side
    let isDone: Bool
    let since: Double
    @Environment(\.setUpIsStill) private var isStill

    static let high = 86.0

    var body: some View {
        SetUpMoving { now in
            let time = isStill ? 9 : now - since
            let on = SetUpMotion.between(time, 0.05, 0.5)
            let tight = isDone ? min(1.1, SetUpSpring.snappy.value(after: time)) : 0
            Canvas { page, size in
                let (from, to) = side == .right ? (CGPoint(x: size.width, y: 34), CGPoint(x: 0, y: 40)) : (CGPoint(x: 0, y: 34), CGPoint(x: size.width, y: 40))
                let deep = 26 * (1 - tight) + (isStill ? 0 : 3 * sin(now * 1.7) * (1 - tight))
                let path = Path { path in
                    path.move(to: from)
                    path.addQuadCurve(to: to, control: CGPoint(x: size.width / 2, y: 37 + deep))
                }
                .trimmedPath(from: 0, to: isDone ? 1 : max(0.001, on))
                page.drawLayer { layer in
                    layer.addFilter(.blur(radius: 5))
                    layer.stroke(path, with: .color(SetUpInk.line.dark.opacity(0.9)), lineWidth: 4)
                }
                page.stroke(path, with: .color(SetUpInk.line.dark), style: StrokeStyle(lineWidth: 2.2, lineCap: .round))
            }
        }
        .frame(width: SetUpPlace.tie, height: Self.high)
        .allowsHitTesting(false)
        .accessibilityHidden(true)
    }
}

struct SetUpStage: View {
    let tour: SetUpTour
    let place: SetUpPlace
    var hidesTheIcon = false
    var press: (SetUpPress) -> Void = { _ in }
    var dropped: (CGPoint, Bool) -> Void = { _, _ in }
    var iconMoved: (CGRect) -> Void = { _ in }

    var body: some View {
        HStack(alignment: .top, spacing: 0) {
            if place.isTied, place.side == .right { tie }
            SetUpCard(tour: tour, side: place.side, hidesTheIcon: hidesTheIcon, press: press, dropped: dropped, iconMoved: iconMoved)
            if place.isTied, place.side == .left { tie }
        }
    }

    private var tie: some View { SetUpTie(side: place.side, isDone: tour.card == .done, since: tour.card == .done ? tour.helpSince : tour.awaySince) }
}

// MARK: Dragging the app out of the window

struct SetUpGrip: NSViewRepresentable {
    let dropped: (CGPoint, Bool) -> Void

    func makeNSView(context _: Context) -> SetUpGripView { SetUpGripView() }
    func updateNSView(_ view: SetUpGripView, context _: Context) { view.dropped = dropped }
}

final class SetUpGripView: NSView, NSDraggingSource {
    var dropped: (CGPoint, Bool) -> Void = { _, _ in }

    override func acceptsFirstMouse(for _: NSEvent?) -> Bool { true }
    override func resetCursorRects() { addCursorRect(bounds, cursor: .openHand) }
    override var mouseDownCanMoveWindow: Bool { false }
    override func mouseDown(with _: NSEvent) {}

    override func mouseDragged(with event: NSEvent) {
        let side = 66.0
        let point = convert(event.locationInWindow, from: nil)
        let item = NSDraggingItem(pasteboardWriter: Bundle.main.bundleURL as NSURL)
        item.setDraggingFrame(NSRect(x: point.x - side / 2, y: point.y - side / 2, width: side, height: side), contents: SetUpAppIcon.image)
        beginDraggingSession(with: [item], event: event, source: self).animatesToStartingPositionsOnCancelOrFail = true
    }

    func draggingSession(_: NSDraggingSession, sourceOperationMaskFor _: NSDraggingContext) -> NSDragOperation { .copy }
    func draggingSession(_: NSDraggingSession, endedAt point: NSPoint, operation: NSDragOperation) { dropped(point, !operation.isEmpty) }
}
