// spec/mac/index.md, "Story: Use Bluebox like any other app"
import AppKit
import BlueboxKit
import Observation
import SwiftUI

@MainActor
final class BlueboxApp: NSObject, NSApplicationDelegate, NSMenuItemValidation {
    private let launch: Launch
    private let program: Program?
    let pretend: PretendProgram?
    private let notices: MacNotices?
    private let mac: MacSettings
    let desk: Desk
    private let pace = LivePace()
    private let dictation: Dictation
    private let doors = Doors()
    private let updates = Updates()
    let window: MainWindow
    private let isAway: Bool
    private var floating: FloatingWindow?
    private var menuBar: MenuBarItem?
    private var pretendMenus: [PretendMenu] = []
    private(set) var stage: SetUpPretendStage?
    private(set) var setUp: SetUp? { didSet { desk.isSettingUp = setUp != nil } }
    private lazy var setUpDoors = realDoors()

    private var isLeaving = false
    private var unseen: Set<String> = []
    private var iPhoneWasTold: String?
    private var hasAskedForAReport = false
    private let files: ProgramFiles
    private var keepsLooking: (any NSObjectProtocol)?
    private var keepsAwake: (any NSObjectProtocol)?
    private var stopSignal: (any DispatchSourceSignal)?

    private var board: Switchboard { desk.board }

    /// `isAway`: a try that nobody sees or hears, with every window far outside of the screens.
    init(launch: Launch, isAway: Bool = false) {
        (self.launch, self.isAway) = (launch, isAway)
        files = ProgramFiles(contents: Bundle.main.bundleURL.appending(path: "Contents", directoryHint: .isDirectory))
        let isPretending = launch.pretends
        program = isPretending ? nil : Program(files: files, dataDir: launch.dataDir, wantedPort: launch.port)
        pretend = isPretending ? PretendProgram(takesTime: true, isLived: true, speak: MacVoice.speak) : nil
        notices = isPretending ? nil : MacNotices()
        mac = MacSettings(dataDir: launch.dataDir, isPretending: isPretending)
        dictation = Dictation(pretends: isPretending)
        let board = Switchboard(dataDir: launch.dataDir, teller: notices ?? QuietTeller(), unseen: isPretending ? 2 : 0)
        desk = Desk(board: board, bin: Bin(), mouth: isAway ? SilentMouth() : Speaker(), ear: isPretending ? PretendEar() : Recorder())
        window = MainWindow(name: isPretending ? "Bluebox, a try" : "Bluebox", isAway: isAway)
        super.init()
    }

    // MARK: The start

    func applicationWillFinishLaunching(_: Notification) {
        NSApp.servicesProvider = doors
        SpotlightDoor.shared.desk = desk
    }

    func applicationDidFinishLaunching(_: Notification) {
        NSApp.mainMenu = makeMainMenu(for: self)
        if let pretend {
            pretendMenus = [pretendTurns(pretend), pretendSetUps()]
            for one in pretendMenus { NSApp.mainMenu?.addItem(one.item) }
        } else if !isPlaceToStay(Bundle.main.bundleURL) { return askToMoveTheApp() }
        connectDesk()
        connectNotices()
        connectWindows()
        listenForStop()
        keepsLooking = ProcessInfo.processInfo.beginActivity(options: .userInitiatedAllowingIdleSystemSleep, reason: "The menu shows at once when a call begins")
        if launch.picture != nil { window.openBehindOthers() } else if !wasOpenedByTheMac { window.open() }
        start()
        followTheBoard()
        if !isAway { NSUpdateDynamicServices() }
    }

    func applicationShouldHandleReopen(_: NSApplication, hasVisibleWindows _: Bool) -> Bool {
        let (room, wasOpen) = (desk.room, desk.isWindowOpen)
        window.open()
        if wasOpen { desk.enter(room) }
        return true
    }

    /// Perhaps back from the shop.
    func applicationDidBecomeActive(_: Notification) { desk.lookForMinutes() }

    func applicationShouldTerminateAfterLastWindowClosed(_: NSApplication) -> Bool { false }
    func application(_: NSApplication, open files: [URL]) { doors.open(files.filter(\.isFileURL)) }

    private var wasOpenedByTheMac: Bool {
        let event = NSAppleEventManager.shared().currentAppleEvent
        return event?.eventID == kAEOpenApplication && event?.paramDescriptor(forKeyword: keyAEPropData)?.enumCodeValue == keyAELaunchedAsLogInItem
    }

    private var home: Home? { if case let .running(home) = program?.state { home } else { nil } }

    private func start() {
        if pretend == nil { SetUpMacDoors.useOneName() }
        if let pretend {
            board.reached(.here(pretend))
            desk.reached(pretend)
            if launch.picture == nil, Notebook.read(from: launch.dataDir).saidIPhoneIsReady != true { Task { await startSetUp(wish: nil) } }
            Task {
                while !Task.isCancelled {
                    await board.look()
                    try? await Task.sleep(for: .milliseconds(400))
                }
            }
            return
        }
        guard let program else { return }
        program.start()
        updates.start()
        Task { await board.follow(program) { self.programChanged($0) } }
        Task {
            while !Task.isCancelled {
                try? await Task.sleep(for: .seconds(20))
                updates.look(lineIsQuiet: board.line == .quiet && board.silentFor == 0, missionGoesOn: board.isBusy || !board.waiting.isEmpty, windowIsOpen: desk.isWindowOpen)
            }
        }
    }

    private func programChanged(_ state: Program.State) {
        desk.reached(home.map { HomeErrands($0) })
        if case .running = state { Task { await programIsThere() } }
    }

    private func programIsThere() async {
        await lookAtTheSetUp()
        if launch.picture == nil, desk.needsSetUp, desk.isWindowOpen, Notebook.read(from: launch.dataDir).gettingReadyLater != true {
            await startSetUp(wish: SetUpNote.read(from: launch.dataDir)?.wish ?? (board.wish.isEmpty ? nil : board.sentence))
        }
        if launch.picture == nil, let program, !hasAskedForAReport {
            hasAskedForAReport = true
            await Reports(files: files, logFile: program.logFile).askOnce(in: window, writeTo: nil)
        }
        guard let file = launch.picture else { return }
        try? await Task.sleep(for: .seconds(3))
        try? window.picture()?.write(to: file)
    }

    // MARK: What belongs together

    private func connectDesk() {
        doors.desk = desk
        desk.openWindow = { [weak self] in self?.window.open() }
        desk.isInFront = { [window, isAway] in isAway ? window.isSeen : window.isInFront }
        desk.scribe = dictation
        desk.copy = { words in
            NSPasteboard.general.clearContents()
            NSPasteboard.general.setString(words, forType: .string)
        }
        desk.openPage = { if way(to: $0) == .inTheBrowser { NSWorkspace.shared.open($0) } }
        desk.startProgramAgain = { [weak self] in Task { await self?.tryAgain() } }
        desk.getReady = { [weak self] wish, isGo in Task { await self?.startSetUp(wish: wish, isGo: isGo) } }
        mac.press = { [weak self] in
            self?.doors.lookAtTheClipboard()
            self?.desk.anywhere()
        }
        if !isAway { mac.setShortcut(mac.shortcut) }
    }

    private func connectNotices() {
        guard let notices else { return }
        notices.isLoud = { [mac] in mac.isLoud }
        notices.makeASound = { [mac, board] in Feel.answer(isLoud: mac.isLoud, line: board.line) }
        notices.isInFront = { [window] in window.isInFront }
        // Where the window can't be seen, the answer hangs at the top of the screen. Only a window beside others needs a notice.
        notices.isSeenAnyway = { [desk, window] notice in
            if case .lookAtYourIPhone = notice { return window.isInFront }
            return window.isInFront || !desk.isWindowSeen
        }
        notices.onPress = { [weak self] errandId, button in self?.noticePressed(errandId, button) }
    }

    private func noticePressed(_ errandId: String?, _ button: Notice.Button?) {
        guard let errand = board.errands.first(where: { $0.id == errandId }) else { return window.open() }
        switch button {
        case .copy:
            desk.copyAnswer(errand)
            board.wasSeen(errand.id)
        case .again:
            window.open()
            desk.again(errand)
        case .words: desk.everyWord(of: errand)
        case nil:
            window.open()
            desk.enter(.home)
            board.open(errand)
        }
    }

    private func connectWindows() {
        window.onOpen = { [desk] in desk.windowOpened() }
        window.onSeen = { [desk] in desk.windowIsSeen($0) }
        window.onClose = { [weak self] in
            self?.leaveSetUpForLater()
            self?.desk.windowClosed()
        }
        showWhatFits()
        floating = FloatingWindow(desk, isAway: isAway) { [desk, pace, dictation, doors] screen in
            Around(dictation: dictation, doors: doors) { FloatingBody(desk: desk, pace: pace, screen: screen) }
        }
        let menuBar = MenuBarItem(board, picture: { _ in BlueBox.menuPicture() }, setUpNote: { [weak self] in self.flatMap { $0.desk.needsSetUp ? SetUpWords.menu(stepsLeft: $0.desk.stepsLeft) ?? "" : nil } }, hasUpdate: { [updates] in updates.isReady }, shortcut: { [mac] in mac.shortcut }) { [weak self] in self?.menuPressed($0) }
        if !isAway { menuBar.putUp() }
        self.menuBar = menuBar
    }

    private func menuPressed(_ press: MenuPress) {
        switch press {
        case .hangUp: hangUpNow()
        case .itIsOver: board.itIsOver()
        case .newCall: desk.bring("")
        case let .use(one):
            if desk.isWindowOpen { window.open(); desk.enter(.home) }
            desk.use(one)
        case let .show(errand):
            if desk.isWindowOpen { window.open(); desk.enter(.home) }
            board.open(errand)
        case .openWindow: window.open()
        case .settings: showGear()
        case .getReady: getReady()
        case .startAgain: Task { await tryAgain() }
        case .updateNow: updates.goInNow()
        }
    }

    /// The Mac stays awake during a call, words come one by one, and notices of what was read go away.
    private func followTheBoard() {
        withObservationTracking {
            pace.hear(board.moment)
            desk.hearTheBoard()
            keepAwake(board.isBusy)
            learnAboutTheIPhone()
            let now = Set(board.errands.filter(board.isUnseen).map(\.id))
            if !unseen.isSubset(of: now) { notices?.takeAway(Array(unseen.subtracting(now))) }
            unseen = now
            NSApp.dockTile.badgeLabel = now.isEmpty ? nil : "\(now.count)"
        } onChange: { [weak self] in
            Task { @MainActor in self?.followTheBoard() }
        }
    }

    /// The person said that the iPhone is ready, and only the first call shows if that is so. When it finds none, this step opens again.
    private func learnAboutTheIPhone() {
        guard pretend == nil else { return }
        switch board.moment {
        case let .calling(live) where live.call != nil && !live.isRinging && iPhoneWasTold != live.call?.id:
            iPhoneWasTold = live.call?.id
            SetUpNote.aCallWentOut(in: launch.dataDir)
        case let .notCalled(_, trouble) where ["no_phone", "calls_from_iphone_off"].contains(trouble.code): showTheIPhoneStep(board.sentence)
        case let .answered(errand, .noPhone): showTheIPhoneStep(board.wish(of: errand).sentence)
        default: if let stuck = board.stuck, ["no_phone", "calls_from_iphone_off"].contains(stuck.trouble?.code) { showTheIPhoneStep(stuck.wish.sentence) }
        }
    }

    private func showTheIPhoneStep(_ wish: String) {
        guard setUp == nil, SetUpNote.aCallDidNotFindTheIPhone(in: launch.dataDir) else { return }
        Task { await startSetUp(wish: wish) }
    }

    private func keepAwake(_ isBusy: Bool) {
        if isBusy, keepsAwake == nil {
            keepsAwake = ProcessInfo.processInfo.beginActivity(options: [.userInitiated, .idleSystemSleepDisabled], reason: "A phone call is on the line")
        } else if !isBusy, let token = keepsAwake {
            ProcessInfo.processInfo.endActivity(token)
            keepsAwake = nil
        }
    }

    private func showWhatFits() {
        if let setUp { window.put(setUp.view) } else {
            window.put(Around(dictation: dictation, doors: doors) { WindowView(desk: desk, mac: mac, pace: pace) }.environment(\.drawnGlass, isAway))
        }
    }

    // MARK: Only in the pretend app

    private func pretendTurns(_ pretend: PretendProgram) -> PretendMenu {
        func refuses(_ title: String, _ code: String) -> (title: String, turn: @MainActor () async -> Void) {
            (title, { await pretend.refusesTheYes(.refused(code: code, words: "")) })
        }
        return PretendMenu("Try", [
            ("Everything works", { [weak self] in
                await pretend.refusesTheYes(nil)
                await pretend.provesHangUps(true)
                await pretend.has(minutes: 87)
                await pretend.answersAgain()
                self?.skipThePretendSetUp()
                self?.desk.reached(pretend)
            }),
            ("", {}),
            refuses("The next call doesn't find the iPhone", "no_phone"),
            refuses("The next call has no internet", "NO_ANSWER"),
            refuses("The next call has no minutes left", "NO_MONEY"),
            refuses("Free calls are used up for today", "FREE_LIMIT"),
            ("No plan, only the free call", { [weak self] in
                await pretend.hasOnlyTheFreeCall()
                self?.desk.reached(pretend)
            }),
            ("The next hang-up is not proved", { await pretend.provesHangUps(false) }),
            ("The program stops", { await pretend.die() }),
        ])
    }

    /// Each one begins the set-up again. What only makes sense in the middle of one stands below.
    private func pretendSetUps() -> PretendMenu {
        var rows: [PretendMenu.Turn] = SetUpPretend.turns.map { turn, title in (title, { [weak self] in await self?.beginThePretendSetUp(turn) }) }
        rows.append(("", {}))
        rows += SetUpPretend.acts.map { _, act, title in (title, { @MainActor [weak self] in self?.stage?.doors.person(does: act) }) }
        return PretendMenu("Try the set-up", rows)
    }

    func beginThePretendSetUp(_ turn: SetUpPretendMac.Turn) async {
        closeSetUp()
        stage?.close()
        stage = SetUpPretendStage(turn, around: window.itself, shortcut: mac.shortcut.spoken, isAway: isAway)
        await startSetUp(wish: nil)
    }

    private func skipThePretendSetUp() {
        closeSetUp()
        endThePretendSetUp()
    }

    private func endThePretendSetUp() {
        guard pretend != nil else { return }
        stage?.close()
        stage = nil
        desk.needsSetUp = false
        var notebook = Notebook.read(from: launch.dataDir)
        notebook.saidIPhoneIsReady = true
        try? notebook.write(to: launch.dataDir)
    }

    // MARK: Getting this Mac ready

    private var doorsOfTheSetUp: any SetUpDoors {
        guard pretend != nil else { return setUpDoors }
        let stage = stage ?? SetUpPretendStage(.ordinary, around: window.itself, shortcut: mac.shortcut.spoken, isAway: isAway)
        self.stage = stage
        return stage.doors
    }

    private func realDoors() -> any SetUpDoors {
        let helpers = Bundle.main.bundleURL.appending(path: "Contents/Helpers", directoryHint: .isDirectory)
        return SetUpMacDoors(dataDir: launch.dataDir, listenerProgram: Parts(helpers: helpers, dataDir: launch.dataDir).listenerProgram, shortcut: mac.shortcut.spoken) { [weak self] in self?.home }
    }

    private func lookAtTheSetUp() async {
        if pretend != nil, stage == nil { return }
        let facts = await doorsOfTheSetUp.look(at: nil)
        // Without an answer about the account nothing is known, and nobody is sent back to a step that was done.
        if facts.account == .noAnswer, facts.openStep == .account { return }
        desk.stepsLeft = facts.stepsLeft
        desk.needsSetUp = facts.openStep != nil
    }

    private func setUpIsForLater(_ isLater: Bool) {
        var notebook = Notebook.read(from: launch.dataDir)
        notebook.gettingReadyLater = isLater ? true : nil
        try? notebook.write(to: launch.dataDir)
    }

    private func startSetUp(wish: String?, isGo: Bool = false) async {
        // It fills the window, and a call needs the red button there.
        if board.isBusy || desk.isCallOn { return desk.bin.say("After the call.") }
        window.open()
        guard setUp == nil else { return }
        let doors = doorsOfTheSetUp
        await lookAtTheSetUp()
        setUp = await SetUp.open(wish: wish, doors: doors, isHidden: isAway) { [weak self] end in self?.setUpEnded(end) }
        if setUp == nil { desk.needsSetUp = false }
        showWhatFits()
        if setUp == nil { desk.nothingToSetUp(for: wish, wasGo: isGo) }
    }

    /// Closing the window is the same as "Later": the wish waits in the bar, and the window says how many steps are left.
    private func leaveSetUpForLater() {
        guard let setUp else { return }
        setUpEnded(.later(setUp.desk.wish))
    }

    /// The set-up had a wish from the line. Now it stands in the bar, and nobody should be called twice.
    private func takeOutOfTheLine(_ wish: String) { if board.stuck?.wish.sentence == wish { board.leaveOut(0) } }

    private func setUpEnded(_ end: SetUpEnd) {
        closeSetUp()
        Task {
            await lookAtTheSetUp()
            desk.reached(pretend ?? home.map { HomeErrands($0) })
            switch end {
            case let .go(wish):
                setUpIsForLater(false)
                endThePretendSetUp()
                desk.enter(.home)
                takeOutOfTheLine(wish)
                board.put(wish)
                desk.go()
            case let .later(wish):
                setUpIsForLater(true)
                takeOutOfTheLine(wish)
                if !wish.isEmpty { board.put(wish) }
            }
        }
    }

    private func closeSetUp() {
        guard let setUp else { return }
        setUp.close()
        stage?.putAway()
        self.setUp = nil
        showWhatFits()
    }

    // MARK: The menus

    @objc func getReady() { Task { await startSetUp(wish: board.wish.isEmpty ? nil : board.sentence) } }
    @objc func openWindow() { window.open() }

    @objc func newCall() { go { $0.bringCursor() } }
    @objc func pickSaved() { if desk.isWindowOpen { go { $0.pickSaved() } } else { desk.pickSaved() } }
    @objc func find() { go { $0.bringSearch() } }
    @objc func showHome() { go { $0.enter(.home) } }
    @objc func showCalls() { go { $0.enter(.calls) } }
    @objc func showVoice() { go { $0.enter(.voice) } }
    @objc func showGear() { go { $0.enter(.gear) } }

    private func go(_ there: (Desk) -> Void) {
        window.open()
        there(desk)
    }

    @objc func hangUpNow() {
        guard board.stopWords != nil else { return }
        Feel.press()
        board.hangUp()
    }

    @objc func undoDelete() { desk.bin.bringBack() }
    @objc func askUs() { if let page = URL(string: "https://app.blueboxphone.com/calls") { desk.openPage(page) } }

    @objc func showAllKeys() {
        window.open()
        let keys = [("Return", "Call, or the white button"), ("Escape", "Back. It never hangs up"), ("⌘ .", "Hang up"), (mac.shortcut.words, "Bluebox over every other app"), ("⌘ N", "New call"), ("⌘ K", "Saved calls"), ("⌘ F", "Find a word somebody said"), ("⌘ 1 to 4", "Home, Calls, Voice, Settings"), ("⌘ Z", "Bring back what you deleted")]
        Task { await tell("All keys", keys.map { "\($0.0)   \($0.1)" }.joined(separator: "\n"), "OK") }
    }

    @objc func lookForANewerOne() { updates.askNow(nil) }

    func validateMenuItem(_ item: NSMenuItem) -> Bool {
        if item.action == #selector(lookForANewerOne) { item.isHidden = !updates.isInside }
        if item.action == #selector(undoDelete) {
            item.isHidden = desk.bin.note?.canComeBack != true
            return !item.isHidden
        }
        return item.action != #selector(hangUpNow) || board.stopWords != nil
    }

    @objc func showLicenses() {
        if let file = Bundle.main.url(forResource: "licenses", withExtension: "txt") { NSWorkspace.shared.open(file) }
    }

    // MARK: Leaving

    private func listenForStop() {
        signal(SIGTERM, SIG_IGN)
        let source = DispatchSource.makeSignalSource(signal: SIGTERM, queue: .main)
        source.setEventHandler { [weak self] in MainActor.assumeIsolated { self?.leave() } }
        source.resume()
        stopSignal = source
    }

    /// Quitting waits for the program, and a wait that begins inside a queued task would block all others.
    private func leave() {
        NSApp.perform(#selector(NSApplication.terminate(_:)), with: nil, afterDelay: 0)
    }

    func applicationShouldTerminate(_: NSApplication) -> NSApplication.TerminateReply {
        if isLeaving || pretend == nil && !isPlaceToStay(Bundle.main.bundleURL) { return .terminateNow }
        Task {
            await desk.finish()
            let answer = await mayWeQuit()
            let goes = answer == .quit ? await program?.stop(mayForce: true) ?? true : false
            isLeaving = goes
            NSApp.reply(toApplicationShouldTerminate: goes)
            if !goes { await explain(answer) }
        }
        return .terminateLater
    }

    private func mayWeQuit() async -> QuitAnswer {
        await board.look()
        let waiting = board.waiting.map(\.sentence)
        if pretend != nil { return mayQuit(now: board.line, before: board.line, couldHoldACall: false, betweenTwo: board.nextOnTheWay, waiting: waiting) }
        let now = try? await home?.line()
        return mayQuit(now: now, before: board.line, couldHoldACall: program?.runs == true && home != nil, betweenTwo: board.nextOnTheWay, waiting: waiting)
    }

    private func explain(_ answer: QuitAnswer) async {
        window.open()
        switch answer {
        case .quit:
            await tell("Bluebox is still busy", "It did not stop in time. Wait a moment, then quit again.")
        case let .hangUpFirst(call):
            await offerToHangUp("Bluebox is in a call with \(call.who)", "It can't quit while somebody is on the line.", "Hang up and quit", "Go on with the call")
        case let .stopFirst(who):
            await offerToHangUp("Bluebox is about to call \(who)", "Your wish is not done yet.", "Stop and quit", "Go on")
        case let .wishesWait(count, first):
            let title = count == 1 ? "One call is still waiting" : "\(countWords(count)) calls are still waiting"
            guard await tell(title, "“\(first)” was not called yet. It stays here, and nobody is called until you press Return.", "Quit", "Stay") == .alertFirstButtonReturn else { return }
            guard await program?.stop(mayForce: true) ?? true else { return }
            isLeaving = true
            leave()
        case let .settleFirst(call):
            await tell("Please look at your iPhone first", "The call with \(call.who) may still be on the line. In the window, say if it is over. Then Bluebox can quit.")
        case let .personLooks(call):
            guard await iPhoneShowsNoCall(call, then: "Quit"), await program?.stop(mayForce: true) ?? true else { return }
            isLeaving = true
            leave()
        }
    }

    private func offerToHangUp(_ title: String, _ words: String, _ yes: String, _ no: String) async {
        guard await tell(title, words, yes, no) == .alertFirstButtonReturn else { return }
        await board.hangUp().value
        for _ in 0..<20 where board.isStopping { try? await Task.sleep(for: .milliseconds(200)) }
        if board.line == .quiet { leave() }
    }

    private func iPhoneShowsNoCall(_ call: PhoneCall?, then: String) async -> Bool {
        await tell(
            "Bluebox does not answer",
            "It can't tell if \(call.map { "the call with \($0.who)" } ?? "a call") is over. Look at your iPhone. If you see a call there, press the red button.",
            "My iPhone shows no call. \(then)",
            "Not now"
        ) == .alertFirstButtonReturn
    }

    private func tryAgain() async {
        guard let program else { return }
        guard case .running = program.state else { return program.tryAgain() }
        window.open()
        if await iPhoneShowsNoCall(board.line.call, then: "Start again") { await program.replace() }
    }

    @discardableResult
    private func tell(_ title: String, _ words: String, _ buttons: String...) async -> NSApplication.ModalResponse {
        await window.ask(question(title, words, buttons))
    }

    private func question(_ title: String, _ words: String, _ buttons: [String]) -> NSAlert {
        let alert = NSAlert()
        alert.messageText = title
        alert.informativeText = words
        for button in buttons { alert.addButton(withTitle: button) }
        return alert
    }

    private func askToMoveTheApp() {
        NSApp.activate()
        question("Put Bluebox into your Applications folder first", "Pull the Bluebox icon onto the Applications folder. Then open Bluebox there.", ["OK"]).runModal()
        leave()
    }
}
