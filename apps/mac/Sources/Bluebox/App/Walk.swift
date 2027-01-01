import AppKit
import BlueboxKit
import SwiftUI

/// Goes through the pretend app by itself, with presses and keys that only this process sees. Its windows lie far outside of every screen.
@MainActor
final class Walk {
    static let argument = "--walk"
    /// The smallest window with the largest text.
    static let tight = "--tight"

    private let bluebox: BlueboxApp
    private var failed = 0
    /// A step of the set-up was not found, so the ones after it say nothing.
    private var isLost = false
    private var done = 0

    private var program: PretendProgram { bluebox.pretend ?? PretendProgram() }
    private var desk: Desk { bluebox.desk }
    private var board: Switchboard { desk.board }

    private init(_ bluebox: BlueboxApp) { self.bluebox = bluebox }

    static func start() {
        let app = NSApplication.shared
        if CommandLine.arguments.contains(tight) { LargeText.inATry = 1.5 }
        app.setActivationPolicy(.accessory)
        setvbuf(stdout, nil, _IOLBF, 0)
        let folder = FileManager.default.temporaryDirectory.appending(path: "bluebox-walk-\(UUID().uuidString)", directoryHint: .isDirectory)
        let bluebox = BlueboxApp(launch: Launch(arguments: ["Bluebox", "--pretend", "--data-dir", folder.path], homeDir: folder), isAway: true)
        app.delegate = bluebox
        let awake = ProcessInfo.processInfo.beginActivity(options: [.userInitiated, .latencyCritical], reason: "A walk through the app")
        Task {
            let walk = Walk(bluebox)
            await walk.go()
            print("\(walk.done) checks, \(walk.failed) failed")
            try? FileManager.default.removeItem(at: folder)
            ProcessInfo.processInfo.endActivity(awake)
            exit(walk.failed == 0 ? 0 : 1)
        }
        withExtendedLifetime(bluebox) { app.run() }
    }

    private func check(_ words: String, _ isSo: Bool) {
        done += 1
        if !isSo { failed += 1 }
        print(isSo ? "ok: \(words)" : "FAILED: \(words)")
    }

    private func until(_ words: String, seconds: Double = 6, _ isSo: () -> Bool) async {
        let end = Date.now.addingTimeInterval(seconds)
        while !isSo(), Date.now < end { try? await Task.sleep(for: .milliseconds(40)) }
        check(words, isSo())
    }

    private func rest(_ seconds: Double = 0.6) async { try? await Task.sleep(for: .seconds(seconds)) }

    // MARK: What a screen reader finds

    struct Found {
        let role: String
        let words: String
        let frame: NSRect
    }

    private func all(in host: NSWindow) -> [Found] {
        var found: [Found] = []
        func look(_ one: Any, _ depth: Int) {
            guard depth < 60, let element = one as? NSObject else { return }
            func ask(_ question: String) -> Any? { element.responds(to: Selector((question))) ? element.perform(Selector((question)))?.takeUnretainedValue() : nil }
            let words = ["accessibilityLabel", "accessibilityTitle", "accessibilityValue"].compactMap { ask($0) as? String }.first { !$0.isEmpty } ?? ""
            found.append(Found(role: ask("accessibilityRole") as? String ?? "", words: words, frame: (element as AnyObject).accessibilityFrame?() ?? .zero))
            for child in ask("accessibilityChildren") as? [Any] ?? [] { look(child, depth + 1) }
        }
        if let view = host.contentView { look(view, 0) }
        return found
    }

    private func find(_ words: String, in host: NSWindow) -> Found? { all(in: host).first { $0.words == words } ?? all(in: host).first { $0.words.hasPrefix(words) } }

    // MARK: Presses

    private func press(_ words: String, in host: NSWindow, holding seconds: Double = 0.03) async {
        guard let found = find(words, in: host) else { return check("there is \"\(words)\"", false) }
        let middle = NSPoint(x: found.frame.midX, y: found.frame.midY)
        await click(host.convertPoint(fromScreen: middle), in: host, holding: seconds)
    }

    private func click(_ point: NSPoint, in host: NSWindow, holding seconds: Double = 0.03) async {
        func event(_ kind: NSEvent.EventType) -> NSEvent? {
            NSEvent.mouseEvent(with: kind, location: point, modifierFlags: [], timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: host.windowNumber, context: nil, eventNumber: 0, clickCount: 1, pressure: kind == .leftMouseDown ? 1 : 0)
        }
        // A switch waits inside the press for its end, and then nothing else runs here. So the end comes from outside.
        if let up = event(.leftMouseUp) {
            nonisolated(unsafe) let (up, app) = (up, NSApplication.shared as NSObject)
            DispatchQueue.global().asyncAfter(deadline: .now() + seconds) { app.perform(#selector(NSApplication.postEvent(_:atStart:)), with: up, with: nil) }
        }
        if let down = event(.leftMouseDown) { NSApp.sendEvent(down) }
        await rest(seconds + 0.25)
    }

    private func key(_ letters: String, _ code: UInt16, _ holding: NSEvent.ModifierFlags = [], in host: NSWindow) async {
        for kind in [NSEvent.EventType.keyDown, .keyUp] {
            if let event = NSEvent.keyEvent(with: kind, location: .zero, modifierFlags: holding, timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: host.windowNumber, context: nil, characters: letters, charactersIgnoringModifiers: letters, isARepeat: false, keyCode: code) { NSApp.sendEvent(event) }
        }
        await rest(0.12)
    }

    // MARK: The walk

    private func go() async {
        NSApp.perform(NSSelectorFromString("accessibilitySetValue:forAttribute:"), with: true, with: "AXEnhancedUserInterface")
        await rest(1)
        let host = bluebox.window.itself
        guard host.isVisible, !bluebox.window.isOnAScreen else { return check("the window is there, and no screen shows it", false) }
        host.makeKey()
        if CommandLine.arguments.contains(Walk.tight) { return await tight(host) }
        await setUp(host)
        await otherSetUps(host)
        await rest(1)
        await home(host)
        await wholeCall(host)
        await onHold(host)
        await freeCall(host)
        await calls(host)
        await voice(host)
        await gear(host)
        await floating()
    }

    // MARK: Getting the Mac ready

    private var tour: SetUpTour? { bluebox.setUp?.desk.tour }

    private func named(_ words: String, in host: NSWindow) -> Found? {
        let there = all(in: host).filter { $0.frame.width > 0 }
        return there.last { $0.words == words } ?? there.last { $0.words.hasPrefix(words) && $0.role == "AXButton" }
    }

    /// A view that is no window in front would not hear a click, so this one goes to the view itself.
    private func tap(_ words: String) async {
        guard !isLost else { return }
        await rest(0.5)
        while let tour, !tour.isOver, SetUpDesk.now - max(tour.pageSince, tour.helpSince) < 0.8 { await rest(0.1) }
        let end = Date.now.addingTimeInterval(5)
        while Date.now < end {
            for window in NSApp.windows where window.isVisible {
                guard let view = window.contentView, let found = named(words, in: window) else { continue }
                let place = window.convertPoint(fromScreen: NSPoint(x: found.frame.midX, y: found.frame.midY))
                let target = view.hitTest(view.superview?.convert(place, from: nil) ?? place) ?? view
                func event(_ kind: NSEvent.EventType) -> NSEvent? {
                    NSEvent.mouseEvent(with: kind, location: place, modifierFlags: [], timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: window.windowNumber, context: nil, eventNumber: 0, clickCount: 1, pressure: kind == .leftMouseDown ? 1 : 0)
                }
                if let down = event(.leftMouseDown), let up = event(.leftMouseUp) {
                    target.mouseDown(with: down)
                    target.mouseUp(with: up)
                }
                return
            }
            await rest(0.1)
        }
        check("there is \"\(words)\" in \(NSApp.windows.filter(\.isVisible).flatMap { all(in: $0) }.map(\.words).filter { !$0.isEmpty })", false)
        isLost = true
    }

    private func page(_ wanted: SetUpScene) async { if !isLost { await until("the set-up comes to \(wanted.rawValue)", seconds: 25) { tour?.scene == wanted } } }
    private func card(_ wanted: SetUpHelp) async { if !isLost { await until("the small window says \(wanted.rawValue)", seconds: 25) { tour?.card == wanted } } }

    private func signIn() async {
        await tap("Open my browser")
        await card(.browser)
        await tap("Send code")
        await rest(0.7)
        await tap("Sign in")
        await rest(0.7)
        await tap("Yes, this is my Mac")
        await card(.done)
    }

    private func setUp(_ host: NSWindow) async {
        await page(.wish)
        await rest(1.5)
        await tap("Move my dentist")
        await until("an example goes into the bar") { tour?.hasWish == true }
        let wish = tour?.wish ?? ""
        await tap("Go on")
        await page(.account)
        await signIn()
        await page(.iPhone)
        await rest(1)
        await tap("I switched it on")
        await page(.iPhoneUnseen)
        await tap("It is on, go on")
        await page(.sound)
        await tap("Go ahead")
        await card(.password)
        await tap("OK")
        await card(.allow)
        await tap("Allow")
        await page(.pressing)
        await tap("Open the list")
        await card(.pull)
        bluebox.stage?.doors.person(does: .dropInTheBox)
        await card(.dropped)
        await tap("Here you go")
        await page(.ready)
        await rest(1.4)
        check("the list and the questions are gone", bluebox.stage?.doors.mac.window == nil && bluebox.stage?.doors.mac.question == nil)
        await tap("Go")
        await until("Go of the last page counts to three at Home") { if case .counting = board.moment { desk.room == .home && bluebox.setUp == nil } else { false } }
        check("with the wish of the first page", board.sentence == wish && !wish.isEmpty)
        check("and the Mac is ready", !desk.needsSetUp)
        check("no window of the set-up is left", !NSApp.windows.contains { $0.isVisible && $0.title.hasPrefix("Pretend") })
        await rest(0.8)
        await press("Stop", in: host)
        check("Stop is there from the first moment on", board.moment == .writing(nil))
        board.sentence = ""
    }

    private func otherSetUps(_ host: NSWindow) async {
        await bluebox.beginThePretendSetUp(.ordinary)
        await page(.wish)
        await rest(1.5)
        await tap("Move my dentist")
        await until("an example goes into the bar again") { tour?.hasWish == true }
        await tap("Go on")
        await page(.account)
        await tap("Later")
        await until("Later leads to Home, and the wish is in the bar") { bluebox.setUp == nil && desk.room == .home && !board.wish.isEmpty }
        check("the Mac is not ready yet", desk.needsSetUp)
        await rest(0.8)
        desk.go()
        await page(.account)
        check("Go leads back to the step that is open, with the wish", tour?.hasWish == true)
        bluebox.window.close()
        await until("closing the window is Later, too") { bluebox.setUp == nil && !desk.isWindowOpen }
        bluebox.window.open()
        await until("then the wish is in the bar and the open steps are counted") { !board.wish.isEmpty && desk.needsSetUp && find("Go on", in: host) != nil }
        await bluebox.beginThePretendSetUp(.everythingIsThere)
        await until("on a Mac that is ready nothing has to be done") { bluebox.setUp == nil && !desk.needsSetUp }
        check("and nobody is called by it", board.line == .quiet && board.moment == .writing(nil))
        await rest(0.8)
        board.sentence = ""
    }

    /// Nothing may cover the red button or push it out of the window.
    private func tight(_ host: NSWindow) async {
        host.setContentSize(MainWindow.smallest)
        await bluebox.beginThePretendSetUp(.everythingIsThere)
        await until("the Mac is ready") { bluebox.setUp == nil && !desk.needsSetUp }
        await rest(1)
        board.sentence = Wish.bill.sentence
        desk.go()
        await until("it is on hold", seconds: 30) { find("On hold for", in: host) != nil }
        for room in Room.allCases {
            desk.enter(room)
            await rest(0.8)
            check("the red button is whole in \(room)", board.line != .quiet && find("Hang up", in: host).map { $0.frame.width > 20 && host.frame.contains($0.frame) } == true)
        }
        desk.enter(.home)
        await rest(0.8)
        for _ in 0..<6 {
            if let wheel = CGEvent(scrollWheelEvent2Source: nil, units: .pixel, wheelCount: 1, wheel1: -200, wheel2: 0, wheel3: 0), let event = NSEvent(cgEvent: wheel) { host.contentView.flatMap { $0.hitTest(NSPoint(x: $0.bounds.midX, y: $0.bounds.midY)) }?.scrollWheel(with: event) }
            await rest(0.1)
        }
        check("the call still runs", board.line != .quiet)
        await press("Hang up", in: host)
        await until("and it hangs up after scrolling, too") { board.headline().line == "You hung up." }
    }

    /// A menu, music and a mailbox: the page says what the line does.
    private func onHold(_ host: NSWindow) async {
        board.sentence = Wish.bill.sentence
        desk.go()
        await until("in a menu the page says what was pressed", seconds: 40) { find("A menu: pressed 2", in: host) != nil }
        await until("on hold it says for how long", seconds: 40) { find("On hold for", in: host) != nil }
        check("and that the person can go on with the day", find("I'll stay on. Go on with your day.", in: host) != nil)
        check("the menu stays above it, and the wish on the page", find("A menu: pressed 2", in: host) != nil && find(board.headline().below, in: host) != nil)
        await until("then somebody is there, and the answer comes", seconds: 120) { board.moment.isAnswer }
        desk.done()
        board.sentence = Wish.drip.sentence
        desk.go()
        await until("a mailbox is told", seconds: 40) { find("A mailbox answers", in: host) != nil }
        await until("and the message that was left", seconds: 60) { board.headline().line == "Left a message, nobody picked up." && find("That's not a no.", in: host) != nil }
        desk.done()
        await rest()
    }

    private func freeCall(_ host: NSWindow) async {
        await program.hasOnlyTheFreeCall()
        await desk.gear.look().value
        board.sentence = Wish.table.sentence
        desk.go()
        await until("the free call says so beside the clock", seconds: 20) { board.line != .quiet && find("Free call, at most 3 minutes", in: host) != nil }
        await until("after it the answer comes first", seconds: 120) { board.moment.isAnswer }
        await until("and then one quiet line with the price") { find("That was your free call.", in: host) != nil && find("$9.99 a month.", in: host) != nil }
        desk.done()
        await rest()
        board.sentence = Wish.dog.sentence
        desk.go()
        await until("the next one asks for a plan and keeps the wish", seconds: 12) { board.headline().line == "Your free call is used." && find("Get the plan", in: host) != nil && board.sentence == Wish.dog.sentence }
        board.back()
        board.sentence = ""
        await program.has(minutes: 87)
        await desk.gear.look().value
        await rest()
    }

    private func home(_ host: NSWindow) async {
        check("two answers are new", board.unseen == 2)
        check("a screen reader hears the headline", find("Two answers for you.", in: host) != nil)
        for (words, room) in [("Calls", Room.calls), ("Voice", .voice), ("Settings", .gear), ("Home", .home)] {
            await press(words, in: host)
            check("a press on \(words) in the switch leads there", desk.room == room)
        }
        await press("Friday at 7:30, table for 4.", in: host)
        check("a press opens an answer", board.moment.isAnswer)
        await press("Done", in: host)
        check("Done closes it, and it is not new any more", board.moment == .writing(nil) && board.unseen == 1)

        for letter in "Ask the gym if I can bring my dog" { await quick(String(letter), host) }
        await until("letters go into the bar from anywhere") { board.sentence == "Ask the gym if I can bring my dog" }
        if board.sentence != "Ask the gym if I can bring my dog" { print("   the bar says \"\(board.sentence)\", \(host.firstResponder.map { String(describing: type(of: $0)) } ?? "nobody") has the keys") }
        await key("\r", 36, in: host)
        await until("Return shows whom it calls") { if case .counting = board.moment { true } else { false } }
        check("Stop is there", find("Stop", in: host) != nil)
        await key("\u{1B}", 53, in: host)
        check("Escape in time calls nobody", board.moment == .writing(nil) && board.sentence == "Ask the gym if I can bring my dog")
        await rest(3.4)
        check("and nobody is called later either", board.line == .quiet && board.moment == .writing(nil))
        for letter in " on Monday" { await quick(String(letter), host) }
        await until("the next letters are added to the words") { board.sentence == "Ask the gym if I can bring my dog on Monday" }
        await key("\r", 36, in: host)
        await until("the second Return calls after three seconds", seconds: 9) { board.line != .quiet }
        await key("\u{1B}", 53, in: host)
        check("Escape never hangs up", board.line != .quiet)
        for room in [Room.calls, .voice, .gear] {
            desk.enter(room)
            await rest()
            check("there is a way to hang up in \(room)", find("Hang up", in: host).map { $0.frame.width > 0 && host.frame.contains($0.frame) } == true)
        }
        desk.enter(.home)
        bluebox.window.isCoveredInATry = true
        await until("behind another app the pill is there") { desk.floating == .pill && floater.map { $0.isVisible && find("Hang up", in: $0) != nil } == true }
        bluebox.window.isCoveredInATry = false
        await until("and in front again it is not") { desk.floating == .nothing }
        await rest()
        await press("Hang up", in: host)
        await until("the red button does") { board.line == .quiet }
        await until("the answer says who hung up") { board.headline().line == "You hung up." }
        await press("Done", in: host)
        check("and then Home is quiet again", board.moment == .writing(nil))
    }

    /// From one press on a saved one to every word of it.
    private func wholeCall(_ host: NSWindow) async {
        await press("Friday at Luigi's", in: host)
        check("a saved one with a day in it asks for the day first", board.partToChange != nil && board.line == .quiet)
        await key("\u{1B}", 53, in: host)
        board.sentence = ""
        await rest(0.8)
        await press("Dog at the gym", in: host)
        await until("a saved one counts to three without another question") { if case .counting = board.moment { true } else { false } }
        await until("then it is on the phone", seconds: 9) { board.line != .quiet }
        await until("their words come", seconds: 20) { if case let .calling(live) = board.moment { live.said.count > 1 } else { false } }
        await until("the answer comes", seconds: 120) { board.moment.isAnswer }
        await rest(0.8)
        check("the answer is the headline", find(board.headline().line, in: host) != nil && board.moment.isAnswer)
        await press("Every word", in: host)
        await until("Every word leads to Calls") { desk.room == .calls }
        print("   \(board.headline().line)")
        await until("with all of them") { (desk.book.talk?.turns.count ?? 0) > 3 }
        desk.enter(.home)
        await rest(0.6)
        if board.moment.isAnswer { await press("Done", in: host) }
    }

    private func quick(_ letter: String, _ host: NSWindow) async {
        if let event = NSEvent.keyEvent(with: .keyDown, location: .zero, modifierFlags: [], timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: host.windowNumber, context: nil, characters: letter, charactersIgnoringModifiers: letter, isARepeat: false, keyCode: letter == " " ? 49 : 0) { NSApp.sendEvent(event) }
        try? await Task.sleep(for: .milliseconds(25))
    }

    private func calls(_ host: NSWindow) async {
        desk.enter(.calls)
        await until("every call is in Calls") { desk.book.rows.count > 10 }
        let first = desk.book.picked
        await key("\u{F701}", 125, in: host)
        check("the arrow goes to the next one", desk.book.picked != first)
        for letter in "fourteen" { await quick(String(letter), host) }
        await until("letters search") { desk.book.rows.count == 1 }
        if desk.book.rows.count != 1 { print("   the search says \"\(desk.book.search)\"") }
        await key("\u{1B}", 53, in: host)
        await until("Escape ends the search") { desk.book.rows.count > 10 }
        let count = desk.book.rows.count
        await press("Delete this call", in: host)
        check("a call goes at once", desk.book.rows.count == count - 1)
        await press("Undo", in: host)
        check("and comes back", desk.book.rows.count == count)
        await press("Call again", in: host)
        await until("Call again counts to three at Home") { if case .counting = board.moment { desk.room == .home } else { false } }
        await press("Stop", in: host)
        check("Stop ends it", board.moment == .writing(nil))
    }

    private func voice(_ host: NSWindow) async {
        desk.enter(.voice)
        await until("the voices are there") { desk.voices.voices.count == 4 }
        await rest(0.8)
        await key("\u{F701}", 125, in: host)
        await key("\r", 36, in: host)
        await until("arrow and Return pick another voice") { desk.voices.speaker?.name == "Sam" }
        await press("Make it", in: host)
        await until("the page to read is there") { desk.voices.own?.page != nil }
        await press("Start reading", in: host)
        await until("the words light up") { (desk.voices.own?.out ?? 0) > 2 }
        await key("\u{1B}", 53, in: host)
        check("Escape stops the reading", desk.voices.own?.isOn == false)
        await key("\u{1B}", 53, in: host)
        check("and then leaves", desk.voices.own == nil)
    }

    private func gear(_ host: NSWindow) async {
        desk.enter(.gear)
        await rest(0.8)
        desk.gear.fold = .delete
        await rest(0.8)
        if let one = all(in: host).first(where: { $0.role == "AXCheckBox" && $0.words == "Ask me before each call" }) { await click(host.convertPoint(fromScreen: NSPoint(x: one.frame.midX, y: one.frame.midY)), in: host) }
        await until("a switch in the gear works") { board.asksFirst }
        await until("the gear says that picking up is off and new") { find("Until midnight, as you had it last time", in: host) != nil }
        if let one = all(in: host).first(where: { $0.role == "AXCheckBox" && $0.words == "Pick up calls for me" }) { await click(host.convertPoint(fromScreen: NSPoint(x: one.frame.midX, y: one.frame.midY)), in: host) }
        await until("the switch for picking up shows what the program says") { desk.gear.pickingUp?.isOn == true && find("Bluebox picks up until midnight", in: host) != nil }
        await desk.gear.pickUp(false).value
        await press("Hold to delete", in: host)
        await rest(0.5)
        check("a short press deletes nothing", (try? await program.calls(search: "", before: nil).calls.count) ?? 0 > 10)
        await press("Hold to delete", in: host, holding: 2)
        await rest(0.5)
        check("a held one deletes all calls", (try? await program.calls(search: "", before: nil).calls.isEmpty) == true)

        check("everything on a page fits between its edges", all(in: host).filter { $0.role == "AXStaticText" && $0.frame.width > 0 }.allSatisfy { $0.frame.minX >= host.frame.minX - 1 && $0.frame.maxX <= host.frame.maxX + 1 })
        let nameless = all(in: host).filter { $0.role == "AXButton" && $0.words.isEmpty && $0.frame.width > 0 }
        check("every button has a name", nameless.isEmpty)
    }

    private var floater: NSWindow? { NSApp.windows.first { $0 is NSPanel && $0.title == "Bluebox" } }

    private func floating() async {
        bluebox.window.close()
        check("a closed window is closed", !desk.isWindowOpen)
        desk.anywhere()
        await rest()
        check("the shortcut brings the panel", desk.floating == .panel)
        board.sentence = "Ask the gym if I can bring my dog"
        desk.go()
        await until("Go makes it the pill") { desk.floating == .pill }
        await until("which calls", seconds: 9) { board.line != .quiet }
        guard let host = floater else { return check("the pill is there", false) }
        await rest(0.4)
        await press("Hang up", in: host)
        await until("its red button hangs up") { board.line == .quiet }
        await until("then the answer hangs there") { desk.floating == .card }
        while board.unseen > 1, desk.floating == .card, done < 200 { await press(find("Leave it", in: host) == nil ? "Done" : "Leave it", in: host) }
        if desk.floating == .card { await press(find("Leave it", in: host) == nil ? "Done" : "Leave it", in: host) }
        check("and goes, after every answer that nobody had read", desk.floating == .nothing && board.unseen == 0)

        await program.refusesTheYes(.refused(code: "no_phone", words: ""))
        board.sentence = "Ask the gym if I can bring my dog"
        board.ask()
        await until("with the window closed a trouble comes to the top", seconds: 9) { desk.floating == .card && find("Your Mac can't reach your iPhone.", in: host) != nil }
        check("and names the wish", find("Ask the gym if I can bring my dog", in: host) != nil)
        await program.refusesTheYes(nil)
        await press("Try again", in: host)
        check("Try again counts to three", board.stopWords == "Stop" && board.line == .quiet)
        board.hangUp()
        await rest()
        check("and Stop is in time", desk.floating == .nothing && board.line == .quiet)
    }
}
