// spec/mac/index.md, "Story: Ask for a call from wherever I am / Go is the only yes, and Stop is there before the first ring"
import BlueboxKit
import SwiftUI

/// From Go to the goodbye: who, and what is said. The time and the red button are in the bar, where nothing can move them.
struct LiveStage: View {
    let board: Switchboard
    let pace: LivePace
    var isLow = false
    @Environment(\.fixedTime) private var fixed

    private var high: Double { isLow ? 148 : 178 }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            stage.frame(maxWidth: .infinity, minHeight: high, alignment: .topLeading)
            if case let .calling(live) = board.moment, let errand = live.errand, errand.places.count > 1 {
                Hairline().padding(.top, 18)
                PlaceList(errand: errand, now: live).padding(.top, 8)
            }
        }
    }

    @ViewBuilder private var stage: some View {
        switch board.moment {
        case let .counting(check, _), let .going(check): Called(check: check).transition(.opacity)
        case let .calling(live) where live.isRinging || live.call == nil:
            Text(live.call == nil ? "The next one, in a moment." : "Ringing. \(phoneWords(live.call?.number ?? ""))").words(20).foregroundStyle(Ink.soft).monospacedDigit().transition(.opacity)
        case let .calling(live) where !live.said.contains { $0.speaker != .note }: OnTheWay(live: live).id(live.call?.id).transition(.opacity)
        case let .calling(live):
            VStack(alignment: .leading, spacing: 10) {
                LiveWords(said: live.said, them: live.who.short, pace: pace, high: high)
                if let words = live.nowOnTheLine { Text(words.closed).words(17, .medium).foregroundStyle(Ink.blue).monospacedDigit() }
            }
            .id(live.call?.id).transition(.opacity)
        default: EmptyView()
        }
    }
}

/// Whom it calls and what it says first, so there is something to read before the first ring.
struct Called: View {
    let check: Check
    var size = 20.0

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            VStack(alignment: .leading, spacing: 5) {
                ForEach(check.places) { place in
                    HStack(alignment: .firstTextBaseline, spacing: 12) {
                        Text(place.name == place.number ? phoneWords(place.number) : place.name).words(size * 0.85, .semibold).foregroundStyle(Ink.text)
                        if place.name != place.number { Text(phoneWords(place.number)).words(size * 0.8).monospacedDigit().foregroundStyle(Ink.soft).fixedSize() }
                        if check.places.count == 1, let where_ = place.whereWords { Text(where_).words(size * 0.75).foregroundStyle(Ink.faint).lineLimit(1) }
                    }
                    .lineLimit(1)
                }
            }
            if check.places.count > 1 { Text(check.asksAll ? "I ask all of them, then tell you the best one." : "One after the other, until the first yes.").words(size * 0.75).foregroundStyle(Ink.faint) }
            if !check.there.isEmpty { Text(check.there).words(size * 0.75).foregroundStyle(Ink.soft).fixedSize(horizontal: false, vertical: true) }
            Text("“\(check.says)”").words(size).lineSpacing(size * 0.2).foregroundStyle(Ink.soft).fixedSize(horizontal: false, vertical: true)
        }
    }
}

extension Place {
    var whereWords: String? {
        let words = [street, town].compactMap(\.self).joined(separator: ", ")
        return words.isEmpty ? nil : words
    }
}

/// A menu, music, a mailbox: nobody is there yet. What the line does now is large, and what came before stands above it.
struct OnTheWay: View {
    let live: LiveCall
    var size = 30.0

    var body: some View {
        VStack(alignment: .leading, spacing: size * 0.42) {
            ForEach(Array(live.onTheWay.dropLast().suffix(4).enumerated()), id: \.offset) { _, note in
                HStack(alignment: .firstTextBaseline, spacing: size * 0.4) {
                    Text(clockWords(note.at.timeIntervalSince(live.startedAt ?? note.at))).monospacedDigit().foregroundStyle(Ink.faint).frame(minWidth: size * 1.5, alignment: .leading)
                    Text(note.words).foregroundStyle(Ink.soft).lineLimit(2)
                }
                .words(size * 0.57)
            }
            if let now = live.nowOnTheLine { Text(now.closed).title(size).foregroundStyle(Ink.text).monospacedDigit().fixedSize(horizontal: false, vertical: true).swaps(now.filter { !$0.isNumber }) }
            Text(live.staysOn ? "I'll stay on. Go on with your day." : "Go on with your day. I'll tell you what comes out.").words(size * 0.57).foregroundStyle(Ink.soft).fixedSize(horizontal: false, vertical: true)
        }
        .frame(maxWidth: .infinity, alignment: .topLeading)
        .moves(Motion.smooth, live.onTheWay.count)
    }
}

/// Hang up, or Stop before anybody picked up. Command and full stop does the same.
struct StopKey: View {
    let board: Switchboard
    var isSmall = false

    var body: some View {
        Button { board.hangUp() } label: {
            HStack(spacing: 8) {
                Image(systemName: "phone.down.fill").font(.system(size: 13, weight: .semibold))
                if !isSmall { Text(board.isStopping ? "Stopping" : words) }
            }
        }
        .buttonStyle(Key(kind: .hangUp, high: isSmall ? 36 : 40))
        .disabled(board.isStopping)
        .help("Command and full stop")
        .accessibilityLabel(words)
    }

    private var words: String { board.stopWords ?? (board.moment == .reading ? "Stop" : "Hang up") }
}

/// 0:24, and it goes on by itself.
struct Clock: View {
    let since: Date?
    @Environment(\.fixedTime) private var fixed

    var body: some View {
        TimelineView(.periodic(from: since ?? .now, by: 1)) { line in
            Text(clockWords((fixed ?? line.date).timeIntervalSince(since ?? line.date))).monospacedDigit()
        }
    }
}

/// The words come one by one. Old ones leave at the top.
struct LiveWords: View {
    let said: [Said]
    let them: String
    let pace: LivePace
    var high = 178.0
    var size = 20.0
    var names = 112.0
    @State private var tall = 0.0
    @Environment(\.fixedTime) private var fixed

    var body: some View {
        TimelineView(.animation(minimumInterval: 1 / 20, paused: fixed != nil || !pace.isSpeaking(at: .now))) { line in
            let time = fixed ?? line.date
            let shown = said.filter { $0.speaker != .note && pace.out($0, at: time) > 0 }
            VStack(alignment: .leading, spacing: size * 0.6) {
                ForEach(shown) { one in
                    HStack(alignment: .firstTextBaseline, spacing: 0) {
                        Text(one.speaker == .bluebox ? "Bluebox" : them).words(size * 0.7, .medium).foregroundStyle(one.speaker == .bluebox ? Ink.blue : Ink.faint).lineLimit(1).frame(width: names, alignment: .leading)
                        Coming(words: one.words, out: pace.out(one, at: time), color: one.id == shown.last?.id ? Ink.text : Ink.soft).words(size).lineSpacing(size * 0.22).fixedSize(horizontal: false, vertical: true)
                    }
                    .transition(.opacity)
                }
            }
            .frame(maxWidth: .infinity, alignment: .topLeading)
            .onGeometryChange(for: Double.self) { $0.size.height } action: { tall = $0 }
            .moves(Motion.smooth, shown.count)
        }
        .frame(height: high, alignment: tall > high ? .bottomLeading : .topLeading)
        .clipped()
        .mask {
            LinearGradient(stops: [.init(color: .black.opacity(tall > high ? 0 : 1), location: 0), .init(color: .black, location: 0.24)], startPoint: .top, endPoint: .bottom)
        }
        .moves(Motion.smooth, tall > high)
        .accessibilityElement(children: .combine)
        .accessibilityLabel("What is being said")
        .accessibilityValue(said.last.map { "\($0.speaker == .bluebox ? "Bluebox" : them): \($0.words)" } ?? "")
    }
}

/// A sentence of which only the first words are there yet. The whole one keeps its place, so nothing jumps.
struct Coming: View {
    let words: String
    let out: Double
    let color: Ink
    @Environment(\.colorScheme) private var scheme

    var body: some View {
        if out >= Double(words.count) || out == .infinity { Text(words).foregroundStyle(color) } else { Text(partly) }
    }

    private var partly: AttributedString {
        var text = AttributedString()
        for (at, word) in words.split(separator: " ", omittingEmptySubsequences: false).enumerated() {
            var one = AttributedString(at == 0 ? String(word) : " \(word)")
            one.foregroundColor = color.of(scheme).opacity(min(1, max(0, (out - Double(at)) * 1.5)))
            text += one
        }
        return text
    }
}

/// One line for each place of a wish.
struct PlaceList: View {
    let errand: Errand
    var now: LiveCall?

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            ForEach(Array(errand.places.enumerated()), id: \.offset) { at, place in
                let isNow = now?.place == place && place.state == .calling
                let isGood = now == nil && place.ending == .gotIt
                HStack(alignment: .firstTextBaseline, spacing: 16) {
                    Text(place.who).words(15, isNow || isGood ? .semibold : .regular).foregroundStyle(isNow || isGood ? Ink.text : Ink.soft).lineLimit(1)
                    Spacer(minLength: 0)
                    Text(says(place, at)).words(15, isNow ? .semibold : .regular).foregroundStyle(isNow ? Ink.blue : isGood ? Ink.text : Ink.faint).lineLimit(1).monospacedDigit().swaps(says(place, at))
                }
                .frame(minHeight: 34)
                .accessibilityElement(children: .combine)
            }
        }
        .moves(Motion.smooth, errand.places)
    }

    private func says(_ place: CalledPlace, _ at: Int) -> String {
        switch place.state {
        case .calling: "Now"
        case .waiting: at == errand.places.firstIndex { $0.state == .waiting } ? "Next" : "Then"
        case .skipped: "Not called"
        case .done: place.ending == .nobodyPickedUp ? place.answer.moreThanNobody ?? "Nobody picked up" : place.ending == .gotIt && now == nil ? phoneWords(place.number) : place.answer ?? "Writing it down"
        }
    }
}
