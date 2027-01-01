// spec/console/calls.md, "Story: Call somebody from my own phone"; spec/mac/index.md, "Story: Ask for a call from wherever I am"
import Foundation
import Observation

/// The whole way from a wish to its answer. A view shows `moment`, writes `wish` and `reply`, and presses. It changes nothing else.
@MainActor
@Observable
public final class Switchboard {
    public enum Reach: Sendable {
        case starting
        case here(any ErrandService)
        case cannotStart
    }

    public private(set) var moment = Moment.writing(nil)
    public private(set) var line = Line.quiet
    public private(set) var errands: [Errand] = []
    public private(set) var saved: [SavedErrand] = []
    /// The part of a saved wish that is asked again, to be marked in the text.
    public private(set) var partToChange: Range<String.Index>?
    /// The answer to the one question that may come back.
    public var reply = ""
    /// The first waiting wish is asked or counted right now. It has a line of its own and never touches the bar.
    public private(set) var isAhead = false
    /// The first waiting wish can't go by itself. It stays in its line until the person says something.
    public private(set) var stuck: Stuck?
    private var paper: Paper
    private var seen = Seen()

    @ObservationIgnored private let file: URL?
    @ObservationIgnored private let teller: any Teller
    @ObservationIgnored private let now: @Sendable () -> Date
    @ObservationIgnored private let wait: @Sendable (TimeInterval) async -> Void

    @ObservationIgnored private var reach = Reach.starting
    @ObservationIgnored private var reaches = 0
    @ObservationIgnored private var isNewHere = false
    @ObservationIgnored private var looks = 0
    @ObservationIgnored private var newestLook = 0
    @ObservationIgnored private var changes = 0
    @ObservationIgnored private var silentSince: Date?
    @ObservationIgnored private var quietSince: Date?
    @ObservationIgnored private var restsSince: Date?
    @ObservationIgnored private var pressedAt = Date.distantPast
    @ObservationIgnored private var lookedAt: Date?
    @ObservationIgnored private var busyAt: Date?
    @ObservationIgnored private var startsUnseen = 0
    @ObservationIgnored private var onTheWay: [String: [LineNote]] = [:]
    /// False while somebody writes in a place that a call would take away.
    @ObservationIgnored public var mayGoOn: () -> Bool = { true }

    @ObservationIgnored private var step = Moment.writing(nil)
    @ObservationIgnored private var turn = 0
    @ObservationIgnored private var waitsForTheProgram = false
    @ObservationIgnored private var mayAskAgain = false

    @ObservationIgnored private var begun: Errand?
    @ObservationIgnored private var sentYes: SentYes?
    @ObservationIgnored private var live: Set<String> = []

    @ObservationIgnored private var hangingUp: String?
    @ObservationIgnored private var hungUp: Set<String> = []
    @ObservationIgnored private var unproved: String?
    private var wantsQuiet = false
    @ObservationIgnored private var stopped: Set<String> = []

    private struct SentYes {
        let check: Check
        let wish: Wish
        let errandsBefore: Set<String>
        let isAhead: Bool
        var sawACall = false
    }

    /// Long enough to read a name and press Stop.
    /// Later than that the Mac slept or the program was away, and perhaps nobody is here any more.
    static let goIsGood: TimeInterval = 120
    /// Long enough to read an answer before the next call begins.
    static let rest: TimeInterval = 5
    static let patienceInACall: TimeInterval = 3
    static let patience: TimeInterval = 15
    /// The next place is called at most two minutes after the last one, spec/policy/index.md, "One Go covers one wish: the places that were shown, each called once, and nothing else".
    static let longestBreak: TimeInterval = 150

    /// `dataDir` nil keeps everything in memory, for tests and previews. `unseen`: so many old answers count as new, for the pretend app.
    public init(
        dataDir: URL?, teller: any Teller,
        unseen: Int = 0,
        now: @escaping @Sendable () -> Date = { .now },
        wait: @escaping @Sendable (TimeInterval) async -> Void = { try? await Task.sleep(for: .seconds($0)) }
    ) {
        file = dataDir.map(Paper.file)
        var kept = file.map(Paper.read) ?? Paper()
        // Only an answer that nobody has seen yet is worth more than an empty box.
        if let shown = kept.shown, !kept.waited.contains(shown) { kept.shown = nil }
        kept.takeTheQueueBack()
        paper = kept
        self.teller = teller
        self.now = now
        self.wait = wait
        startsUnseen = unseen
    }

    /// Stands in one place without a program, for previews. The moment comes out of the same rules as always.
    struct Pose {
        var step = Moment.writing(nil)
        var wish = Wish()
        var seen = Seen()
        var saved: [SavedErrand] = []
        var shown: String?
        var unseen: [String] = []
        var queue: [Wish] = []
        var reach: Reach
        var isHangingUp = false
        var isSilent = false
        var onTheWay: [LineNote] = []
    }

    init(posing pose: Pose, teller: any Teller, now: @escaping @Sendable () -> Date = { .now }) {
        var kept = Paper()
        (kept.wish, kept.shown, kept.unseen, kept.queue) = (pose.wish, pose.shown, pose.unseen, pose.queue)
        paper = kept
        file = nil
        self.teller = teller
        self.now = now
        wait = { _ in }
        (step, seen, saved, reach) = (pose.step, pose.seen, pose.saved, pose.reach)
        (line, errands) = (pose.seen.line, pose.seen.errands)
        live = Set(errands.map(\.id))
        if let callId = line.call?.id { onTheWay[callId] = pose.onTheWay }
        wantsQuiet = pose.isHangingUp
        silentSince = pose.isSilent ? .distantPast : nil
        moment = momentNow()
    }

    // MARK: The wish

    /// Kept at every letter, so it is there again after quitting, a crash or a power cut.
    public var wish: Wish {
        get { paper.wish }
        set {
            guard newValue != paper.wish else { return }
            keep {
                $0.left.removeAll { [before = $0.wish] in $0 == before }
                $0.wish = newValue
            }
            partToChange = nil
            reply = ""
            if !isAhead { forgetTheStep() }
        }
    }

    /// The same wish in the one line of the bar.
    public var sentence: String {
        get { wish.sentence }
        set { if newValue != wish.sentence { wish = Wish(what: newValue) } }
    }

    /// The part of a saved wish that is asked again, as it stands in the one line.
    public var partOfTheSentence: Range<String.Index>? {
        guard let part = partToChange else { return nil }
        let (words, before) = (sentence, sentence.count - wish.what.count)
        let start = words.index(words.startIndex, offsetBy: before + wish.what.distance(from: wish.what.startIndex, to: part.lowerBound))
        return start..<words.index(start, offsetBy: wish.what.distance(from: part.lowerBound, to: part.upperBound))
    }

    public var mayAsk: Bool {
        if isAhead { return false }
        return switch moment {
        case .writing, .choosing, .asking, .refused, .notCalled, .answered, .writingAnswer, .gone: true
        case .reading, .counting, .going, .calling, .lookAtYourIPhone: false
        }
    }

    /// Go. Bluebox reads the wish, shows whom it calls, and dials three seconds later, or ten when it is night there. During a call the wish waits behind it.
    @discardableResult
    public func ask() -> Task<Void, Never> {
        if hasToWait { return sentYes?.wish == wish && !isAhead ? done : queueUp() }
        guard mayAsk else { return done }
        if let trouble = wish.trouble {
            step = .writing(trouble)
            close()
            return done
        }
        close()
        return send()
    }

    private func send() -> Task<Void, Never> {
        keep { $0.shown = nil }
        partToChange = nil
        mayAskAgain = true
        pressedAt = now()
        return readTheWish()
    }

    @discardableResult
    public func choose(_ picks: [Int]) -> Task<Void, Never> {
        guard case let .choosing(choice, _) = moment, !picks.isEmpty, Set(picks).count == picks.count, picks.allSatisfy(choice.found.indices.contains) else { return done }
        pressedAt = now()
        return ask { try await $0.pick(picks, of: choice.wishId) }
    }

    @discardableResult
    public func answer() -> Task<Void, Never> {
        guard case let .asking(question, _) = moment else { return done }
        let words = reply.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !words.isEmpty else {
            step = .asking(question, .noReply)
            refresh()
            return done
        }
        pressedAt = now()
        return ask { try await $0.answer(words, to: question.wishId) }
    }

    /// Escape: away from an answer, or back to the words, which are all still there. What a saved wish put aside comes back.
    public func back() {
        if isAhead { return stopTheLine() }
        switch moment {
        case .answered, .writingAnswer: return close()
        case .going, .calling, .lookAtYourIPhone: return
        case .writing, .reading, .choosing, .asking, .refused, .counting, .notCalled, .gone: break
        }
        keep {
            if $0.left.contains($0.wish), !$0.aside.isEmpty { $0.aside.insert($0.wish, at: 0) }
            if $0.wish == $0.borrowed || $0.left.contains($0.wish), let before = $0.aside.popLast() { $0.wish = before }
            $0.borrowed = nil
        }
        partToChange = nil
        forgetTheStep()
    }

    private func forgetTheStep() {
        guard step.isAboutTheWish, step != .writing(nil) else { return }
        turn += 1
        waitsForTheProgram = false
        isAhead = false
        step = .writing(nil)
        refresh()
    }

    /// The wish that the step is about.
    private var subject: Wish { isAhead ? paper.queue.first ?? Wish() : wish }

    /// What came out of a wish. One that waited in the line never takes the bar for it.
    private func come(to next: Moment) {
        if isAhead {
            (isAhead, step) = (false, .writing(nil))
            stuck = paper.queue.first.map { Stuck(wish: $0, step: next) }
        } else {
            step = next
        }
        refresh()
    }

    private func readTheWish() -> Task<Void, Never> {
        let bare = subject.bare
        return ask { try await $0.read(bare) }
    }

    private func ask(_ question: @escaping @Sendable (any ErrandService) async throws -> WishAnswer) -> Task<Void, Never> {
        turn += 1
        let mine = turn
        step = .reading
        refresh()
        guard case let .here(service) = reach else {
            waitsForTheProgram = true
            return done
        }
        return Task {
            do {
                let answer = try await question(service)
                guard mine == turn else { return }
                show(answer)
            } catch {
                guard mine == turn else { return }
                await notRead(error)
            }
        }
    }

    private func show(_ answer: WishAnswer) {
        switch answer {
        case let .ready(check):
            if !isAhead { reply = "" }
            count(check)
        case let .choose(choice): come(to: .choosing(choice, nil))
        case let .ask(question): come(to: .asking(question, nil))
        case let .no(refusal): come(to: .refused(refusal))
        }
    }

    // spec/mac/index.md, "Story: Ask for a call from wherever I am / Go is the only yes, and Stop is there before the first ring"
    private func count(_ check: Check) {
        guard isGoGood else { return come(to: .writing(.stillWaiting)) }
        let mine = turn
        step = .counting(check, until: now().addingTimeInterval(TimeInterval(check.secondsToStop)))
        refresh()
        Task {
            await wait(TimeInterval(check.secondsToStop))
            guard mine == turn, case .counting = step else { return }
            guard isGoGood else { return come(to: .writing(.stillWaiting)) }
            if checkToGo != nil { return await go().value }
            // Something else took the line in the meantime.
            let wasInTheLine = isAhead
            forgetTheStep()
            if !wasInTheLine { _ = queueUp() }
        }
    }

    private var isGoGood: Bool { now().timeIntervalSince(pressedAt) <= Switchboard.goIsGood }

    private func notRead(_ error: any Error) async {
        let isSilent = error as? HomeTrouble == .noAnswer
        if mayAskAgain, isSilent || isOutdated(error) {
            mayAskAgain = false
            guard isSilent else { return await readTheWish().value }
            waitsForTheProgram = true
            return await look()
        }
        come(to: .writing(Trouble(error, otherwise: .notRead)))
    }

    private func isOutdated(_ error: any Error) -> Bool {
        if case .refused("wish_changed", _) = error as? HomeTrouble { true } else { false }
    }

    // MARK: Go

    /// The one yes, when the time is up. Two presses, a lost answer or a new start of the program never make a second errand out of it.
    @discardableResult
    public func go() -> Task<Void, Never> {
        guard let check = checkToGo, case let .here(service) = reach else { return done }
        turn += 1
        let yes = SentYes(check: check, wish: subject, errandsBefore: Set(errands.map(\.id)), isAhead: isAhead)
        sentYes = yes
        wantsQuiet = false
        step = .going(check)
        refresh()
        return Task {
            do {
                let errandId = try await service.go(check.wishId)
                changes += 1
                begin(errandId, yes)
            } catch {
                changes += 1
                await noGo(error, yes)
            }
            await look()
        }
    }

    private var checkInTheStep: Check? { if case let .counting(check, _) = step { check } else { nil } }
    private var checkToGo: Check? { if case let .counting(check, _) = moment { check } else { nil } }

    /// Once more after a trouble. It is a new Go, with its own three seconds.
    public func tryAgain() {
        guard case let .notCalled(check, _) = moment else { return }
        turn += 1
        mayAskAgain = true
        pressedAt = now()
        count(check)
    }

    /// The set-up that a trouble asked for is done. Whether to call now is a question, and Return answers it.
    public func thisMacIsReady() {
        func better(_ step: Moment) -> Moment? {
            switch step {
            case let .writing(trouble?), let .notCalled(_, trouble): trouble.leadsToTheSetUp ? .writing(.readyNow) : nil
            default: nil
            }
        }
        if let next = better(step) { step = next }
        if let now = stuck, let next = better(now.step) { stuck = Stuck(wish: now.wish, step: next) }
        refresh()
    }

    /// The person was in the shop and came back with minutes.
    public func minutesAreThere(_ minutes: Int) {
        func better(_ step: Moment) -> Moment? {
            guard case let .notCalled(check, trouble) = step, trouble.isAboutMoney else { return nil }
            return .notCalled(check, .minutesAreThere(minutes, who: check.places.count == 1 ? check.who.onTop : "all of them"))
        }
        if let next = better(step) { step = next }
        if let now = stuck, let next = better(now.step) { stuck = Stuck(wish: now.wish, step: next) }
        refresh()
    }

    /// Money is missing, in the bar or in the line.
    public var isOutOfMoney: Bool {
        [step, stuck?.step].contains { if case let .notCalled(_, trouble) = $0 { trouble.isAboutMoney } else { false } }
    }

    private func begin(_ errandId: String, _ yes: SentYes) {
        sentYes = nil
        if !yes.isAhead { reply = "" }
        (isAhead, step) = (false, .writing(nil))
        live.insert(errandId)
        if wantsQuiet { stopped.insert(errandId) }
        if line == .quiet { quietSince = now() }
        if !errands.contains(where: { $0.id == errandId }) {
            begun = Errand(
                id: errandId,
                startedAt: now(),
                task: yes.check.task,
                places: yes.check.places.map { CalledPlace(name: $0.name, number: $0.number, state: .waiting) }
            )
        }
        keep {
            $0.sent[errandId] = yes.wish
            if !$0.waited.contains(errandId) { $0.waited.append(errandId) }
            $0.shown = errandId
            $0.left.removeAll { $0 == yes.wish }
            if yes.isAhead, $0.queue.first == yes.wish { $0.queue.removeFirst() } else {
                if $0.wish == yes.wish { $0.wish = $0.aside.popLast() ?? Wish() }
                $0.borrowed = nil
            }
        }
        if stuck != nil { stuck = paper.queue.first.map { Stuck(wish: $0, step: .writing(nil)) } }
        refresh()
    }

    private func noGo(_ error: any Error, _ yes: SentYes) async {
        guard case .refused = error as? HomeTrouble else {
            step = .lookAtYourIPhone(.unsureIfItCalled(who: yes.check.who), nil)
            return refresh()
        }
        sentYes = nil
        guard subject == yes.wish, !wantsQuiet else {
            (wantsQuiet, isAhead, step) = (false, false, .writing(nil))
            return refresh()
        }
        if isOutdated(error) {
            mayAskAgain = false
            return await readTheWish().value
        }
        come(to: .notCalled(yes.check, Trouble(error, otherwise: .nobodyWasCalled)))
    }

    /// The program answers again after a yes that got no answer. An errand that was not there before is the one of this yes.
    private func settleTheYes() {
        if line != .quiet { sentYes?.sawACall = true }
        guard case .lookAtYourIPhone = step, let yes = sentYes else { return }
        if let errand = errands.first(where: { !yes.errandsBefore.contains($0.id) }) {
            begin(errand.id, yes)
        } else if line == .quiet {
            sentYes = nil
            come(to: .writing(yes.sawACall ? .stopped : .nobodyWasCalled))
        }
    }

    /// The program took the yes and then knows nothing of the errand. The words go back into the box.
    private func giveBack(_ lost: Errand) {
        begun = nil
        keep {
            $0.waited.removeAll { $0 == lost.id }
            if $0.shown == lost.id { $0.shown = nil }
            guard let words = $0.sent.removeValue(forKey: lost.id) else { return }
            if $0.wish.isEmpty { $0.wish = words } else { $0.aside.append(words) }
        }
        step = .writing(.stopped)
    }

    /// True while quitting would cut something off: a call, the way to the next place, the yes or the answer.
    public var isBusy: Bool {
        switch moment {
        case .going, .calling, .lookAtYourIPhone, .writingAnswer: true
        case .writing, .reading, .choosing, .asking, .refused, .counting, .notCalled, .answered, .gone: line != .quiet
        }
    }

    /// Who comes next while nobody is on the line. Quitting now would leave the wish half done.
    public var nextOnTheWay: String? {
        guard line == .quiet else { return nil }
        switch moment {
        case let .calling(live): return live.who
        case let .going(check): return check.who
        default: return nil
        }
    }

    // MARK: Hang up

    /// True in every moment in which somebody is, may be, or will be on the line.
    public var mayHangUp: Bool {
        if case .calling = moment { true } else { line != .quiet }
    }

    /// Stop was pressed, and the line is not closed yet.
    public var isStopping: Bool { wantsQuiet }

    /// What the red button says, whenever there is one.
    public var stopWords: String? {
        switch moment {
        case .counting, .going: "Stop"
        case let .calling(live): live.call == nil ? "Stop" : "Hang up"
        default: line == .quiet ? nil : "Hang up"
        }
    }

    /// One press ends the call and everything that would come after it. When it comes before the first ring, it counts from then on.
    @discardableResult
    public func hangUp() -> Task<Void, Never> {
        if isAhead, step.isAboutTheWish { forgetTheStep() }
        giveTheLineBack()
        // The line may be busy with a call that somebody else began. The one press ends that, too.
        if case .counting = step { forgetTheStep() }
        if case .going = step, case let .here(service) = reach {
            wantsQuiet = true
            return Task { try? await service.stopEverything() }
        }
        guard line != .quiet || underWay != nil else { return done }
        if let errand = underWay ?? errands.first(where: { holds($0, line.call) }) { stopped.insert(errand.id) }
        wantsQuiet = true
        return closeTheLine()
    }

    /// Between two places the last call of the errand stands for it: closing that one again stops the rest.
    private var callToClose: String? { line.call?.id ?? underWay?.places.last { $0.callId != nil }?.callId }

    private func closeTheLine() -> Task<Void, Never> {
        guard let callId = callToClose, hangingUp == nil, case let .here(service) = reach else {
            refresh()
            return done
        }
        hangingUp = callId
        hungUp.insert(callId)
        refresh()
        return Task {
            let answer = await service.hangUp(callId)
            changes += 1
            hangingUp = nil
            unproved = answer == .closed ? nil : callId
            await look()
        }
    }

    /// The person looked at the iPhone and says that there is no call. For a hang-up that was not proved, the Mac asks for the finger.
    @discardableResult
    public func itIsOver() -> Task<Void, Never> {
        guard case let .lookAtYourIPhone(doubt, _) = moment else { return done }
        guard case let .notProved(call) = doubt else {
            line = .quiet
            live.removeAll()
            if sentYes != nil {
                sentYes = nil
                come(to: .writing(nil))
            }
            if let begun { giveBack(begun) }
            refresh()
            return done
        }
        guard case let .here(service) = reach else { return done }
        return Task {
            var trouble: Trouble?
            do {
                try await service.callIsOver(call.id)
                unproved = nil
            } catch {
                trouble = Trouble(error, otherwise: .notChanged)
            }
            changes += 1
            await look()
            if case let .lookAtYourIPhone(doubt, _) = moment { moment = .lookAtYourIPhone(doubt, trouble) }
        }
    }

    // MARK: One after the other

    /// What stands in the line. The one that is asked or counted right now has left it.
    public var queue: [Wish] { isAhead ? Array(paper.queue.dropFirst()) : paper.queue }
    /// All that was sent and not called yet.
    public var waiting: [Wish] { paper.queue }

    /// What the bar is about. A waiting wish has a line of its own, so the bar goes on as if nothing ran.
    public var barMoment: Moment {
        guard isAhead else { return moment }
        return switch moment {
        case .reading, .counting, .going: .writing(nil)
        default: moment
        }
    }

    /// The line is taken, or in a moment. What is sent now waits behind it.
    public var hasToWait: Bool {
        if isAhead { return true }
        return switch moment {
        case .calling, .going, .lookAtYourIPhone: true
        default: false
        }
    }

    /// What stands behind a waiting one, so that nobody has to guess why it does not go.
    public var whyItWaits: String {
        if hasToWait { return "Next" }
        return switch moment {
        case .reading, .choosing, .asking, .refused, .counting, .notCalled: "After the one above"
        case .gone: "Waits until I'm back"
        default: mayGoOn() ? "Next" : "Waits until you are done writing"
        }
    }

    private func queueUp() -> Task<Void, Never> {
        guard wish.trouble == nil else { return done }
        let next = wish.bare
        keep {
            $0.queue.append(next)
            $0.wish = $0.aside.popLast() ?? Wish()
            $0.borrowed = nil
        }
        busyAt = now()
        return done
    }

    public func leaveOut(_ place: Int) {
        guard queue.indices.contains(place) else { return }
        if place == 0 { stuck = nil }
        keep { $0.queue.remove(at: isAhead ? place + 1 : place) }
    }

    /// The person settles what was in the way of the first waiting one. It goes from its own line, with its own three seconds.
    @discardableResult
    public func goOn(_ picks: [Int] = []) -> Task<Void, Never> {
        guard let now = stuck, mayAsk else { return done }
        keep { $0.shown = nil }
        turn += 1
        (stuck, mayAskAgain, isAhead, pressedAt) = (nil, true, true, self.now())
        switch now.step {
        case let .choosing(choice, _) where !picks.isEmpty && picks.allSatisfy(choice.found.indices.contains): return ask { try await $0.pick(picks, of: choice.wishId) }
        case let .notCalled(check, _):
            count(check)
            return done
        default: return readTheWish()
        }
    }

    /// Its question needs a written answer. So it comes into the bar, and what stood there makes room like for a saved one.
    public func takeUp() {
        guard let now = stuck, mayAsk else { return }
        stuck = nil
        keep {
            $0.queue.removeFirst()
            $0.shown = nil
        }
        borrow(now.wish)
        turn += 1
        (mayAskAgain, step) = (true, now.step)
        refresh()
    }

    /// Stop or Escape before the first ring of a waiting one.
    private func stopTheLine() {
        guard step.isAboutTheWish else { return }
        forgetTheStep()
        giveTheLineBack()
    }

    /// Stop means all of it. The first one comes back into the bar. When somebody writes there, they stay in their line and nobody calls them.
    private func giveTheLineBack() {
        guard let first = paper.queue.first else { return }
        guard wish.isEmpty else { return stuck = Stuck(wish: first, step: .writing(nil)) }
        stuck = nil
        keep {
            var words = $0.queue
            $0.queue = []
            if $0.wish.isEmpty { $0.wish = words.removeFirst() }
            $0.aside = (words.reversed() + $0.aside).suffix(10)
        }
    }

    // spec/mac/index.md, "Story: Ask for a call from wherever I am / A Go is good for two minutes"
    private func noticeWhatIsLate(wasAway: Bool) {
        let isTaken = if case .lookAtYourIPhone = moment { false } else { isBusy }
        let isLate = wasAway || !isTaken && busyAt.map { now().timeIntervalSince($0) > Switchboard.goIsGood } ?? false
        if isTaken { busyAt = now() }
        if isLate, stuck == nil, !isAhead { stuck = paper.queue.first.map { Stuck(wish: $0, step: .writing(.stillWaiting)) } }
    }

    private func goOnWithTheQueue() {
        let isFree = switch moment {
        case .answered, .writing: true
        default: false
        }
        guard !paper.queue.isEmpty, stuck == nil, !isAhead, isFree, line == .quiet, sentYes == nil, begun == nil, !wantsQuiet, mayGoOn() else { return restsSince = nil }
        let since = restsSince ?? now()
        restsSince = since
        guard now().timeIntervalSince(since) >= Switchboard.rest else { return }
        restsSince = nil
        // Somebody may not have read it yet. It stays new, and they hear of it in another way.
        if case let .answered(errand, outcome) = moment, isUnseen(errand) { teller.remind(.answer(errand, outcome)) }
        keep { $0.shown = nil }
        (isAhead, mayAskAgain, pressedAt) = (true, true, now())
        _ = readTheWish()
    }

    // MARK: The answers

    /// Over, and from today or not looked at yet. Everything else is in Calls.
    public var today: [Errand] {
        errands.filter { errand in
            !isUnderWay(errand) && !holds(errand, line.call) && (paper.unseen.contains(errand.id) || Calendar.current.isDate(errand.startedAt, inSameDayAs: now()))
        }
    }

    public var unseen: Int { errands.count { paper.unseen.contains($0.id) } }
    public func isUnseen(_ errand: Errand) -> Bool { paper.unseen.contains(errand.id) }

    /// What the person asked for, in their own words when they are still known.
    func asked(_ errand: Errand) -> Wish { paper.sent[errand.id] ?? Wish(what: errand.task) }

    public func open(_ errand: Errand) {
        guard errands.contains(where: { $0.id == errand.id }) else { return }
        keep {
            $0.unseen.removeAll { [shown = $0.shown] in $0 == shown }
            $0.shown = errand.id
        }
        refresh()
    }

    public func close() {
        keep {
            $0.unseen.removeAll { [shown = $0.shown] in $0 == shown }
            $0.shown = nil
        }
        refresh()
    }

    /// Something else needs its place. It counts as new until somebody has read it.
    public func putAside() {
        keep { $0.shown = nil }
        refresh()
    }

    public var nextUnread: Errand? { errands.first { isUnseen($0) && !isRunning($0) } }

    public func wasSeen(_ errandId: String) {
        keep { $0.unseen.removeAll { $0 == errandId } }
    }

    public func outcome(of errand: Errand) -> Outcome {
        Outcome(errand, wasStopped: stopped.contains(errand.id), ends: seen.ends)
    }

    public func said(with place: CalledPlace) -> [Said] { place.callId.flatMap { seen.said[$0] } ?? [] }

    /// The words the person wrote for it, or the next best thing for an errand that somebody else sent.
    public func wish(of errand: Errand) -> Wish {
        paper.sent[errand.id] ?? Wish(who: errand.places.map { $0.name.isEmpty ? $0.number : "\($0.name) \(phoneWords($0.number))" }.joined(separator: ", "), what: errand.task)
    }

    /// Once more. It is a new Go, with its own three seconds.
    @discardableResult
    public func again(_ errand: Errand) -> Task<Void, Never> { again(wish(of: errand)) }

    @discardableResult
    public func again(_ wish: Wish) -> Task<Void, Never> {
        guard mayAsk else {
            if wish.trouble == nil {
                keep { $0.queue.append(wish.bare) }
                busyAt = now()
            }
            return done
        }
        borrow(wish)
        return ask()
    }

    /// Words from outside make room for themselves like a saved wish does. Nobody is called by them.
    public func put(_ words: String) { borrow(Wish(what: words)) }

    public var isBorrowed: Bool { wish == paper.borrowed || wasLeft }
    /// It still waited when the app ended.
    public var wasLeft: Bool { paper.left.contains(wish) }

    /// It is called, will be called, or its answer is being written. It is no past call yet.
    public func isRunning(_ errand: Errand) -> Bool { isUnderWay(errand) || holds(errand, line.call) || isWriting(errand) }

    /// Takes away every word of it. A call that may still be on the line can't be taken away.
    @discardableResult
    public func delete(_ errand: Errand) -> Task<Trouble?, Never> {
        guard !isUnderWay(errand), !holds(errand, line.call), case let .here(service) = reach else { return Task { .notChanged } }
        return Task {
            do {
                for callId in errand.places.compactMap(\.callId) { try await service.forgetCall(callId) }
            } catch { return Trouble(error, otherwise: .notChanged) }
            changes += 1
            keep {
                $0.sent[errand.id] = nil
                if $0.shown == errand.id { $0.shown = nil }
            }
            await look()
            return nil
        }
    }

    // MARK: What the program knows about the person

    public var callerName: String { seen.callerName }
    public var numbers: [SavedNumber] { seen.numbers }
    public var asksFirst: Bool { seen.asksFirst }

    public func lookAgain() async {
        await look()
        if case let .here(service) = reach { await lookAtSaved(service) }
    }

    /// For somebody who wants everything gone from this Mac.
    public func forgetWhatWasWritten() {
        keep { $0 = Paper() }
        forgetTheStep()
        refresh()
    }

    // MARK: Saved wishes

    /// One press on a saved wish. A day or a time in it is asked first, everything else goes out.
    @discardableResult
    public func use(_ one: SavedErrand) -> Task<Void, Never> {
        let part = BlueboxKit.partThatChanges(in: one.wish.what)
        if part == nil { return again(one.wish) }
        guard mayAsk || hasToWait else { return done }
        borrow(one.wish)
        partToChange = part
        if mayAsk { close() }
        return done
    }

    @discardableResult
    public func save(_ wish: Wish, as name: String) -> Task<Trouble?, Never> {
        changeSaved { try await $0.save(wish.bare, as: name) }
    }

    @discardableResult
    public func forget(_ one: SavedErrand) -> Task<Trouble?, Never> {
        changeSaved { try await $0.forget(savedId: one.id) }
    }

    private func borrow(_ next: Wish) {
        let typed = wish
        let isTyped = !typed.isEmpty && typed != next && typed != paper.borrowed && !saved.contains { $0.wish == typed }
        wish = next
        keep {
            if isTyped { $0.aside = ($0.aside + [typed]).suffix(10) }
            $0.borrowed = next
        }
        if !isAhead { forgetTheStep() }
    }

    private func changeSaved(_ change: @escaping @Sendable (any ErrandService) async throws -> Void) -> Task<Trouble?, Never> {
        guard case let .here(service) = reach else { return Task { .notChanged } }
        return Task {
            var trouble: Trouble?
            do { try await change(service) } catch { trouble = Trouble(error, otherwise: .notChanged) }
            await lookAtSaved(service)
            return trouble
        }
    }

    private func lookAtSaved(_ service: any ErrandService) async {
        guard let next = try? await service.saved(), next != saved else { return }
        saved = next
    }

    // MARK: Looking

    /// The program is there, starts again or gave up. What it held in its memory is gone with it, so an open wish is read again.
    @discardableResult
    public func reached(_ next: Reach) -> Task<Void, Never> {
        reach = next
        reaches += 1
        silentSince = nil
        guard case let .here(service) = next else {
            hangingUp = nil
            switch step {
            case .choosing, .asking, .counting:
                // spec/mac/index.md, "Story: Ask for a call from wherever I am / A Go is good for two minutes"
                if checkInTheStep == nil { pressedAt = .distantPast }
                turn += 1
                step = .reading
                waitsForTheProgram = true
            default: break
            }
            refresh()
            return done
        }
        isNewHere = true
        waitsForTheProgram = false
        let reading = step == .reading ? readTheWish() : done
        return Task {
            await look()
            await lookAtSaved(service)
            await reading.value
        }
    }

    public var silentFor: TimeInterval { silentSince.map { now().timeIntervalSince($0) } ?? 0 }

    public func look() async {
        guard case let .here(service) = reach else { return refresh() }
        looks += 1
        let (mine, reachBefore, changesBefore) = (looks, reaches, changes)
        let next = try? await service.look()
        guard reachBefore == reaches, mine > newestLook else { return }
        guard let next else {
            silentSince = silentSince ?? now()
            return refresh()
        }
        silentSince = nil
        // What was asked before a press says nothing about the time after it.
        guard changesBefore == changes else { return refresh() }
        newestLook = mine
        take(next)
    }

    /// How long to wait until the next look.
    var pause: Duration {
        if wantsQuiet, line == .quiet { return .milliseconds(250) }
        return moment.isAboutTheWish || isAtRest ? .seconds(2) : .seconds(1)
    }

    private var isAtRest: Bool {
        switch moment {
        case .answered, .gone: true
        default: false
        }
    }

    private func take(_ next: Seen) {
        let wasAway = lookedAt.map { now().timeIntervalSince($0) > Switchboard.goIsGood } ?? false
        lookedAt = now()
        if next.line == .quiet { quietSince = quietSince ?? now() } else { quietSince = nil }
        isNewHere = false
        if seen != next { seen = next }
        if line != next.line { line = next.line }
        if errands != next.errands { errands = next.errands }
        rememberTheWay(next)
        if errands.contains(where: { $0.id == begun?.id }) { begun = nil }
        if line.call?.id != unproved { unproved = nil }
        if startsUnseen > 0, !errands.isEmpty {
            keep { $0.unseen = errands.prefix(startsUnseen).map(\.id) }
            startsUnseen = 0
        }
        settleTheYes()
        if let errand = errands.first(where: { holds($0, line.call) }) { follow(errand) }
        if let begun, line == .quiet { giveBack(begun) }
        tellTheAnswers()
        forgetWhatWasDeleted()
        refresh()
        noticeWhatIsLate(wasAway: wasAway)
        if wantsQuiet { stopTheRest() } else { goOnWithTheQueue() }
        if waitsForTheProgram {
            waitsForTheProgram = false
            _ = readTheWish()
        }
    }

    /// The program only says what the line does now. What came before is kept here as long as the call runs.
    private func rememberTheWay(_ next: Seen) {
        onTheWay = onTheWay.filter { $0.key == next.line.call?.id }
        guard let callId = next.line.call?.id, let words = next.nowOnTheLine[callId] else { return }
        var notes = onTheWay[callId] ?? []
        if let last = notes.last, last.isTheSame(as: words) { notes[notes.count - 1] = LineNote(words: words, at: last.at) } else { notes.append(LineNote(words: words, at: now())) }
        onTheWay[callId] = notes
    }

    private func holds(_ errand: Errand, _ call: PhoneCall?) -> Bool {
        call.map { call in errand.places.contains { $0.callId == call.id } } ?? false
    }

    private func follow(_ errand: Errand) {
        guard live.insert(errand.id).inserted || paper.shown != errand.id else { return }
        keep {
            $0.shown = errand.id
            if !$0.waited.contains(errand.id) { $0.waited.append(errand.id) }
        }
    }

    private func stopTheRest() {
        if line == .quiet, underWay == nil {
            wantsQuiet = false
            return refresh()
        }
        if case .maybeOnThePhone = line { return }
        if let callId = callToClose, !hungUp.contains(callId) { _ = closeTheLine() }
    }

    /// Without a call on the line, an errand goes on only in the hands of the same program, and not for ever.
    private func isUnderWay(_ errand: Errand) -> Bool {
        guard errand.hasPlacesLeft, live.contains(errand.id) else { return false }
        return holds(errand, line.call) || !hasBeenQuietTooLong
    }

    private var hasBeenQuietTooLong: Bool { quietSince.map { now().timeIntervalSince($0) > Switchboard.longestBreak } ?? false }

    private var underWay: Errand? { errands.first(where: isUnderWay) ?? begun.flatMap { isUnderWay($0) ? $0 : nil } }

    private func isWriting(_ errand: Errand) -> Bool { errand.isWritingAnswer && !hasBeenQuietTooLong }

    private func tellTheAnswers() {
        for id in paper.waited where begun?.id != id {
            guard let errand = errands.first(where: { $0.id == id }) else {
                keep { $0.waited.removeAll { $0 == id } }
                continue
            }
            if isUnderWay(errand) || holds(errand, line.call) || isWriting(errand) { continue }
            keep { $0.waited.removeAll { $0 == id } }
            if stopped.contains(id) { continue }
            keep { $0.unseen.append(id) }
            teller.prepare()
            teller.tell(.answer(errand, outcome(of: errand)))
        }
    }

    /// Deleting a call takes away the wish it belongs to, here too.
    private func forgetWhatWasDeleted() {
        let known = Set(errands.map(\.id) + [begun?.id].compactMap(\.self))
        keep {
            $0.sent = $0.sent.filter { known.contains($0.key) }
            $0.unseen.removeAll { !known.contains($0) }
        }
    }

    private func refresh() {
        let next = momentNow()
        if next == moment { return }
        if case let .lookAtYourIPhone(doubt, _) = next {
            if case let .lookAtYourIPhone(before, _) = moment {
                if before == doubt { return }
            } else {
                teller.tell(.lookAtYourIPhone(who: doubt.who))
            }
        }
        moment = next
    }

    /// Whoever may be on the line comes before everything else, then the answer, then the wish.
    private func momentNow() -> Moment {
        let isHere = if case .here = reach { true } else { false }
        let isLost = !isHere || isNewHere || silentFor > Switchboard.patienceInACall
        switch line {
        case let .maybeOnThePhone(call): return .lookAtYourIPhone(.notProved(call), nil)
        case let .onThePhone(call) where unproved == call.id: return .lookAtYourIPhone(.notProved(call), nil)
        case let .onThePhone(call): return isLost ? .lookAtYourIPhone(.lostTouch(who: call.who), nil) : .calling(liveCall(call))
        case .quiet: break
        }
        if case .lookAtYourIPhone = step { return step }
        if let errand = underWay { return isLost ? .lookAtYourIPhone(.lostTouch(who: errand.who), nil) : .calling(liveCall(nil)) }
        if case .going = step { return step }
        if case .cannotStart = reach { return .gone(.cannotStart) }
        if isHere, silentFor > Switchboard.patience { return .gone(.doesNotAnswer) }
        guard let shown = errands.first(where: { $0.id == paper.shown }) else { return step }
        return isWriting(shown) ? .writingAnswer(shown) : .answered(shown, outcome(of: shown))
    }

    private func liveCall(_ call: PhoneCall?) -> LiveCall {
        LiveCall(
            call: call,
            errand: call == nil ? underWay : errands.first { holds($0, call) },
            said: call.flatMap { seen.said[$0.id] } ?? [],
            nowOnTheLine: call.flatMap { seen.nowOnTheLine[$0.id] },
            onTheWay: call.flatMap { onTheWay[$0.id] } ?? [],
            startedAt: call.flatMap { seen.startedAt[$0.id] },
            isHangingUp: wantsQuiet
        )
    }

    private func keep(_ change: (inout Paper) -> Void) {
        var next = paper
        change(&next)
        if next == paper { return }
        paper = next
        if let file { try? next.write(to: file) }
    }

    private var done: Task<Void, Never> { Task {} }
}

extension Switchboard {
    /// Runs as long as the app. It follows the program through every new start and looks at it again and again.
    public func follow(_ program: Program, also tell: @escaping @MainActor (Program.State) -> Void = { _ in }) async {
        func reach(_ state: Program.State) {
            switch state {
            case .starting: reached(.starting)
            case let .running(home): reached(.here(HomeErrands(home)))
            case .cannotStart: reached(.cannotStart)
            }
            tell(state)
        }
        program.onChange = reach
        reach(program.state)
        while !Task.isCancelled {
            await look()
            if silentFor > 8 { program.lostTouch() }
            try? await Task.sleep(for: pause)
        }
    }
}
