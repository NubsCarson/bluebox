import Foundation

/// Every moment of the app, standing still, for previews: `#Preview { MyView(board: .showing(.talking)) }`
public enum Scene: String, CaseIterable, Sendable {
    case empty
    case written
    case somethingMissing
    case reading
    case choosing
    case asking
    case refused
    case counting
    case countingMany
    case going
    case noYes
    case noPhone
    case noInternet
    case noMoney
    case freeCallsAreUp
    case stillWaiting
    case ringing
    case inAMenu
    case onHold
    case atAMailbox
    case talking
    case secondOfFour
    case betweenTwo
    case hangingUp
    case hangUpNotProved
    case lostTouch
    case unsureIfItCalled
    case writingAnswer
    case gotIt
    case gotItFromMany
    case theySaidNo
    case nobodyCouldSay
    case nobodyPickedUp
    case leftAMessage
    case freeCallUsed
    case freeCallNotUsed
    case freeCallOver
    case youHungUp
    case cannotStart
    case doesNotAnswer
}

/// Tells nobody. It remembers what it was told, for tests.
@MainActor
public final class QuietTeller: Teller {
    public private(set) var told: [Notice] = []
    public private(set) var reminded: [Notice] = []
    public private(set) var isPrepared = false

    public init() {}

    public func prepare() { isPrepared = true }
    public func tell(_ notice: Notice) { told.append(notice) }
    public func remind(_ notice: Notice) { reminded.append(notice) }
}

extension Switchboard {
    /// A pretend program behind it, and it moves: every wish of `Wish.table` and its friends can be played to the end.
    public static func playing() -> Switchboard {
        let board = Switchboard(dataDir: nil, teller: QuietTeller())
        board.reached(.here(PretendProgram()))
        return board
    }

    /// Goes on for as long as the view is there: `.task { await board.play() }`
    public func play() async {
        while !Task.isCancelled {
            await look()
            try? await Task.sleep(for: .seconds(1.4))
        }
    }

    /// With `earlier` the telephone was used before. The first of them were not looked at yet.
    public static func showing(_ scene: Scene, earlier: [Errand]? = nil, unseen: Int = 0, queue: [Wish] = [], isNew: Bool = false, now: @escaping @Sendable () -> Date = { .now }) -> Switchboard {
        var pose = pose(scene, earlier: earlier ?? [errand("errand-1", [.dentist], hoursAgo: 26, now()), errand("errand-2", [.gym], hoursAgo: 50, now())], now())
        pose.unseen = (earlier ?? []).prefix(unseen).map(\.id)
        pose.queue = queue
        if isNew { pose.saved = [] }
        return Switchboard(posing: pose, teller: QuietTeller(), now: now)
    }

    private static func pose(_ scene: Scene, earlier: [Errand], _ now: Date) -> Pose {
        var pose = Pose(saved: PretendProgram.usual, reach: .here(PretendProgram()))
        let shelf = PretendShelf.lived(now)
        (pose.seen.errands, pose.seen.callerName, pose.seen.numbers) = (earlier, shelf.callerName, earlier.isEmpty ? [] : shelf.numbers)

        func check(_ wish: Wish, _ places: [PretendPlace]) -> Check {
            Check(wishId: "wish-1", places: places.map(\.place), task: wish.what, says: PretendPlace.hello, mayTell: [], calledFor: "Rose")
        }
        func show(_ step: Moment, _ wish: Wish) { (pose.step, pose.wish) = (step, wish) }
        func notCalled(_ code: String) {
            show(.notCalled(check(.table, [.luigi]), Trouble(HomeTrouble.refused(code: code, words: ""), otherwise: .nobodyWasCalled)), .table)
        }
        func answered(_ places: [PretendPlace]) {
            pose.seen.errands = [errand("errand-3", places, hoursAgo: 0, now)] + earlier
            pose.shown = "errand-3"
        }
        /// The first ones are over, the next one is on the phone after `sentences`, or not called yet.
        func calling(_ places: [PretendPlace], done: Int = 0, sentences: Int?) {
            let whole = errand("errand-3", places, hoursAgo: 0, now)
            let rows = whole.places.enumerated().map { at, place in
                at < done ? place : CalledPlace(name: place.name, number: place.number, state: at == done && sentences != nil ? .calling : .waiting, callId: at == done && sentences != nil ? "call-9" : nil)
            }
            pose.seen.errands = [Errand(id: whole.id, startedAt: whole.startedAt, task: whole.task, places: rows)] + earlier
            guard let sentences else { return }
            let place = places[done]
            pose.seen.line = .onThePhone(PhoneCall(id: "call-9", number: place.place.number, name: place.place.name))
            pose.seen.startedAt["call-9"] = now.addingTimeInterval(sentences == 0 ? -6 : -42)
            pose.seen.said["call-9"] = Array(place.said.prefix(sentences))
        }
        /// Each with the second it began.
        func waiting(_ place: PretendPlace, _ way: [(second: Double, words: String)], now seconds: Double) {
            calling([place], sentences: 0)
            let began = now.addingTimeInterval(-seconds)
            pose.seen.startedAt["call-9"] = began
            pose.onTheWay = way.map { LineNote(words: $0.words, at: began.addingTimeInterval($0.second)) }
            pose.seen.nowOnTheLine["call-9"] = way.last?.words
        }
        func answered(_ place: PretendPlace, free: FreeCall?, _ end: CallEnd? = nil) {
            answered([place])
            pose.seen.errands[0] = pose.seen.errands[0].with(free: free)
            pose.seen.ends["errand-3-call-1"] = end
        }

        switch scene {
        case .empty: break
        case .written: show(.writing(nil), .table)
        case .somethingMissing: show(.writing(.noTask), Wish(who: "Luigi's"))
        case .reading: show(.reading, .table)
        case .choosing: show(.choosing(Choice(wishId: "wish-1", found: PretendPlace.libraries.map(\.place)), nil), .book)
        case .asking: show(.asking(Question(wishId: "wish-1", words: "What is the phone number of my cousin?", kind: .number), nil), .ladder)
        case .refused: show(.refused(Refusal(reason: "If they ask, Bluebox says that it's an AI, so it can't say that it is you or somebody else.", instead: "It can ask the same thing for you.")), .prank)
        case .counting: show(.counting(check(.table, [.luigi]), until: now.addingTimeInterval(3)), .table)
        case .countingMany: show(.counting(check(.room, PretendPlace.hotels), until: now.addingTimeInterval(3)), .room)
        case .going: show(.going(check(.table, [.luigi])), .table)
        case .noYes: notCalled("person_required")
        case .noPhone: notCalled("no_phone")
        case .noInternet: notCalled("NO_ANSWER")
        case .noMoney: notCalled("NO_MONEY")
        case .freeCallsAreUp: notCalled("FREE_LIMIT")
        case .stillWaiting: show(.writing(.stillWaiting), .table)
        case .inAMenu: waiting(.internet, [(7, "A menu: pressed 2")], now: 19)
        case .onHold: waiting(.internet, [(7, "A menu: pressed 2"), (31, "On hold for 9 minutes")], now: 571)
        case .atAMailbox: waiting(.plumber, [(24, "A mailbox answers")], now: 27)
        case .ringing: calling([.luigi], sentences: 0)
        case .talking: calling([.luigi], sentences: 3)
        case .secondOfFour: calling(PretendPlace.hotels, done: 1, sentences: 2)
        case .betweenTwo: calling(PretendPlace.hotels, done: 1, sentences: nil)
        case .hangingUp:
            calling([.luigi], sentences: 2)
            pose.isHangingUp = true
        case .hangUpNotProved:
            calling([.luigi], sentences: 2)
            if let call = pose.seen.line.call { pose.seen.line = .maybeOnThePhone(call) }
        case .lostTouch:
            calling([.luigi], sentences: 2)
            pose.reach = .starting
        case .unsureIfItCalled: show(.lookAtYourIPhone(.unsureIfItCalled(who: PretendPlace.luigi.place.name), nil), .table)
        case .writingAnswer:
            calling([.luigi], sentences: nil)
            let open = pose.seen.errands[0]
            pose.seen.errands[0] = open.with(places: open.places.map { CalledPlace(name: $0.name, number: $0.number, state: .done, callId: "call-9") }, isWritingAnswer: true)
            pose.shown = open.id
        case .gotIt: answered([.luigi])
        case .gotItFromMany: answered(PretendPlace.hotels)
        case .theySaidNo: answered([.dentist])
        case .nobodyCouldSay: answered([.gym])
        case .nobodyPickedUp: answered([.bikes])
        case .leftAMessage: answered([.plumber])
        case .freeCallUsed: answered(.luigi, free: FreeCall(wasUsed: true, triesLeft: 0))
        case .freeCallNotUsed: answered(.bikes, free: FreeCall(wasUsed: false, triesLeft: 2))
        case .freeCallOver: answered(.gym, free: FreeCall(wasUsed: true, triesLeft: 0), .freeCallOver)
        case .youHungUp:
            answered([.gym])
            pose.seen.ends["errand-3-call-1"] = .youHungUp
        case .cannotStart: pose.reach = .cannotStart
        case .doesNotAnswer: pose.isSilent = true
        }
        return pose
    }

    /// One that is over: the first good answer ended it, and whoever comes after that was not called.
    private static func errand(_ id: String, _ places: [PretendPlace], hoursAgo: Double, _ now: Date) -> Errand {
        let good = places.firstIndex { $0.ending == .gotIt } ?? places.count
        let rows = places.enumerated().map { at, one in
            at > good
                ? CalledPlace(name: one.place.name, number: one.place.number, state: .waiting)
                : CalledPlace(name: one.place.name, number: one.place.number, state: .done, callId: "\(id)-call-\(at + 1)", ending: one.ending, answer: one.answer)
        }
        return Errand(id: id, startedAt: now.addingTimeInterval(-hoursAgo * 3600 - 180), task: places.first?.wish.what ?? "", places: rows).finished()
    }
}
