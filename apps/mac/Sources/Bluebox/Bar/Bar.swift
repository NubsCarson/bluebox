// spec/mac/index.md, "Story: Ask for a call from wherever I am / One bar takes the wish"
import BlueboxKit
import SwiftUI
import UniformTypeIdentifiers

/// One body of glass. You write who and what, and whatever belongs to it grows inside it, above the line you write in.
struct Bar: View {
    let desk: Desk
    @State private var isOver = false
    @Environment(\.accessibilityReduceMotion) private var isStill
    @Environment(Doors.self) private var doors

    private var board: Switchboard { desk.board }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            if grown != .nothing {
                BarTop(desk: desk).id(grown).transition(.inTurn)
                Hairline().padding(.horizontal, 1)
            }
            HStack(spacing: 14) {
                Keypad(life: board.moment == .reading || doors.isReading ? .looks : .still)
                WishField(desk: desk)
                BarKeys(desk: desk)
                CallEnd(desk: desk)
            }
            .padding(.leading, 17)
            .padding(.trailing, 12)
            .frame(minHeight: 64)
        }
        .clipShape(RoundedRectangle(cornerRadius: 32))
        .contentShape(RoundedRectangle(cornerRadius: 32))
        .glass(in: RoundedRectangle(cornerRadius: 32), isLive: true)
        .scaleEffect(isOver && !isStill ? 1.012 : 1)
        .moves(Motion.bar, grown)
        .moves(Motion.snappy, isOver)
        .onTapGesture { desk.bringCursor() }
        .takesDrops(desk, isOver: $isOver)
        .sensoryFeedback(.alignment, trigger: isOver) { _, now in now }
        .accessibilityElement(children: .contain)
        .accessibilityLabel("Who should I call, and what for?")
    }

    private var grown: BarTop.Kind { BarTop.Kind(desk) }
}

/// What grew in the bar.
struct BarTop: View {
    enum Kind: Hashable {
        case nothing
        case saved
        case choice
        case copied

        @MainActor init(_ desk: Desk) {
            if desk.picksSaved { self = .saved } else if case .choosing = desk.board.barMoment { self = .choice } else { self = .nothing }
        }
    }

    let desk: Desk

    var body: some View {
        switch Kind(desk) {
        case .saved: SavedList(desk: desk).padding(.horizontal, 12).padding(.top, 12).padding(.bottom, 10)
        case .choice: if case let .choosing(choice, _) = desk.board.moment { ChoiceList(choice: choice) { desk.board.choose([$0]) }.padding(.horizontal, 12).padding(.top, 12).padding(.bottom, 10) }
        case .nothing, .copied: EmptyView()
        }
    }
}

struct SavedList: View {
    let desk: Desk
    @Environment(\.textScale) private var scale

    var body: some View {
        let fits = desk.savedThatFit
        VStack(alignment: .leading, spacing: 0) {
            if fits.isEmpty {
                Text(desk.board.saved.isEmpty ? "Nothing saved yet. After an answer, press Save this." : "None of them is called that.").words(16).foregroundStyle(Ink.soft).padding(.horizontal, 16).frame(minHeight: 46)
            }
            ForEach(Array(fits.prefix(6).enumerated()), id: \.element.id) { at, one in
                Button { desk.use(one) } label: {
                    HStack(alignment: .firstTextBaseline, spacing: 12) {
                        Text(one.name).words(16, .semibold).foregroundStyle(Ink.text).lineLimit(1).layoutPriority(1)
                        Text(one.wish.sentence).words(15).foregroundStyle(Ink.faint).lineLimit(1)
                        Spacer(minLength: 0)
                        if at == desk.savedAt { Text("Return").words(13, .medium).foregroundStyle(Ink.faint) }
                    }
                    .padding(.horizontal, 16)
                    .frame(minHeight: 46 * min(scale, 1.3))
                }
                .buttonStyle(RowKey(radius: 16, isPicked: at == desk.savedAt))
                .accessibilityAddTraits(at == desk.savedAt ? .isSelected : [])
            }
        }
    }
}

/// Several with the same name. One press picks one, and it is called.
struct ChoiceList: View {
    let choice: Choice
    let pick: (Int) -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            ForEach(Array(choice.found.enumerated()), id: \.offset) { at, place in
                Button { pick(at) } label: {
                    HStack(alignment: .firstTextBaseline, spacing: 12) {
                        Text(place.name).words(16, .semibold).foregroundStyle(Ink.text).lineLimit(1).layoutPriority(1)
                        Text(place.whereWords ?? "").words(15).foregroundStyle(Ink.faint).lineLimit(1)
                        Spacer(minLength: 8)
                        Text(phoneWords(place.number)).words(15).monospacedDigit().foregroundStyle(Ink.soft).fixedSize()
                    }
                    .padding(.horizontal, 16)
                    .frame(minHeight: 46)
                }
                .buttonStyle(RowKey(radius: 16))
            }
        }
    }
}

/// Three lines at most. The words stay there until somebody was called.
struct WishField: View {
    let desk: Desk
    var size = 17.0
    /// In the panel or the pill. The place the window shows says nothing about it.
    var floats = false
    @State private var picked: Any?
    @State private var place = WindowPlace()
    @FocusState private var isWriting: Bool
    @Environment(Dictation.self) private var dictation
    @Environment(\.isPicture) private var isPicture

    private var board: Switchboard { desk.board }

    var body: some View {
        Group {
            if isPicture {
                Text(words.wrappedValue).foregroundStyle(isAside ? Ink.soft : Ink.text).lineLimit(isAside ? 1 : 3)
            } else if #available(macOS 15, *) {
                TextField("", text: words, selection: selection, axis: .vertical)
            } else {
                TextField("", text: words, axis: .vertical)
            }
        }
        .textFieldStyle(.plain)
        .labelsHidden()
        .lineLimit(1...3)
        .words(size)
        .foregroundStyle(isAside && !isWriting ? Ink.soft : Ink.text)
        .tint(Ink.blue)
        .focused($isWriting)
        .frame(maxWidth: .infinity, alignment: .leading)
        // The hint of macOS is too pale to read.
        .background(alignment: .leading) { if words.wrappedValue.isEmpty { Text(hint).words(size).foregroundStyle(Ink.soft).lineLimit(1).allowsHitTesting(false).accessibilityHidden(true) } }
        .padding(.vertical, 8)
        .onSubmit {
            desk.go()
            place.putTheCursorAtTheEnd()
        }
        .onChange(of: isCounting) { if isWriting { place.putTheCursorAtTheEnd() } }
        .onChange(of: desk.barTurn, initial: true) { old, now in
            guard now != old || now > 0 else { return }
            isWriting = true
            markThePart()
            if board.partToChange == nil { place.putTheCursorAtTheEnd() }
        }
        .background(place.view)
        .onChange(of: board.partToChange) { markThePart() }
        // Home lives on behind the other places, but its bar must not eat their keys.
        .onChange(of: desk.room) { _, room in if !floats, room != .home { isWriting = false } }
        .disabled(!floats && desk.isWindowOpen && desk.room != .home)
        .accessibilityLabel(hint)
    }

    private var isAsking: Bool { if case .asking = board.moment { true } else { false } }
    private var isCounting: Bool { if case .counting = board.moment { true } else { false } }

    /// The wish waits while something else has to be settled first.
    private var isAside: Bool {
        switch board.barMoment {
        case .choosing, .reading, .counting, .going, .notCalled, .lookAtYourIPhone, .gone: true
        default: false
        }
    }

    private var words: Binding<String> {
        Binding {
            isAsking ? board.reply : board.sentence
        } set: { next in
            // One long line, also when a pasted text had several.
            let next = next.contains(where: \.isNewline) ? next.split(whereSeparator: \.isNewline).joined(separator: " ") : next
            if isAsking { board.reply = next } else { board.sentence = next }
        }
    }

    @available(macOS 15, *)
    private var selection: Binding<TextSelection?> {
        Binding { picked as? TextSelection } set: { picked = $0 }
    }

    /// The day of last week lies marked, so typing puts a new one in its place.
    private func markThePart() {
        guard #available(macOS 15, *), let part = board.partOfTheSentence else { return }
        picked = TextSelection(range: part)
    }

    private var hint: String {
        if dictation.isOn { return dictation.isGettingReady ? "Getting your language ready" : "I'm listening" }
        if desk.picksSaved { return "Which one?" }
        switch board.moment {
        case let .asking(question, _): return switch question.kind {
        case .number: "The phone number, with the area code"
        case .name: "A name"
        case .text: "A few words are enough"
        }
        case .counting, .going, .calling, .lookAtYourIPhone: return "Anybody else?"
        // The question stands above it already.
        case _ where board.isBare: return dictation.isThere ? "Write it here, or say it" : "Write it here"
        default: return "Who should I call, and what for?"
        }
    }
}

/// What can be pressed at the right end of the bar.
struct BarKeys: View {
    let desk: Desk
    var showsSaved = true
    @Environment(Dictation.self) private var dictation

    private var board: Switchboard { desk.board }

    var body: some View {
        HStack(spacing: 8) {
            switch board.barMoment {
            case let .notCalled(_, trouble):
                Button("Leave it") { board.back() }.buttonStyle(QuietKey())
                Button(trouble.button) { desk.help(trouble) }.buttonStyle(Key(high: 40))
            case .lookAtYourIPhone:
                Button("It's over") { board.itIsOver() }.buttonStyle(QuietKey())
                Button("Look again") { Task { await board.look() } }.buttonStyle(Key(high: 40))
            case .gone:
                Button("Start again") { desk.startProgramAgain() }.buttonStyle(Key(high: 40))
            case .choosing, .refused:
                Button("Leave it") { board.back() }.buttonStyle(QuietKey())
            case .reading:
                Button("Stop") { board.back() }.buttonStyle(QuietKey())
            case .writing, .asking, .counting, .going, .calling, .writingAnswer, .answered:
                if case let .asking(question, _) = board.moment, isEmpty, let page = question.page { Button("Look it up") { desk.openPage(page) }.buttonStyle(QuietKey()) }
                if dictation.isOn || isEmpty { MicKey(desk: desk) }
                if isEmpty, showsSaved, !board.saved.isEmpty, !dictation.isOn {
                    Button { desk.pickSaved() } label: { Text("⌘K").words(13, .semibold).foregroundStyle(Ink.soft).padding(.horizontal, 9).frame(height: 28).background(Ink.fill, in: RoundedRectangle(cornerRadius: 8, style: .continuous)) }
                        .buttonStyle(.plain)
                        .padding(.trailing, 6)
                        .help("Saved calls")
                        .accessibilityLabel("Saved calls")
                }
                if !isEmpty, !isCounting { GoKey { desk.go() } }
            }
        }
        .fixedSize()
        .moves(Motion.snappy, isEmpty)
    }

    private var isCounting: Bool {
        switch board.barMoment {
        case .counting, .going: true
        default: false
        }
    }

    private var isEmpty: Bool { if case .asking = board.moment { board.reply.isEmpty } else { board.wish.isEmpty } }
}

/// The time and the red button, at the right end of the bar. Nothing can cover them, and nothing scrolls them away.
struct CallEnd: View {
    let desk: Desk

    private var board: Switchboard { desk.board }

    var body: some View {
        if isThere {
            HStack(spacing: 12) {
                VStack(alignment: .trailing, spacing: 1) {
                    if case let .calling(live) = board.moment, live.startedAt != nil { Clock(since: live.startedAt).words(16, .medium).foregroundStyle(Ink.text) }
                    if desk.isFreeCall { Text("Free call, at most 3 minutes").words(12).foregroundStyle(Ink.soft) }
                }
                StopKey(board: board)
            }
            .fixedSize()
            .transition(.opacity)
        }
    }

    private var isThere: Bool {
        switch board.moment {
        case .counting, .going, .calling: true
        case .reading: board.isAhead
        default: false
        }
    }
}

struct GoKey: View {
    var side = 40.0
    let press: () -> Void

    var body: some View {
        Button(action: press) {
            Image(systemName: "arrow.up").font(.system(size: side * 0.42, weight: .bold)).foregroundStyle(Ink.onMain).frame(width: side, height: side).background(Ink.main, in: Circle())
        }
        .buttonStyle(.plain)
        .help("Return")
        .accessibilityLabel("Go")
        .transition(.scale(scale: 0.5).combined(with: .opacity))
    }
}

/// Saved ones over the bar, and examples for somebody who is new here.
struct Pills: View {
    let desk: Desk

    private var board: Switchboard { desk.board }
    private var isShown: Bool { board.wish.isEmpty && !desk.picksSaved && [.writing(nil)].contains(board.moment) }
    private var isNew: Bool { board.errands.isEmpty && board.saved.isEmpty }

    var body: some View {
        GlassGroup(spacing: 6) {
            HStack(spacing: 9) {
                if isNew {
                    ForEach(Desk.examples, id: \.self) { words in pill(words) { desk.use(example: words) } }
                } else {
                    Text("Again").words(14).foregroundStyle(Ink.faint).padding(.leading, 18).padding(.trailing, 5)
                    ForEach(board.saved.prefix(3)) { one in pill(one.name) { desk.use(one) } }
                }
            }
        }
        .frame(height: 34)
        .opacity(isShown && (isNew || !board.saved.isEmpty) ? 1 : 0)
        .allowsHitTesting(isShown)
        .accessibilityHidden(!isShown)
        .moves(Motion.still, isShown)
    }

    private func pill(_ words: String, press: @escaping () -> Void) -> some View {
        Button(action: press) { Text(words).words(14, .semibold).foregroundStyle(Ink.text).lineLimit(1).truncationMode(.tail).padding(.horizontal, 15).frame(height: 34).contentShape(Capsule()) }
            .buttonStyle(.plain)
            .glass(in: Capsule(), isLive: true)
    }
}

/// Knows the window a field lies in. macOS marks all words of a field that gets the cursor, and the next letter would wipe them out.
@MainActor
final class WindowPlace {
    private weak var there: NSView?
    private var work: Task<Void, Never>?

    var view: some View { Finder(place: self).accessibilityHidden(true) }

    /// The mark may come a moment later, and more than once.
    func putTheCursorAtTheEnd() {
        work?.cancel()
        work = Task {
            for _ in 0..<40 where !Task.isCancelled {
                if let editor = there?.window?.firstResponder as? NSTextView, editor.isFieldEditor {
                    let count = editor.string.utf16.count
                    if count > 0, editor.selectedRange().length == count { editor.setSelectedRange(NSRange(location: count, length: 0)) }
                }
                try? await Task.sleep(for: .milliseconds(8))
            }
        }
    }

    private struct Finder: NSViewRepresentable {
        let place: WindowPlace

        func makeNSView(context _: Context) -> NSView {
            let view = NSView()
            place.there = view
            return view
        }

        func updateNSView(_: NSView, context _: Context) {}
    }
}
