// spec/mac/index.md, "Story: Get this Mac ready without Terminal"
import AppKit
import BlueboxKit
import SwiftUI

@MainActor
final class SetUpPretendDoors: SetUpDoors {
    private(set) var mac: SetUpPretendMac
    var tell: (SetUpNews) -> Void = { _ in }
    var onChange: () -> Void = {}
    var onComeBack: () -> Void = {}
    var frame: (SetUpPretendMac.Window) -> CGRect? = { _ in nil }
    private var heardSince: Double?
    private var loop: Task<Void, Never>?

    let macName = "Ann's MacBook"
    let canSpeak = false
    let shortcut: String

    init(_ turn: SetUpPretendMac.Turn, shortcut: String = "Option Space") {
        mac = SetUpPretendMac(turn)
        self.shortcut = shortcut
        loop = Task { [weak self] in
            while !Task.isCancelled {
                guard let self else { return }
                change { $0.pass(at: SetUpDesk.now) }
                try? await Task.sleep(for: .milliseconds(100))
            }
        }
    }

    func stop() { loop?.cancel() }

    var way: SetUpWay { mac.way }
    var hasExample: Bool { mac.hasExample }

    func mayShow(_ help: SetUpHelp) -> Bool { help.mayShow(isInFront: mac.facts.isInFront, other: SetUpWay.settings, list: SetUpWay.settings) }
    func look(at _: SetUpStep?) async -> SetUpFacts { mac.facts }

    func carryOut(_ order: SetUpOrder) {
        if order == .hearMyself { heardSince = SetUpDesk.now }
        change { mac in
            mac.carryOut(order, at: SetUpDesk.now)
            return []
        }
        if order == .comeBack, mac.facts.isInFront { onComeBack() }
    }

    func person(does act: SetUpPretendMac.Act) {
        change { $0.person(does: act, at: SetUpDesk.now) }
        if act == .pressBack { onComeBack() }
        onChange()
    }

    func hum(at _: Double) -> SetUpHum { .quiet }

    func listFrame() -> CGRect? { mac.window.flatMap(frame) }
    func questionFrame() -> CGRect? { mac.question.flatMap(frame) }

    private func change(_ work: (inout SetUpPretendMac) -> [SetUpNews]) {
        let before = mac
        let news = work(&mac)
        if mac != before { onChange() }
        news.forEach(tell)
    }
}

/// The windows that stand for the browser, System Settings and the questions of macOS. They lie around the window of the set-up.
@MainActor
final class SetUpPretendStage: NSObject, NSWindowDelegate {
    let doors: SetUpPretendDoors
    private let main: NSWindow
    private let isAway: Bool
    private var others: [SetUpPretendMac.Window: NSWindow] = [:]

    init(_ turn: SetUpPretendMac.Turn, around main: NSWindow, shortcut: String = "Option Space", isAway: Bool = false) {
        (self.main, self.isAway) = (main, isAway)
        doors = SetUpPretendDoors(turn, shortcut: shortcut)
        super.init()
        doors.onChange = { [weak self] in self?.showOthers() }
        doors.frame = { [weak self] in self?.frame(of: $0) }
        doors.onComeBack = { [weak self] in self?.bringBack() }
        showOthers()
    }

    func close() {
        doors.stop()
        doors.onChange = {}
        putAway()
    }

    func putAway() { hideAll(but: []) }

    private func bringBack() {
        guard !isAway else { return }
        main.makeKeyAndOrderFront(nil)
    }

    private func hideAll(but wanted: [SetUpPretendMac.Window]) {
        for (window, shown) in others where !wanted.contains(window) {
            others[window] = nil
            shown.delegate = nil
            shown.orderOut(nil)
        }
    }

    private func showOthers() {
        let wanted = [doors.mac.window, doors.mac.question, doors.mac.behind].compactMap { $0 }
        hideAll(but: wanted)
        wanted.forEach(show)
    }

    private func show(_ wanted: SetUpPretendMac.Window) {
        let view = SetUpPretendWindow(window: wanted, mac: doors.mac) { [weak self] in self?.doors.person(does: $0) }
        if let there = others[wanted] {
            (there.contentView as? NSHostingView<SetUpPretendWindow>)?.rootView = view
            return
        }
        let size = SetUpPretendWindow.size(wanted)
        let window = NSWindow(contentRect: NSRect(origin: .zero, size: size), styleMask: [.titled, .closable], backing: .buffered, defer: false)
        window.title = SetUpPretendWindow.title(wanted)
        window.isReleasedWhenClosed = false
        window.contentView = NSHostingView(rootView: view)
        window.delegate = self
        window.level = wanted.isAQuestion ? .modalPanel : .normal
        others[wanted] = window
        window.alphaValue = isAway ? 0 : 1
        place(window, size, wanted)
        if isAway { window.orderFrontRegardless() } else { window.makeKeyAndOrderFront(nil) }
    }

    private func place(_ window: NSWindow, _ size: CGSize, _ kind: SetUpPretendMac.Window) {
        guard !isAway, let screen = (main.screen ?? NSScreen.main)?.visibleFrame else { return window.setFrameOrigin(NSPoint(x: -20000, y: -18000)) }
        let list = kind.isAQuestion ? doors.mac.window.flatMap { others[$0]?.frame } : nil
        let middle = list ?? main.frame
        let x = max(screen.minX + 20, min(middle.midX - size.width / 2, screen.maxX - size.width - (kind.isAQuestion ? 20 : 400)))
        window.setFrameOrigin(NSPoint(x: x, y: min(middle.maxY - size.height - 90, screen.maxY - size.height - 40)))
    }

    private func frame(of window: SetUpPretendMac.Window) -> CGRect? {
        guard let shown = others[window], let height = NSScreen.screens.first?.frame.height else { return nil }
        return SetUpPlace.flipped(shown.frame, height: height)
    }

    func windowWillClose(_ note: Notification) {
        guard let closed = note.object as? NSWindow, others.contains(where: { $0.value === closed }) else { return }
        others = others.filter { $0.value !== closed }
        doors.person(does: .close)
    }
}

/// Everything that can go another way.
enum SetUpPretend {
    static let turns: [(SetUpPretendMac.Turn, String)] = [
        (.ordinary, "The ordinary way"),
        (.withExample, "With the example call, once its sound is recorded"),
        (.freeCallIsUsed, "The free call is used, a plan is missing"),
        (.everythingIsThere, "Everything is allowed already"),
        (.onlyTheAllow, "The sound is there, only Allow is missing"),
        (.emptyList, "No app was ever allowed anything"),
        (.staysBehind, "macOS does not let Bluebox come forward"),
        (.slowAnswers, "Every answer is slow"),
        (.noInternet, "No internet"),
        (.noBrowser, "The browser does not open"),
        (.iPhoneIsHidden, "The iPhone is not found"),
        (.macSwitchIsOff, "Calls from iPhone is off on this Mac"),
        (.twoAccounts, "Two Apple accounts"),
        (.inACall, "This Mac is in a call"),
        (.soundNeedsARestart, "The sound needs a restart"),
        (.restartIsRefused, "The restart can't be started"),
        (.soundFails, "The sound can't be added"),
        (.soundIsNotOffered, "This version has no sound yet"),
        (.soundIsSilent, "Bluebox does not hear itself"),
        (.macOS27NotYet, "macOS 27.3 today"),
        (.macOS27, "macOS 27.3 once somebody tried it"),
        (.macOS14, "macOS 14"),
    ]

    static let acts: [(SetUpPretendMac.Turn?, SetUpPretendMac.Act, String)] = [
        (.noInternet, .internetIsBack, "The internet is back"),
        (.inACall, .endTheCall, "The call is over"),
        (nil, .loseTheQuestion, "Lose the question that is open"),
    ]
}
