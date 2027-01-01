// spec/mac/index.md, "Story: See and manage everything without the website"; spec/core/home.md, "Story: Look back at my calls"
import Foundation
import Testing
import os

@testable import BlueboxKit

private let evening = Calendar.current.date(from: DateComponents(year: 2027, month: 1, day: 7, hour: 18, minute: 52)) ?? .now

@MainActor
private final class Quiet: Mouth, Ear {
    var isOff = false
    private(set) var played: [Data] = []
    private(set) var stops = 0
    private(set) var hear: (@MainActor (Double) -> Void)?

    func play(_ sound: Data, each: @escaping @MainActor (Double, Double) -> Void) async {
        played.append(sound)
        each(0.7, 0.5)
        await Task.yield()
        each(0.2, 1)
    }

    func start(each: @escaping @MainActor (Double) -> Void) async throws(EarTrouble) {
        if isOff { throw .isOff }
        hear = each
    }

    func stop() -> Data {
        stops += 1
        hear = nil
        return Data("RIFF".utf8)
    }

    func stop() { stops += 1 }
}

@MainActor
private struct House {
    let program: PretendProgram
    let sounds = Quiet()
    let desk: Desk
    let isTimeUp = OSAllocatedUnfairLock(initialState: false)

    init(isLived: Bool = true) async {
        program = PretendProgram(isLived: isLived, now: { evening })
        let isTimeUp = isTimeUp
        let bin = Bin(wait: { _ in while !isTimeUp.withLock(\.self) { try? await Task.sleep(for: .milliseconds(5)) } })
        let board = Switchboard(dataDir: nil, teller: QuietTeller(), now: { evening }, wait: { _ in try? await Task.sleep(for: .seconds(3600)) })
        desk = Desk(board: board, bin: bin, mouth: sounds, ear: sounds, now: { evening })
        await board.reached(.here(program)).value
        await desk.book.reached(program).value
        await desk.voices.reached(program).value
        await desk.gear.reached(program).value
        desk.hearTheBoard()
    }

    func until(sourceLocation: SourceLocation = #_sourceLocation, _ isSo: () async -> Bool) async {
        for _ in 0..<400 {
            if await isSo() { return }
            try? await Task.sleep(for: .milliseconds(5))
        }
        Issue.record("It never became so", sourceLocation: sourceLocation)
    }
}

@MainActor
@Suite struct AllMyCalls {
    @Test func theyLieInDaysTheNewestFirstAndOneWishIsOneRow() async throws {
        let book = await House().desk.book
        #expect(book.days.map(\.name).prefix(2) == ["Today", "Yesterday"])
        #expect(book.days.last?.name == "December 2026")
        #expect(book.days.first?.rows.map(\.headline) == ["Friday at 7:30, table for 4.", "Cancelled. It ends on January 31.", "No. The blue bike is gone."])
        let hotels = try #require(book.rows.first { $0.hasMany })
        #expect(hotels.calls.count == 3)
        for said in ["Left a message, nobody picked up", "The mailbox takes no message, nobody picked up"] {
            let call = PastCall(id: "1", name: "Dentist", number: "+16155550155", startedAt: .now, seconds: 30, ending: .nobodyPickedUp, answer: said)
            #expect(call.headline == "\(said).")
        }
        #expect(PastCall(id: "1", name: "Dentist", number: "+16155550155", startedAt: .now, seconds: 30, ending: .nobodyPickedUp, answer: "Nobody picked up.").headline == "Nobody picked up.")
        #expect(hotels.stops.map(\.words) == ["Nobody picked up", "They are full tonight.", "One left, $129, kept until 9.", "Not called"])
        #expect(hotels.headline == "The Sleepy Moose: One left, $129, kept until 9.")
        #expect(hotels.who == "Four places")
        #expect(book.picked == book.rows.first?.id)
    }

    @Test func anyWordAnybodySaidIsFound() async throws {
        let house = await House()
        let book = house.desk.book
        book.search = "fourteen dollars"
        await house.until { book.rows.count == 1 }
        let row = try #require(book.rows.first)
        #expect(row.found?.isBluebox == false)
        #expect(row.found?.words.contains("fourteen") == true)
        #expect(book.picked == row.id)
        book.search = "pineapple"
        await house.until { book.rows.isEmpty }
        #expect(book.picked == nil)
        #expect(book.hasLooked)
    }

    @Test func everyWordComesWithItsSecond() async throws {
        let house = await House()
        let book = house.desk.book
        book.walk(1)
        await house.until { book.talk != nil }
        let talk = try #require(book.talk)
        #expect(talk.second(of: talk.turns[0]) == 0)
        #expect(talk.turns[talk.proofTurn ?? 0].words == "Fair enough. It ends on January 31.")
        let words = await book.words(of: try #require(book.row))
        #expect(words.hasPrefix("Cancelled. It ends on January 31.\nNever Leave Fitness, (615) 555-0176, Today, 4:12 PM\n\n0:00 Never Leave Fitness: Never Leave Fitness, this is Kyle.\n0:0"))
        #expect(words.contains("Bluebox: Hi, I'm calling for Rose."))
    }

    // spec/mac/index.md, "Story: See and manage everything without the website / What was deleted can come back for a few seconds"
    @Test func aDeletedOneComesBackOrGoesForGood() async throws {
        let house = await House()
        let (book, bin) = (house.desk.book, house.desk.bin)
        let first = try #require(book.rows.first)
        book.delete(first)
        #expect(!book.rows.contains { $0.id == first.id })
        #expect(book.picked == book.rows.first?.id)
        bin.bringBack()
        #expect(book.rows.first?.id == first.id)
        #expect(book.picked == first.id)
        #expect(try await house.program.calls(search: "", before: nil).calls.count == PretendPast.all.count)

        let hotels = try #require(book.rows.first { $0.hasMany })
        book.delete(hotels)
        #expect(try await house.program.calls(search: "", before: nil).calls.count == PretendPast.all.count)
        house.isTimeUp.withLock { $0 = true }
        await house.until { await (try? house.program.calls(search: "", before: nil).calls.count) == PretendPast.all.count - 3 }
        await house.until { bin.note == nil }
        #expect(!book.rows.contains { $0.id == hotels.id })
    }

    /// It is no past call yet, and whoever deletes it would lose the answer.
    @Test func aWishThatStillRunsIsNotInTheList() async throws {
        let house = await House()
        let (desk, board) = (house.desk, house.desk.board)
        let count = desk.book.rows.count
        board.wish = .room
        await board.ask().value
        await board.go().value
        for _ in 0..<40 {
            await board.look()
            desk.hearTheBoard()
            await desk.book.look().value
            if board.moment.isAnswered { break }
            #expect(desk.book.rows.count == count)
            if let errand = board.errands.first { desk.delete(errand) }
            #expect(desk.bin.note == nil)
        }
        #expect(board.moment.isAnswered)
        #expect(desk.book.rows.count == count + 1)
        #expect(desk.book.rows.first?.hasMany == true)
    }

    @Test func anAnswerAtHomeIsCopiedDeletedAndComesBack() async throws {
        let house = await House()
        let (desk, board) = (house.desk, house.desk.board)
        var copied: [String] = []
        desk.copy = { copied.append($0) }
        let errand = try #require(board.errands.first { $0.places.count == 1 })
        board.open(errand)
        desk.copyAnswer(errand)
        #expect(copied == ["Luigi's Pretty Good Pizza: Friday at 7:30, table for 4."])
        desk.copyEveryWord(errand)
        await house.until { copied.count == 2 }
        #expect(copied.last?.contains("Nobody plays the piano") == true)
        desk.delete(errand)
        #expect(board.moment == .writing(nil))
        #expect(desk.book.isGone(errand))
        desk.bin.bringBack()
        #expect(!desk.book.isGone(errand))
        desk.delete(errand)
        await desk.finish()
        #expect(!board.errands.contains { $0.id == errand.id } || desk.book.isGone(errand))
        #expect(try await house.program.calls(search: "", before: nil).calls.count == PretendPast.all.count - 1)
    }

    @Test func whatWasDeletedGoesBeforeTheAppDoes() async throws {
        let house = await House()
        let row = try #require(house.desk.book.rows.first)
        house.desk.book.delete(row)
        await house.desk.finish()
        #expect(try await house.program.calls(search: "", before: nil).calls.count == PretendPast.all.count - 1)
    }

    @Test func aProgramThatDoesNotAnswerLosesNothing() async {
        let house = await House(isLived: false)
        await house.program.die()
        await house.desk.book.look().value
        #expect(house.desk.book.isStuck)
        await house.program.answersAgain()
        await house.desk.book.look().value
        #expect(!house.desk.book.isStuck)
    }

    @Test func daysAndTimes() {
        func ago(_ hours: Double) -> Date { evening.addingTimeInterval(-hours * 3600) }
        let hours: [Double] = [0.5, 20, 60, 192, 960, 9600]
        let names = hours.map { dayWords(ago($0), now: evening) }
        #expect(names == ["Today", "Yesterday", "This week", "Last week", "November 2026", "December 2025"])
        #expect(timeWords(ago(0.5), now: evening) == "6:22 PM")
        #expect(timeWords(ago(0), now: evening) == "now")
        #expect(timeWords(ago(60), now: evening) == "Tuesday")
        #expect(timeWords(ago(24 * 40), now: evening) == "Nov 28")
        #expect([1, 22, 64].map(lengthWords) == ["1 second", "22 seconds", "1 min 4 s"])
        #expect(phoneWords("+16155550142") == "(615) 555-0142")
        #expect(phoneWords("+49305550142") == "+49305550142")
    }

    @Test func theMarkedWords() {
        func marked(_ search: String, _ text: String) -> [String] { hits(of: search, in: text).map { String(text[$0]) } }
        #expect(marked("cafe $129", "The Café has one for $129.") == ["Café", "129"])
        #expect(marked("", "Anything").isEmpty)
        #expect(marked("a", "Banana") == ["a", "a", "a"])
    }
}

@Suite struct WhatTheProgramSaysOfThem {
    @Test func calls() throws {
        let page = try readCallPage(Data(#"{"calls":[{"callId":"c","errandId":null,"name":"","number":"+16155550142","startedAt":1000,"seconds":42,"ending":"GotIt","answer":"Yes.","proof":"Yes, we do.","found":{"who":"them","text":"Yes, we do.","at":3000}}],"next":"1000.c"}"#.utf8))
        #expect(page.next == "1000.c")
        #expect(page.calls == [PastCall(id: "c", name: "(615) 555-0142", number: "+16155550142", startedAt: Date(timeIntervalSince1970: 1), seconds: 42, ending: .gotIt, answer: "Yes.", proof: "Yes, we do.", found: Spoken(isBluebox: false, words: "Yes, we do.", at: Date(timeIntervalSince1970: 3)))])
        let whole = try readWholeCall(Data(#"{"callId":"c","name":"A","number":"1","startedAt":1000,"seconds":0,"ending":null,"answer":null,"proof":null,"task":"Ask","turns":[{"who":"bluebox","text":"Hi","at":2500},{"who":"them"}]}"#.utf8))
        #expect(whole.turns.map(whole.second(of:)) == [1.5])
        #expect(whole.call.headline == "Writing it down.")
        #expect(throws: (any Error).self) { try readCallPage(Data(#"{"ok":true}"#.utf8)) }
        #expect(throws: (any Error).self) { try readCallPage(Data(#"{"calls":[{"name":"no id"}]}"#.utf8)) }
    }

    @Test func voicesAndTheAccount() throws {
        let voices = try readVoices(Data(#"{"voices":[{"voiceId":"n","name":"Nora","line":"Calm.","kind":"ready","isChosen":true}],"ownAllowed":1,"ownUsed":0,"whyNoOwn":null}"#.utf8))
        #expect(voices == Voices(all: [Voice(id: "n", name: "Nora", line: "Calm.", isOwn: false, isChosen: true)], ownAllowed: 1, ownUsed: 0, whyNoOwn: nil))
        #expect(try readPage(Data(#"{"sentenceId":"s","words":"My words are apple.","page":"One.\n\nTwo three."}"#.utf8)).parts == ["My words are apple.", "One.", "Two three."])
        #expect(try readSample(Data(#"{"sound":"UklGRg==","said":"Hi."}"#.utf8)) == VoiceSample(sound: Data("RIFF".utf8), said: "Hi."))
        #expect(throws: (any Error).self) { try readSample(Data(#"{"sound":"","said":"Hi."}"#.utf8)) }
        #expect(try readAccount(Data(#"{"plan":"starter","minutesLeft":0,"renewsAt":1000,"endsAt":null,"email":null}"#.utf8)) == Account(plan: "starter", minutesLeft: 0, renewsAt: Date(timeIntervalSince1970: 1)))
        #expect(try readAccount(Data(#"{"plan":null,"minutesLeft":null,"renewsAt":null,"endsAt":null,"email":null}"#.utf8)) == .nobody)
        #expect(throws: (any Error).self) { try readAccount(Data("{}".utf8)) }
    }

    @Test func aWavFileOfOneVoice() {
        let file = wavFile([1, -1, 256], rate: 24_000)
        #expect(file.count == 44 + 6)
        #expect(file.prefix(4) == Data("RIFF".utf8))
        #expect(Array(file[24..<28]) == [0xC0, 0x5D, 0, 0])
        #expect(Array(file.suffix(6)) == [1, 0, 255, 255, 0, 1])
    }
}

// spec/core/home.md, "Story: Pick who speaks for me and see what I have left"
@MainActor
@Suite struct WhoSpeaksForMe {
    @Test func oneIsHeardAndAnotherOneIsChosen() async throws {
        let house = await House()
        let room = house.desk.voices
        let sam = try #require(room.voices.first { $0.name == "Sam" })
        await room.hear(sam).value
        #expect(house.sounds.played.count == 1)
        #expect(room.playing == nil)
        await room.choose(sam.id).value
        #expect(room.speaker?.id == sam.id)
        #expect(try await house.program.voices().all.first(where: \.isChosen)?.id == sam.id)
    }

    @Test func aChoiceThatFailsGoesBack() async throws {
        let house = await House()
        await house.program.die()
        await house.desk.voices.choose("sam").value
        #expect(house.desk.voices.speaker?.id == "nora")
        #expect(house.desk.bin.note?.canComeBack == false)
    }

    private func made(_ house: House, replaces: Voice? = nil) async {
        let room = house.desk.voices
        room.startOwn(replaces: replaces)
        await house.until { room.own?.page != nil }
        await room.startReading().value
        #expect(room.own?.isOn == true)
        await room.finishReading().value
    }

    // spec/cloud/voices.md, "Story: Speak with my own copied voice"
    @Test func readHearDone() async throws {
        let house = await House()
        let room = house.desk.voices
        #expect(room.mayMakeOne)
        await made(house)
        guard case let .hear(voice) = room.own?.step else { Issue.record("Nothing to hear"); return }
        #expect(voice.name == "Rose")
        await room.hearOwn().value
        #expect(room.own?.hasHeard == true)
        room.keepOwn()
        #expect(room.own == nil)
        #expect(room.speaker?.isOwn == true)
        #expect(!room.mayMakeOne)
    }

    @Test func whoDoesNotLikeItKeepsTheVoiceFromBefore() async throws {
        let house = await House()
        await house.desk.voices.choose("otis").value
        await made(house)
        house.desk.voices.leaveOwn()
        await house.until { await (try? house.program.voices().all.first(where: \.isChosen)?.id) == "otis" }
        #expect(house.desk.voices.own == nil)
    }

    @Test func aDeletedCallIsNotNewAndNotAtHome() async throws {
        let house = await House()
        let (desk, board) = (house.desk, house.desk.board)
        let errand = try #require(board.errands.first { $0.places.count == 1 })
        board.open(errand)
        let row = try #require(desk.book.rows.first { $0.errandId == errand.id })
        desk.delete(row)
        #expect(board.moment == .writing(nil) && !board.isUnseen(errand) && desk.book.isGone(errand))
        desk.bin.say("Copied.")
        #expect(desk.bin.note?.words == "The call is deleted." && desk.bin.note?.canComeBack == true)
        desk.bin.bringBack()
        #expect(!desk.book.isGone(errand))
        #expect(desk.bin.note?.words == "Copied.")
    }

    // spec/mac/index.md, "Story: See and manage everything without the website / During a call the voices are silent, and the account stays"
    @Test func duringACallNothingIsPlayedAndNothingIsRecorded() async throws {
        let house = await House()
        let (desk, room) = (house.desk, house.desk.voices)
        room.startOwn()
        await house.until { room.own?.page != nil }
        await room.startReading().value
        desk.board.wish = .table
        await desk.board.ask().value
        desk.hearTheBoard()
        #expect(room.isCallOn)
        #expect(room.own?.isOn == false)
        #expect(house.sounds.hear == nil)
        await room.startReading().value
        #expect(room.own?.isOn == false)
        room.leaveOwn()
        room.startOwn()
        #expect(room.own == nil)
        await room.hear(try #require(room.voices.first)).value
        #expect(house.sounds.played.isEmpty)
        #expect(desk.bin.note?.words == "After the call.")
        desk.board.hangUp()
        desk.hearTheBoard()
        await room.hear(try #require(room.voices.first)).value
        #expect(house.sounds.played.count == 1)
    }

    @Test func theRecordingStopsWhenHomeComesAndWhenTheWindowIsGone() async throws {
        for leave in [{ (desk: Desk) in desk.windowOpened() }, { $0.windowIsSeen(false) }, { $0.windowClosed() }] {
            let house = await House()
            let (desk, room) = (house.desk, house.desk.voices)
            desk.windowOpened()
            desk.enter(.voice)
            // An answer lies open at Home, so opening the window again leads there.
            desk.board.wish = .book
            await desk.board.ask().value
            desk.enter(.voice)
            room.startOwn()
            await house.until { room.own?.page != nil }
            await room.startReading().value
            #expect(house.sounds.hear != nil)
            leave(desk)
            #expect(house.sounds.hear == nil)
        }
    }

    @Test func aMicrophoneThatIsOffIsSaid() async {
        let house = await House()
        house.sounds.isOff = true
        house.desk.voices.startOwn()
        await house.until { house.desk.voices.own?.page != nil }
        await house.desk.voices.startReading().value
        #expect(house.desk.voices.own?.trouble == .earIsOff)
        #expect(house.desk.voices.own?.isOn == false)
    }

    @Test func aRecordingThatWasNotUnderstoodGetsNewWords() async {
        let house = await House()
        let room = house.desk.voices
        room.startOwn()
        await house.until { room.own?.page != nil }
        await room.startReading().value
        await house.program.die()
        await room.finishReading().value
        #expect(room.own?.step == .read)
        guard case .notHeard = room.own?.trouble else { Issue.record("Nothing was said"); return }
    }

    @Test func aDeletedVoiceComesBackToo() async throws {
        let house = await House()
        await made(house)
        house.desk.voices.keepOwn()
        await house.desk.voices.look().value
        let own = try #require(house.desk.voices.voices.first { $0.isOwn })
        house.desk.voices.delete(own)
        #expect(house.desk.voices.speaker?.id == "nora")
        house.desk.bin.bringBack()
        #expect(house.desk.voices.speaker?.id == own.id)
        house.desk.voices.delete(own)
        await house.desk.finish()
        #expect(try await house.program.voices().all.contains(where: \.isOwn) == false)
        house.desk.voices.delete(try #require(house.desk.voices.voices.first))
        #expect(house.desk.voices.voices.count == 4)
    }
}

@MainActor
@Suite struct TheGear {
    @Test func theSentenceOnTopIsNeverAZeroThatIsNotTrue() async {
        let house = await House()
        let gear = house.desk.gear
        #expect(gear.headline == Headline("87 minutes left.", "Bluebox. New ones come on January 14."))
        await house.program.has(minutes: 0)
        await gear.look().value
        #expect(gear.headline.line == "No minutes left.")
        try? await house.program.signOut()
        await gear.look().value
        #expect(gear.headline.line == "Not signed in yet.")
        #expect(!gear.isSignedIn)
        let empty = Switchboard(dataDir: nil, teller: QuietTeller())
        #expect(GearRoom(board: empty, bin: Bin()).headline.line == "One moment.")
    }

    // spec/mac/index.md, "Story: See and manage everything without the website / What was deleted can come back for a few seconds"
    @Test func signingOutCanBeTakenBackAndWaitsForACall() async throws {
        let house = await House()
        let (gear, bin) = (house.desk.gear, house.desk.bin)
        gear.signOut()
        #expect(!gear.isSignedIn)
        await gear.look().value
        #expect(!gear.isSignedIn)
        #expect(bin.note?.canComeBack == true)
        #expect(try await house.program.account() != .nobody)
        bin.bringBack()
        #expect(gear.account?.minutesLeft == 87)
        gear.signOut()
        await house.desk.finish()
        #expect(try await house.program.account() == .nobody)

        let busy = await House()
        busy.desk.board.wish = .table
        await busy.desk.board.ask().value
        await busy.desk.board.go().value
        #expect(!busy.desk.gear.maySignOut)
        busy.desk.gear.signOut()
        #expect(busy.desk.gear.isSignedIn)
        #expect(busy.desk.bin.note == nil)
    }

    // spec/mac/index.md, "Story: Get this Mac ready without Terminal / The first call is free, and nobody is asked for a plan before it"
    @Test func whoHasNoPlanReadsAboutTheFreeCall() async throws {
        let house = await House()
        await house.program.hasOnlyTheFreeCall()
        await house.desk.gear.look().value
        #expect(house.desk.gear.headline == Headline("First call free.", "At most 3 minutes, and hold music counts. Then $9.99 a month (planned)."))
        func account(_ free: String) throws -> Account { try readAccount(Data(#"{"plan":null,"minutesLeft":0,"renewsAt":null,"endsAt":null,"email":"a@example.com","freeCall":{"answer":"\#(free)","triesLeft":1}}"#.utf8)) }
        #expect(try account("ItIsThere").free == .isThere)
        #expect(try account("UsedUpForToday").free == .usedUpForToday)
        #expect(try account("TheTriesAreUsed").free == .triesAreUsed)
        #expect(Trouble(HomeTrouble.refused(code: "NO_PLAN", words: "Nobody was called. Your three free tries are used."), otherwise: .stopped).headline.line == "Your three free tries are used.")
        #expect(try account("SomethingNewer").free == nil)
        #expect(try account("ItIsThere").isOnSale == nil)
        #expect(try readAccount(Data(#"{"minutesLeft":0,"isOnSale":true}"#.utf8)).isOnSale == true)
        #expect(try readAccount(Data(#"{"minutesLeft":0,"isOnSale":false}"#.utf8)).isOnSale == false)
    }

    // spec/core/plans.md, "Story: See what hosting costs / The first call is free, and after it a plan pays"
    @Test func thePriceIsCalledPlannedOnlyWhileTheServiceSaysThatNothingIsForSale() async {
        let house = await House()
        for (isOnSale, words) in [(false, "$9.99 a month (planned)."), (true, "$9.99 a month."), (nil, "$9.99 a month.")] as [(Bool?, String)] {
            await house.program.hasOnlyTheFreeCall(isOnSale: isOnSale)
            await house.desk.gear.look().value
            #expect(house.desk.gear.headline.below.hasSuffix(" Then \(words)"))
        }
    }

    // spec/mac/index.md, "Story: See and manage everything without the website / One switch lets Bluebox pick up, and it shows what the program says"
    @Test func oneSwitchPicksUpAndShowsOnlyWhatTheProgramSays() async throws {
        let house = await House()
        let (gear, bin) = (house.desk.gear, house.desk.bin)
        await gear.look().value
        #expect(gear.pickingUp?.isOn == false)
        #expect(gear.pickUpWords.contains("no real caller has tried it yet"))
        await gear.pickUp(true).value
        #expect(gear.pickingUp?.isOn == true)
        #expect(gear.pickUpWords == "Bluebox picks up until midnight, after 3 rings. Everybody in your Contacts rings through. Numbers that are not in them are taken.")
        await gear.pickUp(false).value
        #expect(gear.pickingUp?.isOn == false)
        await house.program.hasOnlyTheFreeCall()
        await gear.pickUp(true).value
        #expect(gear.pickingUp?.isOn == false)
        #expect(bin.note?.words == "Picking up calls is part of the plan.")
        #expect(try readPickingUp(Data(#"{"isOn":true,"inWords":["Bluebox picks up until 5:00 PM today, after 3 rings."],"messages":[]}"#.utf8)) == PickingUp(isOn: true, words: ["Bluebox picks up until 5:00 PM today, after 3 rings."]))
        #expect(throws: (any Error).self) { try readPickingUp(Data(#"{"messages":[]}"#.utf8)) }
    }

    @Test func namesNumbersAndSavedOnes() async throws {
        let house = await House()
        let (gear, board) = (house.desk.gear, house.desk.board)
        gear.callFor("  Ann ")
        await house.until { board.callerName == "Ann" }
        gear.save(number: "615 555 0188", as: "Plumber")
        await house.until { board.numbers.contains(SavedNumber(number: "+16155550188", name: "Plumber")) }
        let plumber = try #require(gear.numbers.first { $0.name == "Plumber" })
        gear.delete(plumber)
        #expect(!gear.numbers.contains(plumber))
        await house.desk.finish()
        #expect(!board.numbers.contains(plumber))
        gear.rename(try #require(gear.saved.first), to: "Teeth")
        await house.until { gear.saved.contains { $0.name == "Teeth" } && !gear.saved.contains { $0.name == "Move the dentist" } }
        gear.askFirst(true)
        await house.until { board.asksFirst }
    }

    @Test func everythingGoesAtOnceAndNothingDuringACall() async throws {
        let house = await House()
        let (gear, board) = (house.desk.gear, house.desk.board)
        board.wish = .table
        await board.ask().value
        await board.go().value
        #expect(!gear.mayDeleteAll)
        #expect(await gear.deleteEverything().value == false)
        await board.hangUp().value
        #expect(gear.mayDeleteAll)
        #expect(await gear.deleteEverything().value)
        #expect(try await house.program.calls(search: "", before: nil).calls.isEmpty)
        #expect(board.numbers.isEmpty)
        #expect(board.saved.isEmpty)
        #expect(board.wish.isEmpty)
        #expect(gear.account == .nobody)
    }
}
