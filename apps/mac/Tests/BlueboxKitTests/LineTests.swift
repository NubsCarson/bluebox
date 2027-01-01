// spec/mac/index.md, "Story: Ask for a call from wherever I am / What is written during a call waits behind it"
import Foundation
import Testing

@testable import BlueboxKit

@MainActor
private final class Still: Mouth, Ear {
    func play(_: Data, each _: @escaping @MainActor (Double, Double) -> Void) async {}
    func start(each _: @escaping @MainActor (Double) -> Void) async throws(EarTrouble) {}
    func stop() -> Data { Data() }
    func stop() {}
}

/// Writes one more word after the key was pressed, like the real one does.
@MainActor
private final class Writer: Scribe {
    private(set) var isOn = true
    private let board: Switchboard
    init(_ board: Switchboard) { self.board = board }

    func finish() async {
        await Task.yield()
        board.sentence += " gym"
        isOn = false
    }

    func stop() { isOn = false }

    func cancel() {
        isOn = false
        board.sentence = "before"
    }

    func again() { isOn = true }
}

@MainActor
private struct Table {
    let rig: Rig
    let desk: Desk

    /// `wait` ends the three seconds at once, so the program calls by itself.
    init(goesBy: Bool = true, dataDir: URL? = nil) async {
        rig = await Rig(goesBy: goesBy, dataDir: dataDir, wait: { _ in }).opened()
        desk = Desk(board: rig.board, bin: Bin(), mouth: Still(), ear: Still())
        await desk.gear.reached(rig.program).value
    }

    var board: Switchboard { rig.board }

    func onTheLine(_ wish: Wish) async throws {
        _ = await rig.asked(wish)
        try await rig.until { $0.live?.call != nil }
    }

    func wait(for wish: Wish) {
        board.wish = wish
        board.ask()
    }

    func seconds(_ count: Int) async {
        for _ in 0..<count {
            rig.clock.passes(1)
            await board.look()
            for _ in 0..<5 { await Task.yield() }
        }
    }
}

@MainActor
@Suite(.serialized) struct TheWaitingLine {
    @Test func aStartNeverCallsWhatWaitedAndShowsTheFirstOne() async throws {
        let folder = try Folder()
        try Data(#"{"wish":{"who":"","what":"half a wi"},"queue":[{"who":"","what":"Ask the gym if I can bring my dog"},{"who":"","what":"Call Luigi's for a table"}]}"#.utf8).write(to: Paper.file(in: folder.url))
        let table = await Table(dataDir: folder.url)
        #expect(table.board.sentence == "Ask the gym if I can bring my dog")
        #expect(table.board.queue.isEmpty)
        #expect(table.board.headline() == Headline("This one was still waiting.", "Press Return to call."))
        await table.seconds(30)
        #expect(await table.rig.program.wishes.isEmpty)
        #expect(await table.rig.program.yeses.isEmpty)

        let again = Switchboard(dataDir: folder.url, teller: table.rig.teller)
        #expect(again.wasLeft && again.sentence == "Ask the gym if I can bring my dog")
        again.back()
        #expect(again.sentence == "Call Luigi's for a table" && again.wasLeft)
        again.back()
        #expect(again.sentence == "half a wi" && !again.wasLeft)

        try await table.onTheLine(table.board.wish)
        #expect(table.board.sentence == "Call Luigi's for a table")
        table.board.sentence = "Something new"
        #expect(!table.board.wasLeft)
    }

    /// Letters go on into the bar, and the waiting one is called all the same.
    @Test func aWaitingOneIsCalledWhileSomebodyWritesAndNeverTouchesTheBar() async throws {
        let table = await Table()
        let board = table.board
        table.desk.windowOpened()
        try await table.onTheLine(.table)
        table.wait(for: .dog)
        #expect(board.queue == [.dog])
        var typed = ""
        var (wasReady, headlines) = (false, Set<String>())
        for letter in "Call the pharmacy and ask if they are open on Sunday morning" {
            typed.append(letter)
            board.sentence = typed
            await table.seconds(1)
            #expect(board.sentence == typed)
            headlines.insert(board.headline().line)
            if board.moment.live?.who == PretendPlace.gym.place.name { wasReady = true }
        }
        #expect(wasReady)
        #expect(headlines.contains("On the phone with Gym and Tonic."))
        #expect(await table.rig.program.yeses.count == 2)
        #expect(board.queue.isEmpty)
    }

    @Test func whileItCountsItHasItsOwnStopAndTheWordsInTheBarStay() async throws {
        for stop in [{ (board: Switchboard) in _ = board.hangUp() }, { $0.back() }] {
            let rig = await Rig().opened().gone(.table)
            rig.board.wish = .dog
            rig.board.ask()
            rig.board.sentence = "Something else"
            try await rig.until(\.isCounting)
            #expect(rig.board.isAhead && rig.board.queue.isEmpty && rig.board.waiting == [.dog])
            #expect(rig.board.barMoment == .writing(nil))
            rig.board.sentence = "Something else, and more"
            #expect(rig.board.moment.isCounting)
            stop(rig.board)
            #expect(!rig.board.moment.isCounting && !rig.board.isAhead)
            #expect(rig.board.sentence == "Something else, and more")
            #expect(rig.board.queue == [.dog])
            #expect(rig.board.stuck?.button == "Call now")
            for _ in 0..<20 { rig.clock.passes(1); await rig.board.look() }
            #expect(await rig.program.yeses.count == 1)
            await rig.board.goOn().value
            #expect(rig.board.moment.isCounting)
            await rig.board.go().value
            #expect(rig.board.moment.live?.who == PretendPlace.gym.place.name)
            #expect(rig.board.sentence == "Something else, and more")
        }
    }

    @Test func returnInTheBarWhileItCountsPutsTheNewOneBehindIt() async throws {
        let rig = await Rig().opened().gone(.table)
        rig.board.wish = .dog
        rig.board.ask()
        try await rig.until(\.isCounting)
        rig.board.wish = .bike
        rig.board.ask()
        #expect(rig.board.moment.isCounting && rig.board.moment.check?.places.first == PretendPlace.gym.place)
        #expect(rig.board.queue == [.bike])
        #expect(rig.board.wish.isEmpty)
    }

    @Test func aWaitingOneThatNeedsThePersonSaysItAndKeepsItsLine() async throws {
        let table = await Table()
        let (board, desk) = (table.board, table.desk)
        try await table.onTheLine(.table)
        table.wait(for: .book)
        board.sentence = "Call the phar"
        try await table.rig.until { _ in board.stuck != nil }
        #expect(board.stuck?.headline == Headline("Which one?", Wish.book.sentence))
        #expect(board.sentence == "Call the phar")
        if board.moment.isAnswered { board.close() }
        #expect(desk.floating == .card)
        desk.openPanel()
        #expect(desk.floating == .panel)
        desk.closePanel()
        await board.goOn([0]).value
        try await table.rig.until { $0.live?.who == "Main Library" }
        #expect(board.stuck == nil && board.sentence == "Call the phar")
    }

    @Test func aQuestionOfAWaitingOneIsAnsweredInTheBarAndTheWordsComeBack() async throws {
        let table = await Table()
        let board = table.board
        try await table.onTheLine(.table)
        table.wait(for: .ladder)
        board.sentence = "Call the phar"
        try await table.rig.until { _ in board.stuck != nil }
        #expect(board.stuck?.button == "Answer")
        table.desk.settleTheStuck()
        guard case .asking = board.moment else { Issue.record("It is \(board.moment)"); return }
        #expect(table.desk.floating == .panel)
        #expect(board.wish == .ladder)
        board.back()
        #expect(board.sentence == "Call the phar")
    }

    /// The panel is gone as soon as a call begins, so nothing begins while somebody writes there.
    @Test func itWaitsWhileThePanelIsOpenAndSaysWhy() async throws {
        let table = await Table()
        let (board, desk) = (table.board, table.desk)
        try await table.onTheLine(.table)
        table.wait(for: .dog)
        try await table.rig.until(\.isAnswered)
        desk.anywhere()
        desk.anywhere()
        #expect(desk.floating == .panel)
        await table.seconds(20)
        #expect(desk.floating == .panel)
        #expect(board.queue == [.dog])
        #expect(board.whyItWaits == "Waits until you are done writing")
        desk.closePanel()
        try await table.rig.until { $0.live?.who == PretendPlace.gym.place.name }
    }

    @Test func savedOnesAndOldCallsWaitBehindACallToo() async throws {
        let table = await Table(goesBy: false)
        let (board, desk) = (table.board, table.desk)
        table.wait(for: .table)
        for _ in 0..<50 where board.moment.live == nil { await board.look(); await Task.yield() }
        board.sentence = "Half a wish"
        let dog = try #require(board.saved.first { $0.wish == .dog })
        desk.pickSaved()
        #expect(desk.picksSaved)
        desk.use(dog)
        #expect(!desk.picksSaved)
        #expect(board.queue == [.dog])
        #expect(desk.bin.note?.words == "Next: Dog at the gym")
        desk.enter(.calls)
        desk.again(Errand(id: "x", startedAt: .now, task: "Ask for a key", places: [CalledPlace(name: "Ann", number: "+16155550143", state: .done)]))
        #expect(desk.room == .calls)
        #expect(board.queue.count == 2)
        #expect(desk.bin.note?.words.hasPrefix("After one other: ") == true)
        #expect(board.sentence == "Half a wish")
        desk.bring("")
        #expect(desk.floating == .pill && desk.isPillWide)
    }

    @Test func anAnswerThatMakesRoomIsToldOnceMore() async throws {
        let table = await Table()
        let board = table.board
        try await table.onTheLine(.table)
        table.wait(for: .dog)
        try await table.rig.until(\.isAnswered)
        #expect(table.rig.teller.reminded.isEmpty)
        try await table.rig.until { $0.live?.call != nil }
        #expect(table.rig.teller.reminded.map(\.title) == ["Got it: Luigi's Pretty Good Pizza"])
        #expect(board.signWords(at: table.rig.clock.now).contains(":"))
        try await table.rig.until(\.isAnswered)
        #expect(board.unseen == 2)
        table.desk.done()
        #expect(board.moment.shownAnswer?.who == PretendPlace.luigi.place.name)
        #expect(board.signWords() == "1")
        table.desk.done()
        #expect(board.moment == .writing(nil) && board.signWords().isEmpty)
    }
}

// spec/mac/index.md, "Story: Ask for a call from wherever I am / A Go is good for two minutes"
@MainActor
@Suite(.serialized) struct AGoThatGotOld {
    private let hour: TimeInterval = 3600

    private func waited(_ table: Table) async throws {
        try await table.onTheLine(.table)
        table.wait(for: .dog)
        try await table.rig.until(\.isAnswered)
        #expect(await table.rig.program.yeses.count == 1)
    }

    private func isHeld(_ table: Table) async {
        await table.seconds(30)
        #expect(await table.rig.program.yeses.count == 1)
        #expect(table.board.stuck?.headline == Headline("This one was still waiting.", "It took a while, so nobody was called."))
        #expect(table.board.stuck?.button == "Call now")
        #expect(table.board.queue == [.dog])
        if table.board.moment.isAnswered { table.desk.done() }
        #expect(table.desk.floating == .card)
    }

    @Test func aMacThatSleptAfterACallDoesNotGoOnInTheMorning() async throws {
        let table = await Table()
        try await waited(table)
        table.rig.clock.passes(8 * hour)
        await isHeld(table)
        table.desk.settleTheStuck()
        try await table.rig.until { $0.live?.who == PretendPlace.gym.place.name }
        #expect(await table.rig.program.yeses.count == 2)
    }

    @Test func norWhenItSleptInTheMiddleOfTheCall() async throws {
        let table = await Table()
        try await table.onTheLine(.table)
        table.wait(for: .dog)
        table.rig.clock.passes(8 * hour)
        try await table.rig.until(\.isAnswered)
        await isHeld(table)
    }

    @Test func aPanelThatStoodOpenForLongSendsNothingWhenItCloses() async throws {
        let table = await Table()
        try await waited(table)
        table.desk.anywhere()
        table.desk.anywhere()
        await table.seconds(130)
        #expect(table.desk.floating == .panel)
        table.desk.closePanel()
        await isHeld(table)
    }

    @Test func aMacThatSleptInTheThreeSecondsCallsNobody() async {
        let gate = Gate()
        let rig = await Rig(wait: { _ in await gate.pass() }).opened().asked(.table)
        while gate.count == 0 { await Task.yield() }
        rig.clock.passes(hour)
        gate.open()
        for _ in 0..<50 { await Task.yield() }
        #expect(rig.board.headline().line == "This one was still waiting.")
        #expect(rig.board.wish == .table)
        #expect(await rig.program.yeses.isEmpty)
        let desk = Desk(board: rig.board, bin: Bin(), mouth: Still(), ear: Still())
        #expect(desk.floating == .card)
        desk.help(.stillWaiting)
        for _ in 0..<200 where !rig.board.moment.isCounting { await Task.yield() }
        #expect(rig.board.moment.isCounting)
    }

    @Test(arguments: [(TimeInterval(60), true), (3600, false)]) func aProgramThatWasAwayIsAskedAgainButOnlyForAWhile(away: TimeInterval, counts: Bool) async {
        let rig = await Rig().opened()
        await rig.program.dies(.readingAWish)
        rig.board.wish = .table
        await rig.board.ask().value
        rig.board.reached(.starting)
        rig.clock.passes(away)
        await rig.program.comeBack()
        await rig.board.reached(.here(rig.program)).value
        #expect(rig.board.moment.isCounting == counts)
        #expect(rig.board.moment.trouble == (counts ? nil : .stillWaiting))
        #expect(await rig.program.yeses.isEmpty)
    }

    @Test(arguments: ["NO_MONEY", "no_phone", "NO_ANSWER"]) func aNewStartOfTheProgramNeverAnswersATrouble(code: String) async throws {
        let rig = await Rig(wait: { _ in }).opened()
        await rig.program.refusesTheYes(.refused(code: code, words: ""))
        _ = await rig.asked(.table)
        try await rig.until(\.isNotCalled)
        let before = await rig.program.yeses.count
        await rig.program.refusesTheYes(nil)
        rig.board.reached(.starting)
        await rig.program.comeBack()
        await rig.board.reached(.here(rig.program)).value
        for _ in 0..<30 { rig.clock.passes(1); await rig.board.look(); await Task.yield() }
        #expect(rig.board.moment.trouble?.code == code)
        #expect(await rig.program.yeses.count == before)
        rig.board.tryAgain()
        try await rig.until { $0.live?.call != nil }
    }

    @Test func norAQuestionThatNobodyAnswered() async throws {
        let rig = await Rig(wait: { _ in }).opened().asked(.book)
        guard case .choosing = rig.board.moment else { Issue.record("It is \(rig.board.moment)"); return }
        rig.board.reached(.starting)
        await rig.program.comeBack()
        await rig.board.reached(.here(rig.program)).value
        for _ in 0..<30 { rig.clock.passes(1); await rig.board.look(); await Task.yield() }
        guard case .choosing = rig.board.moment else { Issue.record("It is \(rig.board.moment)"); return }
        #expect(await rig.program.yeses.isEmpty)
        await rig.board.choose([0]).value
        try await rig.until { $0.live?.who == "Main Library" }
    }

    @Test func onlyAGoThatLedToTheSetUpGoesOnFromThere() async {
        let rig = await Rig().opened()
        let desk = Desk(board: rig.board, bin: Bin(), mouth: Still(), ear: Still())
        rig.board.sentence = "Ask the gym if I can"
        desk.nothingToSetUp(for: rig.board.sentence, wasGo: false)
        for _ in 0..<50 { await Task.yield() }
        #expect(rig.board.moment == .writing(nil))
        #expect(await rig.program.wishes.isEmpty)
        desk.nothingToSetUp(for: rig.board.sentence, wasGo: true)
        for _ in 0..<200 { if await !rig.program.wishes.isEmpty { break }; await Task.yield() }
        #expect(await rig.program.wishes.count == 1)
    }

    @Test func afterSigningInItAsksWhetherToCall() async {
        let rig = await Rig().opened().asked(.table)
        let desk = Desk(board: rig.board, bin: Bin(), mouth: Still(), ear: Still())
        var goes: [Bool] = []
        desk.getReady = { _, isGo in goes.append(isGo) }
        await rig.program.refusesTheYes(.refused(code: "SIGN_IN", words: ""))
        await rig.board.go().value
        guard let trouble = rig.board.moment.trouble else { Issue.record("It is \(rig.board.moment)"); return }
        desk.help(trouble)
        #expect(goes == [false])
        await rig.program.refusesTheYes(nil)
        desk.nothingToSetUp(for: rig.board.sentence, wasGo: false)
        #expect(rig.board.headline() == Headline("Everything is ready.", "Call now?"))
        #expect(!rig.board.moment.isCounting)
        desk.go()
        for _ in 0..<200 where !rig.board.moment.isCounting { await Task.yield() }
        #expect(rig.board.moment.isCounting)
    }
}

// spec/mac/index.md, "Story: Ask for a call from wherever I am / Go is the only yes, and Stop is there before the first ring"
@MainActor
@Suite(.serialized) struct TryingAgain {
    @Test(arguments: ["no_phone", "NO_ANSWER", "audio_lease_busy", "something_newer"]) func isANewGoWithItsThreeSeconds(code: String) async throws {
        let rig = await Rig().opened().asked(.table)
        let desk = Desk(board: rig.board, bin: Bin(), mouth: Still(), ear: Still())
        await rig.program.refusesTheYes(.refused(code: code, words: ""))
        await rig.board.go().value
        let trouble = try #require(rig.board.moment.trouble)
        #expect(trouble.button == "Try again")
        await rig.program.refusesTheYes(nil)
        desk.help(trouble)
        #expect(rig.board.moment.isCounting)
        #expect(rig.board.stopWords == "Stop")
        #expect(await rig.program.yeses.count == 1)
        #expect(rig.board.line == .quiet)
    }

    @Test(arguments: [(Wish.bike, true), (.table, false)]) func returnPressesTheWhiteButtonOfAnAnswer(wish: Wish, triesAgain: Bool) async throws {
        let table = await Table()
        _ = await table.rig.asked(wish)
        try await table.rig.until(\.isAnswered)
        let yeses = await table.rig.program.yeses.count
        table.desk.go()
        if !triesAgain {
            #expect(table.board.moment == .writing(nil))
            return
        }
        #expect(table.board.moment == .reading)
        #expect(await table.rig.program.yeses.count == yeses)
        table.desk.back()
        #expect(table.board.moment == .writing(nil))
    }

    /// Whoever bought minutes can go on with Return.
    @Test func afterTheShopItAsksAndReturnIsGo() async throws {
        let rig = await Rig().opened().asked(.table)
        let desk = Desk(board: rig.board, bin: Bin(), mouth: Still(), ear: Still())
        await desk.gear.reached(rig.program).value
        await rig.program.refusesTheYes(.refused(code: "NO_MONEY", words: ""))
        await rig.program.has(minutes: 0)
        await rig.board.go().value
        await desk.lookForMinutes().value
        #expect(rig.board.headline().line == "No minutes left.")
        var opened = 0
        desk.openPage = { _ in opened += 1 }
        desk.go()
        #expect(opened == 1)
        await rig.program.has(minutes: 200)
        await rig.program.refusesTheYes(nil)
        desk.go()
        for _ in 0..<500 where rig.board.isOutOfMoney { await Task.yield(); try await Task.sleep(for: .milliseconds(1)) }
        #expect(opened == 1)
        #expect(rig.board.headline() == Headline("You have 200 minutes.", "Call Luigi's?"))
        #expect(rig.board.moment.trouble?.button == "Go")
        desk.go()
        #expect(rig.board.moment.isCounting)
    }

    // spec/mac/index.md, "Story: Get this Mac ready without Terminal / The first call is free, and nobody is asked for a plan before it"
    @Test func theFreeCallShowsItsPriceOnlyBelowTheAnswer() async throws {
        let table = await Table()
        await table.rig.program.hasOnlyTheFreeCall()
        _ = await table.rig.asked(.bike)
        try await table.rig.until(\.isAnswered)
        #expect(table.board.errands.first?.freeCallWords == "That did not use up your free call. You have 2 tries left.")
        table.board.close()
        try await table.onTheLine(.table)
        try await table.rig.until(\.isAnswered)
        #expect(table.board.errands.first?.freeCallWords == "That was your free call. From $9 a month.")
        table.board.close()
        _ = await table.rig.asked(.dog)
        try await table.rig.until(\.isNotCalled)
        #expect(table.board.headline() == Headline("Your free call is used.", "Calls go on from $9 a month. Nobody was called. Your wish waits here."))
        #expect(table.board.moment.trouble?.button == "Pick a plan")
        #expect(table.board.sentence == Wish.dog.sentence)
        #expect(Errand(id: "1", startedAt: .now, task: "", places: []).freeCallWords == nil)
        let used = Trouble(HomeTrouble.refused(code: "FREE_LIMIT", words: ""), otherwise: .nobodyWasCalled)
        #expect(used.headline.line == "Free calls are used up for today." && used.headline.below.hasPrefix("Try tomorrow, or start for $9."))
        #expect(used.button == "See the plans")
        let busy = Trouble(HomeTrouble.refused(code: "FREE_BUSY", words: ""), otherwise: .nobodyWasCalled)
        #expect(busy.headline.line == "Many free calls are running right now." && busy.headline.below.hasPrefix("Try again in ten minutes, or start for $9.") && busy.button == "Try again")
        func words(_ wasUsed: Bool, _ tries: Int) -> String? { Errand(id: "1", startedAt: .now, task: "", places: [], free: FreeCall(wasUsed: wasUsed, triesLeft: tries)).freeCallWords }
        #expect(words(false, 1) == "That did not use up your free call. You have 1 try left.")
        #expect(words(false, 0) == "Your three free tries are used. From $9 a month.")
    }

    // spec/mac/index.md, "Story: Get this Mac ready without Terminal / The first call is free, and nobody is asked for a plan before it"
    @Test func whileTheFreeCallRunsItSaysSoAndNotInTheNextOne() async throws {
        let table = await Table(goesBy: false)
        await table.rig.program.hasOnlyTheFreeCall()
        await table.desk.gear.look().value
        #expect(!table.desk.isFreeCall)
        #expect(table.desk.gear.headline.line == "First call free.")
        #expect(table.desk.gear.account?.needsAPlanForAVoice == true)
        _ = await table.rig.asked(.table)
        table.desk.hearTheBoard()
        #expect(table.desk.isFreeCall)
        await table.board.hangUp().value
        table.desk.hearTheBoard()
        #expect(!table.desk.isFreeCall)
        await table.rig.program.has(minutes: 87)
        await table.desk.gear.look().value
        _ = await table.rig.asked(.dog)
        table.desk.hearTheBoard()
        #expect(table.desk.isCallOn && !table.desk.isFreeCall)
        #expect(table.desk.gear.account?.needsAPlanForAVoice == false)
    }
}

// spec/mac/index.md, "Story: Ask for a call from wherever I am / One bar takes the wish"
@MainActor
@Suite(.serialized) struct TheMicrophoneOfTheBar {
    private func writing() async -> (Table, Writer) {
        let table = await Table(goesBy: false)
        let writer = Writer(table.board)
        table.desk.scribe = writer
        table.board.sentence = "Ask the"
        return (table, writer)
    }

    @Test func returnWaitsForTheLastWordsAndThenCalls() async {
        let (table, writer) = await writing()
        table.desk.go()
        table.desk.go()
        for _ in 0..<200 { if await !table.rig.program.wishes.isEmpty { break }; await Task.yield() }
        #expect(!writer.isOn)
        #expect(await table.rig.program.wishes == [Wish(what: "Ask the gym")])
    }

    @Test func escapeBringsTheOldWordsBack() async {
        let (table, writer) = await writing()
        table.desk.openPanel()
        table.desk.back()
        #expect(!writer.isOn && table.board.sentence == "before")
        #expect(table.desk.floating == .panel)
    }

    @Test func itIsOffWhereverThePersonGoes() async throws {
        let (table, writer) = await writing()
        let desk = table.desk
        for leave in [{ desk.openPanel(); desk.closePanel() }, { desk.openPanel(); desk.panelLostTheKeys() }, { desk.windowOpened(); desk.enter(.calls) }, { desk.windowOpened(); desk.windowIsSeen(false) }, { desk.windowOpened(); desk.windowClosed() }] {
            writer.again()
            leave()
            #expect(!writer.isOn)
            #expect(table.board.sentence == "Ask the")
        }
        writer.again()
        table.board.again(.dog)
        for _ in 0..<50 where table.board.line == .quiet { await table.board.look(); await Task.yield() }
        desk.hearTheBoard()
        #expect(!writer.isOn)
    }
}

// spec/mac/index.md, "Story: Ask for a call from wherever I am / If you can't see the call, the pill is there"
@MainActor
@Suite(.serialized) struct WhatNobodyHasReadYet {
    private func answered() async throws -> Table {
        let table = await Table()
        try await table.onTheLine(.table)
        try await table.rig.until(\.isAnswered)
        #expect(table.board.unseen == 1)
        return table
    }

    @Test func theFirstPressShowsItAndOnlyTheNextOneOpensTheBar() async throws {
        let table = try await answered()
        let nudge = table.desk.nudge
        table.desk.anywhere()
        #expect(table.desk.floating == .card && table.desk.nudge == nudge + 1)
        #expect(table.board.unseen == 1)
        table.desk.anywhere()
        #expect(table.desk.floating == .panel)
        #expect(table.board.unseen == 0)
    }

    @Test func aWindowBehindOthersComesForwardWithIt() async throws {
        let table = try await answered()
        var (opened, isInFront) = (0, false)
        table.desk.openWindow = { opened += 1 }
        table.desk.isInFront = { isInFront }
        table.desk.windowOpened()
        table.desk.anywhere()
        #expect(opened == 1 && table.board.moment.isAnswered && table.board.unseen == 1)
        isInFront = true
        table.desk.anywhere()
        #expect(table.board.moment == .writing(nil) && table.board.unseen == 0)
    }

    @Test func anotherDoorNeverCountsItAsRead() async throws {
        let table = try await answered()
        table.desk.bring("Call Mom")
        #expect(table.board.unseen == 1)
        #expect(table.desk.floating == .panel)
    }

    @Test func theKeysShownToSomebodyNewFillTheBar() async {
        let rig = Rig()
        let desk = Desk(board: rig.board, bin: Bin(), mouth: Still(), ear: Still())
        desk.openPanel()
        let turn = desk.barTurn
        desk.use(at: 1)
        #expect(rig.board.sentence == Desk.examples[1])
        #expect(desk.barTurn == turn + 1)
        desk.use(at: 3)
        #expect(rig.board.sentence == Desk.examples[1])
        #expect(rig.board.moment == .writing(nil))
    }
}

// spec/mac/index.md, "Story: Use Bluebox like any other app / Before a person is there, the page says what the line does"
@MainActor
@Suite(.serialized) struct BeforeAPersonIsThere {
    @Test func whatCameBeforeStaysAndTheMinutesOfOneHoldAreOneLine() async throws {
        let rig = await Rig().opened().gone(.bill)
        var seen: [LineNote] = []
        try await rig.until { moment in
            if let live = moment.live { seen = live.onTheWay.isEmpty ? seen : live.onTheWay }
            return !(moment.live?.said.isEmpty ?? true)
        }
        #expect(seen.map(\.words) == ["A menu: pressed 2", "On hold for 23 minutes", "Somebody is there"])
        #expect(zip(seen, seen.dropFirst()).allSatisfy { $0.at < $1.at })
        #expect(rig.board.headline().below.contains("my bill"))
    }
}
