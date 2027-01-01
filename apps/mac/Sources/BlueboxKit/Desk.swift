// spec/mac/index.md, "Story: Ask for a call from wherever I am / If you can't see the call, the pill is there"
import Foundation
import Observation

public enum Room: Int, CaseIterable, Sendable {
    case home
    case calls
    case voice
    case gear
}

/// The one body of glass that floats over everything else.
public enum Floating: Equatable, Sendable {
    case nothing
    /// The bar, in the middle of the screen.
    case panel
    /// At the top: who it is, how long, and the red button.
    case pill
    /// At the top: the answer, or what needs the person. It never takes the keyboard.
    case card

    // spec/mac/index.md, "Story: Ask for a call from wherever I am / If you can't see the call, the pill is there"
    /// `aWishIsStuck`: one that waited in the line needs the person.
    public init(_ moment: Moment, windowIsSeen: Bool, panelIsOpen: Bool, aWishIsStuck: Bool = false) {
        if windowIsSeen { self = .nothing; return }
        switch moment {
        case .counting, .going, .calling, .writingAnswer: self = .pill
        case .lookAtYourIPhone, .answered: self = .card
        case .reading: self = panelIsOpen ? .panel : .pill
        case .choosing, .asking, .refused, .notCalled: self = panelIsOpen ? .panel : .card
        case let .writing(trouble):
            // What was wrong with the words was said at once, in the place where they were written.
            let isNews = trouble.map { $0.help != .writeAgain } ?? false
            self = panelIsOpen ? .panel : isNews || aWishIsStuck ? .card : .nothing
        case .gone: self = panelIsOpen ? .panel : .nothing
        }
    }
}

/// Writes down what somebody says, straight into the bar.
@MainActor
public protocol Scribe: AnyObject {
    var isOn: Bool { get }
    /// The last words still come, and then it is off.
    func finish() async
    /// Off at once. What stands in the bar stays.
    func stop()
    /// Off at once, and the words from before come back.
    func cancel()
}

/// Everything the window, the panel and the menu bar share.
@MainActor
@Observable
public final class Desk {
    public let board: Switchboard
    public let book: CallBook
    public let voices: VoiceRoom
    public let gear: GearRoom
    public let bin: Bin

    public private(set) var room = Room.home
    public private(set) var isWindowOpen = false
    /// It is open, not hidden, not in the Dock, and not wholly behind something else.
    public private(set) var isWindowSeen = false
    /// The set-up fills the window, so nothing else in it can be seen.
    public var isSettingUp = false
    public private(set) var isPanelOpen = false
    /// The pill shows every word.
    public private(set) var isPillWide = false
    /// The list of saved ones in the bar.
    public private(set) var picksSaved = false
    public private(set) var savedAt = 0
    /// Goes up when the cursor belongs into the bar, or into the search.
    public private(set) var barTurn = 0
    public private(set) var searchTurn = 0
    /// Goes up when the card at the top should be looked at.
    public private(set) var nudge = 0

    /// What only the app itself can do.
    @ObservationIgnored public var openWindow: () -> Void = {}
    /// `isGo`: the person pressed Go, and with nothing left to set up it goes on from there.
    @ObservationIgnored public var getReady: (_ wish: String?, _ isGo: Bool) -> Void = { _, _ in }
    @ObservationIgnored public var openPage: (URL) -> Void = { _ in }
    @ObservationIgnored public var startProgramAgain: () -> Void = {}
    @ObservationIgnored public var isInFront: () -> Bool = { true }
    @ObservationIgnored public var copy: (String) -> Void = { _ in }
    @ObservationIgnored public var scribe: (any Scribe)?
    /// The answer that the shortcut showed. The next press may open the bar over it.
    @ObservationIgnored private var shownByTheShortcut: String?
    @ObservationIgnored private var isSending = false
    @ObservationIgnored private var shopping: Task<Void, Never>?
    /// True as long as this Mac can't call yet. Then Go leads to the set-up and the wish waits.
    public var needsSetUp = false
    public var stepsLeft = 0
    /// The one free call is on its way or on the line.
    public private(set) var isFreeCall = false
    @ObservationIgnored private var wasCallOn = false

    /// For somebody who is new here. Each can only be meant for the person who presses it.
    nonisolated public static let examples = ["Move my dentist to next week", "Ask my pharmacy if they are open on Sunday", "Ask my gym if I can bring my dog"]

    public init(board: Switchboard, bin: Bin, mouth: any Mouth, ear: any Ear, now: @escaping @Sendable () -> Date = { .now }) {
        self.board = board
        self.bin = bin
        book = CallBook(bin: bin, now: now)
        voices = VoiceRoom(bin: bin, mouth: mouth, ear: ear)
        gear = GearRoom(board: board, bin: bin)
        voices.callerName = { [board] in board.callerName }
        // The panel is small: a call would take it away from under the words of the person.
        board.mayGoOn = { [weak self] in self.map { $0.floating != .panel && !$0.isSettingUp } ?? true }
    }

    public var floating: Floating {
        if isSettingUp, isWindowSeen, !board.isBusy { return .nothing }
        return Floating(board.moment, windowIsSeen: isWindowSeen && !isSettingUp, panelIsOpen: isPanelOpen && !board.isAhead, aWishIsStuck: board.stuck.map { !$0.wasStopped } ?? false)
    }

    /// The program is there or gone. Every room asks it again.
    public func reached(_ service: (any HomeService)?) {
        book.reached(service)
        voices.reached(service)
        gear.reached(service)
    }

    /// Comes with every change of the switchboard.
    public func hearTheBoard() {
        book.hear(board.errands, running: Set(board.errands.filter(board.isRunning).map(\.id)))
        voices.callIs(on: isCallOn)
        noticeTheFreeCall()
        // A call needs the microphone, and its trouble must not take the keyboard away from another app.
        if isCallOn { scribe?.stop() }
        if isPanelOpen, board.moment.isGoing || board.line != .quiet { isPanelOpen = false }
    }

    private func noticeTheFreeCall() {
        guard isCallOn != wasCallOn else { return }
        wasCallOn = isCallOn
        isFreeCall = isCallOn && gear.account?.hasOnlyTheFreeCall == true && !board.errands.contains { $0.free?.wasUsed == true }
        if !isCallOn { gear.look() }
    }

    /// From the count on until the line is closed.
    public var isCallOn: Bool {
        if board.line != .quiet { return true }
        return switch board.moment {
        case .counting, .going, .calling: true
        default: false
        }
    }

    // MARK: Where to

    public func enter(_ next: Room) {
        if next != .voice { voices.beQuiet() }
        if room == .voice, next != .voice, voices.own != nil { voices.leaveOwn() }
        leaveSaved()
        if next != .home { scribe?.stop() }
        room = next
        switch next {
        case .home: break
        case .calls: book.look()
        case .voice: voices.look()
        case .gear: gear.look()
        }
    }

    public func windowOpened() {
        isWindowOpen = true
        windowIsSeen(true)
        if board.moment.belongsHome { enter(.home) }
        reachAll()
    }

    /// Hidden, in the Dock, on another desktop or behind something: then the pill and the card are there.
    public func windowIsSeen(_ isSeen: Bool) {
        let isSeen = isSeen && isWindowOpen
        guard isSeen != isWindowSeen else { return }
        isWindowSeen = isSeen
        if isSeen { (isPanelOpen, isPillWide) = (false, false) } else {
            scribe?.stop()
            voices.stopReading()
        }
    }

    private func reachAll() {
        book.look()
        gear.look()
    }

    public func windowClosed() {
        isWindowOpen = false
        windowIsSeen(false)
        isPillWide = false
        voices.leaveOwn()
        voices.beQuiet()
        leaveSaved()
    }

    /// The shortcut. In front of the window it only brings the cursor, everywhere else the panel comes. An answer that nobody has read is shown first.
    public func anywhere() {
        if showTheUnread() { return }
        if isWindowOpen {
            openWindow()
            enter(.home)
            putTheAnswerAway()
            barTurn += 1
            return
        }
        switch floating {
        case .pill:
            isPillWide.toggle()
            if isPillWide { barTurn += 1 }
        case .card:
            if case .lookAtYourIPhone = board.moment { return }
            putTheAnswerAway()
            openPanel()
        case .panel: closePanel()
        case .nothing: openPanel()
        }
    }

    private var unread: Errand? {
        guard case let .answered(errand, _) = board.moment, board.isUnseen(errand), shownByTheShortcut != errand.id, !(isWindowSeen && isInFront()) else { return nil }
        return errand
    }

    private func showTheUnread() -> Bool {
        guard let unread else { return false }
        shownByTheShortcut = unread.id
        if isWindowOpen {
            openWindow()
            enter(.home)
        } else { nudge += 1 }
        return true
    }

    /// The bar needs its place. An answer that nobody has read yet stays new.
    private func putTheAnswerAway() {
        guard case .answered = board.moment else { return }
        if unread == nil { board.close() } else { board.putAside() }
    }

    /// Something from outside: Spotlight, a menu, a dropped card. It fills the bar and never calls.
    public func bring(_ words: String) {
        let words = words.trimmingCharacters(in: .whitespacesAndNewlines)
        scribe?.stop()
        putTheAnswerAway()
        leaveSaved()
        if !words.isEmpty { board.put(words) }
        comeForward()
    }

    /// Where the person can write: the window, the panel, or the line in the pill while somebody is called.
    public func comeForward() {
        if isWindowOpen {
            enter(.home)
            openWindow()
            barTurn += 1
        } else { openPanel() }
    }

    public func openPanel() {
        leaveSaved()
        if floating == .pill { isPillWide = true } else { isPanelOpen = true }
        barTurn += 1
    }

    public func closePanel() {
        isPanelOpen = false
        scribe?.stop()
        leaveSaved()
        board.back()
    }

    /// A search that runs goes on, and then the pill comes. Words that wait only hide.
    public func panelLostTheKeys() {
        guard floating == .panel else { return }
        scribe?.stop()
        switch board.moment {
        case .writing:
            isPanelOpen = false
            leaveSaved()
        default: break
        }
    }

    public func widenPill() { isPillWide.toggle() }

    public func bringCursor() {
        enter(.home)
        putTheAnswerAway()
        barTurn += 1
    }

    public func bringSearch() {
        enter(.calls)
        searchTurn += 1
    }

    /// All the words of a call are in Calls and nowhere else.
    public func everyWord(of errand: Errand) {
        board.close()
        openWindow()
        enter(.calls)
        book.pick(errand: errand)
    }

    // MARK: Go

    /// Return, or the arrow.
    public func go() {
        if let scribe, scribe.isOn {
            guard !isSending else { return }
            isSending = true
            Task {
                await scribe.finish()
                isSending = false
                go()
            }
            return
        }
        if picksSaved {
            if let one = savedThatFit.indices.contains(savedAt) ? savedThatFit[savedAt] : nil { use(one) }
            return
        }
        switch board.moment {
        case .asking: board.answer()
        case let .notCalled(_, trouble): help(trouble)
        case .gone: startProgramAgain()
        case let .answered(errand, outcome) where board.wish.isEmpty: if outcome.triesAgainFirst { again(errand) } else { done() }
        default: send()
        }
    }

    private func send() {
        guard !board.wish.isEmpty else { return }
        if needsSetUp, !board.hasToWait { return getReady(board.sentence, true) }
        if board.hasToWait, let trouble = board.wish.trouble { return bin.say(trouble.words) }
        waits { board.ask() }
        isPillWide = false
    }

    /// Says it when a wish went into the line instead of out.
    private func waits(_ send: () -> Void) {
        let before = board.queue.count
        send()
        guard board.queue.count > before, let last = board.queue.last else { return }
        let name = board.saved.first { $0.wish == last }?.name ?? last.sentence
        bin.say(before == 0 ? "Next: \(name)" : "After \(before == 1 ? "one other" : "\(before) others"): \(name)")
    }

    public func help(_ trouble: Trouble) {
        help(trouble, for: board.sentence) { if case .writing = board.moment { send() } else { board.tryAgain() } }
    }

    private func help(_ trouble: Trouble, for words: String, again: () -> Void) {
        switch trouble.help {
        case let .openPage(page):
            if ["NO_KEY", "SIGN_IN"].contains(trouble.code) { return getReady(words, false) }
            if ["NO_VOICE", "NOT_FOUND"].contains(trouble.code) { return showVoices() }
            guard trouble.isAboutMoney, shopping != nil else {
                openPage(page)
                return waitForMinutes()
            }
            // They were in the shop already, so it is opened again only when nothing was bought there.
            Task {
                await lookForMinutes().value
                if board.isOutOfMoney { openPage(page) }
            }
        case .getThisMacReady: getReady(words, false)
        case .lookAtTheIPhone, .pressAgain, .writeAgain: again()
        }
    }

    // spec/mac/index.md, "Story: Ask for a call from wherever I am / A Go is good for two minutes"
    public func nothingToSetUp(for wish: String?, wasGo: Bool) {
        guard wasGo else { return board.thisMacIsReady() }
        guard let wish, !wish.isEmpty else { return }
        if board.stuck?.wish.sentence == wish { board.goOn() } else { board.ask() }
    }

    /// The one button of a waiting wish that could not go by itself.
    public func settleTheStuck() {
        guard let stuck = board.stuck else { return }
        if case .asking = stuck.step {
            board.takeUp()
            return comeForward()
        }
        if let trouble = stuck.trouble { help(trouble, for: stuck.wish.sentence) { board.goOn() } } else { board.goOn() }
    }

    // MARK: Back from the shop

    /// Whoever bought minutes comes back to a question that can be answered with Return.
    @discardableResult
    public func lookForMinutes() -> Task<Void, Never> {
        guard board.isOutOfMoney else { return Task {} }
        return Task {
            await gear.look().value
            if let account = gear.account, account.plan != nil, let left = account.minutesLeft, left > 0 { board.minutesAreThere(left) }
        }
    }

    /// The window of the browser says nothing when it is done, so the account is asked now and then.
    private func waitForMinutes() {
        shopping?.cancel()
        shopping = Task {
            for _ in 0..<120 where board.isOutOfMoney && !Task.isCancelled {
                try? await Task.sleep(for: .seconds(5))
                await lookForMinutes().value
            }
        }
    }

    public func showPlans() {
        if let page = URL(string: "https://app.blueboxphone.com/plans") { openPage(page) }
    }

    private func showVoices() {
        openWindow()
        enter(.voice)
    }

    /// Done with the answer. In the panel it goes away with it. At the top of the screen the next unread one takes its place.
    public func done() {
        board.close()
        isPanelOpen = false
        if !isWindowSeen, let next = board.nextUnread { board.open(next) }
    }

    public func again(_ errand: Errand) { again(board.wish(of: errand)) }

    public func again(_ row: CallRow) {
        if let errand = board.errands.first(where: { $0.id == row.errandId }) { return again(errand) }
        again(Wish(who: "\(row.best.name) \(phoneWords(row.best.number))", what: book.talks[row.best.id]?.task ?? ""))
    }

    /// During a call it waits behind it, and then nobody is led away from where they are.
    private func again(_ wish: Wish) {
        scribe?.stop()
        if needsSetUp, !board.hasToWait { return getReady(wish.sentence, true) }
        if !board.mayAsk, wish.trouble != nil { return bin.say("Open this call first. Then I know what to ask.") }
        if board.mayAsk, room != .home { enter(.home) }
        waits { board.again(wish) }
    }

    // MARK: What can be done with an answer

    /// Only the answer, for somebody who wants to pass it on.
    public func copyAnswer(_ errand: Errand) {
        copy(Notice.answer(errand, board.outcome(of: errand)).toCopy)
        bin.say("Copied.")
    }

    public func copyAnswer(_ row: CallRow) {
        copy(row.hasMany ? row.headline : "\(row.best.name): \(row.headline)")
        bin.say("Copied.")
    }

    public func copyEveryWord(_ errand: Errand) {
        guard let row = book.rows.first(where: { $0.errandId == errand.id }) else { return copyAnswer(errand) }
        copyEveryWord(row)
    }

    public func copyEveryWord(_ row: CallRow) {
        Task {
            copy(await book.words(of: row))
            bin.say("Copied, with every word.")
        }
    }

    public func delete(_ errand: Errand) {
        leaveTheAnswer(errand.id)
        book.delete(errand)
    }

    public func delete(_ row: CallRow) {
        leaveTheAnswer(row.errandId)
        book.delete(row)
    }

    /// What lies in the bin is not new and does not stand at Home.
    private func leaveTheAnswer(_ errandId: String?) {
        guard let errandId, !book.isRunning(errandId) else { return }
        if board.moment.shownAnswer?.id == errandId { board.close() }
        board.wasSeen(errandId)
    }

    /// Escape takes back the last thing, then goes home. It never hangs up.
    public func back() {
        if let scribe, scribe.isOn { return scribe.cancel() }
        if picksSaved { return leaveSaved() }
        if isWindowSeen, room == .voice, voices.own != nil { return voices.own?.isOn == true && voices.own?.step == .read ? voices.stopReading() : voices.leaveOwn() }
        if isWindowSeen, room == .calls, !book.search.isEmpty { book.search = ""; return }
        if isWindowSeen, room != .home { return enter(.home) }
        if floating == .panel, board.moment == .writing(nil) { return closePanel() }
        if floating == .pill, isPillWide { isPillWide = false; return }
        if board.moment == .writing(nil), !board.wish.isEmpty, !board.isBorrowed { return }
        board.back()
    }

    // MARK: Saved ones

    public var savedThatFit: [SavedErrand] {
        let typed = picksSaved ? board.sentence.trimmingCharacters(in: .whitespacesAndNewlines) : ""
        return typed.isEmpty ? board.saved : board.saved.filter { "\($0.name) \($0.wish.sentence)".localizedStandardContains(typed) }
    }

    public func pickSaved() {
        if picksSaved { return leaveSaved() }
        guard board.mayAsk || board.hasToWait else { return }
        scribe?.stop()
        if isWindowSeen { enter(.home) } else { openPanel() }
        putTheAnswerAway()
        if board.mayAsk { board.back() }
        picksSaved = true
        savedAt = 0
        barTurn += 1
    }

    public func leaveSaved() { if picksSaved { picksSaved = false } }

    public func walkSaved(_ steps: Int) {
        let count = savedThatFit.count
        if count > 0 { savedAt = (savedAt + steps + count) % count }
    }

    /// Command 1 to 4 in the panel. Somebody who is new here sees examples there, and they only fill the bar.
    public func use(at place: Int) {
        if board.saved.indices.contains(place) { return use(board.saved[place]) }
        guard board.saved.isEmpty, Desk.examples.indices.contains(place) else { return }
        use(example: Desk.examples[place])
    }

    public func use(example words: String) {
        board.sentence = words
        barTurn += 1
    }

    public func use(_ one: SavedErrand) {
        picksSaved = false
        scribe?.stop()
        if needsSetUp, !board.hasToWait { return getReady(one.wish.sentence, true) }
        waits { board.use(one) }
        if board.partToChange != nil { comeForward() }
    }

    public func isSaved(_ errand: Errand) -> Bool {
        let wish = board.wish(of: errand)
        return board.saved.contains { $0.wish == wish }
    }

    public func save(_ errand: Errand) { save(board.wish(of: errand), places: errand.places.map(\.who)) }

    public func save(_ wish: Wish, places: [String]) {
        guard !board.saved.contains(where: { $0.wish == wish }) else { return }
        let name = nameToSave(wish, places: places)
        Task { bin.say(await board.save(wish, as: name).value?.words ?? "Saved as “\(name)”.") }
    }

    // MARK: Leaving

    /// What was deleted a moment ago goes for good before the app does.
    public func finish() async { await bin.empty() }
}

extension Moment {
    /// The window opens where this can be seen.
    var belongsHome: Bool {
        switch self {
        case .writing(nil), .gone: false
        default: true
        }
    }

    var shownAnswer: Errand? { if case let .answered(errand, _) = self { errand } else { nil } }
}
