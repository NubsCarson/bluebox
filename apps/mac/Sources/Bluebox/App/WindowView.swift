// spec/mac/index.md, "Story: Use Bluebox like any other app / Four places, and never more"
import BlueboxKit
import SwiftUI

/// Everything in the window: the place you are in, the switch over it, and a word when something was deleted.
struct WindowView: View {
    let desk: Desk
    let mac: MacSettings
    let pace: LivePace
    @Environment(\.accessibilityReduceMotion) private var isStill

    var body: some View {
        GeometryReader { space in
            let size = space.size
            ZStack(alignment: .top) {
                // A call goes on at home while somebody looks at another place.
                HomeRoom(desk: desk, pace: pace, size: size).modifier(IsHere(room: .home, desk: desk))
                if desk.room == .calls { CallsRoom(desk: desk, size: size).transition(comes) }
                if desk.room == .voice { VoicePlace(desk: desk, size: size).transition(comes) }
                if desk.room == .gear { GearPlace(desk: desk, mac: mac, size: size).transition(comes) }
                PlaceSwitch(desk: desk).padding(.top, 8)
                Toast(bin: desk.bin, isOverBar: desk.room == .home || desk.voices.own != nil).frame(maxHeight: .infinity, alignment: .bottom)
            }
            .frame(width: size.width, height: size.height)
        }
        .moves(Motion.smooth, desk.room)
        .background(Ink.window)
        .ignoresSafeArea()
        .modifier(WindowKeys(desk: desk))
    }

    private var comes: AnyTransition {
        isStill ? .inTurn : .asymmetric(insertion: .modifier(active: Blurred(share: 1), identity: Blurred(share: 0)).animation(Motion.smooth.delay(0.1)), removal: .opacity.animation(.easeOut(duration: 0.12)))
    }
}

private struct Blurred: ViewModifier {
    let share: Double

    func body(content: Content) -> some View { content.opacity(1 - share).blur(radius: 7 * share).offset(x: 22 * share) }
}

private struct IsHere: ViewModifier {
    let room: Room
    let desk: Desk
    @Environment(\.accessibilityReduceMotion) private var isStill

    func body(content: Content) -> some View {
        let isHere = desk.room == room
        content
            .opacity(isHere ? 1 : 0)
            .offset(x: isHere || isStill ? 0 : -22)
            .animation(isHere ? (isStill ? Motion.still : Motion.smooth).delay(0.1) : .easeOut(duration: 0.12), value: isHere)
            .allowsHitTesting(isHere)
            .accessibilityHidden(!isHere)
    }
}

/// One small body of glass with a lighter pill that slides under the place you are in. While a call runs and you look at something else, Home becomes the call.
struct PlaceSwitch: View {
    let desk: Desk
    @Namespace private var pill

    var body: some View {
        HStack(spacing: 0) {
            ForEach(Room.allCases, id: \.self) { room in
                Button { desk.enter(room) } label: {
                    label(room)
                        .words(14, .semibold)
                        .foregroundStyle(desk.room == room ? Ink.text : Ink.soft)
                        .padding(.horizontal, room == .gear ? 12 : 15)
                        .frame(height: 32)
                        .background { if desk.room == room { Capsule().fill(Ink.place).matchedGeometryEffect(id: "pill", in: pill) } }
                        .contentShape(Capsule())
                }
                .buttonStyle(.plain)
                .help("Command \(room.rawValue + 1)")
                .accessibilityLabel(name(room))
                .accessibilityAddTraits(desk.room == room ? .isSelected : [])
                // Home has the large red button in its bar. Everywhere else this one is there.
                if room == .home, call != nil {
                    Button { desk.board.hangUp() } label: { Image(systemName: "phone.down.fill").font(.system(size: 12, weight: .semibold)).foregroundStyle(.white).frame(width: 38, height: 28).background(Ink.hangUp, in: Capsule()).contentShape(Capsule()) }
                        .buttonStyle(.plain)
                        .disabled(desk.board.isStopping)
                        .padding(.trailing, 6)
                        .help("Command and full stop")
                        .accessibilityLabel(desk.board.stopWords ?? "Hang up")
                        .transition(.blurReplace)
                }
            }
        }
        .padding(4)
        .glass(in: Capsule(), isLive: true)
        .moves(Motion.snappy, desk.room)
        .moves(Motion.snappy, call != nil)
        .moves(Motion.snappy, news)
        .accessibilityElement(children: .contain)
        .accessibilityLabel("Where to")
    }

    private struct InCall {
        let who: String
        let since: Date?
        let words: String
    }

    private var call: InCall? {
        if desk.room == .home { return nil }
        return switch desk.board.moment {
        case let .calling(live): InCall(who: live.who.short, since: live.startedAt, words: "On the phone with \(live.who)")
        case let .counting(check, _), let .going(check):
            InCall(who: check.places.count == 1 ? check.who.short : "\(countWords(check.places.count)) places", since: nil, words: "Calling \(check.who)")
        default: nil
        }
    }
    private var news: Int { desk.room == .home ? 0 : desk.board.unseen }

    private func name(_ room: Room) -> String {
        switch room {
        case .home: call?.words ?? (news > 0 ? "Home, \(news) new" : "Home")
        case .calls: "Calls"
        case .voice: "Voice"
        case .gear: "Settings"
        }
    }

    @ViewBuilder private func label(_ room: Room) -> some View {
        switch room {
        case .gear: Image(systemName: "gearshape").font(.system(size: 14, weight: .semibold))
        case .home:
            if let call {
                HStack(spacing: 7) {
                    Circle().fill(Ink.blue).frame(width: 7, height: 7)
                    Text(call.who)
                    if call.since != nil { Clock(since: call.since) }
                }
                .foregroundStyle(Ink.blue)
                .transition(.blurReplace)
            } else {
                HStack(spacing: 7) {
                    Text("Home")
                    if news > 0 { Text("\(news)").words(11.5, .bold).foregroundStyle(Ink.onBlue).padding(.horizontal, 5).frame(minWidth: 18).frame(height: 18).background(Ink.blue, in: Capsule()) }
                }
                .transition(.blurReplace)
            }
        default: Text(name(room))
        }
    }
}

/// What was deleted can come back for a few seconds.
struct Toast: View {
    let bin: Bin
    let isOverBar: Bool

    var body: some View {
        ZStack {
            if let note = bin.note {
                HStack(spacing: 16) {
                    Text(note.words).words(15).foregroundStyle(Ink.text).lineLimit(2)
                    if note.canComeBack { Button("Undo") { bin.bringBack() }.buttonStyle(.plain).words(15, .bold).foregroundStyle(Ink.blue).help("Command Z") }
                }
                .padding(.horizontal, 20)
                .frame(minHeight: 44)
                .glass(in: Capsule())
                .id(note.id)
                .transition(.move(edge: .bottom).combined(with: .opacity))
                .onAppear { AccessibilityNotification.Announcement(note.canComeBack ? "\(note.words) Command Z brings it back." : note.words).post() }
            }
        }
        .padding(.horizontal, 48)
        .padding(.bottom, isOverBar ? 104 : 24)
        .moves(Motion.snappy, bin.note)
    }
}
