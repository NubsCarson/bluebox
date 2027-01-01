// spec/core/home.md, "Story: Look back at my calls"; spec/mac/index.md, "Story: See and manage everything without the website"
import AppKit
import BlueboxKit
import SwiftUI

/// Every call there ever was. The list on the left, the answer and every word on the right.
struct CallsRoom: View {
    let desk: Desk
    let size: CGSize

    private var book: CallBook { desk.book }
    private var wide: Double { min(356, max(292, size.width * 0.3)) }

    var body: some View {
        if book.isStuck, book.rows.isEmpty {
            Alone(headline: Headline("I can't open your calls.", "Nothing was deleted. The part of me that keeps them isn't answering.")) {
                Button("Look again") { book.look() }.buttonStyle(Key())
            }
        } else if book.rows.isEmpty, book.hasLooked, !book.isSearching, !desk.board.isBusy {
            Alone(headline: Headline("No calls yet.", "Every answer lands here, with every word that was said.")) {
                Button("Make the first one") { desk.bringCursor() }.buttonStyle(Key())
            }
        } else {
            HStack(spacing: 0) {
                CallList(desk: desk).frame(width: wide)
                Group {
                    if let row = book.row {
                        OneCall(desk: desk, row: row, top: size.height < 720 ? 80 : 98).id(row.id).transition(.opacity)
                    } else if book.isSearching, book.hasLooked, !book.isLooking {
                        Alone(headline: Headline("Nobody said that.", "Try another word. People rarely say what you think they said."), size: 36, inset: 50) { EmptyView() }
                    } else {
                        Color.clear
                    }
                }
                .frame(maxWidth: .infinity, maxHeight: .infinity)
                .moves(Motion.still, book.picked)
            }
        }
    }
}

/// A place with nothing in it but one sentence and one button.
struct Alone<Keys: View>: View {
    let headline: Headline
    var size = 44.0
    var inset = 0.0
    @ViewBuilder let keys: Keys

    var body: some View {
        VStack(alignment: .leading, spacing: 24) {
            Head(headline: headline, size: size)
            keys
        }
        .padding(.bottom, 40)
        .padding(.horizontal, inset)
        .column()
        .frame(maxHeight: .infinity)
    }
}

private struct CallList: View {
    let desk: Desk
    @State private var place = WindowPlace()
    @FocusState private var isSearching: Bool
    @Environment(\.fixedTime) private var fixed
    @Environment(\.isPicture) private var isPicture
    @Environment(\.textScale) private var scale

    private var book: CallBook { desk.book }

    var body: some View {
        VStack(spacing: 6) {
            search.padding(.top, 46).padding(.horizontal, 10)
            ScrollViewReader { reader in
                ScrollView {
                    LazyVStack(alignment: .leading, spacing: 0) {
                        if case let .calling(live) = desk.board.moment, !book.isSearching { now(live) }
                        ForEach(book.days) { day in
                            Text(day.name).words(12.5, .medium).foregroundStyle(Ink.faint).padding(.horizontal, 10).padding(.top, 16).padding(.bottom, 5).accessibilityAddTraits(.isHeader)
                            ForEach(day.rows) { row in one(row).id(row.id) }
                        }
                        if book.mayHaveMore { Color.clear.frame(height: 40).onAppear { book.lookForMore() } }
                    }
                    .padding(.horizontal, 8)
                    .padding(.bottom, 26)
                }
                .scrollIndicators(.never)
                .mask {
                    VStack(spacing: 0) {
                        LinearGradient(colors: [.clear, .black], startPoint: .top, endPoint: .bottom).frame(height: 12)
                        Rectangle()
                        LinearGradient(colors: [.black, .clear], startPoint: .top, endPoint: .bottom).frame(height: 34)
                    }
                }
                .onChange(of: book.picked) { _, picked in if let picked { withAnimation(Motion.smooth) { reader.scrollTo(picked) } } }
            }
        }
        .background(Ink.side, in: RoundedRectangle(cornerRadius: 16, style: .continuous))
        .overlay { RoundedRectangle(cornerRadius: 16, style: .continuous).strokeBorder(Ink.sideRim).allowsHitTesting(false) }
        .padding([.vertical, .leading], 8)
        .accessibilityElement(children: .contain)
        .accessibilityLabel("All calls")
    }

    /// Large letters need the room for the words themselves.
    private var hint: String { scale > 1.1 ? "Find a word" : "Find a word somebody said" }

    private var search: some View {
        HStack(spacing: 9) {
            Image(systemName: "magnifyingglass").font(.system(size: 13, weight: .medium)).foregroundStyle(Ink.soft)
            Group {
                if isPicture { Text(book.search.isEmpty ? hint : book.search).lineLimit(1).foregroundStyle(book.search.isEmpty ? Ink.faint : Ink.text).frame(maxWidth: .infinity, alignment: .leading) } else {
                    TextField("", text: Bindable(book).search, prompt: Text(hint).foregroundStyle(Ink.faint)).textFieldStyle(.plain).focused($isSearching)
                }
            }
            .words(14)
            .lineLimit(1)
            .accessibilityLabel("Find a word somebody said")
            if book.search.isEmpty { Text("⌘F").words(13, .medium).foregroundStyle(Ink.faint) } else {
                Button { book.search = "" } label: { Image(systemName: "xmark") }.buttonStyle(RoundKey(side: 20)).accessibilityLabel("Empty the search")
            }
        }
        .padding(.horizontal, 11)
        .frame(minHeight: 34)
        .background(Ink.fill, in: Capsule())
        .overlay { Capsule().strokeBorder(Ink.blue, lineWidth: 2).opacity(isSearching ? 1 : 0) }
        .contentShape(Capsule())
        .onTapGesture { isSearching = true }
        .background(place.view)
        .onChange(of: desk.searchTurn, initial: true) { old, now in
            guard now != old || now > 0 else { return }
            isSearching = true
            place.putTheCursorAtTheEnd()
        }
    }

    private func now(_ live: LiveCall) -> some View {
        Button { desk.enter(.home) } label: {
            VStack(alignment: .leading, spacing: 1) {
                Text(live.who).words(14.5, .semibold).lineLimit(1)
                HStack(alignment: .firstTextBaseline, spacing: 10) {
                    Text(live.position.map { "\($0), still calling" } ?? "On the phone").lineLimit(1)
                    Spacer(minLength: 0)
                    if live.startedAt != nil { Clock(since: live.startedAt) }
                }
                .words(12.5)
            }
            .foregroundStyle(Ink.blue)
            .padding(.horizontal, 10)
            .padding(.vertical, 8)
            .accessibilityElement(children: .combine)
            .background(Ink.fill, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
        }
        .buttonStyle(.plain)
        .padding(.top, 12)
    }

    private func one(_ row: CallRow) -> some View {
        let isNew = row.errandId.map { id in desk.board.errands.first { $0.id == id }.map(desk.board.isUnseen) ?? false } ?? false
        let isPicked = book.picked == row.id
        let time = timeWords(row.startedAt, now: fixed ?? .now)
        return Button {
            book.pick(row.id)
            seen(row)
        } label: {
            VStack(alignment: .leading, spacing: 0) {
                HStack(alignment: .firstTextBaseline, spacing: 8) {
                    EndingMark(kind: .init(row.ending), isNew: isNew, side: 16)
                    Marked(words: row.headline, search: book.search).words(14.5, isNew ? .bold : .semibold).foregroundStyle(Ink.text).lineLimit(2).fixedSize(horizontal: false, vertical: true)
                    Spacer(minLength: 0)
                }
                .frame(minHeight: 20)
                HStack(alignment: .firstTextBaseline, spacing: 8) {
                    Group {
                        if let found = row.found { Marked(words: "“\(around(found.words))”", search: book.search) } else { Marked(words: row.who, search: book.search) }
                    }
                    .words(13.5)
                    .foregroundStyle(Ink.soft)
                    .lineLimit(1)
                    Spacer(minLength: 0)
                    Text(time).words(12.5).monospacedDigit().foregroundStyle(Ink.faint).fixedSize()
                }
                .frame(minHeight: 19)
                .padding(.leading, 24 * scale)
            }
            .padding(.horizontal, 10)
            .padding(.top, 8)
            .padding(.bottom, 9)
        }
        .buttonStyle(RowKey(radius: 12, isPicked: isPicked))
        .contextMenu { AnswerMenu(again: { desk.again(row) }, copy: { desk.copyAnswer(row) }, copyAll: { desk.copyEveryWord(row) }, delete: { desk.delete(row) }) }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("\(row.headline) \(row.who), \(time)\(isNew ? ", new" : "")")
        .accessibilityAddTraits(isPicked ? [.isButton, .isSelected] : .isButton)
        .accessibilityAction(.default) { book.pick(row.id) }
    }

    private func seen(_ row: CallRow) { if let id = row.errandId { desk.board.wasSeen(id) } }

    /// The found word stands near the front, so the row shows it.
    private func around(_ words: String) -> String {
        guard let hit = hits(of: book.search, in: words).first else { return words }
        let before = words[..<hit.lowerBound].split(separator: " ")
        return before.count > 4 ? "… \(before.suffix(3).joined(separator: " ")) \(words[hit.lowerBound...])" : words
    }
}

private struct OneCall: View {
    let desk: Desk
    let row: CallRow
    let top: Double
    @State private var words = ""
    @Environment(\.fixedTime) private var fixed

    private var book: CallBook { desk.book }
    private var talk: WholeCall? { book.talk.flatMap { talk in row.calls.contains { $0.id == talk.call.id } ? talk : nil } }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 0) {
                Text(row.headline).title(36).foregroundStyle(Ink.text).fixedSize(horizontal: false, vertical: true).textSelection(.enabled).accessibilityAddTraits(.isHeader)
                facts.padding(.top, 10)
                if row.ending == .nobodyPickedUp {
                    Text(row.hasMany ? "Not one of them. That's not a no." : "Thirty seconds of ringing. That's not a no, just a lonely phone.").words(17).foregroundStyle(Ink.soft).padding(.top, 22)
                }
                if let proof = row.best.proof { Quote(words: proof, said: said).padding(.top, 26) }
                keys.padding(.top, 24)
                if row.hasMany { stops.padding(.top, 26) }
                if let talk, !talk.turns.isEmpty { Talk(talk: talk, search: book.search).padding(.top, 28).id(talk.call.id) }
                Text("Bluebox keeps the words here on your Mac, and no recording.").words(14).foregroundStyle(Ink.faint).padding(.top, 26)
            }
            .padding(.top, top)
            .padding(.horizontal, 50)
            .padding(.bottom, 80)
            .frame(maxWidth: 720)
            .frame(maxWidth: .infinity)
        }
        .scrollIndicators(.never)
        .softEdges(top: 24, bottom: 0)
        .task(id: row) { words = await book.words(of: row) }
    }

    private var facts: some View {
        let time = "\(dayWords(row.startedAt, now: fixed ?? .now) == "Today" ? "Today, " : dayWords(row.startedAt, now: fixed ?? .now) == "Yesterday" ? "Yesterday, " : "")\(timeWords(row.startedAt, now: fixed ?? .now))"
        return ViewThatFits(in: .horizontal) {
            HStack(spacing: 16) { parts(time) }
            VStack(alignment: .leading, spacing: 2) { parts(time) }
        }
        .words(15)
        .foregroundStyle(Ink.soft)
        .monospacedDigit()
        .textSelection(.enabled)
    }

    @ViewBuilder private func parts(_ time: String) -> some View {
        Text(row.who).lineLimit(1)
        if !row.hasMany, row.best.name != phoneWords(row.best.number) { Text(phoneWords(row.best.number)).fixedSize() }
        Text(time).fixedSize()
        Text(lengthWords(row.seconds)).fixedSize()
    }

    private var said: String {
        guard let whole = book.talks[row.best.id], let at = whole.proofTurn else { return "\(row.best.name) said that." }
        return "\(row.best.name) said that at \(clockWords(whole.second(of: whole.turns[at])))."
    }

    private var keys: some View {
        HStack(spacing: 10) {
            Button("Call again") { desk.again(row) }.buttonStyle(Key())
            if row.ending != .nobodyPickedUp, let wish { SaveKey(isSaved: desk.board.saved.contains { $0.wish == wish }) { desk.save(wish, places: row.stops.map(\.name)) } }
            Spacer(minLength: 0)
            if row.ending != .nobodyPickedUp {
                Button { desk.copyEveryWord(row) } label: { Image(systemName: "doc.on.doc") }.buttonStyle(RoundKey()).help("Copy every word").accessibilityLabel("Copy every word")
                ShareLink(item: words) { Image(systemName: "square.and.arrow.up") }.buttonStyle(RoundKey()).disabled(words.isEmpty).help("Share").accessibilityLabel("Share")
            }
            Button { desk.delete(row) } label: { Image(systemName: "trash") }.buttonStyle(RoundKey()).help("Delete").accessibilityLabel("Delete this call")
        }
    }

    private var wish: Wish? {
        if let errand = desk.board.errands.first(where: { $0.id == row.errandId }) { return desk.board.wish(of: errand) }
        return talk.map { Wish(who: "\(row.best.name) \(phoneWords(row.best.number))", what: $0.task) }
    }

    private var stops: some View {
        VStack(spacing: 0) {
            ForEach(row.stops) { stop in
                let isShown = stop.callId != nil && stop.callId == book.stop
                Button { book.show(stop.callId) } label: {
                    HStack(alignment: .firstTextBaseline, spacing: 20) {
                        Text(stop.name).words(15, isShown ? .semibold : .medium).foregroundStyle(isShown ? Ink.text : stop.callId == nil ? Ink.faint : Ink.soft).lineLimit(1)
                        Spacer(minLength: 0)
                        Text(stop.words).words(15).foregroundStyle(isShown ? Ink.soft : Ink.faint).lineLimit(1)
                    }
                    .padding(.horizontal, 12)
                    .frame(minHeight: 40)
                }
                .buttonStyle(RowKey(radius: 12, isPicked: isShown))
                .disabled(stop.callId == nil)
            }
        }
        .padding(.horizontal, -12)
    }
}

/// Every word with its second.
private struct Talk: View {
    let talk: WholeCall
    let search: String

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            Hairline().padding(.bottom, 18)
            VStack(alignment: .leading, spacing: 11) {
                ForEach(Array(talk.turns.enumerated()), id: \.offset) { at, turn in
                    let isSame = at > 0 && talk.turns[at - 1].isBluebox == turn.isBluebox
                    HStack(alignment: .firstTextBaseline, spacing: 0) {
                        Text(clockWords(talk.second(of: turn))).words(13).monospacedDigit().foregroundStyle(Ink.faint).frame(width: 46, alignment: .leading)
                        Text(turn.isBluebox ? "Bluebox" : talk.call.name.short).words(14, .medium).foregroundStyle(turn.isBluebox ? Ink.blue : Ink.faint).lineLimit(1).opacity(isSame ? 0 : 1).frame(width: 112, alignment: .leading)
                        Marked(words: turn.words, search: search)
                            .words(16, at == talk.proofTurn ? .semibold : .regular)
                            .lineSpacing(4)
                            .foregroundStyle(turn.isBluebox ? Ink.soft : Ink.text)
                            .fixedSize(horizontal: false, vertical: true)
                            .textSelection(.enabled)
                            .frame(maxWidth: .infinity, alignment: .leading)
                    }
                    .accessibilityElement(children: .combine)
                }
            }
        }
    }
}
