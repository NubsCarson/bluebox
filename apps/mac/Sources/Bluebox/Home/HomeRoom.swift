// spec/mac/index.md, "Story: Use Bluebox like any other app"
import BlueboxKit
import SwiftUI

/// The headline, the line, what is going on, and the bar. When there is nothing to show yet, headline and bar stand in the middle.
struct HomeRoom: View {
    let desk: Desk
    let pace: LivePace
    let size: CGSize

    @State private var headHeight = 94.0
    @State private var barHeight = 64.0
    @State private var pluck: Date?
    @Environment(\.fixedTime) private var fixed

    private var board: Switchboard { desk.board }
    private var isLow: Bool { size.height < 720 }
    private var hasPills: Bool { !board.saved.isEmpty && board.wish.isEmpty && !desk.picksSaved && board.moment == .writing(nil) }
    private var top: Double { isLow ? 80 : 98 }
    private var isBare: Bool { board.isBare && !desk.picksSaved && desk.room == .home || board.isBare }
    private var middle: Double { max(top, size.height * 0.5 - headHeight - 44) }

    var body: some View {
        ZStack(alignment: .bottom) {
            ScrollView {
                VStack(alignment: .leading, spacing: 0) {
                    head.padding(.top, isBare ? middle : top)
                    PhoneLine(reach: 1, isBlue: isOnTheLine, isMoving: isOnTheLine, hum: hum)
                        .padding(.top, -10)
                        .padding(.bottom, -27)
                        .opacity(isBare ? 0 : 1)
                    if !isBare { HomeList(desk: desk, pace: pace, isLow: isLow).column() }
                }
                .padding(.bottom, barHeight + (hasPills ? 150 : 110))
            }
            .scrollIndicators(.never)
            .scrollDisabled(isBare)
            .softEdges(top: 24, bottom: isBare ? 0 : barHeight + (hasPills ? 74 : 30))
            bar.padding(.bottom, isBare ? max(24, size.height - middle - headHeight - 34 - barHeight) : 24)
        }
        .moves(Motion.soft, isBare)
        .onChange(of: board.line == .quiet) { _, isQuiet in if isQuiet { pluck = .now } }
    }

    private var head: some View {
        TimelineView(.periodic(from: .now, by: counts ? 0.2 : 3600)) { line in
            Head(headline: board.headline(at: fixed ?? line.date))
        }
        .onGeometryChange(for: Double.self) { $0.size.height } action: { headHeight = $0 }
        .column()
    }

    private var counts: Bool { if case .counting = board.moment { true } else { false } }

    private var bar: some View {
        VStack(alignment: .leading, spacing: 0) {
            if !isBare {
                if showsSteps { StepsLeft(desk: desk).padding(.bottom, 10) }
                Pills(desk: desk).padding(.bottom, 14)
            }
            Bar(desk: desk)
                .onGeometryChange(for: Double.self) { $0.size.height } action: { barHeight = $0 }
            if isBare {
                VStack(alignment: .leading, spacing: 14) {
                    Pills(desk: desk)
                    if showsSteps { StepsLeft(desk: desk) }
                }
                .padding(.top, 18).frame(height: 104, alignment: .top).padding(.bottom, -104)
            }
        }
        .column()
    }

    private var showsSteps: Bool { desk.needsSetUp && !desk.isCallOn }

    private var isOnTheLine: Bool {
        switch board.moment {
        case .counting, .going, .calling: true
        default: false
        }
    }

    private func hum(_ time: Date) -> Hum {
        guard case let .calling(live) = board.moment else { return Hum(isRinging: board.moment.isGoing, pluck: fixed == nil ? pluck : nil) }
        if live.isRinging { return Hum(isRinging: true) }
        let loud = pace.loudness(live.said, at: time)
        return Hum(bluebox: loud.bluebox, them: loud.them, pluck: pluck)
    }
}

/// Which words of the running call are out. The window, the panel and the line all ask the same one.
@MainActor
@Observable
final class LivePace {
    private var pace = TalkPace()
    private(set) var said: [Said] = []
    @ObservationIgnored private var call: String?

    /// `isInTheMiddle`: all but the last sentence were said before, for pictures.
    func hear(_ moment: Moment, at time: Date = .now, isInTheMiddle: Bool = false) {
        guard case let .calling(live) = moment else { return }
        if live.call?.id != call {
            call = live.call?.id
            pace = TalkPace()
        }
        if isInTheMiddle, live.said.count > 2 { pace.take(live.said.dropLast(), at: .distantPast) }
        pace.take(live.said, at: time)
        said = live.said
    }

    func out(_ one: Said, at time: Date) -> Double { pace.out(one, at: time) }
    func isSpeaking(at time: Date) -> Bool { pace.isSpeaking(at: time) }
    func loudness(_ said: [Said], at time: Date) -> (bluebox: Double, them: Double) { pace.loudness(said, at: time) }
}

/// What is going on, then what waits, then today's answers.
private struct HomeList: View {
    let desk: Desk
    let pace: LivePace
    let isLow: Bool

    private var board: Switchboard { desk.board }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            stage
            ForEach(Array(board.queue.enumerated()), id: \.offset) { place, wish in
                if place == 0, let stuck = board.stuck { StuckRow(desk: desk, stuck: stuck) } else {
                    Waiting(wish: wish, note: place == 0 ? board.whyItWaits : "Then") { board.leaveOut(place) }
                }
                Hairline()
            }
            VStack(alignment: .leading, spacing: 0) {
                ForEach(rows) { errand in
                    AnswerRow(errand: errand, outcome: board.outcome(of: errand), isNew: board.isUnseen(errand)) { board.open(errand) }
                        .contextMenu { AnswerMenu(again: { desk.again(errand) }, copy: { desk.copyAnswer(errand) }, copyAll: { desk.copyEveryWord(errand) }, delete: { desk.delete(errand) }) }
                    Hairline()
                }
                if board.moment.isResting || !rows.isEmpty { AllCalls(desk: desk).padding(.top, 10) }
            }
            .opacity(isDim ? 0.42 : 1)
        }
        .moves(Motion.smooth, rows.map(\.id))
        .moves(Motion.smooth, stageId)
        .moves(Motion.smooth, board.queue)
    }

    private var rows: [Errand] {
        let open = board.moment.shownErrand
        return board.today.filter { $0.id != open?.id && !desk.book.isGone($0) }
    }

    private var isDim: Bool {
        switch board.moment {
        case .writing(nil), .answered: false
        default: true
        }
    }

    private var stageId: String {
        switch board.moment {
        case .counting, .going, .calling: "call"
        case let .answered(errand, _): errand.id
        default: ""
        }
    }

    @ViewBuilder private var stage: some View {
        switch board.moment {
        case .counting, .going, .calling:
            LiveStage(board: board, pace: pace, isLow: isLow).padding(.top, 15).padding(.bottom, isLow ? 20 : 28).transition(.opacity)
            Hairline()
        case let .answered(errand, outcome):
            AnswerStage(desk: desk, errand: errand, outcome: outcome).padding(.top, 14).padding(.bottom, 24).id(errand.id).transition(.opacity)
            Hairline()
        default: EmptyView()
        }
    }
}

extension Moment {
    var isResting: Bool { self == .writing(nil) }

    var shownErrand: Errand? {
        switch self {
        case let .answered(errand, _), let .writingAnswer(errand): errand
        case let .calling(live): live.errand
        default: nil
        }
    }
}

/// The answer first, whose it is second.
struct AnswerRow: View {
    let errand: Errand
    let outcome: Outcome
    let isNew: Bool
    let press: () -> Void
    @Environment(\.fixedTime) private var fixed

    private var time: String { timeWords(errand.startedAt, now: fixed ?? .now) }
    private var who: String { errand.places.count == 1 ? errand.who : "\(countWords(errand.places.count)) places" }

    var body: some View {
        Button(action: press) {
            HStack(alignment: .firstTextBaseline, spacing: 12) {
                EndingMark(kind: .init(outcome), isNew: isNew).padding(.trailing, -2)
                Text(errand.bigWords(outcome)).words(17, isNew ? .semibold : .medium).foregroundStyle(isNew ? Ink.text : Ink.soft).lineLimit(1).layoutPriority(1)
                Text(who).words(15).foregroundStyle(Ink.faint).lineLimit(1)
                Spacer(minLength: 12)
                Text(time).words(14).monospacedDigit().foregroundStyle(Ink.faint).fixedSize()
            }
            .padding(.horizontal, 14)
            .frame(minHeight: 53)
        }
        .buttonStyle(RowKey())
        .padding(.horizontal, -14)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("\(errand.bigWords(outcome)) \(who), \(time)\(isNew ? ", new" : "")")
        .accessibilityAddTraits(.isButton)
        .accessibilityAction(.default, press)
    }
}

/// Written while a call ran. It goes out by itself when the line is free.
struct Waiting: View {
    let wish: Wish
    let note: String
    let leaveOut: () -> Void

    var body: some View {
        HStack(alignment: .firstTextBaseline, spacing: 12) {
            Text(wish.sentence).words(17, .semibold).foregroundStyle(Ink.text).lineLimit(1)
            Text(note).words(15).foregroundStyle(Ink.faint).lineLimit(1).layoutPriority(1)
            Spacer(minLength: 12)
            Button("Leave it out", action: leaveOut).buttonStyle(QuietKey(size: 14))
        }
        .frame(minHeight: 53)
    }
}

/// A waiting one that needs the person. It says what for, and the bar stays as it is.
struct StuckRow: View {
    let desk: Desk
    let stuck: Stuck

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            HStack(alignment: .firstTextBaseline, spacing: 12) {
                VStack(alignment: .leading, spacing: 2) {
                    Text(stuck.wish.sentence).words(17, .semibold).foregroundStyle(Ink.text).lineLimit(1)
                    Text(stuck.headline.line).words(15, .medium).foregroundStyle(Ink.blue).fixedSize(horizontal: false, vertical: true)
                }
                Spacer(minLength: 12)
                StuckKeys(desk: desk, stuck: stuck)
            }
            if let choice = stuck.choice { ChoiceList(choice: choice) { desk.board.goOn([$0]) }.padding(.horizontal, -16) }
        }
        .padding(.vertical, 10)
        .frame(minHeight: 53)
    }
}

struct StuckKeys: View {
    let desk: Desk
    let stuck: Stuck

    var body: some View {
        HStack(spacing: 8) {
            Button("Leave it out") { desk.board.leaveOut(0) }.buttonStyle(QuietKey(size: 14))
            if let words = stuck.button { Button(words) { desk.settleTheStuck() }.buttonStyle(Key(kind: .second)) }
        }
        .fixedSize()
        .disabled(!desk.board.mayAsk)
    }
}

/// The set-up was left for later. It goes on at the step that is open.
private struct StepsLeft: View {
    let desk: Desk

    var body: some View {
        HStack(spacing: 6) {
            Text("\(SetUpWords.menu(stepsLeft: max(1, desk.stepsLeft)) ?? "") until I can call.").words(15).foregroundStyle(Ink.soft)
            Button("Go on") { desk.getReady(desk.board.wish.isEmpty ? nil : desk.board.sentence, false) }.buttonStyle(QuietKey(color: Ink.blue))
        }
        .padding(.leading, 20)
    }
}

private struct AllCalls: View {
    let desk: Desk

    var body: some View {
        if !desk.book.rows.isEmpty {
            Button(desk.book.mayHaveMore || desk.book.isSearching ? "All calls" : "All \(desk.book.rows.count) calls") { desk.enter(.calls) }
                .buttonStyle(QuietKey())
                .padding(.leading, 20)
        }
    }
}
