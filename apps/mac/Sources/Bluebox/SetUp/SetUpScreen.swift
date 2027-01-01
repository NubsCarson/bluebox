// spec/mac/index.md, "Story: Get this Mac ready without Terminal"
import BlueboxKit
import SwiftUI

struct SetUpMark {
    enum Kind { case words, button, picture, part }

    let name: String
    let kind: Kind
    let place: Anchor<CGRect>
}

struct SetUpMarks: PreferenceKey {
    static let defaultValue: [SetUpMark] = []
    static func reduce(value: inout [SetUpMark], nextValue: () -> [SetUpMark]) { value += nextValue() }
}

extension View {
    func setUpMark(_ name: String, _ kind: SetUpMark.Kind = .words) -> some View {
        transformAnchorPreference(key: SetUpMarks.self, value: .bounds) { $0.append(SetUpMark(name: name, kind: kind, place: $1)) }
    }
}

struct SetUpComing: ViewModifier {
    let share: Double
    @Environment(\.setUpIsStill) private var isStill

    func body(content: Content) -> some View {
        content.opacity(share).blur(radius: isStill ? 0 : 7 * (1 - share)).offset(y: isStill ? 0 : 9 * (1 - share))
    }
}

struct SetUpScreen: View {
    let tour: SetUpTour
    let basics: SetUpWords.Setting
    @Binding var wish: String
    var isMoving = true
    var hum: (Double) -> SetUpHum = { _ in .quiet }
    var press: (SetUpPress) -> Void = { _ in }

    init(tour: SetUpTour, setting: SetUpWords.Setting, wish: Binding<String>, isMoving: Bool = true, hum: @escaping (Double) -> SetUpHum = { _ in .quiet }, press: @escaping (SetUpPress) -> Void = { _ in }) {
        (self.tour, basics, _wish, self.isMoving, self.hum, self.press) = (tour, setting, wish, isMoving, hum, press)
    }

    @State private var isChanging = false
    @FocusState private var isWriting: Bool
    @Environment(\.setUpScale) private var scale
    @Environment(\.setUpDrawn) private var isDrawn
    @Environment(\.setUpIsStill) private var isStill

    var body: some View {
        GeometryReader { room in
            let layout = SetUpLayout(room.size, scale: scale)
            let setting = setting(layout)
            SetUpMoving(isPaused: !isMoving) { now in
                let away = tour.awayShare(at: isStill ? now + 9 : now)
                ZStack(alignment: .topLeading) {
                    line(layout, now)
                    ZStack(alignment: .topLeading) {
                        if tour.page.isHello || isLeaving(now) && tour.pageBefore?.isHello == true { hello(layout, setting, now) }
                        if isPlain(tour.page) || isLeaving(now) && tour.pageBefore.map(isPlain) == true { step(layout, setting, now, isAway: away > 0.99) }
                        if tour.page.asksForAWish || isLeaving(now) && tour.pageBefore?.asksForAWish == true { wishWords(layout, setting, now) }
                        bar(layout, now)
                    }
                    .opacity(1 - away)
                    .blur(radius: isStill ? 0 : 8 * away)
                    .allowsHitTesting(!tour.isAway)
                    .accessibilityHidden(tour.isAway)
                }
                .frame(width: room.size.width, height: room.size.height, alignment: .topLeading)
            }
        }
        .background(SetUpInk.window)
        .onChange(of: tour.page, initial: true) { _, page in
            isChanging = false
            isWriting = page == .wish || page == .ready && !tour.hasWish
        }
    }

    private func isPlain(_ page: SetUpScene) -> Bool { page.step != nil || page == .tooNew }

    private func setting(_ layout: SetUpLayout) -> SetUpWords.Setting {
        var setting = basics
        setting.seesPicture = layout.showsPicture
        return setting
    }

    private func isLeaving(_ now: Double) -> Bool { now - tour.pageSince < SetUpMotion.out }

    // MARK: The line

    private func helloLine(_ layout: SetUpLayout) -> Double { layout.wishBar().minY + 20 }

    private func line(_ layout: SetUpLayout, _ now: Double) -> some View {
        let time = isStill ? now + 9 : now
        let start = tour.pageBefore?.isHello == true || tour.page.isHello ? helloLine(layout) : layout.size.height * 0.5
        let y = start + (layout.line - start) * tour.rise.value(at: time)
        var hums = hum(now)
        if tour.scene == .soundComing { hums.bluebox = max(hums.bluebox, 0.2) }
        if tour.scene == .ready { (hums.pluck, hums.strength) = (tour.since, 2.4) } else { hums.pluck = tour.tick }
        return SetUpLine(reach: tour.line.value(at: time), time: now, hum: hums).offset(y: y - SetUpLine.height / 2)
    }

    // MARK: Hello

    private func hello(_ layout: SetUpLayout, _ setting: SetUpWords.Setting, _ now: Double) -> some View {
        let under = helloLine(layout) + 44
        return ZStack(alignment: .topLeading) {
            both(setting, now) { page, words, came, isNow in
                if page.isHello {
                    let before = other(than: page, setting)
                    ZStack(alignment: .topLeading) {
                        headAndText(words, layout, headCame: words.head == before?.head ? (isNow ? 1 : 0) : came(0), textCame: came(0.05))
                        if page == .helloPlays {
                            SetUpTalkView(time: now - tour.pageSince, width: layout.width).opacity(came(0)).offset(y: under)
                        } else {
                            keys(words, now, tick: 0).modifier(SetUpComing(share: came(0.1))).offset(y: under)
                        }
                    }
                }
            }
            if tour.page == .helloPlays {
                keys(SetUpWords.of(.helloPlays, setting), now, tick: 0, isPlain: true)
                    .frame(width: layout.width, alignment: .trailing)
                    .offset(y: layout.size.height - 70)
                    .opacity(SetUpMotion.coming(after: now - tour.pageSince, late: 0.4))
            }
        }
        .offset(x: layout.left)
    }

    private func headAndText(_ words: SetUpWords, _ layout: SetUpLayout, headCame: Double, textCame: Double) -> some View {
        VStack(alignment: .leading, spacing: 12) {
            Text(words.head).setUpHeadline(layout.headline).foregroundStyle(SetUpInk.text).accessibilityAddTraits(.isHeader).setUpMark("head").modifier(SetUpComing(share: headCame))
            if let text = words.text { SetUpRich.text(text).setUpText(17).foregroundStyle(SetUpInk.soft).setUpMark("text").modifier(SetUpComing(share: textCame)) }
        }
        .fixedSize(horizontal: false, vertical: true)
        .frame(width: layout.width, alignment: .topLeading)
        .offset(y: layout.headTop)
    }

    // MARK: A step

    private func step(_ layout: SetUpLayout, _ setting: SetUpWords.Setting, _ now: Double, isAway: Bool) -> some View {
        let tick = tour.isAway ? 0 : tickShare(now)
        return ZStack(alignment: .topLeading) {
            both(setting, now) { page, words, came, isNow in
                if isPlain(page) {
                    let before = other(than: page, setting)
                    let stays = (isNow ? tour.pageBefore : tour.page)?.step == page.step
                    let hasPicture = layout.showsPicture && page.picture != nil
                    VStack(alignment: .leading, spacing: 0) {
                        Text(page.step.map(SetUpWords.count) ?? " ").setUpText(15, .medium).monospacedDigit().foregroundStyle(SetUpInk.faint).frame(height: 18 * scale).setUpMark("count").modifier(same(stays, came(0), isNow))
                        Text(words.head).setUpHeadline(layout.headline).foregroundStyle(SetUpInk.text).fixedSize(horizontal: false, vertical: true).accessibilityAddTraits(.isHeader).setUpMark("head").modifier(same(words.head == before?.head, came(0), isNow))
                            .padding(.top, 12)
                        if let text = words.text {
                            SetUpRich.text(text).setUpText(17).lineSpacing(4).foregroundStyle(SetUpInk.soft).fixedSize(horizontal: false, vertical: true).setUpMark("text").modifier(same(words.head == before?.head && text == before?.text, came(0.05), isNow)).padding(.top, 14)
                        }
                        keys(words, now, tick: isNow ? tick : 0).modifier(SetUpComing(share: words.head == before?.head && words.main == before?.main && words.quiet == before?.quiet ? (isNow ? 1 : 0) : came(0.1))).padding(.top, 28)
                        if let small = words.small {
                            SetUpRich.text(small).setUpText(15).lineSpacing(3).foregroundStyle(SetUpInk.faint).fixedSize(horizontal: false, vertical: true).setUpMark("small").modifier(same(words.head == before?.head && small == before?.small, came(0.14), isNow)).opacity(1 - tick).padding(.top, 20)
                        }
                    }
                    .frame(width: hasPicture ? layout.words.width : min(layout.width, 720 * min(scale, 1.25)), alignment: .topLeading)
                    .offset(x: layout.words.minX, y: layout.words.minY)
                }
            }
            if layout.showsPicture, !isAway { SetUpMoving { picture(layout, setting, $0) } }
        }
    }

    private func picture(_ layout: SetUpLayout, _ setting: SetUpWords.Setting, _ now: Double) -> some View {
        let time = now - tour.pageSince
        let (picture, before) = (tour.page.picture, tour.pageBefore?.picture)
        return ZStack {
            if time < SetUpMotion.out, let before, before != picture {
                SetUpPictureView(picture: before, tour: tour, setting: setting, time: 9, now: now).opacity(SetUpMotion.leaving(after: time)).accessibilityHidden(true).allowsHitTesting(false)
            }
            if let picture {
                SetUpPictureView(picture: picture, tour: tour, setting: setting, time: time - 0.35, now: now, press: press)
                    .modifier(SetUpComing(share: before == picture || tour.pageBefore == nil ? 1 : SetUpMotion.coming(after: time, late: 0.08)))
                    .accessibilityElement(children: picture == .iPhone ? .contain : .ignore)
                    .accessibilityLabel(SetUpWords.seen(picture, setting))
                    .setUpMark("picture", .picture)
            }
        }
        .frame(width: SetUpLayout.canvas.width, height: SetUpLayout.canvas.height)
        .scaleEffect(layout.pictureScale, anchor: .topLeading)
        .frame(width: layout.plate.width, height: layout.plate.height, alignment: .topLeading)
        .offset(x: layout.plate.minX, y: layout.plate.minY)
    }

    // MARK: The wish

    private func wishWords(_ layout: SetUpLayout, _ setting: SetUpWords.Setting, _ now: Double) -> some View {
        let bar = wishBar(layout)
        return ZStack(alignment: .topLeading) {
            both(setting, now) { page, words, came, _ in
                if page.asksForAWish {
                    headAndText(words, layout, headCame: came(0), textCame: came(0.05))
                    if page == .wish {
                        VStack(alignment: .leading, spacing: 16) {
                            ViewThatFits(in: .horizontal) { ForEach([3, 2, 1], id: \.self) { examples($0, words, now) } }
                            if let small = words.small { Text(small).setUpText(15).foregroundStyle(SetUpInk.faint).fixedSize(horizontal: false, vertical: true).setUpMark("small") }
                        }
                            .frame(width: layout.width, alignment: .leading)
                            .modifier(SetUpComing(share: came(0.1)))
                            .offset(y: bar.maxY + 20)
                    } else {
                        SetUpLivesHere(shortcut: setting.shortcut, since: tour.pageSince, now: now, layout: layout)
                            .modifier(SetUpComing(share: came(0.45)))
                    }
                }
            }
        }
        .offset(x: layout.left)
    }

    private func wishBar(_ layout: SetUpLayout) -> CGRect { layout.wishBar(lines: !layout.isRoomy && layout.isNarrow ? 2 : 1) }

    private func examples(_ count: Int, _ words: SetUpWords, _ now: Double) -> some View {
        HStack(spacing: 10) {
            Text(SetUpWords.tryOne).setUpText(15).foregroundStyle(SetUpInk.faint).fixedSize().padding(.trailing, 4).setUpMark("try")
            ForEach(SetUpWords.examples.prefix(count), id: \.name) { example in
                Button(example.name) { wish = example.wish }.buttonStyle(SetUpPillKey()).setUpMark(example.name, .button)
            }
            Spacer(minLength: 0)
            keys(words, now, tick: 0, isPlain: true).padding(.trailing, -12)
        }
    }

    private func barPlace(_ layout: SetUpLayout, _ time: Double) -> (y: Double, share: Double, isHere: Bool) {
        func y(_ page: SetUpScene) -> Double { page.asksForAWish ? wishBar(layout).minY : layout.bar.minY }
        func shows(_ page: SetUpScene) -> Bool { !page.isHello && (page.asksForAWish || tour.hasWish || isChanging) }
        let before = tour.pageBefore ?? tour.page
        let (was, isHere) = (shows(before), shows(tour.page))
        let from = was ? y(before) : y(tour.page)
        let share = tour.pageBefore == nil ? firstCame(time + tour.pageSince, 0.12) : was == isHere ? (isHere ? 1 : 0) : isHere ? SetUpMotion.coming(after: time, late: 0.08) : SetUpMotion.leaving(after: time)
        return (from + (y(isHere ? tour.page : before) - from) * SetUpSpring.soft.value(after: isStill ? 9 : time), isHere || was ? share : 0, isHere)
    }

    @ViewBuilder private func bar(_ layout: SetUpLayout, _ now: Double) -> some View {
        let place = barPlace(layout, now - tour.pageSince)
        let isOpen = tour.page.asksForAWish || isChanging
        if place.share > 0.001 || place.isHere {
            HStack(spacing: 14) {
                SetUpSign(side: 30)
                Group {
                    if isOpen, !isDrawn {
                        TextField(SetUpWords.placeholder, text: $wish).textFieldStyle(.plain).focused($isWriting).onSubmit(submit).onExitCommand { if isChanging { keep() } }
                            .accessibilityLabel(SetUpWords.of(.wish).head)
                    } else {
                        Text(wish.isEmpty ? SetUpWords.placeholder : wish).foregroundStyle(wish.isEmpty ? SetUpInk.faint : SetUpInk.text).lineLimit(1).truncationMode(.tail)
                    }
                }
                .setUpText(17)
                .frame(maxWidth: .infinity, alignment: .leading)
                .setUpMark("wish")
                barKey
            }
            .padding(.leading, 17)
            .padding(.trailing, 12)
            .frame(width: layout.bar.width, height: layout.bar.height)
            .setUpGlass(32)
            .opacity(place.share)
            .offset(x: layout.bar.minX, y: place.y)
            .allowsHitTesting(place.isHere)
        }
    }

    @ViewBuilder private var barKey: some View {
        if tour.page == .ready {
            Button(SetUpWords.go) { press(.go) }.buttonStyle(SetUpMainKey(isBlue: true)).keyboardShortcut(.defaultAction).disabled(!tour.hasWish).setUpMark("go", .button)
        } else if tour.page == .wish {
            Button(action: submit) { Image(systemName: "arrow.up").font(.system(size: 16, weight: .bold)).foregroundStyle(tour.hasWish ? SetUpInk.onMain : SetUpInk.faint).frame(width: 40, height: 40).background { Circle().fill(tour.hasWish ? SetUpInk.main : SetUpInk.fill) } }
                .buttonStyle(.plain)
                .disabled(!tour.hasWish)
                .accessibilityLabel(SetUpWords.goOn)
                .setUpMark("go on", .button)
        } else {
            Button(isChanging ? SetUpWords.keep : SetUpWords.change) { if isChanging { keep() } else { change() } }
                .buttonStyle(SetUpQuietKey())
                .setUpMark("change", .button)
        }
    }

    private func submit() {
        if tour.page == .wish { if tour.hasWish { press(.takeWish) } } else if tour.page == .ready { press(.go) } else { keep() }
    }

    private func change() {
        isChanging = true
        isWriting = true
    }

    private func keep() {
        isChanging = false
        press(.keepWish)
    }

    // MARK: Buttons

    private func tickShare(_ now: Double) -> Double {
        guard let tick = tour.tick else { return 0 }
        return isStill ? 1 : min(1, max(0, SetUpSpring.snappy.value(after: now - tick)))
    }

    private func keys(_ words: SetUpWords, _ now: Double, tick: Double, isPlain: Bool = false) -> some View {
        let isBusy = tour.isBusy || tour.isLooking(at: now) && words.main?.press == .lookAgain
        return HStack(spacing: 6) {
            if let main = words.main {
                Button { press(main.press) } label: {
                    Text(main.words).opacity(isBusy ? 0 : 1).overlay { if isBusy { SetUpLooking(time: now) } }
                }
                .buttonStyle(SetUpMainKey(tick: tick, isQuiet: words.mainIsQuiet && tick == 0))
                .keyboardShortcut(isChanging || words.mainIsQuiet ? nil : .defaultAction)
                .allowsHitTesting(!isBusy)
                .setUpMark(main.words, .button)
            } else if tick > 0 {
                SetUpRoundTick(side: 42 * min(scale, 1.3), share: tick)
            }
            ForEach(words.quiet, id: \.press) { quiet in
                Button(quiet.words) { press(quiet.press) }
                    .buttonStyle(SetUpQuietKey(isStrong: !isPlain && words.main == nil && quiet == words.quiet.first && quiet.press != .later))
                    .setUpMark(quiet.words, .button)
                    .padding(.leading, words.main == nil && quiet == words.quiet.first && quiet.press == .later ? -12 : 0)
                    .opacity(1 - min(1, tick * 2))
            }
        }
        .allowsHitTesting(tick == 0)
    }

    // MARK: Old words go, then new words come

    private func firstCame(_ now: Double, _ late: Double) -> Double {
        let isFirst = tour.page == .wish && tour.rise.from == 0 && tour.rise.since > tour.pageSince
        return isFirst && !isStill ? SetUpMotion.coming(after: now - tour.rise.since, late: late + 0.1) : 1
    }

    private func other(than page: SetUpScene, _ setting: SetUpWords.Setting) -> SetUpWords? {
        let one = page == tour.page ? tour.pageBefore : tour.page
        return one.map { SetUpWords.of($0, setting) }
    }

    private func same(_ isSame: Bool, _ came: Double, _ isNow: Bool) -> SetUpComing { SetUpComing(share: isSame ? (isNow ? 1 : 0) : came) }

    @ViewBuilder private func both(_ setting: SetUpWords.Setting, _ now: Double, @ViewBuilder _ view: @escaping (SetUpScene, SetUpWords, @escaping (Double) -> Double, Bool) -> some View) -> some View {
        let time = now - tour.pageSince
        if let before = tour.pageBefore, time < SetUpMotion.out {
            view(before, SetUpWords.of(before, setting), { _ in SetUpMotion.leaving(after: time) }, false).allowsHitTesting(false).accessibilityHidden(true)
        }
        view(tour.page, SetUpWords.of(tour.page, setting), { late in tour.pageBefore == nil ? firstCame(now, late) : SetUpMotion.coming(after: time, late: late) }, true)
    }
}

struct SetUpLivesHere: View {
    let shortcut: String
    let since: Double
    let now: Double
    let layout: SetUpLayout
    @State private var down: Set<String> = []
    @Environment(\.setUpDrawn) private var isDrawn
    @Environment(\.setUpIsStill) private var isStill

    private var keys: [String] { shortcut.split(separator: " ").map(String.init) }

    var body: some View {
        ZStack(alignment: .topLeading) {
            strip.frame(width: layout.width, alignment: .trailing).offset(y: layout.headTop - (layout.isLow ? 6 : 12))
            HStack(spacing: 8) {
                ForEach(keys, id: \.self) { key in SetUpCap(words: SetUpLivesHere.sign(key), isDown: down.contains(key)) }
                Text(SetUpWords.comesAnywhere).setUpText(15).foregroundStyle(SetUpInk.soft).fixedSize().padding(.leading, 6).setUpMark("anywhere")
            }
            .accessibilityElement(children: .ignore)
            .accessibilityLabel("\(shortcut) \(SetUpWords.comesAnywhere)")
            .offset(y: layout.wishBar(lines: !layout.isRoomy && layout.isNarrow ? 2 : 1).maxY + 24)
        }
        .background { if !isDrawn { SetUpKeysDown { down = Set($0) } } }
    }

    private static func sign(_ key: String) -> String {
        switch key {
        case "Option": "\u{2325} option"
        case "Command": "\u{2318} command"
        case "Control": "\u{2303} control"
        case "Shift": "\u{21E7} shift"
        default: key.lowercased()
        }
    }

    private var strip: some View {
        let glow = isStill ? 1 : SetUpMotion.between(now - since, 0.9, 1.5)
        return VStack(alignment: .trailing, spacing: 9) {
            HStack(spacing: 17) {
                SetUpKeysSign().frame(width: 17, height: 17).foregroundStyle(SetUpInk.blue).scaleEffect(0.6 + 0.4 * glow).opacity(glow).shadow(color: SetUpInk.blue.dark.opacity(0.9 * glow), radius: 7)
                Image(systemName: "wifi").font(.system(size: 14, weight: .semibold))
                Image(systemName: "battery.75percent").font(.system(size: 16, weight: .medium))
                SetUpBone(width: 58, height: 8)
            }
            .foregroundStyle(SetUpInk.soft)
            .padding(.horizontal, 17)
            .frame(height: 36)
            .background { Capsule().fill(SetUpInk.fill) }
            .setUpMark("menu bar", .picture)
            Text(SetUpWords.livesHere).setUpText(15).foregroundStyle(SetUpInk.soft).fixedSize().setUpMark("lives here").frame(width: 200, alignment: .leading)
        }
        .accessibilityElement(children: .combine)
    }
}

struct SetUpKeysDown: NSViewRepresentable {
    let changed: ([String]) -> Void

    final class Ear: NSView {
        var changed: ([String]) -> Void = { _ in }
        private var ears: [Any] = []
        private var hasSpace = false

        override func viewDidMoveToWindow() {
            super.viewDidMoveToWindow()
            ears.forEach(NSEvent.removeMonitor)
            ears = []
            guard window != nil else { return }
            ears = [NSEvent.addLocalMonitorForEvents(matching: [.flagsChanged, .keyDown, .keyUp]) { [weak self] event in
                MainActor.assumeIsolated { self?.hear(event) }
                return event
            }].compactMap { $0 }
        }

        private func hear(_ event: NSEvent) {
            if event.type != .flagsChanged, event.keyCode == 49 { hasSpace = event.type == .keyDown }
            let flags: [(NSEvent.ModifierFlags, String)] = [(.option, "Option"), (.command, "Command"), (.control, "Control"), (.shift, "Shift")]
            changed(flags.filter { event.modifierFlags.contains($0.0) }.map(\.1) + (hasSpace && event.modifierFlags.contains(.option) ? ["Space"] : []))
        }
    }

    func makeNSView(context _: Context) -> Ear { Ear() }
    func updateNSView(_ view: Ear, context _: Context) { view.changed = changed }
    static func dismantleNSView(_ view: Ear, coordinator _: ()) { view.removeFromSuperview() }
}

struct SetUpKeysSign: Shape {
    func path(in box: CGRect) -> Path {
        Path { path in
            let side = box.width * 0.24
            for row in 0..<3 { for column in 0..<3 { path.addEllipse(in: CGRect(x: box.minX + Double(column) * (box.width - side) / 2, y: box.minY + Double(row) * (box.height - side) / 2, width: side, height: side)) } }
        }
    }
}

struct SetUpLooking: View {
    let time: Double

    var body: some View {
        HStack(spacing: 5) {
            ForEach(0..<3, id: \.self) { dot in Circle().fill(SetUpInk.onMain).frame(width: 6, height: 6).opacity(0.3 + 0.7 * SetUpLoop.breath(time - Double(dot) * 0.18, 0.9)) }
        }
    }
}

struct SetUpPillKey: ButtonStyle {
    @State private var isOver = false

    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .setUpText(14.5, .medium)
            .lineLimit(1)
            .fixedSize()
            .foregroundStyle(SetUpInk.text)
            .padding(.horizontal, 15)
            .frame(minHeight: 34)
            .background { Capsule().fill(isOver ? SetUpInk.strongFill : SetUpInk.fill) }
            .opacity(configuration.isPressed ? 0.6 : 1)
            .contentShape(Capsule())
            .onHover { isOver = $0 }
    }
}

struct SetUpTalkView: View {
    let time: Double
    let width: Double
    @Environment(\.setUpScale) private var scale

    var body: some View {
        VStack(alignment: .leading, spacing: 13) {
            ForEach(Array(SetUpTalk.example.lines.enumerated()), id: \.offset) { _, line in
                HStack(alignment: .firstTextBaseline, spacing: 0) {
                    Text(line.who).setUpText(14.5, .medium).foregroundStyle(line.isBluebox ? SetUpInk.blue : SetUpInk.faint).fixedSize().frame(width: 104 * scale, alignment: .leading).opacity(line.share(of: 0, at: time))
                    Text(said(line)).setUpText(20).lineSpacing(5).fixedSize(horizontal: false, vertical: true)
                }
                .setUpMark(line.words.joined(separator: " "))
            }
        }
        .frame(width: width, alignment: .topLeading)
        .accessibilityElement(children: .combine)
    }

    private func said(_ line: SetUpTalk.Line) -> AttributedString {
        var all = AttributedString()
        for (at, word) in line.words.enumerated() {
            var one = AttributedString(word + " ")
            one.foregroundColor = Color.primary.opacity(0.9 * line.share(of: at, at: time))
            all += one
        }
        return all
    }
}

struct SetUpPictureView: View {
    let picture: SetUpPicture
    let tour: SetUpTour
    let setting: SetUpWords.Setting
    let time: Double
    let now: Double
    var press: (SetUpPress) -> Void = { _ in }

    private var isDone: Bool { tour.tick != nil }

    var body: some View { SetUpPlate { drawn } }

    @ViewBuilder private var drawn: some View {
        switch picture {
        case .browser, .browserAsks, .plans, .noInternet: SetUpBrowserPicture(picture: picture, word: tour.word, time: time, isDone: isDone)
        case .iPhone: SetUpPhonePicture(show: tour.phone, macName: setting.macName, now: now, isDone: isDone, press: press)
        case .macSwitch: SetUpMacSwitchPicture(appName: setting.way.phoneApp.name, time: time, isDone: isDone)
        case .twoAccounts: SetUpAccountsPicture(time: time, isDone: isDone)
        case .pressingList: SetUpPressingPicture(way: setting.way, time: time, isDone: isDone)
        case .hearingList: SetUpHearingPicture(time: time, isDone: isDone)
        case .restart: SetUpRestartPicture(time: time)
        case .questions, .inACall: SetUpSoundPicture(picture: picture, time: time, hasSound: setting.hasSound, isQuiet: tour.page != .sound)
        }
    }
}
