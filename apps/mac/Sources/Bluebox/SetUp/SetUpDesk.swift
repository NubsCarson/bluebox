// spec/mac/index.md, "Story: Get this Mac ready without Terminal"
import AppKit
import BlueboxKit
import Observation
import SwiftUI

@MainActor
protocol SetUpDoors: AnyObject {
    var way: SetUpWay { get }
    var macName: String { get }
    var hasExample: Bool { get }
    var canSpeak: Bool { get }
    var shortcut: String { get }
    var tell: (SetUpNews) -> Void { get set }

    func look(at step: SetUpStep?) async -> SetUpFacts
    func carryOut(_ order: SetUpOrder)
    func hum(at time: Double) -> SetUpHum
    func mayShow(_ help: SetUpHelp) -> Bool
    func listFrame() -> CGRect?
    func questionFrame() -> CGRect?
}

@MainActor
@Observable
final class SetUpDesk {
    private(set) var tour: SetUpTour
    private(set) var isMoving = true
    private var hasSeenThePhone = false
    @ObservationIgnored let doors: any SetUpDoors
    @ObservationIgnored var onEnd: (SetUpEnd) -> Void = { _ in }
    @ObservationIgnored var iconOnTheScreen: (() -> CGRect?)?
    @ObservationIgnored private var loop: Task<Void, Never>?
    @ObservationIgnored private var lastLook = 0.0
    @ObservationIgnored private var isLooking = false

    init(wish: String?, facts: SetUpFacts, doors: any SetUpDoors) {
        self.doors = doors
        tour = SetUpTour(wish: wish, facts: facts, way: doors.way, hasExample: doors.hasExample, at: Self.now)
        doors.tell = { [weak self] in self?.hear($0) }
    }

    static var now: Double { Date.now.timeIntervalSinceReferenceDate }

    var scale: Double { min(1.5, max(1, NSFont.preferredFont(forTextStyle: .body).pointSize / 13)) }

    var wish: String {
        get { tour.wish }
        set { tour.wish = newValue }
    }

    var setting: SetUpWords.Setting {
        SetUpWords.Setting(tour, macName: doors.macName, canSpeak: doors.canSpeak, shortcut: doors.shortcut, hasSeenThePhone: hasSeenThePhone)
    }

    func press(_ press: SetUpPress) { change { $0.press(press, at: Self.now) } }
    func hear(_ news: SetUpNews) { change { $0.hear(news, at: Self.now) } }

    func start() {
        guard loop == nil else { return }
        loop = Task { [weak self] in
            while !Task.isCancelled {
                guard let self else { return }
                turn()
                try? await Task.sleep(for: .milliseconds(100))
            }
        }
    }

    func stop() {
        loop?.cancel()
        loop = nil
    }

    private func turn() {
        change { $0.pass(at: Self.now) }
        if tour.scene.step != nil || tour.card == .back, Self.now - lastLook >= 0.5 { look() }
        let hasSeen = tour.phone.hasRun(at: Self.now)
        if hasSeen != hasSeenThePhone { hasSeenThePhone = hasSeen }
        rest()
    }

    private func rest() {
        let moves = tour.isMoving(at: Self.now)
        if moves != isMoving { isMoving = moves }
    }

    private func look() {
        guard !isLooking else { return }
        (isLooking, lastLook) = (true, Self.now)
        Task {
            let facts = await doors.look(at: tour.scene.step)
            isLooking = false
            change { $0.see(facts, at: Self.now) }
        }
    }

    private func change(_ work: (inout SetUpTour) -> [SetUpOrder]) {
        var next = tour
        let orders = work(&next)
        if next != tour {
            let isNew = next.page != tour.page || next.card != tour.card
            tour = next
            rest()
            if isNew { announce() }
        }
        for order in orders {
            if case let .finish(end) = order {
                stop()
                onEnd(end)
            } else if order == .look {
                look()
            } else {
                doors.carryOut(order)
            }
        }
    }

    private func announce() {
        let words = if let card = tour.card {
            [SetUpHelpWords.of(card, SetUpHelpWords.Setting(tour, side: .corner, at: Self.now))].flatMap { [$0.head, $0.text] }
        } else {
            [SetUpWords.of(tour.page, setting)].flatMap { [$0.head, $0.text] }
        }
        AccessibilityNotification.Announcement(SetUpWords.plain(words.compactMap { $0 }.joined(separator: " "))).post()
    }
}

struct SetUpView: View {
    @Bindable var desk: SetUpDesk

    var body: some View {
        SetUpScreen(tour: desk.tour, setting: desk.setting, wish: $desk.wish, isMoving: desk.isMoving, hum: { [doors = desk.doors] in doors.hum(at: $0) }, press: { desk.press($0) })
            .background { SetUpPlaceOfTheIcon(desk: desk) }
            .environment(\.setUpScale, desk.scale)
            .ignoresSafeArea()
    }
}

private struct SetUpPlaceOfTheIcon: NSViewRepresentable {
    let desk: SetUpDesk

    func makeNSView(context _: Context) -> NSView {
        let view = NSView()
        desk.iconOnTheScreen = { [weak view, weak desk] in
            guard let view, let desk, let window = view.window, window.isVisible, window.occlusionState.contains(.visible) else { return nil }
            let layout = SetUpLayout(view.bounds.size, scale: desk.scale)
            guard layout.showsPicture, desk.tour.page.picture == .pressingList else { return nil }
            let (icon, plate) = (SetUpLayout.draggedIcon, layout.plate)
            let inside = CGRect(x: plate.minX + icon.minX * layout.pictureScale, y: view.bounds.height - plate.minY - icon.maxY * layout.pictureScale, width: icon.width * layout.pictureScale, height: icon.height * layout.pictureScale)
            return window.convertToScreen(view.convert(inside, to: nil))
        }
        return view
    }

    func updateNSView(_: NSView, context _: Context) {}
}

@MainActor
final class SetUp {
    let desk: SetUpDesk
    private let helper: SetUpHelperDesk

    init(wish: String?, facts: SetUpFacts, doors: any SetUpDoors, isHidden: Bool = false, onEnd: @escaping (SetUpEnd) -> Void) {
        desk = SetUpDesk(wish: wish, facts: facts, doors: doors)
        helper = SetUpHelperDesk(desk, isHidden: isHidden)
        desk.onEnd = { [weak self] end in
            self?.helper.stop()
            onEnd(end)
        }
    }

    static func open(wish: String?, doors: any SetUpDoors, isHidden: Bool = false, onEnd: @escaping (SetUpEnd) -> Void) async -> SetUp? {
        let facts = await doors.look(at: nil)
        if facts.openStep == nil { return nil }
        let setUp = SetUp(wish: wish, facts: facts, doors: doors, isHidden: isHidden, onEnd: onEnd)
        setUp.start()
        return setUp
    }

    var view: some View { SetUpView(desk: desk) }

    func start() {
        desk.start()
        helper.watch()
    }

    func close() {
        desk.stop()
        helper.stop()
    }
}
