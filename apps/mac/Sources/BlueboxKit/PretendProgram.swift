// spec/call/errand.md, "Story: Say who, what and go, and read one answer"
import Foundation

/// Answers like the program on this Mac and calls nobody. Every look brings the pretend call one sentence further.
public actor PretendProgram: HomeService {
    /// Where it dies, for tests: before it did what it was asked, or after it and before it could answer.
    public enum Death: Sendable {
        case readingAWish
        case beforeTheYes
        case afterTheYes
        case hangingUp
    }

    private enum Phase {
        case dialing
        case waiting(Int)
        case talking(Int)
        case writing
    }

    private struct Work {
        var errand: Errand
        var at = 0
        var phase = Phase.dialing
        var isStopped = false

        var place: CalledPlace { errand.places[at] }
        var person: PretendPlace { PretendPlace.town.first { $0.place.number == place.number } ?? .somebody(place, asks: errand.task) }

        mutating func set(_ state: CalledPlace.State, callId: String? = nil, ending: Ending? = nil, answer: String? = nil) {
            var places = errand.places
            places[at] = CalledPlace(name: place.name, number: place.number, state: state, callId: callId ?? place.callId, ending: ending, answer: answer)
            errand = errand.with(places: places, isWritingAnswer: state == .done && ending == nil)
        }
    }

    public private(set) var wishes: [Wish] = []
    public private(set) var yeses: [String] = []
    public private(set) var hangUps: [String] = []

    private var seen = Seen()
    private var kept: [SavedErrand]
    private var open: [String: [Place]] = [:]
    private var check: Check?
    private var work: Work?
    private var isDead = false
    private var death: Death?
    private var refusal: HomeTrouble?
    private var provesHangUps = true
    private var count = 0
    private var freeTries: Int?
    private var picksUp = false
    private let goesBy: Bool
    private let takesTime: Bool
    private let now: @Sendable () -> Date
    private let speak: Speak
    private var due = Date.distantPast
    private var shelf: PretendShelf

    /// Makes the sound of a voice that says these words.
    public typealias Speak = @Sendable (_ voiceId: String, _ words: String) async -> Data

    /// With `goesBy` false every call stays where it is until `step()`. With `takesTime` a sentence lasts as long as people need to say it.
    public init(goesBy: Bool = true, takesTime: Bool = false, isLived: Bool = false, saved: [SavedErrand] = PretendProgram.usual, now: @escaping @Sendable () -> Date = { .now }, speak: @escaping Speak = { _, words in PretendProgram.hum(words) }) {
        (self.goesBy, self.takesTime, self.now, self.speak) = (goesBy, takesTime, now, speak)
        kept = saved
        shelf = isLived ? .lived(now()) : PretendShelf()
        seen.errands = shelf.errands
        (seen.callerName, seen.numbers, seen.asksFirst) = (shelf.callerName, shelf.numbers, shelf.asksFirst)
    }

    public static let usual = [
        SavedErrand(id: "usual-1", name: "Move the dentist", wish: .appointment),
        SavedErrand(id: "usual-2", name: "Dog at the gym", wish: .dog),
        SavedErrand(id: "usual-3", name: "Friday at Luigi's", wish: .table),
    ]

    /// Something like a voice, for where no real one is needed.
    public static func hum(_ words: String) -> Data {
        let seconds = Double(words.split(separator: " ").count) * 0.3 + 0.4
        return wavFile((0..<Int(seconds * 8000)).map { at in
            let time = Double(at) / 8000
            return Int16(sin(time * 2 * .pi * 180) * abs(sin(time * 9)) * 9000)
        }, rate: 8000)
    }

    // MARK: Bad days

    public func dies(_ death: Death) { self.death = death }
    public func refusesTheYes(_ why: HomeTrouble?) { refusal = why }
    public func provesHangUps(_ does: Bool) { provesHangUps = does }
    public func die() { isDead = true }

    /// It only hung for a moment and forgot nothing.
    public func answersAgain() { (isDead, death) = (false, nil) }

    /// A new start: open checks are forgotten, the errand is over, and a call that ran may still be on the line.
    public func comeBack() {
        answersAgain()
        open = [:]
        check = nil
        if let call = seen.line.call { seen.line = .maybeOnThePhone(call) }
        if let work { stop(work, "Bluebox was closed before the answer was there.") }
    }

    private func isAlive(_ place: Death? = nil) throws {
        if let place, death == place { isDead = true }
        if isDead { throw HomeTrouble.noAnswer }
    }

    private func new(_ kind: String) -> String {
        count += 1
        return "\(kind)-\(count)"
    }

    // MARK: The wish

    public func read(_ wish: Wish) throws -> WishAnswer {
        wishes.append(wish)
        try isAlive(.readingAWish)
        check = nil
        let words = "\(wish.who) \(wish.what)".lowercased()
        if words.contains("pretend") {
            return .no(Refusal(reason: "If they ask, Bluebox says that it's an AI, so it can't say that it is you or somebody else.", instead: "It can ask the same thing for you."))
        }
        var found = PretendPlace.town.filter { $0.called.contains(where: words.contains) }.map(\.place)
        if found.isEmpty { found = PretendPast.all.map(\.place).filter { words.contains($0.name.lowercased()) || words.contains($0.name.short.lowercased()) }.prefix(1) + [] }
        if found.isEmpty, let number = numbers(in: wish.sentence).first { found = [Place(name: number, number: number)] }
        // Any hotel will do, so all of them are called. Two with the same name are not the same.
        if found.count == 1 || words.contains("hotel") && !found.isEmpty { return ready(found, wish.sentence) }
        let wishId = new("wish")
        open[wishId] = found
        return found.isEmpty
            ? .ask(Question(wishId: wishId, words: "What is the phone number of \(wish.who.isEmpty ? "this place" : wish.who)?", kind: .number, lookUp: wish.who.isEmpty ? nil : wish.who))
            : .choose(Choice(wishId: wishId, found: found))
    }

    public func pick(_ places: [Int], of wishId: String) throws -> WishAnswer {
        try isAlive()
        guard let found = open[wishId], !found.isEmpty else { throw HomeTrouble.refused(code: "wish_changed", words: "") }
        return ready(places.map { found[$0] }, wishes.last?.sentence ?? "")
    }

    public func answer(_ words: String, to wishId: String) throws -> WishAnswer {
        try isAlive()
        guard open[wishId] != nil else { throw HomeTrouble.refused(code: "wish_changed", words: "") }
        guard words.filter(\.isNumber).count >= 10 else {
            return .no(Refusal(reason: "This is not a whole phone number.", instead: "Write it with the area code."))
        }
        let who = wishes.last?.who ?? ""
        return ready([Place(name: who.isEmpty ? words : who, number: words)], wishes.last?.sentence ?? "")
    }

    private func ready(_ places: [Place], _ task: String) -> WishAnswer {
        let next = Check(wishId: new("wish"), places: places, task: task, says: PretendPlace.hello, mayTell: [], calledFor: "Rose")
        check = next
        return .ready(next)
    }

    // MARK: Go

    public func go(_ wishId: String) throws -> String {
        yeses.append(wishId)
        try isAlive(.beforeTheYes)
        if let refusal { throw refusal }
        if shelf.account.free == .triesAreUsed { throw HomeTrouble.refused(code: "NO_PLAN", words: "Nobody was called. Your three free tries are used.") }
        if shelf.account.free == .isUsedUp { throw HomeTrouble.refused(code: "NO_PLAN", words: "Nobody was called. Your free call is used.") }
        guard let check, check.wishId == wishId, work == nil else { throw HomeTrouble.refused(code: "wish_changed", words: "") }
        self.check = nil
        let places = check.places.map { CalledPlace(name: $0.name, number: $0.number, state: .waiting) }
        let errand = Errand(id: new("errand"), startedAt: now(), task: check.task, places: places)
        seen.errands.insert(errand, at: 0)
        work = Work(errand: errand)
        step()
        try isAlive(.afterTheYes)
        return errand.id
    }

    public func look() throws -> Seen {
        try isAlive()
        defer { if goesBy, !takesTime || now() >= due { step() } }
        return seen
    }

    public func step() {
        guard var next = work else { return }
        let (waits, said) = (next.person.waits, next.person.said)
        defer { due = now().addingTimeInterval(pause(after: next.phase, said)) }
        switch next.phase {
        case .dialing:
            let callId = new("call")
            next.set(.calling, callId: callId)
            next.phase = waits.isEmpty ? .talking(0) : .waiting(0)
            seen.line = .onThePhone(PhoneCall(id: callId, number: next.place.number, name: next.place.name))
            seen.startedAt[callId] = now()
        case let .waiting(count):
            guard let callId = next.place.callId else { return }
            seen.nowOnTheLine[callId] = waits[count]
            next.phase = count + 1 < waits.count ? .waiting(count + 1) : .talking(0)
        case let .talking(count):
            guard let callId = next.place.callId else { return }
            seen.nowOnTheLine[callId] = nil
            if count < said.count {
                let one = said[count]
                seen.said[callId, default: []].append(Said(id: one.id, speaker: one.speaker, words: one.words, at: now()))
                next.phase = .talking(count + 1)
            } else {
                seen.line = .quiet
                seen.ends[callId] = said.isEmpty ? .noAnswer : .saidGoodbye
                next.set(.done)
                next.phase = .writing
            }
        case .writing:
            let ending = next.person.ending
            next.set(.done, ending: ending, answer: next.person.answer)
            shelve(next)
            if next.isStopped || ending == .gotIt || next.at + 1 == next.errand.places.count {
                work = nil
                return show(paid(next.errand.finished()))
            }
            next.at += 1
            next.phase = .dialing
        }
        work = next
        show(next.errand)
    }

    private func pause(after phase: Phase, _ said: [Said]) -> TimeInterval {
        switch phase {
        case .dialing: 3.2
        case .waiting: 2.4
        case let .talking(count): count < said.count ? Double(said[count].words.split(separator: " ").count) * 0.36 + 1 : 1
        case .writing: 1.6
        }
    }

    private func shelve(_ done: Work) {
        guard let callId = done.place.callId else { return }
        let began = seen.startedAt[callId] ?? now()
        let turns = (seen.said[callId] ?? []).map { Spoken(isBluebox: $0.speaker == .bluebox, words: $0.words, at: $0.at ?? began) }
        let proof = done.person.proof.flatMap { proof in turns.first { $0.words.contains(proof) }?.words }
        let call = PastCall(
            id: callId, errandId: done.errand.id, name: done.place.name, number: done.place.number, startedAt: began, seconds: Int(now().timeIntervalSince(began)),
            ending: done.place.ending, answer: done.place.answer, proof: proof
        )
        shelf.calls.insert(WholeCall(call: call, task: done.errand.task, turns: turns), at: 0)
        if shelf.account.plan != nil { shelf.account = Account(plan: shelf.account.plan, minutesLeft: shelf.account.minutesLeft.map { max(0, $0 - 1) }, renewsAt: shelf.account.renewsAt, email: shelf.account.email) }
    }

    /// A call that reached nobody leaves the free one where it is, three times at most.
    private func paid(_ errand: Errand) -> Errand {
        guard let tries = freeTries, shelf.account.free == .isThere else { return errand }
        let wasUsed = errand.ending != .nobodyPickedUp
        freeTries = tries - 1
        if wasUsed || tries == 1 { shelf.account = Account(minutesLeft: 0, email: shelf.account.email, free: wasUsed ? .isUsedUp : .triesAreUsed) }
        return errand.with(free: FreeCall(wasUsed: wasUsed, triesLeft: tries - 1))
    }

    private func show(_ errand: Errand) {
        guard let at = seen.errands.firstIndex(where: { $0.id == errand.id }) else { return }
        seen.errands[at] = errand
    }

    // MARK: Hang up

    public func stopEverything() throws {
        try isAlive()
        if let call = seen.line.call { end(call) } else if let work { stop(work, "You hung up.") }
    }

    public func hangUp(_ callId: String) -> HangUp {
        hangUps.append(callId)
        guard (try? isAlive(.hangingUp)) != nil else { return .noAnswer }
        guard let call = seen.line.call else {
            if let work, work.errand.places.contains(where: { $0.callId == callId }) { stop(work, "You hung up.") }
            return .closed
        }
        // The next call began while the hand was on its way. It has to be closed by its own name.
        guard call.id == callId else {
            work?.isStopped = true
            return .closed
        }
        guard provesHangUps else {
            seen.line = .maybeOnThePhone(call)
            return .notProved
        }
        end(call)
        return .closed
    }

    public func callIsOver(_ callId: String) throws {
        try isAlive()
        guard provesHangUps else { throw HomeTrouble.refused(code: "person_required", words: "") }
        if let call = seen.line.call { end(call) }
    }

    private func end(_ call: PhoneCall) {
        seen.line = .quiet
        seen.ends[call.id] = .youHungUp
        if let work { stop(work, "You hung up.") }
    }

    private func stop(_ running: Work, _ why: String) {
        var last = running
        if last.place.callId != nil, last.place.ending == nil {
            last.set(.done, ending: .nobodyCouldSay, answer: why)
            shelve(last)
        }
        work = nil
        show(last.errand.finished())
    }

    public func forgetCall(_ callId: String) throws {
        try isAlive()
        seen.errands.removeAll { $0.places.contains { $0.callId == callId } }
        seen.said[callId] = nil
        shelf.calls.removeAll { $0.call.id == callId }
    }

    // MARK: Past calls

    public func calls(search: String, before: String?) throws -> CallPage {
        try isAlive()
        let words = search.split(separator: " ").map(String.init)
        let fits = shelf.calls.filter { call in
            let all = ([call.call.name, phoneWords(call.call.number), call.call.number, call.task, call.call.answer ?? ""] + call.turns.map(\.words)).joined(separator: "\n")
            return words.allSatisfy(all.localizedStandardContains)
        }
        let from = before.flatMap(Int.init) ?? 0
        let page = fits.dropFirst(from).prefix(50).map { call in
            let found = words.isEmpty ? nil : call.turns.first { !$0.isBluebox && words.contains(where: $0.words.localizedStandardContains) } ?? call.turns.first { words.contains(where: $0.words.localizedStandardContains) }
            return call.call.with(found: found)
        }
        return CallPage(calls: Array(page), next: fits.count > from + 50 ? String(from + 50) : nil)
    }

    public func call(_ callId: String) throws -> WholeCall {
        try isAlive()
        guard let call = shelf.calls.first(where: { $0.call.id == callId }) else { throw HomeTrouble.refused(code: "not_found", words: "This call is not there any more.") }
        return call
    }

    public func forgetAllCalls() throws {
        try isAlive()
        guard work == nil else { throw HomeTrouble.refused(code: "still_on_the_line", words: "Nothing was deleted. A call is still running or may still be on the line. End it first.") }
        shelf.calls = []
        (seen.errands, seen.said, seen.numbers) = ([], [:], [])
    }

    // MARK: Voices

    private var ownCount: Int { shelf.voices.count { $0.isOwn } }

    public func voices() throws -> Voices {
        try isAlive()
        if shelf.account == .nobody { throw HomeTrouble.refused(code: "NO_KEY", words: "Connect your account first.") }
        return Voices(all: shelf.voices, ownAllowed: 1, ownUsed: ownCount, whyNoOwn: ownCount < 1 ? nil : "You have room for one voice of your own. Record one again or delete one.")
    }

    public func choose(voice id: String) throws -> Voices {
        try isAlive()
        shelf.voices = shelf.voices.map { $0.with(isChosen: $0.id == id) }
        return try voices()
    }

    public func sample(of id: String) async throws -> VoiceSample {
        try isAlive()
        guard let voice = shelf.voices.first(where: { $0.id == id }) else { throw HomeTrouble.refused(code: "not_found", words: "This voice is not there any more.") }
        let words = PretendShelf.says(voice)
        return VoiceSample(sound: await speak(id, words), said: words)
    }

    public func newPage() throws -> PageToRead {
        try isAlive()
        return PretendShelf.page
    }

    public func make(from _: Data, sentenceId _: String, name: String, replaces: String?) async throws -> Voice {
        try isAlive()
        if takesTime { try? await Task.sleep(for: .seconds(2.6)) }
        let voice = Voice(id: new("own"), name: name, line: "Your own voice", isOwn: true, isChosen: true)
        shelf.voices = shelf.voices.filter { $0.id != replaces }.map { $0.with(isChosen: false) } + [voice]
        return voice
    }

    public func rename(voice id: String, to name: String) throws -> Voices {
        shelf.voices = shelf.voices.map { $0.id == id ? $0.with(name: name, isChosen: $0.isChosen) : $0 }
        return try voices()
    }

    public func delete(voice id: String) throws -> Voices {
        let wasChosen = shelf.voices.first { $0.id == id }?.isChosen == true
        shelf.voices.removeAll { $0.id == id && $0.isOwn }
        if wasChosen, let first = shelf.voices.first { return try choose(voice: first.id) }
        return try voices()
    }

    // MARK: The gear

    public func account() throws -> Account {
        try isAlive()
        return shelf.account
    }

    public func call(for name: String) throws {
        try isAlive()
        seen.callerName = name
    }

    public func save(number: String, as name: String) throws {
        try isAlive()
        let digits = number.filter(\.isNumber)
        guard digits.count >= 10 else { throw HomeTrouble.refused(code: "invalid_phone", words: "This is not a whole phone number. Write it with the area code.") }
        let whole = digits.count == 10 ? "+1\(digits)" : "+\(digits)"
        seen.numbers = (seen.numbers.filter { $0.number != whole } + [SavedNumber(number: whole, name: name)]).sorted { $0.name < $1.name }
    }

    public func forget(number: String) throws {
        try isAlive()
        seen.numbers.removeAll { $0.number == number }
    }

    public func askFirst(_ asks: Bool) throws {
        try isAlive()
        seen.asksFirst = asks
    }

    public func signOut() throws {
        try isAlive()
        shelf.account = .nobody
    }

    public func pickUp(_ change: PickUpChange) throws -> PickingUp {
        try isAlive()
        if change == .on, shelf.account.plan == nil { throw HomeTrouble.refused(code: "NO_PLAN", words: "Picking up calls is part of the plan.") }
        if change == .on, seen.callerName.isEmpty { throw HomeTrouble.refused(code: "no_name", words: "Ask for it, then do this again with name.") }
        if change != .look { picksUp = change == .on }
        return picksUp
            ? PickingUp(isOn: true, words: ["Bluebox picks up until midnight, after 3 rings.", "Everybody in your Contacts rings through. Numbers that are not in them are taken."])
            : PickingUp(isOn: false, words: ["Bluebox does not pick up. Your phone just rings."])
    }

    public func has(minutes: Int) { shelf.account = Account(plan: shelf.account.plan ?? "Bluebox", minutesLeft: minutes, renewsAt: shelf.account.renewsAt, email: shelf.account.email) }

    /// Somebody without a plan. Their first call is free, and after it the next one needs a plan.
    public func hasOnlyTheFreeCall(isOnSale: Bool? = false) {
        (freeTries, shelf.account) = (3, Account(minutesLeft: 0, email: "rose@example.com", free: .isThere, isOnSale: isOnSale))
    }

    // MARK: Saved

    public func saved() throws -> [SavedErrand] {
        try isAlive()
        return kept
    }

    public func save(_ wish: Wish, as name: String) throws {
        try isAlive()
        guard !name.isEmpty else { throw HomeTrouble.refused(code: "invalid_name", words: "Give it a name with 1 to 60 letters.") }
        kept.insert(SavedErrand(id: new("saved"), name: name, wish: wish), at: 0)
    }

    public func forget(savedId: String) throws {
        try isAlive()
        kept.removeAll { $0.id == savedId }
    }
}

extension PastCall {
    func with(found: Spoken?) -> PastCall {
        PastCall(id: id, errandId: errandId, name: name, number: number, startedAt: startedAt, seconds: seconds, ending: ending, answer: answer, proof: proof, found: found)
    }
}

extension Voice {
    func with(name: String? = nil, isChosen: Bool) -> Voice { Voice(id: id, name: name ?? self.name, line: line, isOwn: isOwn, isChosen: isChosen) }
}

extension Errand {
    func with(places: [CalledPlace], isWritingAnswer: Bool) -> Errand {
        Errand(id: id, startedAt: startedAt, task: task, places: places, ending: ending, answer: answer, proof: proof, isWritingAnswer: isWritingAnswer, free: free)
    }

    func with(free: FreeCall?) -> Errand {
        Errand(id: id, startedAt: startedAt, task: task, places: places, ending: ending, answer: answer, proof: proof, isWritingAnswer: isWritingAnswer, free: free)
    }

    /// One ending and one answer for all of its places, as the program does it.
    func finished() -> Errand {
        let places = places.map { $0.state == .waiting ? CalledPlace(name: $0.name, number: $0.number, state: .skipped) : $0 }
        let order: [Ending] = [.gotIt, .theySaidNo, .nobodyCouldSay, .nobodyPickedUp]
        let best = order.lazy.compactMap { ending in places.first { $0.ending == ending } }.first
        let isGood = best?.ending == .gotIt
        let answer = places.count == 1 ? best?.answer : isGood ? "\(best?.name ?? ""): \(best?.answer ?? "")" : "Nobody had it."
        let proof = PretendPlace.town.first { $0.place.number == best?.number && $0.ending == best?.ending }?.proof ?? (best?.answer == PretendPlace.fine ? PretendPlace.fineProof : nil)
        return Errand(
            id: id, startedAt: startedAt, task: task, places: places,
            ending: best?.ending ?? .nobodyPickedUp, answer: answer, proof: places.count == 1 || isGood ? proof : nil, free: free
        )
    }
}
