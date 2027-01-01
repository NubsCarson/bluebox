// spec/mac/index.md, "Story: Use Bluebox like any other app / Everything can be done with the keyboard"
import AppKit
import BlueboxKit
import SwiftUI

/// Keys that belong to no field: arrows, Return, Space, Delete, and any letter, which goes into the bar or into the search.
struct WindowKeys: ViewModifier {
    let desk: Desk

    func body(content: Content) -> some View { content.background(KeyWatcher(desk: desk)) }
}

private struct KeyWatcher: NSViewRepresentable {
    let desk: Desk

    func makeNSView(context _: Context) -> KeyView { KeyView(desk) }
    func updateNSView(_: KeyView, context _: Context) {}
}

@MainActor
final class KeyView: NSView {
    private let desk: Desk
    private var ear: Any?

    init(_ desk: Desk) {
        self.desk = desk
        super.init(frame: .zero)
    }

    required init?(coder _: NSCoder) { nil }

    override func viewDidMoveToWindow() {
        super.viewDidMoveToWindow()
        if let ear { NSEvent.removeMonitor(ear) }
        ear = window == nil ? nil : NSEvent.addLocalMonitorForEvents(matching: .keyDown) { [weak self] press in
            nonisolated(unsafe) let press = press
            return MainActor.assumeIsolated { self?.takes(press) ?? false } ? nil : press
        }
    }

    /// True when the key was used up here.
    func takes(_ press: NSEvent) -> Bool {
        guard let window, press.window === window, window.attachedSheet == nil else { return false }
        let floats = window is NSPanel
        let writer = window.firstResponder as? NSTextView
        if writer?.hasMarkedText() == true { return false }
        let held = press.modifierFlags.intersection([.command, .option, .control])
        if held == .command, press.charactersIgnoringModifiers == "z", desk.bin.note?.canComeBack == true, writer?.undoManager?.canUndo != true {
            desk.bin.bringBack()
            return true
        }
        if held == .command, press.charactersIgnoringModifiers == "c", writer.map({ $0.selectedRange().length == 0 }) ?? true, floats || [.home, .calls].contains(desk.room) {
            if window.firstResponder !== window, writer == nil, window.firstResponder?.responds(to: #selector(NSText.copy(_:))) == true, !(window.firstResponder is NSHostingView<AnyView>) { return false }
            if !floats, desk.room == .calls, let row = desk.book.row {
                desk.copyEveryWord(row)
                return true
            }
            if floats || desk.room == .home, case let .answered(errand, _) = desk.board.moment {
                desk.copyAnswer(errand)
                return true
            }
        }
        if held == .command, floats, desk.floating == .panel, let place = Int(press.charactersIgnoringModifiers ?? ""), (1...4).contains(place) {
            desk.use(at: place - 1)
            return true
        }
        guard held.isEmpty, let key = Key(press) else { return false }
        return takes(key, isWriting: writer != nil && writer?.isEditable == true, floats: floats)
    }

    enum Key: Equatable {
        case go
        case out
        case up
        case down
        case space
        case delete
        case letter(String)

        init?(_ press: NSEvent) {
            switch press.keyCode {
            case 36, 76: self = .go
            case 53: self = .out
            case 126: self = .up
            case 125: self = .down
            case 49: self = .space
            case 51, 117: self = .delete
            default:
                guard let typed = press.characters, let first = typed.unicodeScalars.first, first.value > 32, first.value < 0xF700, first.value != 127 else { return nil }
                self = .letter(typed)
            }
        }
    }

    func takes(_ key: Key, isWriting: Bool, floats: Bool) -> Bool {
        if key == .out {
            // A field in the gear, or a name, takes its own words back first.
            if isWriting, !floats, desk.room == .gear { return false }
            desk.back()
            return true
        }
        if desk.picksSaved, key == .up || key == .down {
            desk.walkSaved(key == .up ? -1 : 1)
            return true
        }
        switch floats ? .home : desk.room {
        case .home: return atHome(key, isWriting)
        case .calls: return inCalls(key, isWriting)
        case .voice: return inVoice(key, isWriting)
        case .gear: return false
        }
    }

    private func atHome(_ key: Key, _ isWriting: Bool) -> Bool {
        guard !isWriting else { return false }
        switch key {
        case .go:
            desk.go()
            return true
        case let .letter(words):
            desk.board.sentence += words
            desk.bringCursor()
            return true
        default: return false
        }
    }

    private func inCalls(_ key: Key, _ isWriting: Bool) -> Bool {
        switch key {
        case .up, .down:
            desk.book.walk(key == .up ? -1 : 1)
            return true
        case .delete:
            guard !isWriting, let row = desk.book.row else { return false }
            desk.delete(row)
            return true
        case let .letter(words):
            guard !isWriting else { return false }
            desk.book.search += words
            desk.bringSearch()
            return true
        default: return false
        }
    }

    private func inVoice(_ key: Key, _ isWriting: Bool) -> Bool {
        guard !isWriting else { return false }
        let room = desk.voices
        if let own = room.own {
            guard key == .go || key == .space else { return false }
            switch own.step {
            case .read: if own.isOn { if room.mayFinishReading { room.finishReading() } } else { room.startReading() }
            case .finger: break
            case .hear: if own.hasHeard, key == .go { room.keepOwn() } else { room.hearOwn() }
            }
            return true
        }
        switch key {
        case .up, .down: room.walk(key == .up ? -1 : 1)
        case .space: if let voice = room.near { room.hear(voice) }
        case .go: if let voice = room.near { room.choose(voice.id) }
        default: return false
        }
        return true
    }
}
