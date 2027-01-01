import AppKit
import BlueboxKit
import SwiftUI

/// Nobody sees it, but its views believe that they are in front. So switches show their colour, and things move.
private final class InFront: NSWindow {
    override var isKeyWindow: Bool { true }
    override var isMainWindow: Bool { true }
    override var occlusionState: NSWindow.OcclusionState { .visible }
    override var screen: NSScreen? { NSScreen.screens.first }
}

/// Pictures of every state, taken by the app itself without anything on the screen. Real glass needs a screen, so here it is drawn.
@MainActor
enum Shots {
    /// January 7, 2027, 6:52 PM: a Thursday, like in the mock-up.
    nonisolated static let time = Calendar.current.date(from: DateComponents(year: 2027, month: 1, day: 7, hour: 18, minute: 52, second: 10)) ?? .now

    struct Shot {
        let name: String
        let size: NSSize
        var isFloating = false
        var isLarge = false
        let make: @MainActor () async -> Desk
    }

    static let film = "--film"

    static func take(into folder: URL) {
        NSApplication.shared.setActivationPolicy(.prohibited)
        Task {
            if CommandLine.arguments.contains(film) {
                await films(into: folder)
                exit(0)
            }
            try? FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
            let all = all()
            for shot in all {
                for scheme in [ColorScheme.dark, .light] {
                    let desk = await shot.make()
                    await draw(shot, desk, scheme, into: folder)
                }
            }
            print("\(all.count * 2) pictures in \(folder.path)")
            exit(0)
        }
        NSApplication.shared.run()
    }

    private static func draw(_ shot: Shot, _ desk: Desk, _ scheme: ColorScheme, into folder: URL) async {
        let mac = MacSettings(dataDir: nil, isPretending: true)
        let pace = LivePace()
        // The last sentence is just being said.
        pace.hear(desk.board.moment, at: time.addingTimeInterval(-1.4), isInTheMiddle: true)
        desk.hearTheBoard()
        let doors = Doors()
        let dictation = Dictation(pretends: true)
        LargeText.inATry = shot.isLarge ? 1.5 : nil
        let view = Around(dictation: dictation, doors: doors) {
            if shot.isFloating {
                ZStack {
                    LinearGradient(colors: scheme == .dark ? [Color(white: 0.16), Color(red: 0.1, green: 0.14, blue: 0.24)] : [Color(red: 0.72, green: 0.82, blue: 0.94), Color(red: 0.95, green: 0.88, blue: 0.82)], startPoint: .top, endPoint: .bottom)
                    FloatingBody(desk: desk, pace: pace, screen: 700)
                }
            } else { WindowView(desk: desk, mac: mac, pace: pace) }
        }
        .environment(\.drawnGlass, true)
        .environment(\.isPicture, true)
        .environment(\.fixedTime, time)
        .environment(\.colorScheme, scheme)
        .environment(\.controlActiveState, .key)
        .frame(width: shot.size.width, height: shot.size.height)
        let window = InFront(contentRect: NSRect(origin: NSPoint(x: -30000, y: -30000), size: shot.size), styleMask: [.borderless], backing: .buffered, defer: false)
        window.isReleasedWhenClosed = false
        window.appearance = NSAppearance(named: scheme == .dark ? .darkAqua : .aqua)
        let host = NSHostingView(rootView: view)
        window.contentView = host
        host.layoutSubtreeIfNeeded()
        // Springs end, and what is loaded on the way arrives.
        try? await Task.sleep(for: .milliseconds(1300))
        host.layoutSubtreeIfNeeded()
        guard let page = NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: Int(shot.size.width) * 2, pixelsHigh: Int(shot.size.height) * 2, bitsPerSample: 8, samplesPerPixel: 4, hasAlpha: true, isPlanar: false, colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0) else { return }
        page.size = shot.size
        host.cacheDisplay(in: host.bounds, to: page)
        let file = folder.appending(path: "\(shot.name)-\(scheme == .dark ? "dark" : "light").png")
        try? page.representation(using: .png, properties: [:])?.write(to: file)
        window.contentView = nil
    }

    // MARK: The movements

    /// Every movement in steps of a thirtieth of a second, to see whether something jumps or lies on something else.
    private static func films(into folder: URL) async {
        let sentence = "Ask the gym if I can bring my dog"
        await film("go-in-the-panel", NSSize(width: 760, height: 420), isFloating: true, into: folder) { desk in
            desk.openPanel()
            desk.board.sentence = sentence
        } act: { $0.go() }
        await film("panel-opens", NSSize(width: 760, height: 420), isFloating: true, into: folder) { _ in } act: { $0.anywhere() }
        await film("pill-to-answer", NSSize(width: 760, height: 420), isFloating: true, scene: .talking, into: folder) { _ in } act: { desk in
            desk.widenPill()
            try? await Task.sleep(for: .milliseconds(600))
            desk.widenPill()
        }
        await film("go-at-home", MainWindow.size, into: folder) { desk in
            desk.windowOpened()
            desk.board.sentence = sentence
        } act: { $0.go() }
        await film("saved-ones", MainWindow.size, into: folder) { $0.windowOpened() } act: { $0.pickSaved() }
        await film("to-calls", MainWindow.size, into: folder) { $0.windowOpened() } act: { $0.enter(.calls) }
        await film("the-bird", MainWindow.size, into: folder) { desk in
            desk.windowOpened()
            desk.enter(.voice)
        } act: { $0.voices.choose("june") }
    }

    private static func film(_ name: String, _ size: NSSize, isFloating: Bool = false, scene: BlueboxKit.Scene = .empty, into folder: URL, before: @MainActor (Desk) async -> Void, act: @escaping @MainActor (Desk) async -> Void) async {
        let program = PretendProgram(isLived: true)
        let board = scene == .empty ? Switchboard(dataDir: nil, teller: QuietTeller(), unseen: 2) : Switchboard.showing(scene)
        let desk = Desk(board: board, bin: Bin(), mouth: SilentMouth(), ear: PretendEar())
        if scene == .empty { await board.reached(.here(program)).value }
        desk.reached(program)
        let pace = LivePace()
        pace.hear(board.moment)
        let view = Around(dictation: Dictation(pretends: true), doors: Doors()) {
            if isFloating { ZStack { Color(white: 0.22); FloatingBody(desk: desk, pace: pace, screen: 700) } } else { WindowView(desk: desk, mac: MacSettings(dataDir: nil, isPretending: true), pace: pace) }
        }
        .environment(\.drawnGlass, true).environment(\.colorScheme, .dark).frame(width: size.width, height: size.height)
        let window = InFront(contentRect: NSRect(origin: NSPoint(x: -30000, y: -30000), size: size), styleMask: [.borderless], backing: .buffered, defer: false)
        (window.isReleasedWhenClosed, window.alphaValue, window.appearance) = (false, 0, NSAppearance(named: .darkAqua))
        let host = NSHostingView(rootView: view)
        window.contentView = host
        window.orderBack(nil)
        await before(desk)
        try? await Task.sleep(for: .milliseconds(1500))
        let place = folder.appending(path: name, directoryHint: .isDirectory)
        try? FileManager.default.createDirectory(at: place, withIntermediateDirectories: true)
        Task(priority: .high) { await act(desk) }
        await Task.yield()
        let start = Date.now
        for step in 0..<36 {
            let wait = start.addingTimeInterval(Double(step) / 30).timeIntervalSinceNow
            // Taking a picture is slow, and everything else has to get its turn in between.
            try? await Task.sleep(for: .seconds(max(0.012, wait)))
            guard let page = NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: Int(size.width), pixelsHigh: Int(size.height), bitsPerSample: 8, samplesPerPixel: 4, hasAlpha: true, isPlanar: false, colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0) else { continue }
            let at = Int(Date.now.timeIntervalSince(start) * 1000)
            host.needsLayout = true
            host.layoutSubtreeIfNeeded()
            host.cacheDisplay(in: host.bounds, to: page)
            try? page.representation(using: .jpeg, properties: [.compressionFactor: 0.8])?.write(to: place.appending(path: String(format: "%04d.jpg", at)))
        }
        window.orderOut(nil)
    }

    // MARK: The states

    private enum Phone {
        case lived
        case new
        case signedOut
        case free
        case dead

        func program() async -> PretendProgram {
            let program = PretendProgram(isLived: [.lived, .free].contains(self), saved: [.lived, .free].contains(self) ? PretendProgram.usual : [], now: { time })
            if self == .signedOut { try? await program.signOut() }
            if self == .free { await program.hasOnlyTheFreeCall() }
            return program
        }
    }

    private static func desk(_ scene: BlueboxKit.Scene = .empty, isNew: Bool = false, unseen: Int = 0, queue: [Wish] = [], phone: Phone? = nil, isOpen: Bool = true, mouth: SilentMouth = SilentMouth(), then: (@MainActor (Desk) async -> Void)? = nil) async -> Desk {
        let program = await (phone ?? (isNew ? .new : .lived)).program()
        if phone == .dead { await program.die() }
        let earlier = (try? await program.look().errands) ?? []
        let board = Switchboard.showing(scene, earlier: isNew ? [] : earlier, unseen: unseen, queue: queue, isNew: isNew, now: { time })
        let desk = Desk(board: board, bin: Bin(), mouth: mouth, ear: PretendEar(), now: { time })
        await desk.book.reached(program).value
        await desk.voices.reached(program).value
        await desk.gear.reached(program).value
        desk.hearTheBoard()
        if isOpen { desk.windowOpened() }
        await then?(desk)
        try? await Task.sleep(for: .milliseconds(60))
        return desk
    }

    private static func home(_ name: String, _ scene: BlueboxKit.Scene, isNew: Bool = false, unseen: Int = 0, queue: [Wish] = [], size: NSSize = MainWindow.size, then: (@MainActor (Desk) async -> Void)? = nil) -> Shot {
        Shot(name: name, size: size) { await desk(scene, isNew: isNew, unseen: unseen, queue: queue, then: then) }
    }

    private static func place(_ name: String, _ room: Room, size: NSSize = MainWindow.size, isNew: Bool = false, scene: BlueboxKit.Scene = .empty, phone: Phone? = nil, then: (@MainActor (Desk) async -> Void)? = nil) -> Shot {
        Shot(name: name, size: size) {
            await desk(scene, isNew: isNew, phone: phone) { desk in
                desk.enter(room)
                await desk.book.look().value
                await desk.voices.look().value
                await desk.gear.look().value
                await then?(desk)
            }
        }
    }

    private static func over(_ name: String, _ scene: BlueboxKit.Scene, isNew: Bool = false, queue: [Wish] = [], high: Double = 420, then: (@MainActor (Desk) async -> Void)? = nil) -> Shot {
        Shot(name: name, size: NSSize(width: 760, height: high), isFloating: true) { await desk(scene, isNew: isNew, queue: queue, isOpen: false, then: then) }
    }

    private static let small = MainWindow.smallest

    private static func large(_ shot: Shot) -> Shot {
        var shot = shot
        shot.isLarge = true
        return shot
    }

    static func all() -> [Shot] {[
        home("1a-first-the-wish", .empty, isNew: true),
        place("1b-first-calls", .calls, isNew: true),
        place("1c-first-voice-signed-out", .voice, isNew: true, phone: .signedOut),
        place("1d-first-gear", .gear, isNew: true, phone: .signedOut),
        home("2a-home-answers", .empty, unseen: 2),
        home("2b-home-written", .written, unseen: 2),
        home("2c-home-reading", .reading),
        home("2d-home-which-one", .choosing),
        home("2e-home-one-question", .asking),
        home("2f-home-refused", .refused),
        home("2g-home-calling-in-3", .counting),
        home("2h-home-calling-four", .countingMany),
        home("2i-home-ringing", .ringing),
        home("2j-home-on-the-phone", .talking, queue: [.dog]),
        home("2s-home-in-a-menu", .inAMenu),
        home("2t-home-on-hold", .onHold),
        home("2u-home-at-a-mailbox", .atAMailbox),
        home("2v-home-left-a-message", .leftAMessage),
        Shot(name: "2w-home-free-call", size: MainWindow.size) { await desk(.ringing, phone: .free) },
        home("2x-home-free-call-used", .freeCallUsed),
        home("2y-home-free-call-not-used", .freeCallNotUsed),
        home("2z-home-free-call-over", .freeCallOver),
        home("2k-home-second-of-four", .secondOfFour),
        home("2l-home-writing-it-down", .writingAnswer),
        home("2m-home-the-answer", .gotIt),
        home("2n-home-many-places", .gotItFromMany),
        home("2o-home-they-said-no", .theySaidNo),
        home("2p-home-saved-ones", .empty) { $0.pickSaved() },
        home("2q-home-quiet", .empty),
        home("2r-home-steps-left", .empty) { ($0.needsSetUp, $0.stepsLeft) = (true, 3) },
        place("3a-calls-every-call", .calls) { $0.book.walk(1) },
        place("3b-calls-four-places", .calls) { $0.book.walk(3) },
        place("3c-calls-search", .calls) { desk in
            desk.book.search = "fourteen"
            await desk.book.look().value
        },
        place("3d-calls-nothing-found", .calls) { desk in
            desk.book.search = "pineapple"
            await desk.book.look().value
        },
        place("3e-calls-deleted", .calls) { desk in
            desk.book.walk(1)
            if let row = desk.book.row { desk.book.delete(row) }
        },
        place("3f-calls-while-calling", .calls, scene: .talking),
        place("3g-calls-nobody-picked-up", .calls) { desk in desk.book.pick(desk.book.rows.last { $0.ending == .nobodyPickedUp }?.id) },
        place("4a-voice-the-voices", .voice),
        Shot(name: "4b-voice-one-speaks", size: MainWindow.size) {
            await desk(mouth: SilentMouth(holds: true)) { desk in
                desk.enter(.voice)
                await desk.voices.look().value
                if let sam = desk.voices.voices.dropFirst().first { desk.voices.hear(sam) }
                try? await Task.sleep(for: .milliseconds(400))
            }
        },
        place("4c-voice-read-it", .voice) { $0.voices.startOwn() },
        place("4d-voice-reading", .voice) { desk in
            desk.voices.startOwn()
            try? await Task.sleep(for: .milliseconds(80))
            desk.voices.startReading()
            try? await Task.sleep(for: .milliseconds(2600))
        },
        place("4e-voice-hear-it", .voice) { desk in await make(desk) },
        place("4f-voice-yours", .voice) { desk in
            await make(desk)
            desk.voices.keepOwn()
            await desk.voices.look().value
        },
        place("5a-gear-all-of-it", .gear),
        place("4g-voice-without-a-plan", .voice, phone: .free),
        place("5e-gear-first-call-free", .gear, phone: .free),
        place("5b-gear-numbers", .gear) { $0.gear.fold = .numbers },
        place("5c-gear-saved-ones", .gear) { $0.gear.fold = .saved },
        place("5d-gear-deleting", .gear) { $0.gear.fold = .delete },
        over("6a-anywhere-the-panel", .empty) { $0.openPanel() },
        over("6b-anywhere-new-here", .empty, isNew: true) { $0.openPanel() },
        over("6c-anywhere-which-one", .choosing) { $0.openPanel() },
        over("6d-anywhere-calling-in-3", .counting, high: 200),
        over("6e-anywhere-the-pill", .talking, high: 200),
        over("6f-anywhere-every-word", .secondOfFour, high: 520) { $0.widenPill() },
        over("6g-anywhere-the-answer", .gotIt),
        over("6h-anywhere-four-places", .gotItFromMany, high: 520),
        over("6i-anywhere-no-iphone", .noPhone) { $0.openPanel() },
        over("6j-anywhere-look-at-your-iphone", .hangUpNotProved, high: 320),
        over("6k-anywhere-the-next-one", .talking, queue: [.dog], high: 520) { $0.widenPill() },
        over("6n-anywhere-on-hold", .onHold, high: 520) { $0.widenPill() },
        over("6o-anywhere-still-waiting", .stillWaiting, high: 320),
        over("6l-anywhere-closed-no-iphone", .noPhone, high: 320),
        over("6m-anywhere-closed-which-one", .choosing, high: 320),
        home("7a-trouble-nobody-picked-up", .nobodyPickedUp),
        home("7b-trouble-no-iphone", .noPhone),
        home("7c-trouble-no-internet", .noInternet),
        home("7d-trouble-no-minutes", .noMoney),
        home("7e-trouble-look-at-your-iphone", .hangUpNotProved),
        home("7j-trouble-free-calls-are-up", .freeCallsAreUp),
        home("7k-trouble-still-waiting", .stillWaiting),
        home("7f-trouble-it-stopped", .doesNotAnswer),
        home("7g-trouble-you-hung-up", .youHungUp),
        home("7h-trouble-cannot-start", .cannotStart),
        place("7i-trouble-calls-wont-open", .calls, isNew: true, phone: .dead),
        home("8a-small-answers", .empty, unseen: 2, size: small),
        home("8b-small-on-the-phone", .secondOfFour, size: small),
        place("8c-small-calls", .calls, size: small) { $0.book.walk(1) },
        place("8d-small-voice", .voice, size: small),
        place("8e-small-gear", .gear, size: small),
        home("8f-small-first", .empty, isNew: true, size: small),
        large(home("9a-large-on-the-phone", .secondOfFour, size: small)),
        large(home("9b-large-on-hold", .onHold, size: small)),
        large(place("9c-large-calls", .calls, size: small) { $0.book.walk(1) }),
        large(home("9d-large-free-call-used", .freeCallUsed, size: small)),
        large(Shot(name: "9e-large-free-call", size: small) { await desk(.talking, phone: .free) }),
        large(over("9f-large-anywhere-on-hold", .onHold, high: 520) { $0.widenPill() }),
        large(over("9g-large-anywhere-the-pill", .talking, high: 200)),
    ]}

    private static func make(_ desk: Desk) async {
        desk.voices.startOwn()
        try? await Task.sleep(for: .milliseconds(80))
        await desk.voices.startReading().value
        await desk.voices.finishReading().value
        try? await Task.sleep(for: .milliseconds(80))
    }
}
