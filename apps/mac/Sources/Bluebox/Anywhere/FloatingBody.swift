// spec/mac/index.md, "Story: Ask for a call from wherever I am / If you can't see the call, the pill is there"
import BlueboxKit
import SwiftUI

/// Panel, pill and answer are one body of glass. It moves and changes its shape, and the words in it change one after the other.
struct FloatingBody: View {
    let desk: Desk
    let pace: LivePace
    let screen: Double
    @State private var last = Floating.panel
    @State private var isNudged = false
    @Environment(\.accessibilityReduceMotion) private var isStill
    @Environment(\.isPicture) private var isPicture

    private var shape: Floating { desk.floating }
    private var shown: Floating { shape == .nothing ? last : shape }

    var body: some View {
        // One body: without this frame around them, every one of the three would bring a glass of its own.
        ZStack(alignment: .top) { content }
            .frame(width: wide)
            .clipShape(form)
            .glass(in: form, isLive: shown == .panel, floatsOverApps: true)
            .compositingGroup()
            .opacity(shape == .nothing ? 0 : 1)
            .scaleEffect(isStill ? 1 : shape == .nothing ? 0.94 : isNudged ? 1.04 : 1, anchor: .top)
            .moves(Motion.snappy, isNudged)
            .offset(y: top - (shape == .nothing && !isStill ? 14 : 0))
            .moves(Motion.body, Look(shape: shown, isOpen: desk.isPillWide))
            .moves(shape == .nothing ? .easeOut(duration: 0.2) : Motion.body, shape == .nothing)
            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .top)
            .onChange(of: shape, initial: true) { _, now in if now != .nothing { last = now } }
            .onChange(of: desk.nudge) {
                isNudged = true
                Task {
                    try? await Task.sleep(for: .milliseconds(160))
                    isNudged = false
                }
            }
            .allowsHitTesting(shape != .nothing)
            .modifier(WindowKeys(desk: desk))
    }

    private struct Look: Equatable {
        let shape: Floating
        let isOpen: Bool
    }

    private var form: RoundedRectangle { RoundedRectangle(cornerRadius: shown == .panel ? 30 : shown == .pill && !desk.isPillWide ? 25 : 28) }
    private var wide: Double { shown == .panel ? 660 : shown == .pill && !desk.isPillWide ? 520 : 560 }
    private var top: Double { shown == .panel ? (screen * 0.17).rounded() : 40 }

    @ViewBuilder private var content: some View {
        switch shown {
        case .panel, .nothing: Panel(desk: desk).transition(swaps)
        case .pill: Pill(desk: desk, pace: pace).transition(swaps)
        case .card: Card(desk: desk).transition(swaps)
        }
    }

    /// Words never lie on words.
    private var swaps: AnyTransition { .asymmetric(insertion: .opacity.animation(.easeOut(duration: 0.3).delay(0.11)), removal: .opacity.animation(.easeOut(duration: 0.13))) }
}

/// The bar, in the middle of the screen. What belongs to it hangs below the line.
private struct Panel: View {
    let desk: Desk
    @State private var isOver = false
    @Environment(Doors.self) private var doors

    private var board: Switchboard { desk.board }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack(spacing: 15) {
                Keypad(life: board.moment == .reading || doors.isReading ? .looks : .still)
                WishField(desk: desk, size: isSmall ? 15.5 : 20, floats: true)
                if isSmall { EmptyView() } else { BarKeys(desk: desk, showsSaved: false) }
            }
            .padding(.leading, 17)
            .padding(.trailing, 13)
            .frame(minHeight: 64)
            below
            if board.moment == .writing(nil), let next = board.queue.first {
                Text("\(next.sentence.closed) \(board.whyItWaits).").words(14).foregroundStyle(Ink.faint).lineLimit(1).padding(.horizontal, 20).padding(.bottom, 14)
            }
        }
        .takesDrops(desk, isOver: $isOver)
        .moves(Motion.bar, kind)
    }

    private var isSmall: Bool { if case .notCalled = board.moment { true } else if case .gone = board.moment { true } else { board.moment == .reading } }

    private var kind: String {
        switch board.moment {
        case .writing(nil): desk.picksSaved ? "saved" : board.wish.isEmpty ? "rows" : ""
        case .choosing: "choice"
        default: board.headline().line
        }
    }

    @ViewBuilder private var below: some View {
        switch board.moment {
        case .writing(nil) where desk.picksSaved: SavedList(desk: desk).padding([.horizontal, .bottom], 8)
        case .writing(nil) where board.wish.isEmpty: rows
        case .writing(nil): if board.partToChange != nil { Said(headline: board.headline()) { EmptyView() } }
        case .choosing:
            Text("Which one?").title(26).foregroundStyle(Ink.text).padding(.horizontal, 24).padding(.bottom, 8)
            if case let .choosing(choice, _) = board.moment { ChoiceList(choice: choice) { board.choose([$0]) }.padding([.horizontal, .bottom], 8) }
        default: Said(headline: board.headline()) { if isSmall { BarKeys(desk: desk, showsSaved: false) } }
        }
    }

    private var rows: some View {
        let lines: [(name: String, note: String, press: () -> Void)] = board.saved.isEmpty
            ? Desk.examples.map { words in (words, "", { desk.use(example: words) }) }
            : board.saved.prefix(4).map { one in (one.name, one.wish.sentence, { desk.use(one) }) }
        return VStack(alignment: .leading, spacing: 0) {
            if let words = doors.copiedNumber { CopiedNumber(words: words, desk: desk).padding(.horizontal, 12).padding(.bottom, 6) }
            ForEach(Array(lines.enumerated()), id: \.offset) { at, line in
                Button(action: line.press) {
                    HStack(alignment: .firstTextBaseline, spacing: 12) {
                        Text(line.name).words(15.5, .semibold).foregroundStyle(Ink.text).lineLimit(1).layoutPriority(1)
                        Text(line.note).words(15.5).foregroundStyle(Ink.soft).lineLimit(1)
                        Spacer(minLength: 0)
                        Text("⌘\(at + 1)").words(13, .medium).foregroundStyle(Ink.faint)
                    }
                    .padding(.horizontal, 12)
                    .frame(minHeight: 41)
                }
                .buttonStyle(RowKey())
            }
        }
        .padding(.horizontal, 8)
        .padding(.bottom, 10)
    }
}

/// One sentence, one line, and what helps.
private struct Said<Keys: View>: View {
    let headline: Headline
    @ViewBuilder let keys: Keys

    var body: some View {
        VStack(alignment: .leading, spacing: 5) {
            Text(headline.line).title(26).foregroundStyle(Ink.text).fixedSize(horizontal: false, vertical: true).swaps(headline.line)
            Text(headline.below).words(15.5).lineSpacing(3).foregroundStyle(Ink.soft).fixedSize(horizontal: false, vertical: true)
            HStack { Spacer(minLength: 0); keys }.padding(.top, 8)
        }
        .padding(.horizontal, 24)
        .padding(.top, 4)
        .padding(.bottom, 20)
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}

/// Keys, name, time, the end of what is being said, and the red button.
private struct Pill: View {
    let desk: Desk
    let pace: LivePace
    @Environment(\.fixedTime) private var fixed

    private var board: Switchboard { desk.board }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack(spacing: 6) {
                Button { desk.widenPill() } label: {
                    HStack(spacing: 11) {
                        Keypad(side: 26, life: life)
                        Text(who.name).words(15, .semibold).foregroundStyle(Ink.text).lineLimit(1).fixedSize()
                        if let position = who.position { Text(position).words(14).foregroundStyle(Ink.soft).fixedSize() }
                        time.words(14).foregroundStyle(Ink.soft).fixedSize()
                        if desk.isPillWide {
                            if desk.isFreeCall { Text("Free call, at most 3 minutes").words(12).foregroundStyle(Ink.soft).lineLimit(1) }
                            Spacer(minLength: 0)
                        } else { caption }
                    }
                    .padding(.horizontal, 12)
                    .frame(height: 50)
                    .contentShape(Capsule())
                }
                .buttonStyle(.plain)
                .accessibilityLabel(desk.isPillWide ? "Make it small" : "Show every word")
                .accessibilityValue(board.headline().line)
                if board.stopWords != nil { StopKey(board: board, isSmall: !desk.isPillWide).padding(.vertical, 5) } else if board.moment == .reading { Button("Stop") { board.back() }.buttonStyle(QuietKey()).padding(.trailing, 8) }
            }
            .padding(.trailing, 7)
            if desk.isPillWide { more.transition(.opacity.animation(.easeOut(duration: 0.25).delay(0.08))) }
        }
    }

    private var life: Keypad.Life {
        guard case let .calling(live) = board.moment else { return board.moment.isGoing || board.moment == .reading ? .looks : .still }
        return live.isRinging ? .looks : pace.isSpeaking(at: fixed ?? .now) ? .talks : .still
    }

    private var who: (name: String, position: String?) {
        switch board.moment {
        case let .counting(check, _), let .going(check): (check.places.count == 1 ? check.who.short : "\(countWords(check.places.count)) places", nil)
        case let .calling(live): (live.who.short, live.position)
        case let .writingAnswer(errand): (errand.places.count == 1 ? errand.who.short : "\(countWords(errand.places.count)) places", nil)
        default: ("Bluebox", nil)
        }
    }

    @ViewBuilder private var time: some View {
        switch board.moment {
        case let .counting(_, until):
            TimelineView(.periodic(from: .now, by: 0.2)) { line in
                Text("in \(max(1, Int(until.timeIntervalSince(fixed ?? line.date).rounded(.up))))").monospacedDigit().contentTransition(.numericText(countsDown: true))
            }
        case let .calling(live): Clock(since: live.startedAt)
        default: EmptyView()
        }
    }

    private var caption: some View {
        TimelineView(.animation(minimumInterval: 1 / 12, paused: fixed != nil || !pace.isSpeaking(at: .now))) { line in
            Text(says(fixed ?? line.date))
                .words(15)
                .foregroundStyle(Ink.soft)
                .lineLimit(1)
                .truncationMode(.head)
                .frame(maxWidth: .infinity, alignment: .leading)
        }
    }

    private func says(_ time: Date) -> String {
        if let note = desk.bin.note { return note.words }
        return switch board.moment {
        case .reading: "Looking up the number."
        case let .counting(check, _): check.places.count == 1 ? phoneWords(check.places[0].number) : check.who
        case .going: "One moment."
        case .writingAnswer: "Writing it down."
        case let .calling(live):
            if live.call == nil { "Next, in a moment." } else if live.isRinging { "Ringing. Go on working." } else if let one = live.said.last(where: { $0.speaker != .note && pace.out($0, at: time) > 0 }) {
                one.words.split(separator: " ").prefix(max(1, pace.out(one, at: time) == .infinity ? .max : Int(pace.out(one, at: time)) + 1)).joined(separator: " ")
            } else { live.nowOnTheLine ?? "" }
        default: ""
        }
    }

    /// The next wish can be written while this one is on the phone.
    private var nextOne: some View {
        VStack(alignment: .leading, spacing: 8) {
            if desk.picksSaved { SavedList(desk: desk).padding(.horizontal, -16) }
            ForEach(Array(board.queue.prefix(3).enumerated()), id: \.offset) { place, wish in
                Text("\(place == 0 ? "Next" : "Then"): \(wish.sentence)").words(14).foregroundStyle(Ink.soft).lineLimit(1)
            }
            HStack(spacing: 10) {
                WishField(desk: desk, size: 16, floats: true)
                if !board.wish.isEmpty { GoKey(side: 32) { desk.go() } }
            }
            .padding(.leading, 16)
            .padding(.trailing, 6)
            .frame(minHeight: 44)
            .background(Ink.fill, in: RoundedRectangle(cornerRadius: 22, style: .continuous))
        }
    }

    @ViewBuilder private var more: some View {
        VStack(alignment: .leading, spacing: 0) {
            switch board.moment {
            case let .counting(check, _), let .going(check): Called(check: check, size: 17)
            case let .calling(live):
                if live.isRinging || live.call == nil { Text(live.call == nil ? "Next, in a moment." : "Ringing. Go on working.").words(17).foregroundStyle(Ink.soft) } else if !live.said.contains(where: { $0.speaker != .note }) { OnTheWay(live: live, size: 24) } else {
                    LiveWords(said: live.said, them: live.who.short, pace: pace, high: 176, size: 17, names: 96).id(live.call?.id)
                }
                if let errand = live.errand, errand.places.count > 1 { PlaceList(errand: errand, now: live).padding(.top, 10) }
            default: EmptyView()
            }
            if board.hasToWait { nextOne.padding(.top, 14) }
            Button("Open the window") { desk.openWindow() }.buttonStyle(QuietKey(size: 14)).padding(.leading, -8).padding(.top, 8)
        }
        .padding(.horizontal, 24)
        .padding(.top, 8)
        .padding(.bottom, 14)
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}

/// The answer, or what needs the person. It has no keyboard, so a question goes on in the panel.
private struct Card: View {
    let desk: Desk
    @Environment(\.fixedTime) private var fixed

    private var board: Switchboard { desk.board }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack(spacing: 10) {
                Keypad(side: 22)
                Text(who).words(14.5).foregroundStyle(Ink.soft).lineLimit(1)
                Spacer(minLength: 0)
                Text(time).words(14.5).foregroundStyle(Ink.soft)
            }
            Text(headline.line).title(32).foregroundStyle(Ink.text).fixedSize(horizontal: false, vertical: true).padding(.top, 13).accessibilityAddTraits(.isHeader)
            if showsBelow { Text(headline.below).words(15.5).lineSpacing(3).foregroundStyle(Ink.soft).fixedSize(horizontal: false, vertical: true).padding(.top, 8) }
            if case let .answered(errand, outcome) = board.moment {
                AnswerStage(desk: desk, errand: errand, outcome: outcome, isSmall: true).padding(.top, 16)
            } else {
                if let choice { ChoiceList(choice: choice) { choose($0) }.padding(.horizontal, -16).padding(.top, 8) }
                HStack { Spacer(minLength: 0); keys }.padding(.top, 14)
            }
        }
        .padding(.horizontal, 24)
        .padding(.top, 18)
        .padding(.bottom, 22)
    }

    private var headline: Headline { stuck?.headline ?? board.headline(at: fixed ?? .now) }
    /// Nothing runs, and a waiting one needs the person.
    private var stuck: Stuck? { if case .writing(nil) = board.moment { board.stuck } else { nil } }

    private var choice: Choice? { if case let .choosing(choice, _) = board.moment { choice } else { stuck?.choice } }

    private func choose(_ place: Int) {
        if stuck == nil { board.choose([place]) } else { board.goOn([place]) }
    }

    @ViewBuilder private var keys: some View {
        if let stuck { StuckKeys(desk: desk, stuck: stuck) } else {
            switch board.moment {
            case .asking:
                Button("Leave it") { board.back() }.buttonStyle(QuietKey())
                Button("Answer") { desk.comeForward() }.buttonStyle(Key(high: 40))
            case let .writing(trouble):
                Button("Leave it") { board.back() }.buttonStyle(QuietKey())
                Button(trouble?.button ?? "Try again") { if let trouble { desk.help(trouble) } else { desk.go() } }.buttonStyle(Key(high: 40))
            default: BarKeys(desk: desk, showsSaved: false)
            }
        }
    }

    private var showsBelow: Bool { if case let .answered(errand, _) = board.moment { errand.proof == nil } else { true } }

    private var who: String {
        switch board.moment {
        case let .answered(errand, _): errand.places.count == 1 ? errand.who : "\(countWords(errand.places.count)) places"
        case let .lookAtYourIPhone(doubt, _): doubt.who
        default: about
        }
    }

    /// Whoever finds the card hours later reads which wish it is.
    private var about: String {
        let words = stuck?.wish.sentence ?? board.sentence
        return words.isEmpty ? "Bluebox" : words
    }

    private var time: String { if case let .answered(errand, _) = board.moment { timeWords(errand.startedAt, now: fixed ?? .now) } else { "" } }
}
