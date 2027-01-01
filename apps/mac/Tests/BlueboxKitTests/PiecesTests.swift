import AppKit
import Carbon.HIToolbox
import Foundation
import Testing

@testable import BlueboxKit

// spec/mac/index.md, "Story: Use Bluebox like any other app / The menu says what is going on"
@MainActor
@Suite struct TheMenuBarItem {
    private static let mayBeOnTheLine: Set<Scene> = [.counting, .countingMany, .going, .ringing, .inAMenu, .onHold, .atAMailbox, .talking, .secondOfFour, .betweenTwo, .hangingUp, .hangUpNotProved, .lostTouch]

    @Test(arguments: Scene.allCases) func theRedOneStandsFirstWheneverSomebodyIsOrWillBeOnTheLine(scene: Scene) {
        let presses = Switchboard.showing(scene).menuRows().compactMap { if case let .press(_, press, _) = $0 { press } else { nil } }
        #expect((presses.first == .hangUp) == TheMenuBarItem.mayBeOnTheLine.contains(scene))
        #expect(presses.suffix(3) == [.newCall, .openWindow, .settings])
    }

    @Test func itSaysWhatIsGoingOn() {
        #expect(Switchboard.showing(.empty).menuWords == "Nobody is called yet.")
        #expect(Switchboard.showing(.counting).menuWords == "Calling Luigi's Pretty Good Pizza")
        #expect(Switchboard.showing(.secondOfFour).menuWords == "On the phone with Hotel Probably Quiet, 2 of 4")
        #expect(Switchboard.showing(.betweenTwo).menuWords == "Next: Hotel Probably Quiet")
        #expect(Switchboard.showing(.hangUpNotProved).menuWords == "Please look at your iPhone.")
        #expect(Switchboard.showing(.gotItFromMany).menuWords.count <= 60)
    }

    @Test func whatNeedsThePersonIsSaidAndAQuietMacSaysNothing() {
        #expect(Switchboard.showing(.empty).menuRows(setUpNote: "Two steps left").first == .press("Get this Mac ready for calls", .getReady, note: "Two steps left"))
        #expect(Switchboard.showing(.doesNotAnswer).menuRows().contains(.press("Start again", .startAgain)))
        #expect(Switchboard.showing(.hangUpNotProved).menuRows().contains(.press("It's over", .itIsOver)))
        #expect(Switchboard.showing(.empty).menuRows().first == .head("Answers"))
        #expect(Switchboard.showing(.empty, earlier: [], isNew: true).menuRows() == [.press("New call", .newCall), .press("Open Bluebox", .openWindow), .press("Settings", .settings)])
    }

    @Test func pressesSayWhichOneItWas() throws {
        var pressed: [MenuPress] = []
        let board = Switchboard.showing(.gotIt)
        let item = MenuBarItem(board, picture: { _ in nil }) { pressed.append($0) }
        let menu = NSMenu()
        item.menuNeedsUpdate(menu)
        for title in ["Friday at 7:30", "Dog at the gym", "New call"] {
            let row = try #require(menu.items.first { $0.title.hasPrefix(title) })
            _ = (row.target as? NSObject)?.perform(row.action, with: row)
        }
        let errand = try #require(board.errands.first)
        #expect(pressed == [.show(errand), .use(PretendProgram.usual[1]), .newCall])
        #expect(menu.items.last?.title == "Quit Bluebox")
        #expect(menu.items.first { $0.title == "New call" }?.keyEquivalent == " ")
        #expect(menu.items.first { $0.title.hasPrefix("Friday at 7:30") }?.subtitle?.hasPrefix("Luigi's Pretty Good Pizza") == true)
    }

    @Test func theClock() {
        #expect([0, 9.7, 84, 1800, -3].map(clockWords) == ["0:00", "0:09", "1:24", "30:00", "0:00"])
    }
}

@MainActor
@Suite struct TheShortcut {
    @Test func itStandsInAMenuAsPeopleKnowIt() {
        #expect(Shortcut.usual.words == "⌥Space")
        #expect(Shortcut.usual.keys == ["⌥", "Space"])
        #expect(Shortcut(letter: "K", key: kVK_ANSI_K, holding: [.command, .shift]).words == "⇧⌘K")
        #expect(Shortcut(letter: "B", key: kVK_ANSI_B, holding: [.control, .option]).carbonModifiers == UInt32(controlKey | optionKey))
    }

    private func pressed(_ letter: String, _ key: Int, _ holding: NSEvent.ModifierFlags) throws -> NSEvent {
        try #require(NSEvent.keyEvent(with: .keyDown, location: .zero, modifierFlags: holding, timestamp: 0, windowNumber: 0, context: nil, characters: letter, charactersIgnoringModifiers: letter, isARepeat: false, keyCode: UInt16(key)))
    }

    @Test func aKeyThatIsNeededForWritingIsNoShortcut() throws {
        #expect(try Shortcut(pressed("j", kVK_ANSI_J, [.command, .shift])) == Shortcut(letter: "J", key: kVK_ANSI_J, holding: [.command, .shift]))
        #expect(try Shortcut(pressed(" ", kVK_Space, .option)) == .usual)
        #expect(try Shortcut(pressed("j", kVK_ANSI_J, [])) == nil)
        #expect(try Shortcut(pressed("j", kVK_ANSI_J, .shift)) == nil)
        #expect(try Shortcut(pressed("\u{F704}", kVK_F1, .control)) == nil)
    }

    @Test func aChosenOneIsThereAfterTheNextStart() throws {
        let folder = try Folder()
        var notebook = Notebook()
        notebook.shortcut = Shortcut(letter: "K", key: kVK_ANSI_K, holding: [.command, .control])
        try notebook.write(to: folder.url)
        #expect(Notebook.read(from: folder.url).shortcut?.words == "⌃⌘K")
    }

    /// The press is sent only inside this process. The shortcut itself is one that no keyboard has.
    @Test func aPressReachesOnlyItsOwn() throws {
        var (first, second) = (0, 0)
        let holding: NSEvent.ModifierFlags = [.control, .option, .shift, .command]
        let one = try #require(GlobalShortcut(Shortcut(letter: "F20", key: kVK_F20, holding: holding)) { first += 1 })
        var other = GlobalShortcut(Shortcut(letter: "F19", key: kVK_F19, holding: holding)) { second += 1 }
        #expect(other != nil)
        #expect(press(one.id) == noErr)
        #expect((first, second) == (1, 0))
        let gone = try #require(other?.id)
        #expect(press(gone) == noErr)
        #expect((first, second) == (1, 1))
        other = nil
        #expect(press(gone) != noErr)
        #expect((first, second) == (1, 1))
        withExtendedLifetime(one) {}
    }

    private func press(_ id: EventHotKeyID) -> OSStatus {
        var (event, id): (EventRef?, EventHotKeyID) = (nil, id)
        CreateEvent(nil, OSType(kEventClassKeyboard), UInt32(kEventHotKeyPressed), 0, EventAttributes(kEventAttributeNone), &event)
        SetEventParameter(event, EventParamName(kEventParamDirectObject), EventParamType(typeEventHotKeyID), MemoryLayout<EventHotKeyID>.size, &id)
        defer { ReleaseEvent(event) }
        return SendEventToEventTarget(event, GetApplicationEventTarget())
    }
}

// spec/console/calls.md, "Story: Call somebody from my own phone / The answer is the headline, and a good one needs a sentence of the other side"
@MainActor
@Suite struct TheNotices {
    @Test func theAnswerIsInThem() throws {
        guard case let .answered(errand, outcome) = Switchboard.showing(.gotIt).moment else { Issue.record("No answer"); return }
        let notice = Notice.answer(errand, outcome)
        #expect(notice.title == "Got it: Luigi's Pretty Good Pizza")
        #expect(notice.words == "Friday at 7:30, table for 4. It is under Rose.")
        #expect(notice.errandId == errand.id)
        guard case let .answered(many, best) = Switchboard.showing(.gotItFromMany).moment else { Issue.record("No answer"); return }
        #expect(Notice.answer(many, best).title == "Got it")
        #expect(Notice.answer(many, best).words == "The Sleepy Moose: One room, $129, kept for Rose until 9.")
        let silent = Errand(id: "e", startedAt: .now, task: "t", places: errand.places)
        #expect(Notice.answer(silent, .brokeOff).words == Outcome.brokeOff.more)
        #expect(Notice.lookAtYourIPhone(who: "Mom").words.contains("Mom"))
    }

    /// Try again is a new Go. Copy never opens the app.
    @Test func theirButtonsFitTheEnding() {
        func kind(_ scene: Scene) -> Notice.Kind? {
            guard case let .answered(errand, outcome) = Switchboard.showing(scene).moment else { return nil }
            return Notice.answer(errand, outcome).kind
        }
        #expect(kind(.gotIt)?.buttons == [.copy, .words])
        for scene in [Scene.theySaidNo, .nobodyCouldSay, .nobodyPickedUp] { #expect(kind(scene)?.buttons == [.again, .words]) }
        #expect(Notice.lookAtYourIPhone(who: "Mom").kind == nil)
        guard case let .answered(errand, outcome) = Switchboard.showing(.gotIt).moment else { return }
        #expect(Notice.answer(errand, outcome).toCopy == "Luigi's Pretty Good Pizza: Friday at 7:30, table for 4. It is under Rose.")
    }

    @Test func aProcessThatIsNoAppPutsUpNone() {
        #expect(MacNotices() == nil)
    }
}

@MainActor
@Suite struct ThePictures {
    /// Each one stands still where its name says, and together they show every moment there is.
    @Test func everyMomentHasOne() {
        var seen: Set<String> = []
        for scene in Scene.allCases {
            let board = Switchboard.showing(scene)
            let (kind, fits): (String, Bool) = switch (scene, board.moment) {
            case (.empty, .writing(nil)): ("writing", board.wish.isEmpty)
            case (.written, .writing(nil)): ("writing", !board.wish.isEmpty)
            case (.somethingMissing, .writing(.some)): ("writing", true)
            case (.reading, .reading): ("reading", true)
            case (.choosing, .choosing): ("choosing", true)
            case (.asking, .asking): ("asking", true)
            case (.refused, .refused): ("refused", true)
            case let (.counting, .counting(check, _)): ("counting", check.places.count == 1)
            case let (.countingMany, .counting(check, _)): ("counting", check.places.count == 4)
            case (.going, .going): ("going", true)
            case (.noYes, .notCalled), (.noPhone, .notCalled), (.noInternet, .notCalled), (.noMoney, .notCalled), (.freeCallsAreUp, .notCalled): ("notCalled", true)
            case (.stillWaiting, .writing(Trouble.stillWaiting)): ("writing", !board.wish.isEmpty)
            case let (.inAMenu, .calling(live)): ("calling", live.nowOnTheLine == "A menu: pressed 2" && live.staysOn && !live.isRinging)
            case let (.onHold, .calling(live)): ("calling", live.nowOnTheLine?.hasPrefix("On hold for") == true && live.staysOn && live.onTheWay.count == 2)
            case let (.atAMailbox, .calling(live)): ("calling", live.nowOnTheLine == "A mailbox answers" && !live.staysOn)
            case let (.leftAMessage, .answered(errand, .nobodyPickedUp)): ("answered", errand.bigWords(.nobodyPickedUp).hasPrefix("Left a message"))
            case let (.freeCallUsed, .answered(errand, .gotIt)): ("answered", errand.free?.wasUsed == true)
            case let (.freeCallNotUsed, .answered(errand, .nobodyPickedUp)): ("answered", errand.free?.wasUsed == false)
            case (.freeCallOver, .answered(_, .freeCallOver)): ("answered", true)
            case let (.ringing, .calling(live)): ("calling", live.isRinging)
            case let (.talking, .calling(live)): ("calling", live.said.count == 3 && !live.isHangingUp)
            case let (.secondOfFour, .calling(live)): ("calling", live.position == "2 of 4" && live.call != nil)
            case let (.betweenTwo, .calling(live)): ("calling", live.position == "2 of 4" && live.call == nil)
            case let (.hangingUp, .calling(live)): ("calling", live.isHangingUp)
            case (.hangUpNotProved, .lookAtYourIPhone(.notProved, _)): ("notProved", true)
            case (.lostTouch, .lookAtYourIPhone(.lostTouch, _)): ("lostTouch", true)
            case (.unsureIfItCalled, .lookAtYourIPhone(.unsureIfItCalled, _)): ("unsure", true)
            case (.writingAnswer, .writingAnswer): ("writingAnswer", true)
            case (.gotIt, .answered(_, .gotIt)): ("answered", true)
            case let (.gotItFromMany, .answered(errand, .gotIt)): ("answered", errand.places.last?.state == .skipped)
            case (.theySaidNo, .answered(_, .theySaidNo)), (.nobodyCouldSay, .answered(_, .nobodyCouldSay)): ("answered", true)
            case (.nobodyPickedUp, .answered(_, .nobodyPickedUp)), (.youHungUp, .answered(_, .youHungUp)): ("answered", true)
            case (.cannotStart, .gone(.cannotStart)): ("cannotStart", true)
            case (.doesNotAnswer, .gone(.doesNotAnswer)): ("doesNotAnswer", true)
            default: ("nothing", false)
            }
            #expect(fits, "\(scene) shows \(board.moment)")
            seen.insert(kind)
        }
        #expect(seen.count == 16)
    }

    @Test func aPlayingOneGoesFromAWishToAnAnswer() async throws {
        let board = Switchboard.playing()
        board.wish = .table
        await board.ask().value
        #expect(board.moment.isCounting)
        await board.go().value
        for _ in 0..<20 where !board.moment.isAnswered { await board.look() }
        #expect(board.moment.isAnswered)
    }
}

// spec/mac/updates.md, "Story: Stay fresh without thinking about it / An update never goes in during a call"
@Suite struct WhenANewerOneGoesIn {
    @Test func neverDuringACallOrBetweenTwo() {
        for said in [true, false] {
            for open in [true, false] {
                #expect(updateAnswer(lineIsQuiet: false, missionGoesOn: false, personSaidNow: said, windowIsOpen: open, quietMinutes: 60) == .waitsForTheCall)
                #expect(updateAnswer(lineIsQuiet: true, missionGoesOn: true, personSaidNow: said, windowIsOpen: open, quietMinutes: 60) == .waitsForTheCall)
            }
        }
    }

    @Test func atOnceWhenThePersonSaysSoAndElseInAQuietMoment() {
        #expect(updateAnswer(lineIsQuiet: true, missionGoesOn: false, personSaidNow: true, windowIsOpen: true, quietMinutes: 0) == .goesInNow)
        #expect(updateAnswer(lineIsQuiet: true, missionGoesOn: false, personSaidNow: false, windowIsOpen: false, quietMinutes: 10) == .goesInNow)
        #expect(updateAnswer(lineIsQuiet: true, missionGoesOn: false, personSaidNow: false, windowIsOpen: false, quietMinutes: 9) == .waitsForAQuietMoment)
        #expect(updateAnswer(lineIsQuiet: true, missionGoesOn: false, personSaidNow: false, windowIsOpen: true, quietMinutes: 60) == .waitsForAQuietMoment)
    }
}

// spec/mac/index.md, "Story: See and manage everything without the website / What belongs to this Mac stays on this Mac"
@Suite struct KeysThatAnotherAppHolds {
    @Test func anotherOneThatIsFreeIsOffered() {
        let spare = Shortcut.spare(for: .usual) { $0 != .usual && $0.words != "⌃⌥Space" }
        #expect(spare?.words == "⌥⇧Space")
        #expect(Shortcut.spare(for: Shortcut(letter: "B", key: 11, holding: .command)) { _ in true } == .usual)
        #expect(Shortcut.spare(for: .usual) { _ in false } == nil)
    }
}
