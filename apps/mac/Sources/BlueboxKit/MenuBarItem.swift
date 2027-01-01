// spec/mac/index.md, "Story: Use Bluebox like any other app / The menu says what is going on"
import AppKit
import Observation

public enum MenuPress: Equatable, Sendable {
    case hangUp
    case itIsOver
    case newCall
    case use(SavedErrand)
    case show(Errand)
    case openWindow
    case settings
    case getReady
    case startAgain
    case updateNow
}

public enum MenuRow: Equatable, Sendable {
    case words(String)
    case head(String)
    case press(String, MenuPress, note: String? = nil)
    case line
}

private let mostLettersInAMenu = 60

private func short(_ words: String) -> String {
    words.count > mostLettersInAMenu ? "\(words.prefix(mostLettersInAMenu - 1).trimmingCharacters(in: .whitespaces))…" : words
}

/// 1:24
public func clockWords(_ seconds: TimeInterval) -> String {
    let whole = max(0, Int(seconds))
    return "\(whole / 60):\(String(format: "%02d", whole % 60))"
}

extension Switchboard {
    /// Beside the sign: the time of a call, or how many answers nobody has read.
    public func signWords(at time: Date = .now) -> String {
        if case let .calling(live) = moment, let began = live.startedAt { return clockWords(time.timeIntervalSince(began)) }
        return unseen > 0 ? "\(unseen)" : ""
    }

    public var menuWords: String {
        switch moment {
        case let .calling(live):
            live.call == nil
                ? "Next: \(live.who)"
                : ["On the phone with \(live.who)", live.position].compactMap(\.self).joined(separator: ", ")
        case let .writingAnswer(errand): "Writing down what \(errand.who) said"
        case let .answered(errand, outcome): short(errand.bigWords(outcome))
        default: moment.topLine
        }
    }

    /// Hang up stands first whenever somebody may be on the line. What needs the person comes right after it.
    public func menuRows(setUpNote: String? = nil, hasUpdate: Bool = false, now: Date = .now) -> [MenuRow] {
        var rows: [MenuRow] = []
        if stopWords != nil || moment != .writing(nil) && !moment.isAnswer { rows.append(.words(menuWords)) }
        if let stopWords { rows.append(.press(stopWords, .hangUp)) }
        if case .lookAtYourIPhone = moment { rows.append(.press("It's over", .itIsOver)) }
        if case .gone = moment { rows.append(.press("Start again", .startAgain)) }
        if let setUpNote { rows.append(.press("Get this Mac ready for calls", .getReady, note: setUpNote.isEmpty ? nil : setUpNote)) }
        if hasUpdate { rows.append(.press("Update now", .updateNow, note: line == .quiet ? nil : "When the call is over")) }
        if !rows.isEmpty { rows.append(.line) }
        let answers = errands.filter { $0.answer != nil && $0.ending != nil }.prefix(3)
        if !answers.isEmpty {
            rows.append(.head("Answers"))
            rows += answers.map { errand in
                let who = errand.places.count == 1 ? errand.who : "\(countWords(errand.places.count)) places"
                return .press(short(errand.bigWords(outcome(of: errand))), .show(errand), note: "\(who), \(timeWords(errand.startedAt, now: now))\(isUnseen(errand) ? ", new" : "")")
            }
        }
        if !saved.isEmpty {
            rows.append(.head("Saved"))
            rows += saved.prefix(3).map { .press(short($0.name), .use($0)) }
        }
        if !answers.isEmpty || !saved.isEmpty { rows.append(.line) }
        return rows + [.press("New call", .newCall), .press("Open Bluebox", .openWindow), .press("Settings", .settings)]
    }
}

extension Moment {
    public var isAnswer: Bool { if case .answered = self { true } else { false } }
}

/// The small sign at the top of the screen. The app gives it a picture and its own last rows, such as Quit.
@MainActor
public final class MenuBarItem: NSObject, NSMenuDelegate {
    private let board: Switchboard
    private let picture: @MainActor (Moment) -> NSImage?
    private let setUpNote: @MainActor () -> String?
    private let hasUpdate: @MainActor () -> Bool
    private let shortcut: @MainActor () -> Shortcut
    private let press: @MainActor (MenuPress) -> Void
    private var item: NSStatusItem?
    private var ticking: Task<Void, Never>?

    public init(
        _ board: Switchboard,
        picture: @escaping @MainActor (Moment) -> NSImage?,
        setUpNote: @escaping @MainActor () -> String? = { nil },
        hasUpdate: @escaping @MainActor () -> Bool = { false },
        shortcut: @escaping @MainActor () -> Shortcut = { .usual },
        press: @escaping @MainActor (MenuPress) -> Void
    ) {
        (self.board, self.picture, self.setUpNote, self.hasUpdate, self.shortcut, self.press) = (board, picture, setUpNote, hasUpdate, shortcut, press)
    }

    public func putUp() {
        guard item == nil else { return }
        let next = NSStatusBar.system.statusItem(withLength: NSStatusItem.variableLength)
        next.button?.imagePosition = .imageLeading
        next.button?.font = .monospacedDigitSystemFont(ofSize: NSFont.systemFontSize, weight: .regular)
        next.menu = NSMenu()
        next.menu?.autoenablesItems = false
        next.menu?.delegate = self
        item = next
        follow()
    }

    private func follow() {
        withObservationTracking {
            item?.button?.image = picture(board.moment)
            let news = board.unseen > 0 && callBegan == nil ? ", \(countWords(board.unseen).lowercased()) new" : ""
            item?.button?.setAccessibilityLabel(board.menuWords + news)
            item?.button?.toolTip = board.menuWords + news
            tick(since: callBegan)
        } onChange: { [weak self] in
            Task { @MainActor in self?.follow() }
        }
    }

    private var callBegan: Date? {
        if case let .calling(live) = board.moment { live.startedAt } else { nil }
    }

    private func tick(since began: Date?) {
        ticking?.cancel()
        item?.button?.title = board.signWords()
        guard began != nil else { return }
        ticking = Task { [weak self] in
            while !Task.isCancelled {
                try? await Task.sleep(for: .seconds(1))
                if Task.isCancelled { return }
                if let self { item?.button?.title = board.signWords() }
            }
        }
    }

    public func menuNeedsUpdate(_ menu: NSMenu) {
        menu.removeAllItems()
        for row in board.menuRows(setUpNote: setUpNote(), hasUpdate: hasUpdate()) {
            switch row {
            case .line: menu.addItem(.separator())
            case let .head(words): menu.addItem(.sectionHeader(title: words))
            case let .words(words):
                let next = NSMenuItem(title: words, action: nil, keyEquivalent: "")
                next.isEnabled = false
                menu.addItem(next)
            case let .press(words, press, note): menu.addItem(item(words, press, note))
            }
        }
        menu.addItem(NSMenuItem(title: "Quit Bluebox", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q"))
    }

    private func item(_ words: String, _ press: MenuPress, _ note: String?) -> NSMenuItem {
        let next = NSMenuItem(title: words, action: #selector(wasPressed), keyEquivalent: "")
        next.target = self
        next.representedObject = press
        if let note { next.subtitle = note }
        let sign: String? = switch press {
        case .hangUp: "phone.down.fill"
        case .use: "phone.arrow.up.right"
        case .newCall: "plus"
        case .getReady: "checklist"
        default: nil
        }
        next.image = sign.flatMap { NSImage(systemSymbolName: $0, accessibilityDescription: nil) }
        switch press {
        case .newCall:
            let keys = shortcut()
            next.keyEquivalent = keys.letter == "Space" ? " " : keys.letter.lowercased()
            next.keyEquivalentModifierMask = keys.holding
        case .settings: next.keyEquivalent = ","
        default: break
        }
        return next
    }

    @objc private func wasPressed(_ row: NSMenuItem) {
        if let press = row.representedObject as? MenuPress { self.press(press) }
    }
}
