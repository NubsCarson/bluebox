// spec/core/home.md, "Story: Look back at my calls"; spec/mac/index.md, "Story: See and manage everything without the website"
import Foundation
import Observation

/// One row of the list: one call, or all the calls of one wish.
public struct CallRow: Equatable, Identifiable, Sendable {
    public struct Stop: Equatable, Identifiable, Sendable {
        public let name: String
        public let number: String
        public let callId: String?
        public let ending: Ending?
        public let answer: String?

        public var id: String { callId ?? number }

        public var words: String {
            switch ending {
            case nil: callId == nil ? "Not called" : ""
            case .nobodyPickedUp: answer.moreThanNobody ?? "Nobody picked up"
            default: answer ?? "Nobody could say"
            }
        }
    }

    public let id: String
    public let errandId: String?
    public let calls: [PastCall]
    public let stops: [Stop]
    public let headline: String
    public let ending: Ending?
    /// The call that gave the answer.
    public let best: PastCall

    init(_ calls: [PastCall], errand: Errand?) {
        let inOrder = calls.sorted { $0.startedAt < $1.startedAt }
        let order: [Ending] = [.gotIt, .theySaidNo, .nobodyCouldSay, .nobodyPickedUp]
        best = order.lazy.compactMap { ending in inOrder.first { $0.ending == ending } }.first ?? inOrder[0]
        self.calls = inOrder
        errandId = best.errandId
        id = errandId ?? best.id
        let places = errand?.places ?? []
        stops = places.count > 1
            ? places.map { place in Stop(name: place.name, number: place.number, callId: inOrder.contains { $0.id == place.callId } ? place.callId : nil, ending: place.ending, answer: place.answer) }
            : inOrder.map { Stop(name: $0.name, number: $0.number, callId: $0.id, ending: $0.ending, answer: $0.answer) }
        ending = best.ending
        headline = stops.count > 1 ? errand?.answer ?? (best.ending == .gotIt ? "\(best.name): \(best.headline)" : best.headline) : best.headline
    }

    public var hasMany: Bool { stops.count > 1 }
    public var who: String { hasMany ? "\(countWords(stops.count)) places" : best.name }
    public var startedAt: Date { calls[0].startedAt }
    public var seconds: Int { calls.reduce(0) { $0 + $1.seconds } }
    /// Theirs before ours: people look for what they were told.
    public var found: Spoken? { calls.compactMap(\.found).first { !$0.isBluebox } ?? calls.compactMap(\.found).first }
}

public struct CallDay: Equatable, Identifiable, Sendable {
    public let name: String
    public let rows: [CallRow]
    public var id: String { name }
}

public func countWords(_ count: Int) -> String {
    ["No", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine"].indices.contains(count)
        ? ["No", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine"][count] : "\(count)"
}

/// Today, Yesterday, This week, Last week, then the months.
public func dayWords(_ date: Date, now: Date, calendar: Calendar = .current) -> String {
    if calendar.isDate(date, inSameDayAs: now) || date > now { return "Today" }
    let day = calendar.startOfDay(for: now)
    if let before = calendar.date(byAdding: .day, value: -1, to: day), date >= before { return "Yesterday" }
    if calendar.isDate(date, equalTo: now, toGranularity: .weekOfYear) { return "This week" }
    if let week = calendar.date(byAdding: .weekOfYear, value: -1, to: now), calendar.isDate(date, equalTo: week, toGranularity: .weekOfYear) { return "Last week" }
    let style = calendar.isDate(date, equalTo: now, toGranularity: .year) ? "LLLL" : "LLLL yyyy"
    return date.formatted(.verbatimIn(style, calendar))
}

/// The time today and yesterday, the weekday this week, and the date before that.
public func timeWords(_ date: Date, now: Date, calendar: Calendar = .current) -> String {
    switch dayWords(date, now: now, calendar: calendar) {
    case "Today", "Yesterday": now.timeIntervalSince(date) < 60 && now >= date ? "now" : date.formatted(.verbatimIn("h:mm a", calendar))
    case "This week": date.formatted(.verbatimIn("EEEE", calendar))
    default: date.formatted(.verbatimIn("MMM d", calendar))
    }
}

extension FormatStyle where Self == PatternStyle {
    static func verbatimIn(_ pattern: String, _ calendar: Calendar) -> PatternStyle { PatternStyle(pattern: pattern, calendar: calendar) }
}

/// The app speaks English everywhere, so its dates do, too.
struct PatternStyle: FormatStyle {
    let pattern: String
    let calendar: Calendar

    func format(_ date: Date) -> String {
        let writer = DateFormatter()
        writer.locale = Locale(identifier: "en_US_POSIX")
        writer.calendar = calendar
        writer.timeZone = calendar.timeZone
        writer.dateFormat = pattern
        return writer.string(from: date)
    }
}

/// Every call there ever was, as far as it was looked at.
@MainActor
@Observable
public final class CallBook {
    public private(set) var days: [CallDay] = []
    public private(set) var isStuck = false
    public private(set) var isLooking = false
    public private(set) var hasLooked = false
    public private(set) var mayHaveMore = false
    public private(set) var picked: String?
    /// The call of the picked row whose words are shown.
    public private(set) var stop: String?
    public private(set) var talks: [String: WholeCall] = [:]
    public var search = "" { didSet { if search != oldValue { lookSoon() } } }

    @ObservationIgnored private var service: (any HomeService)?
    @ObservationIgnored private let bin: Bin
    @ObservationIgnored private let now: @Sendable () -> Date
    @ObservationIgnored private var calls: [PastCall] = []
    @ObservationIgnored private var errands: [Errand] = []
    @ObservationIgnored private var running: Set<String> = []
    private var gone: Set<String> = []
    @ObservationIgnored private var next: String?
    @ObservationIgnored private var turn = 0
    @ObservationIgnored private var asking: Task<Void, Never>?

    public init(bin: Bin, now: @escaping @Sendable () -> Date = { .now }) {
        self.bin = bin
        self.now = now
    }

    public var rows: [CallRow] { days.flatMap(\.rows) }
    public var row: CallRow? { rows.first { $0.id == picked } }
    public var talk: WholeCall? { stop.flatMap { talks[$0] } }
    public var isSearching: Bool { !words.isEmpty }
    private var words: String { search.trimmingCharacters(in: .whitespacesAndNewlines) }

    // MARK: Looking

    @discardableResult
    public func reached(_ service: (any HomeService)?) -> Task<Void, Never> {
        self.service = service
        return look()
    }

    /// An errand began, ended or was deleted. The list is read again, and what is picked stays picked.
    /// `running`: wishes that are still called. They are no past calls, so they come into the list when they are over.
    public func hear(_ errands: [Errand], running: Set<String> = []) {
        guard errands != self.errands || running != self.running else { return }
        (self.errands, self.running) = (errands, running)
        put()
        look()
    }

    @discardableResult
    public func look() -> Task<Void, Never> { read(from: nil) }

    @discardableResult
    public func lookForMore() -> Task<Void, Never> {
        guard let next, !isLooking else { return Task {} }
        return read(from: next)
    }

    private func lookSoon() {
        asking?.cancel()
        turn += 1
        asking = Task {
            try? await Task.sleep(for: .milliseconds(160))
            if !Task.isCancelled { await look().value }
        }
    }

    private func read(from before: String?) -> Task<Void, Never> {
        guard let service else { return Task {} }
        turn += 1
        let (mine, asked) = (turn, words)
        isLooking = true
        return Task {
            let page = try? await service.calls(search: asked, before: before)
            guard mine == turn else { return }
            isLooking = false
            hasLooked = true
            isStuck = page == nil
            guard let page else { return }
            calls = before == nil ? page.calls : calls + page.calls
            next = page.next
            mayHaveMore = next != nil
            put()
        }
    }

    /// Calls of one wish are one row, where its newest call stands.
    private func put() {
        var order: [String] = []
        var groups: [String: [PastCall]] = [:]
        for call in calls where !gone.contains(call.id) && !running.contains(call.errandId ?? "") {
            let key = call.errandId ?? call.id
            if groups[key] == nil { order.append(key) }
            groups[key, default: []].append(call)
        }
        let rows = order.map { key in CallRow(groups[key] ?? [], errand: errands.first { $0.id == key }) }
        let time = now()
        var days: [CallDay] = []
        for row in rows {
            let name = dayWords(row.startedAt, now: time)
            if days.last?.name == name { days[days.count - 1] = CallDay(name: name, rows: days[days.count - 1].rows + [row]) } else { days.append(CallDay(name: name, rows: [row])) }
        }
        if days != self.days { self.days = days }
        if !rows.contains(where: { $0.id == picked }) { pick(rows.first?.id) } else if let picked, let row, !row.calls.contains(where: { $0.id == stop }) { pick(picked) }
    }

    // MARK: One of them

    public func pick(_ id: String?) {
        picked = id
        show(row.map { $0.calls.first { $0.found != nil } ?? $0.best }?.id)
    }

    public func pick(errand: Errand) {
        if !search.isEmpty { search = "" }
        pick(errand.places.count == 1 && !rows.contains { $0.id == errand.id } ? errand.places.first?.callId : errand.id)
    }

    public func show(_ callId: String?) {
        stop = callId
        guard let callId, let service else { return }
        Task {
            guard let whole = try? await service.call(callId) else { return }
            talks[callId] = whole
        }
    }

    public func walk(_ steps: Int) {
        let rows = rows
        guard !rows.isEmpty else { return }
        let at = rows.firstIndex { $0.id == picked } ?? 0
        pick(rows[min(rows.count - 1, max(0, at + steps))].id)
    }

    /// It goes at once and can come back for a few seconds. Only then the program forgets it for ever.
    public func delete(_ row: CallRow) { delete(row.calls.map(\.id), of: row) }

    /// The same for an answer at Home. Its calls may not be in the list yet.
    public func delete(_ errand: Errand) {
        if running.contains(errand.id) { return }
        delete(errand.places.compactMap(\.callId), of: rows.first { $0.errandId == errand.id })
    }

    func isRunning(_ errandId: String) -> Bool { running.contains(errandId) }

    /// It was deleted a moment ago and can still come back.
    public func isGone(_ errand: Errand) -> Bool { errand.places.contains { $0.callId.map(gone.contains) ?? false } }

    private func delete(_ ids: [String], of row: CallRow?) {
        guard let service, !ids.isEmpty else { return }
        let list = rows
        let at = list.firstIndex { $0.id == row?.id } ?? 0
        let after = list.indices.contains(at + 1) ? list[at + 1].id : at > 0 ? list[at - 1].id : nil
        gone.formUnion(ids)
        if let row, picked == row.id { pick(after) }
        put()
        bin.put("The call is deleted.") { [weak self] in
            self?.gone.subtract(ids)
            self?.put()
            if let row { self?.pick(row.id) }
        } forGood: { [weak self] in
            for id in ids {
                do { try await service.forgetCall(id) } catch HomeTrouble.refused(code: "action_rejected", _) { continue } catch {
                    self?.gone.subtract(ids)
                    self?.put()
                    return "This call could not be deleted. It is still there."
                }
            }
            await self?.look().value
            return nil
        }
    }

    // MARK: Taking the words along

    /// The answer, who, when, then every word with its second.
    public func words(of row: CallRow) async -> String {
        guard let service else { return "" }
        let time = "\(dayWords(row.startedAt, now: now())), \(timeWords(row.startedAt, now: now()))"
        var lines = [row.headline, row.hasMany ? "\(row.who), \(time)" : "\(row.best.name), \(phoneWords(row.best.number)), \(time)"]
        for call in row.calls {
            var whole = talks[call.id]
            if whole == nil { whole = try? await service.call(call.id) }
            guard let whole, !whole.turns.isEmpty else { continue }
            lines.append("")
            if row.hasMany { lines.append(call.name) }
            lines += whole.turns.map { "\(clockWords(whole.second(of: $0))) \($0.isBluebox ? "Bluebox" : call.name): \($0.words)" }
        }
        return lines.joined(separator: "\n")
    }
}

/// Finds every place where one of the searched words begins, without regard to capitals and accents.
public func hits(of search: String, in text: String) -> [Range<String.Index>] {
    let words = search.split(whereSeparator: { !$0.isLetter && !$0.isNumber })
    var found: [Range<String.Index>] = []
    for word in words {
        var from = text.startIndex
        while let hit = text.range(of: word, options: [.caseInsensitive, .diacriticInsensitive], range: from..<text.endIndex) {
            if !found.contains(where: { $0.overlaps(hit) }) { found.append(hit) }
            from = hit.upperBound
        }
    }
    return found.sorted { $0.lowerBound < $1.lowerBound }
}
