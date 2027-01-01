// spec/mac/index.md, "Story: Get this Mac ready without Terminal"
#if DEBUG
import AppKit
import BlueboxKit
import SwiftUI

@MainActor
final class SetUpFound {
    struct One {
        let name: String
        let kind: SetUpMark.Kind
        let frame: CGRect
    }

    private(set) var all: [One] = []

    func take(_ marks: [SetUpMark], _ room: GeometryProxy) { all = marks.map { One(name: $0.name, kind: $0.kind, frame: room[$0.place]) } }
    func middle(of name: String) -> CGPoint? { all.last { $0.name == name }.map { CGPoint(x: $0.frame.midX, y: $0.frame.midY) } }

    func troubles(in size: CGSize) -> [String] {
        let room = CGRect(origin: .zero, size: size)
        let outside = all.filter { !room.insetBy(dx: -0.5, dy: -0.5).contains($0.frame) }.map { "\($0.name) is outside: \($0.frame)" }
        func mayTouch(_ one: One, _ other: One) -> Bool { [SetUpMark.Kind.part, .picture].contains(one.kind) && [SetUpMark.Kind.part, .picture].contains(other.kind) }
        let touching = all.indices.flatMap { one in
            all.indices.filter { $0 > one }.compactMap { other -> String? in
                let (a, b) = (all[one], all[other])
                if mayTouch(a, b) { return nil }
                return a.frame.insetBy(dx: 1, dy: 1).intersects(b.frame.insetBy(dx: 1, dy: 1)) ? "\(a.name) lies on \(b.name)" : nil
            }
        }
        return outside + touching
    }

    func troubles(inTheCardOf size: CGSize) -> [String] {
        let card = SetUpFound()
        card.all = all.filter { $0.name.hasPrefix("helper") }
        return card.troubles(in: size)
    }
}

private struct SetUpFinding: ViewModifier {
    let found: SetUpFound

    func body(content: Content) -> some View {
        content.overlayPreferenceValue(SetUpMarks.self) { marks in
            GeometryReader { room in
                let _ = found.take(marks, room)
                Color.clear
            }
        }
    }
}

struct SetUpShot {
    var walk: SetUpWalk
    var now: Double
    var pointer: CGPoint?
    var isPressed = false
    var carries = false

    var tour: SetUpTour { walk.tour }
    var setting: SetUpWords.Setting { SetUpWords.Setting(tour, hasSeenThePhone: tour.phone.hasRun(at: now)) }

    @MainActor func screen() -> some View {
        SetUpScreen(tour: tour, setting: setting, wish: .constant(tour.wish), hum: hum)
    }

    @MainActor func hum(at time: Double) -> SetUpHum {
        guard tour.scene == .helloPlays else { return .quiet }
        let loud = SetUpTalk.example.loudness(at: time - tour.since)
        return SetUpHum(bluebox: loud.bluebox, them: loud.them)
    }
}

struct SetUpDeskShot: View {
    static let size = CGSize(width: 1440, height: 900)

    let shot: SetUpShot
    var main = CGRect(x: 130, y: 72, width: 1180, height: 760)
    var other: CGPoint?
    var room = SetUpDeskShot.size
    var kind = SetUpShots.Kind(name: "", size: SetUpDeskShot.size)

    private var mac: SetUpPretendMac { shot.walk.mac }
    private var screen: CGRect { CGRect(x: 0, y: 34, width: room.width, height: room.height - 34) }

    private func frame(_ window: SetUpPretendMac.Window) -> CGRect {
        let size = SetUpPretendWindow.size(window)
        if window.isAQuestion {
            let middle = mac.window.map(frame)
            return CGRect(x: (middle?.midX ?? main.midX) - size.width / 2, y: middle.map { $0.midY - size.height / 2 } ?? main.minY + 150, width: size.width, height: size.height + 32)
        }
        let at = other ?? CGPoint(x: 306, y: 168)
        return CGRect(x: at.x, y: at.y, width: size.width, height: size.height + 32)
    }

    var body: some View {
        ZStack(alignment: .topLeading) {
            LinearGradient(colors: [SetUpDeskShot.sky.0, SetUpDeskShot.sky.1], startPoint: .top, endPoint: .bottom)
            menuBar
            ForEach([mac.behind].compactMap { $0 }, id: \.self) { pretend($0) }
            window(title: nil) { shot.screen() }.frame(width: main.width, height: main.height).offset(x: main.minX, y: main.minY)
            ForEach([mac.window, mac.question].compactMap { $0 }, id: \.self) { pretend($0) }
            if let place {
                SetUpStage(tour: shot.tour, place: place, hidesTheIcon: flying != nil).fixedSize().offset(x: place.withTie.minX, y: place.withTie.minY)
            }
            if let flying { SetUpAppIcon(side: flying.width).shadow(color: .black.opacity(0.4), radius: 14, y: 9).offset(x: flying.minX, y: flying.minY) }
            if let pointer = shot.pointer {
                if shot.carries { SetUpAppIcon(side: 58).shadow(color: .black.opacity(0.4), radius: 14, y: 9).offset(x: pointer.x - 29, y: pointer.y - 29) }
                SetUpHand(isPressed: shot.isPressed, side: 28).offset(x: pointer.x, y: pointer.y)
            }
        }
        .frame(width: room.width, height: room.height)
        .clipped()
    }

    static let sky = (Color(red: 0.13, green: 0.19, blue: 0.33), Color(red: 0.32, green: 0.36, blue: 0.5))

    private var menuBar: some View {
        let app = mac.facts.isInFront ? "Bluebox" : mac.window == .browser ? "Safari" : mac.window == .phoneApp || mac.window == .phoneSettings ? mac.way.phoneApp.name : "System Settings"
        return HStack(spacing: 20) {
            Image(systemName: "apple.logo").font(.system(size: 15))
            Text(app).font(.system(size: 14, weight: .bold))
            ForEach([26.0, 28, 30, 44], id: \.self) { Capsule().fill(.white.opacity(0.35)).frame(width: $0, height: 7) }
            Spacer()
            SetUpKeysSign().frame(width: 14, height: 14)
            Image(systemName: "wifi").font(.system(size: 13, weight: .semibold))
        }
        .foregroundStyle(.white.opacity(0.9))
        .padding(.horizontal, 20)
        .frame(width: room.width, height: 34)
        .background(.black.opacity(0.22))
    }

    private func pretend(_ window: SetUpPretendMac.Window) -> some View {
        let frame = frame(window)
        return self.window(title: SetUpPretendWindow.title(window)) { SetUpPretendWindow(window: window, mac: mac) }
            .frame(width: frame.width, height: frame.height).offset(x: frame.minX, y: frame.minY)
    }

    private var place: SetUpPlace? {
        guard let help = shot.tour.card else { return nil }
        let still = SetUpCard(tour: shot.tour, side: .right).environment(\.setUpStill, true).environment(\.setUpNow, shot.now).environment(\.setUpDrawn, true)
        let size = CGSize(width: SetUpCard.width(kind.scale), height: NSHostingView(rootView: still.environment(\.setUpScale, kind.scale)).fittingSize.height)
        if help == .back { return .corner(of: screen, size: size) }
        if help.isBesideAQuestion { return .near((mac.question ?? mac.window).map(frame), on: screen, size: size) }
        return .beside(mac.window.map(frame), on: screen, size: size)
    }

    private var flying: CGRect? {
        let (tour, time) = (shot.tour, shot.now - shot.tour.awaySince)
        guard let place, tour.card == .pull, tour.helpBefore == nil, time < SetUpSpring.snappy.length * 0.8 else { return nil }
        let (layout, icon) = (SetUpLayout(main.size), SetUpLayout.draggedIcon)
        let from = CGRect(x: main.minX + layout.plate.minX + icon.minX * layout.pictureScale, y: main.minY + layout.plate.minY + icon.minY * layout.pictureScale, width: icon.width * layout.pictureScale, height: icon.height * layout.pictureScale)
        let to = CGRect(x: place.frame.minX + (place.side == .right ? 101 : 37), y: place.frame.minY + 100, width: 52, height: 52)
        let flown = SetUpFlight.between(CGRect(x: from.minX, y: -from.maxY, width: from.width, height: from.height), CGRect(x: to.minX, y: -to.maxY, width: to.width, height: to.height), time)
        return CGRect(x: flown.minX, y: -flown.maxY, width: flown.width, height: flown.height)
    }

    private func window(title: String?, @ViewBuilder _ content: () -> some View) -> some View {
        let form = RoundedRectangle(cornerRadius: title == nil ? 22 : 16, style: .continuous)
        return VStack(spacing: 0) {
            if let title {
                ZStack {
                    Text(title).setUpSmall(13, .semibold).foregroundStyle(SetUpInk.paneSoft)
                    lights.frame(maxWidth: .infinity, alignment: .leading).padding(.leading, 13)
                }
                .frame(height: 32)
                .background(SetUpInk.pane)
            }
            content()
        }
        .overlay(alignment: .topLeading) { if title == nil { lights.padding(18) } }
        .clipShape(form)
        .overlay { form.strokeBorder(.white.opacity(0.16), lineWidth: 1) }
        .compositingGroup()
        .shadow(color: .black.opacity(0.42), radius: 34, y: 20)
    }

    private var lights: some View {
        HStack(spacing: 8) { ForEach(Array([Color(red: 1, green: 0.37, blue: 0.34), Color(red: 1, green: 0.74, blue: 0.18), Color(red: 0.16, green: 0.78, blue: 0.25)].enumerated()), id: \.offset) { Circle().fill($0.element).frame(width: 12, height: 12) } }
    }
}

@MainActor
enum SetUpShots {
    static let pictures = "--setup-pictures"
    static let film = "--setup-film"

    struct Kind {
        let name: String
        let size: CGSize
        var isDark = true
        var scale = 1.0
        var isStill = false
    }

    static func run(_ arguments: [String]) -> Bool {
        func value(_ name: String) -> String? { arguments.firstIndex(of: name).flatMap { arguments.indices.contains($0 + 1) ? arguments[$0 + 1] : nil } }
        _ = NSApplication.shared
        if let folder = value(pictures) {
            drawAll(into: URL(filePath: folder, directoryHint: .isDirectory), only: value("--only"))
            return true
        }
        if let file = value(film) {
            SetUpFilm().write(to: file)
            return true
        }
        return false
    }

    static func image(_ view: some View, _ size: CGSize, now: Double, kind: Kind, pixels: Double, found: SetUpFound = SetUpFound()) -> CGImage? {
        let renderer = ImageRenderer(content: view.frame(width: size.width, height: size.height).modifier(SetUpFinding(found: found))
            .environment(\.setUpNow, now).environment(\.setUpDrawn, true).environment(\.setUpScale, kind.scale).environment(\.setUpStill, kind.isStill)
            .environment(\.colorScheme, kind.isDark ? .dark : .light))
        renderer.scale = pixels
        renderer.isOpaque = true
        return renderer.cgImage
    }

    private static func save(_ image: CGImage?, _ file: URL) {
        guard let image else { return print("NO PICTURE \(file.lastPathComponent)") }
        try? NSBitmapImageRep(cgImage: image).representation(using: .png, properties: [:])?.write(to: file)
    }

    private static func moments(_ page: SetUpScene) -> [Double] {
        switch page.picture {
        case .browser: [2, 5.4, 8.2]
        case .iPhone: [1, 2.75, 3.8 + 2.75, 7.6 + 2.75, 11.4 + 2.85, 15.2 + 3.2]
        case .macSwitch: [2, 4.8]
        case .twoAccounts: [1.4, 3.6]
        case .questions: [2, 5.4]
        case .restart: [2.6]
        case .hearingList: [1.3, 2.8]
        case .pressingList: [0.4, 1.9, 3.3, 5]
        default: page == .helloPlays ? [2.8, 12, 14.4] : page == .wish ? [0.62, 0.85, 3] : page == .ready ? [0.9, 3] : [2.4]
        }
    }

    private static func drawAll(into folder: URL, only: String?) {
        try? FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        let big = CGSize(width: 1180, height: 760)
        let kinds = [
            Kind(name: "dark", size: big), Kind(name: "light", size: big, isDark: false),
            Kind(name: "small-dark", size: SetUpLayout.smallest), Kind(name: "small-light", size: SetUpLayout.smallest, isDark: false),
            Kind(name: "largetext", size: big, scale: 1.5), Kind(name: "largetext-small", size: SetUpLayout.smallest, isDark: false, scale: 1.5), Kind(name: "still", size: big, isStill: true),
        ]
        var (troubles, drawn, checked) = (0, 0, 0)
        func draw(_ name: String, _ view: some View, _ size: CGSize, _ now: Double, _ kind: Kind, strict: Bool) {
            if let only, !name.contains(only) { return }
            let found = SetUpFound()
            save(image(view, size, now: now, kind: kind, pixels: 1.5, found: found), folder.appending(path: "\(name).png"))
            drawn += 1
            checked += found.all.count
            for trouble in strict ? found.troubles(in: size) : found.troubles(inTheCardOf: size) {
                troubles += 1
                print("\(name): \(trouble)")
            }
        }
        for kind in kinds {
            for (at, page) in SetUpScene.allCases.filter({ !$0.isElsewhere }).enumerated() {
                let walk = SetUpWalk.to(page)
                let all = kind.name == "dark" ? moments(page) : [moments(page).last ?? 2]
                for (number, wait) in all.enumerated() {
                    let now = walk.tour.pageSince + (page == .iPhone || page == .iPhoneUnseen ? 0 : 0.35) + wait
                    let shot = SetUpShot(walk: walk, now: now)
                    draw("\(kind.name)-\(at + 1 < 10 ? "0" : "")\(at + 1)-\(page.rawValue)\(number == 0 ? "" : "-\(number + 1)")", shot.screen(), kind.size, now, kind, strict: true)
                }
            }
        }
        for (name, view, now) in helpers() {
            for kind in kinds.prefix(2) { draw("helper-\(kind.name)-\(name)", view, view.room, now, kind, strict: false) }
        }
        for (name, view, now) in helpers() where ["pull-right", "browser-1", "password", "hearing"].contains(name) {
            var large = view
            large.kind = Kind(name: "largetext", size: view.room, scale: 1.5)
            draw("helper-largetext-\(name)", large, view.room, now, large.kind, strict: false)
        }
        for (name, view, now) in turns() { draw("turn-\(name)", view, view.room, now, kinds[0], strict: false) }
        print("\(drawn) pictures, \(checked) words, buttons and pictures in them. \(troubles == 0 ? "Nothing lies on anything." : "\(troubles) troubles")")
    }

    private static func onDesk(_ walk: SetUpWalk, _ wait: Double, at: CGPoint? = nil, main: CGRect? = nil, room: CGSize = SetUpDeskShot.size) -> (SetUpDeskShot, Double) {
        let now = max(walk.time, walk.tour.helpSince) + wait
        var view = SetUpDeskShot(shot: SetUpShot(walk: walk, now: now), other: at, room: room)
        if let main { view.main = main }
        return (view, now)
    }

    private static func turns() -> [(String, SetUpDeskShot, Double)] {
        var all: [(String, SetUpDeskShot, Double)] = []
        func add(_ name: String, _ walk: SetUpWalk, _ waits: [Double]) {
            for (at, wait) in waits.enumerated() {
                let (view, now) = onDesk(walk, wait - 0.05)
                all.append(("\(name)-\(at + 1)", view, now))
            }
        }
        let pull = SetUpWalk.toACard(of: .pressingOpen)
        add("1-icon-flies", pull, [0.1, 0.2, 0.35, 0.6])
        var dropped = pull
        dropped.wait(1)
        dropped.person(does: .dropInTheBox)
        add("2-finger-grows", dropped, [0.1, 0.25, 0.5])
        dropped.wait(1)
        dropped.person(does: .giveFinger)
        add("3-tick", dropped, [0.1, 0.25, 0.5, 0.9])
        dropped.wait(1.1)
        add("4-back", dropped, [0.1, 0.3, 0.7])
        return all
    }

    private static func helpers() -> [(String, SetUpDeskShot, Double)] {
        var all: [(String, SetUpDeskShot, Double)] = []
        func add(_ name: String, _ walk: SetUpWalk, _ wait: Double = 1.6, at: CGPoint? = nil, main: CGRect? = nil, room: CGSize = SetUpDeskShot.size) {
            let (view, now) = onDesk(walk, wait, at: at, main: main, room: room)
            all.append((name, view, now))
        }
        func after(_ walk: SetUpWalk, _ acts: SetUpPretendMac.Act..., wait: Double = 0.5) -> SetUpWalk {
            var next = walk
            for act in acts {
                next.person(does: act)
                next.wait(wait)
            }
            return next
        }
        let wish = SetUpWords.examples[0].wish
        let browser = SetUpWalk.toACard(of: .accountWaits)
        add("browser-1", browser)
        add("browser-2", after(browser, .typeEmail))
        add("browser-3", after(browser, .typeEmail, .typeCode))
        let plans = after(browser, .typeEmail, .typeCode, .sayYes, wait: 0.8)
        add("browser-4", plans)
        add("browser-5", after(plans, .pickPlan, wait: 0.45), 0.5)
        var behind = SetUpWalk(.staysBehind, wish: wish)
        behind.go(to: .iPhone)
        behind.wait(1.6)
        add("back", behind)

        let phone = SetUpWalk.toACard(of: .macSwitchOpen)
        add("phone-1", phone, 2.4)
        add("phone-2", after(phone, .openPhoneSettings))
        add("phone-3", after(phone, .openPhoneSettings, .tickPhone, wait: 0.3), 0.5)
        add("two-accounts", SetUpWalk.toACard(of: .twoAccountsOpen))

        let password = SetUpWalk.toACard(of: .soundPassword)
        add("password", password)
        add("allow", SetUpWalk.toACard(of: .soundAllow))
        var missed = SetUpWalk.toACard(of: .soundAllow)
        missed.wait(10.5)
        add("allow-after-10-seconds", missed)
        let hearing = SetUpWalk.toACard(of: .soundList)
        add("hearing", hearing)
        add("hearing-done", after(hearing, .flipHearing, wait: 0.2), 0.6)

        let pull = SetUpWalk.toACard(of: .pressingOpen)
        add("pull-right", pull)
        add("pull-left", pull, at: CGPoint(x: 746, y: 150))
        let little = CGRect(x: 40, y: 60, width: 920, height: 620)
        add("pull-below", pull, at: CGPoint(x: 170, y: 50), main: little, room: CGSize(width: 1000, height: 860))
        add("pull-corner", pull, at: CGPoint(x: 170, y: 60), main: little, room: CGSize(width: 1000, height: 700))
        var empty = SetUpWalk(.emptyList, wish: wish)
        empty.go(to: .pressingOpen)
        empty.waitForTheCard()
        add("empty-list", empty)
        add("empty-list-dropped", after(empty, .dropInTheBox))
        add("almost", after(pull, .dropBeside))
        add("almost-a-copy", after(pull, .dropOnTheDesktop))
        add("dropped", after(pull, .dropInTheBox))
        add("no-password", after(pull, .dropInTheBox, .refuseFinger, wait: 2.3))
        add("done", after(pull, .dropInTheBox, .giveFinger, wait: 0.2), 0.7)
        var other = pull
        other.press(.withoutPulling)
        other.wait(1)
        add("without-dragging-1", other)
        add("without-dragging-2", after(other, .openTheList))

        var newest = SetUpWalk(.macOS27, wish: wish)
        newest.go(to: .pressing)
        let (first, now) = onDesk(newest, 5)
        all.append(("macos27-first", first, now))
        newest.press(.goAhead)
        newest.waitForTheCard()
        add("macos27-three-apps", newest)
        newest.press(.noQuestion)
        newest.wait(0.6)
        add("macos27-plus-1", after(newest, .loseTheQuestion))
        newest = after(newest, .loseTheQuestion)
        newest.press(.nextClick)
        newest.press(.nextClick)
        add("macos27-plus-3", newest)
        var oldest = SetUpWalk(.macOS14, wish: wish)
        oldest.go(to: .pressingOpen)
        oldest.waitForTheCard()
        add("macos14", oldest)
        return all
    }
}
#endif
