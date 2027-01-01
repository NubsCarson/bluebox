// spec/mac/index.md, "Story: Ask for a call from wherever I am"
import Darwin
import Foundation
import Testing

@testable import BlueboxKit

@MainActor
private final class Nothing: Mouth, Ear {
    func play(_: Data, each _: @escaping @MainActor (Double, Double) -> Void) async {}
    func start(each _: @escaping @MainActor (Double) -> Void) async throws(EarTrouble) {}
    func stop() -> Data { Data() }
    func stop() {}
}

@MainActor
private func desk(_ scene: Scene) -> Desk { Desk(board: .showing(scene), bin: Bin(), mouth: Nothing(), ear: Nothing()) }

@MainActor
@Suite struct WhichShapeIsThere {
    @Test(arguments: Scene.allCases) func inTheOpenWindowNothingFloats(scene: Scene) {
        let desk = desk(scene)
        desk.windowOpened()
        #expect(desk.floating == .nothing)
    }

    @Test(arguments: Scene.allCases) func aCallThatNobodySeesIsThePill(scene: Scene) {
        let desk = desk(scene)
        let pills: Set<Scene> = [.reading, .counting, .countingMany, .going, .ringing, .inAMenu, .onHold, .atAMailbox, .talking, .secondOfFour, .betweenTwo, .hangingUp, .writingAnswer]
        let cards: Set<Scene> = [.hangUpNotProved, .lostTouch, .unsureIfItCalled, .gotIt, .gotItFromMany, .theySaidNo, .nobodyCouldSay, .nobodyPickedUp, .leftAMessage, .freeCallUsed, .freeCallNotUsed, .freeCallOver, .youHungUp]
        let needYou: Set<Scene> = [.choosing, .asking, .refused, .noYes, .noPhone, .noInternet, .noMoney, .freeCallsAreUp, .stillWaiting]
        #expect((desk.floating == .pill) == pills.contains(scene))
        #expect((desk.floating == .card) == cards.union(needYou).contains(scene))
        desk.openPanel()
        #expect((desk.floating == .panel) == !pills.union(cards).contains(scene))
    }

    // spec/mac/index.md, "Story: Ask for a call from wherever I am / If you can't see the call, the pill is there"
    @Test(arguments: Scene.allCases) func anOpenWindowThatNobodyCanSeeIsLikeAClosedOne(scene: Scene) {
        let (closed, covered) = (desk(scene), desk(scene))
        covered.windowOpened()
        covered.windowIsSeen(false)
        #expect(covered.isWindowOpen)
        #expect(covered.floating == closed.floating)
        covered.windowIsSeen(true)
        #expect(covered.floating == .nothing)
        covered.windowClosed()
        covered.windowIsSeen(true)
        #expect(!covered.isWindowSeen)
    }

    @Test func aSetUpThatFillsTheWindowHidesNoCall() {
        let talking = desk(.talking)
        talking.windowOpened()
        talking.isSettingUp = true
        #expect(talking.floating == .pill)
        let trouble = desk(.noPhone)
        trouble.windowOpened()
        trouble.isSettingUp = true
        #expect(trouble.floating == .nothing)
    }

    @Test func theShortcutOpensClosesAndWidens() {
        let quiet = desk(.empty)
        quiet.anywhere()
        #expect(quiet.floating == .panel)
        quiet.anywhere()
        #expect(quiet.floating == .nothing)
        let talking = desk(.talking)
        talking.anywhere()
        #expect(talking.isPillWide)
        talking.back()
        #expect(!talking.isPillWide)
        #expect(talking.floating == .pill)
        let answered = desk(.gotIt)
        answered.anywhere()
        #expect(answered.floating == .panel)
        let unproved = desk(.hangUpNotProved)
        unproved.anywhere()
        unproved.back()
        #expect(unproved.floating == .card)
    }

    @Test func inFrontOfTheWindowItOnlyBringsTheCursor() {
        let desk = desk(.empty)
        desk.windowOpened()
        desk.enter(.gear)
        let turn = desk.barTurn
        desk.anywhere()
        #expect(desk.room == .home)
        #expect(desk.barTurn == turn + 1)
        #expect(!desk.isPanelOpen)
    }
}

@MainActor
@Suite struct EveryOtherDoor {
    /// Spotlight, Services, a drop, a paste, a saved one from a menu: all of them end in `bring`.
    @Test func onlyFillsInTheBar() async {
        let rig = await Rig().opened()
        let desk = Desk(board: rig.board, bin: Bin(), mouth: Nothing(), ear: Nothing())
        rig.board.sentence = "Something I was writing"
        desk.bring("Call (615) 555-0142 and ask for a table")
        #expect(desk.floating == .panel)
        #expect(rig.board.sentence == "Call (615) 555-0142 and ask for a table")
        #expect(rig.board.moment == .writing(nil))
        for _ in 0..<5 { await rig.board.look() }
        #expect(await rig.program.wishes.isEmpty)
        #expect(await rig.program.yeses.isEmpty)
        desk.back()
        #expect(rig.board.sentence == "Something I was writing")
    }

    @Test func aMacThatIsNotReadyKeepsTheWishAndShowsTheSteps() async {
        let rig = await Rig().opened()
        let desk = Desk(board: rig.board, bin: Bin(), mouth: Nothing(), ear: Nothing())
        var asked: [String?] = []
        desk.getReady = { wish, isGo in if isGo { asked.append(wish) } }
        desk.needsSetUp = true
        rig.board.sentence = "Ask the gym if I can bring my dog"
        desk.go()
        #expect(asked == ["Ask the gym if I can bring my dog"])
        #expect(await rig.program.wishes.isEmpty)
        desk.needsSetUp = false
        desk.go()
        await Task.yield()
        #expect(rig.board.moment != .writing(nil))
    }
}

// spec/mac/index.md, "Story: Use Bluebox like any other app / One sentence stands on top, and it is always true"
@MainActor
@Suite struct TheHeadline {
    @Test(arguments: [
        (Scene.empty, "Nobody to call."), (.reading, "Looking up the number."), (.choosing, "Which one?"), (.asking, "What is the phone number of my cousin?"),
        (.refused, "I can't do that one."), (.countingMany, "Calling four places in 3."), (.going, "Calling Luigi's."),
        (.noPhone, "Your Mac can't reach your iPhone."), (.noInternet, "No internet right now."), (.noMoney, "No minutes left."), (.noYes, "No yes, no call."),
        (.ringing, "Calling Luigi's."), (.talking, "On the phone with Luigi's."), (.betweenTwo, "Next is Hotel Probably Quiet."),
        (.hangUpNotProved, "Look at your iPhone."), (.lostTouch, "Look at your iPhone."), (.unsureIfItCalled, "Look at your iPhone."), (.writingAnswer, "Writing it down."),
        (.gotIt, "Friday at 7:30, table for 4. It is under Rose."), (.nobodyPickedUp, "Nobody picked up."), (.youHungUp, "You hung up."),
        (.inAMenu, "On the phone with Citywide Internet."), (.onHold, "On the phone with Citywide Internet."), (.atAMailbox, "On the phone with Drip Happens Plumbing."), (.leftAMessage, "Left a message, nobody picked up."),
        (.freeCallsAreUp, "Free calls are used up for today."), (.stillWaiting, "This one was still waiting."), (.freeCallUsed, "Friday at 7:30, table for 4. It is under Rose."),
        (.freeCallOver, "The 3 free minutes were over, so Bluebox said goodbye."), (.doesNotAnswer, "I stopped for a moment."),
    ])
    func ofEveryMoment(scene: Scene, line: String) {
        let time = Date(timeIntervalSince1970: 1_800_000_000)
        #expect(Switchboard.showing(scene, now: { time }).headline(at: time).line == line)
    }

    /// Before a call and after one the same words stand there, and each reason has its own.
    @Test func whatIsWrongWithTheIPhoneAndWhatHelps() {
        let board = Switchboard.showing(.noPhone)
        #expect(board.headline().below == "Bring it close, and put both on the same Wi-Fi. Nobody was called.")
        func errand(_ answer: String?) -> Errand {
            Errand(id: "1", startedAt: .now, task: "Ask for a table", places: [CalledPlace(name: "Luigi's", number: "+16155550142", state: .done, callId: "c", ending: .nobodyCouldSay, answer: answer), CalledPlace(name: "Ann", number: "+16155550143", state: .skipped)], ending: .nobodyCouldSay, answer: answer)
        }
        for (answer, line, below) in [
            ("Your Mac can't reach your iPhone. Bring it close, and put both on the same Wi-Fi.", "Your Mac can't reach your iPhone.", "Bring it close, and put both on the same Wi-Fi."),
            ("Your iPhone is busy with another call. End that one first.", "Your iPhone is busy with another call.", "End that one first."),
            (nil, "Your Mac can't reach your iPhone.", "Bring it close, and put both on the same Wi-Fi."),
        ] {
            #expect(errand(answer).bigWords(.noPhone) == line)
            #expect(errand(answer).below(.noPhone, asked: .table) == below)
        }
    }

    /// "Nobody was called" stands there only when it is certain.
    @Test(arguments: Scene.allCases) func neverSaysThatNobodyWasCalledWhenSomebodyMayHaveBeen(scene: Scene) {
        let board = Switchboard.showing(scene)
        let words = "\(board.headline().line) \(board.headline().below)"
        if case .lookAtYourIPhone = board.moment { #expect(!words.contains("Nobody")) }
        if case .notCalled = board.moment { #expect(words.contains("Nobody was called")) }
        #expect(!words.contains("  ") && !words.hasSuffix(" ") && !board.headline().line.isEmpty)
    }

    @Test func itCountsTheAnswersNobodyHasSeen() {
        let earlier = PretendShelf.lived(.now).errands
        #expect(Switchboard.showing(.empty, earlier: earlier, unseen: 1).headline().line == "One answer for you.")
        #expect(Switchboard.showing(.empty, earlier: earlier, unseen: 3).headline().line == "Three answers for you.")
        let board = Switchboard.showing(.empty, earlier: earlier, unseen: 1)
        board.open(earlier[0])
        board.close()
        #expect(board.headline().line == "Nobody to call.")
        #expect(Switchboard.showing(.empty, earlier: [], isNew: true).headline().line == "Who should I call, and what for?")
    }

    @Test func shortNames() {
        #expect(["Luigi's Pretty Good Pizza", "The Almost Grand Hotel", "Tooth or Dare Dental", "Gym and Tonic", "Mom", "Hotel Probably Quiet"].map(\.short)
            == ["Luigi's", "Almost Grand", "Tooth or Dare", "Gym and Tonic", "Mom", "Hotel Probably"])
    }

    @Test func aSavedOneGetsAName() {
        #expect(nameToSave(.table, places: ["Luigi's Pretty Good Pizza"]) == "Luigi's, table for 4")
        #expect(nameToSave(Wish(what: "Ask the gym if I can bring my dog"), places: []) == "Gym if I can bring")
        #expect(nameToSave(Wish(what: ""), places: []) == "Call")
    }
}

@Suite struct TheOneLine {
    @Test func whoAndWhatStandInIt() async {
        #expect(Wish(who: "Luigi's", what: "Ask for a table").sentence == "Luigi's: Ask for a table")
        #expect(Wish(what: "Call Mom").sentence == "Call Mom")
    }

    @MainActor @Test func theDayOfASavedOneIsFoundInIt() throws {
        let board = Switchboard.showing(.empty)
        board.use(SavedErrand(id: "s", name: "Table", wish: .table))
        let part = try #require(board.partOfTheSentence)
        #expect(board.sentence[part] == "Friday at 7")
        #expect(board.headline().line == "Is that still right?")
        board.sentence.replaceSubrange(part, with: "Saturday at 8")
        #expect(board.wish == Wish(what: "Luigi's: Ask for a table for 4, Saturday at 8"))
        #expect(board.partOfTheSentence == nil)
    }
}

@Suite struct TheWordsOfACall {
    @Test func theyComeOneByOne() {
        let start = Date(timeIntervalSince1970: 1000)
        var pace = TalkPace()
        let first = Said(id: "1", speaker: .them, words: "Luigi's, hello.")
        let second = Said(id: "2", speaker: .bluebox, words: "Hi, I'm calling for Rose.")
        pace.take([first], at: start)
        #expect(pace.out(first, at: start) == 0)
        #expect(pace.loudness([first], at: start).them > 0)
        pace.take([first, second], at: start)
        #expect(pace.out(second, at: start.addingTimeInterval(0.3)) == 0)
        #expect(pace.out(first, at: start.addingTimeInterval(1)) > 2)
        #expect(pace.loudness([first, second], at: start.addingTimeInterval(1)).bluebox > 0)
        #expect(!pace.isSpeaking(at: start.addingTimeInterval(60)))
        #expect(pace.loudness([first, second], at: start.addingTimeInterval(60)) == (0, 0))
        var late = TalkPace()
        late.take([first, second], at: start)
        #expect(late.out(second, at: start) == .infinity)
    }

    @Test func theLineIsHeldAtBothEndsAndLiesFlatWhenNobodyTalks() {
        var wave = Wave(time: 12.3)
        #expect((0...10).allSatisfy { wave.height(at: Double($0) * 100, of: 1000) == 0 })
        (wave.bluebox, wave.them, wave.ring, wave.since) = (1, 1, 1, 0.2)
        #expect(abs(wave.height(at: 0, of: 1000)) < 0.001)
        #expect(abs(wave.height(at: 1000, of: 1000)) < 0.001)
        let heights = (1..<100).map { wave.height(at: Double($0) * 10, of: 1000) }
        #expect(heights.contains { abs($0) > 3 })
        #expect(heights.allSatisfy { abs($0) < 44 })
        #expect(Swing(of: "nora") == Swing(of: "nora"))
        #expect(Swing(of: "nora") != Swing(of: "otis"))
    }
}

// spec/mac/index.md, "Story: Ask for a call from wherever I am / Every other door only fills in the bar"
@Suite struct NumbersFromAnywhere {
    @Test func inAText() {
        #expect(wordsForTheBar(from: " (615) 555-0142 \n") == .words("Call (615) 555-0142 and "))
        #expect(wordsForTheBar(from: "Ask Luigi's, 615-555-0142,\nfor a table") == .words("Ask Luigi's, 615-555-0142, for a table"))
        #expect(wordsForTheBar(from: "Ask the gym if I can bring my dog") == .words("Ask the gym if I can bring my dog"))
        #expect(wordsForTheBar(from: "   ") == .nothing)
        let long = String(repeating: "Nothing to see here. ", count: 40)
        #expect(wordsForTheBar(from: long) == .nothing)
        #expect(wordsForTheBar(from: long + "Call 615-555-0142.") == .words("Call 615-555-0142 and "))
        #expect(wordsForTheBar(from: long + (1...6).map { "615-555-014\($0)" }.joined(separator: ", ")) == .several((1...5).map { "615-555-014\($0)" }))
        let began = clock_gettime_nsec_np(CLOCK_THREAD_CPUTIME_ID)
        _ = wordsForTheBar(from: String(repeating: "word 12 ", count: 250_000))
        #expect(clock_gettime_nsec_np(CLOCK_THREAD_CPUTIME_ID) - began < 2_000_000_000)
    }

    private func card(_ lines: String...) -> Data { Data((["BEGIN:VCARD", "VERSION:3.0"] + lines + ["END:VCARD", ""]).joined(separator: "\r\n").utf8) }

    @Test func onACard() {
        #expect(wordsForTheBar(card: card("N:Lee;Ann;;;", "FN:Ann Lee", "TEL;TYPE=CELL:615-555-0164")) == .words("Call Ann Lee 615-555-0164 and "))
        #expect(wordsForTheBar(card: card("N:Lee;Ann;;;", "FN:Ann Lee")) == .words("Call Ann Lee and "))
        #expect(wordsForTheBar(card: card("N:Lee;Ann;;;", "FN:Ann Lee", "TEL:615-555-0164", "TEL:615-555-0165")) == .several(["Ann Lee 615-555-0164", "Ann Lee 615-555-0165"]))
        #expect(wordsForTheBar(card: Data("no card".utf8)) == .nothing)
    }

    @Test func aPictureThatIsNone() async {
        #expect(await wordsForTheBar(picture: Data("no picture".utf8)) == .nothing)
    }
}
