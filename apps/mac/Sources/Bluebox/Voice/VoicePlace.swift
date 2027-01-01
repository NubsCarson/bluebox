// spec/core/home.md, "Story: Pick who speaks for me and see what I have left"
import BlueboxKit
import SwiftUI

/// Every voice is a phone wire that swings while it speaks. A bird sits on the one that speaks for you.
struct VoicePlace: View {
    let desk: Desk
    let size: CGSize

    private var room: VoiceRoom { desk.voices }
    private var isLow: Bool { size.height < 720 }

    var body: some View {
        if let own = room.own {
            OwnVoice(desk: desk, own: own, size: size).transition(.opacity)
        } else if room.voices.isEmpty {
            if desk.gear.account == .nobody || room.isStuck {
                Alone(headline: desk.gear.account == .nobody ? Headline("Sign in first.", "Then you can hear the voices, and make your own.") : Headline("I can't hear the voices right now.", "Is this Mac online? Nothing was changed.")) {
                    Button(desk.gear.account == .nobody ? "Sign in" : "Look again") { if desk.gear.account == .nobody { desk.getReady(nil, false) } else { room.look() } }.buttonStyle(Key())
                }
            }
        } else {
            ScrollView {
                VStack(alignment: .leading, spacing: 10) {
                    Head(headline: headline).column()
                    Wires(desk: desk, high: isLow ? 84 : 94)
                }
                .padding(.top, isLow ? 80 : 98)
                .padding(.bottom, 80)
            }
            .scrollIndicators(.never)
            .softEdges(top: 24, bottom: 0)
        }
    }

    private var headline: Headline {
        if room.isCallOn { return Headline(room.speaker.map { $0.isOwn ? "You do the talking." : "\($0.name) does the talking." } ?? "Pick a voice.", "After the call you can hear the voices again and make your own.") }
        guard let speaker = room.speaker else { return Headline("Pick a voice.", "It speaks for you from the next call on.") }
        return speaker.isOwn
            ? Headline("You do the talking.", "Well, your voice does. It still says first that it is an AI.")
            : Headline("\(speaker.name) does the talking.", "Every call starts with: I'm an AI. No voice changes that.")
    }
}

private struct Wires: View {
    let desk: Desk
    let high: Double
    @State private var renamed: String?
    @State private var name = ""
    @FocusState private var isNaming: Bool
    @Environment(\.accessibilityReduceMotion) private var isStill

    private var room: VoiceRoom { desk.voices }

    var body: some View {
        VStack(spacing: 0) {
            ForEach(room.voices) { voice in
                one(voice)
                    .frame(height: high)
                    .background(alignment: .bottom) { Wire(room: room, voice: voice).offset(y: PhoneLine.height / 2) }
            }
            if room.mayMakeOne || room.whyNoOwn != nil && !room.voices.contains(where: \.isOwn) { ownRow.frame(height: high) }
        }
        .overlay(alignment: .top) { bird }
        .moves(Motion.smooth, room.voices.map(\.id))
        .focusable(renamed == nil)
        .focusEffectDisabled()
    }

    @ViewBuilder private var bird: some View {
        if let at = room.voices.firstIndex(where: \.isChosen) {
            GeometryReader { space in
                SittingBird(place: at, room: room, voice: room.voices[at])
                    .offset(x: min(space.size.width / 2 + 380, space.size.width - 50), y: Double(at + 1) * high - 25)
                    .animation(isStill ? nil : .timingCurve(0.3, 0.9, 0.35, 1, duration: 0.62), value: at)
            }
            .allowsHitTesting(false)
            .accessibilityHidden(true)
        }
    }

    private func one(_ voice: Voice) -> some View {
        let isPlaying = room.playing?.id == voice.id
        return HStack(spacing: 20) {
            Button { room.hear(voice) } label: {
                Image(systemName: isPlaying ? "stop.fill" : "play.fill").font(.system(size: 16, weight: .semibold)).contentTransition(.symbolEffect(.replace)).offset(x: isPlaying ? 0 : 1.5)
                    .foregroundStyle(isPlaying ? Ink.onBlue : Ink.text).frame(width: 46, height: 46).background(isPlaying ? AnyShapeStyle(Ink.blue) : AnyShapeStyle(Ink.fill), in: Circle()).contentShape(Circle())
                    .overlay { if room.loading == voice.id { ProgressView().controlSize(.small) } }
            }
            .buttonStyle(.plain)
            .disabled(room.isCallOn)
            .opacity(room.isCallOn ? 0.4 : 1)
            .accessibilityHidden(true)
            VStack(alignment: .leading, spacing: 1) {
                if renamed == voice.id {
                    TextField("", text: $name).textFieldStyle(.plain).title(25).foregroundStyle(Ink.text).focused($isNaming).onSubmit { finishNaming(voice) }.onExitCommand { renamed = nil }
                        .onChange(of: isNaming) { _, now in if !now { finishNaming(voice) } }
                        .overlay(alignment: .bottom) { Rectangle().fill(Ink.blue).frame(height: 1.5) }
                        .accessibilityLabel("The name of this voice")
                } else {
                    Text(voice.name).title(25).foregroundStyle(voice.isChosen || isPlaying ? Ink.text : Ink.soft).lineLimit(1)
                }
                line(voice, isPlaying: isPlaying)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            HStack(spacing: 10) {
                if voice.isChosen { Text("Speaks for you").words(15, .semibold).foregroundStyle(Ink.blue).frame(height: 38).transition(.blurReplace) } else {
                    Button("Use \(voice.name)") { room.choose(voice.id) }.buttonStyle(Key(kind: .second)).transition(.blurReplace)
                }
                if voice.isOwn { more(voice) }
            }
            .fixedSize()
            .moves(Motion.snappy, voice.isChosen)
        }
        .padding(.top, 6)
        .column()
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("\(voice.name). \(voice.line)\(voice.isChosen ? " Speaks for you." : "")")
        .accessibilityAction(named: isPlaying ? "Stop" : "Hear \(voice.name)") { room.hear(voice) }
        .accessibilityAction(named: "Use \(voice.name)") { room.choose(voice.id) }
        .accessibilityAction(named: voice.isOwn ? "Record again" : "Hear \(voice.name) again") { if voice.isOwn { room.startOwn(replaces: voice) } else { room.hear(voice) } }
    }

    /// The words it says take the place of its line, one after the other.
    private func line(_ voice: Voice, isPlaying: Bool) -> some View {
        Group {
            if isPlaying, let playing = room.playing { Text(playing.words.prefix(playing.out).joined(separator: " ") + " ").foregroundStyle(Ink.text) } else { Text(voice.isOwn && needsAPlan ? "Needs a plan" : voice.line).foregroundStyle(Ink.soft) }
        }
        .words(15.5)
        .lineLimit(1)
        .truncationMode(isPlaying ? .head : .tail)
    }

    private func more(_ voice: Voice) -> some View {
        Menu {
            Button("Rename") {
                name = voice.name
                renamed = voice.id
                isNaming = true
            }
            Button("Record again") { room.startOwn(replaces: voice) }.disabled(room.isCallOn)
            Divider()
            Button("Delete", role: .destructive) { room.delete(voice) }
        } label: { Image(systemName: "ellipsis") }
            .menuStyle(.button)
            .buttonStyle(RoundKey())
            .menuIndicator(.hidden)
            .fixedSize()
            .accessibilityLabel("More for \(voice.name)")
    }

    private func finishNaming(_ voice: Voice) {
        guard renamed == voice.id else { return }
        renamed = nil
        room.rename(voice, to: name)
    }

    private var needsAPlan: Bool { desk.gear.account?.needsAPlanForAVoice ?? false }

    private var ownRow: some View {
        let hasOwn = room.voices.contains(where: \.isOwn)
        return HStack(spacing: 20) {
            Image(systemName: "mic").font(.system(size: 17, weight: .medium)).foregroundStyle(Ink.soft).frame(width: 46, height: 46).overlay { Circle().strokeBorder(Ink.strongFill, lineWidth: 1.5) }.accessibilityHidden(true)
            VStack(alignment: .leading, spacing: 1) {
                Text(hasOwn ? "One more voice" : "Your own voice").title(25).foregroundStyle(Ink.text)
                Text(needsAPlan ? "Needs a plan" : room.whyNoOwn ?? "Read half a page out loud. It takes a minute.").words(15.5).foregroundStyle(Ink.soft).lineLimit(2)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            if needsAPlan { Button("See the plans") { desk.showPlans() }.buttonStyle(Key(kind: .second)) } else if room.mayMakeOne { Button("Make it") { room.startOwn() }.buttonStyle(Key()).disabled(room.isCallOn) }
        }
        .padding(.top, 6)
        .column()
    }
}

/// The lower edge of a voice, from one side of the window to the other.
private struct Wire: View {
    let room: VoiceRoom
    let voice: Voice
    @State private var isNear: Date?

    var body: some View {
        PhoneLine(isBlue: voice.isChosen, swing: Swing(of: voice.id), isMoving: room.playing?.id == voice.id) { [room, voice] _ in
            Hum(bluebox: room.levels[voice.id] ?? 0, pluck: room.plucks[voice.id])
        }
        .id(voice.id)
    }
}

/// It hops over to the new voice and lands with a little squash.
private struct SittingBird: View {
    let place: Int
    let room: VoiceRoom
    let voice: Voice
    @Environment(\.accessibilityReduceMotion) private var isStill

    var body: some View {
        TimelineView(.animation(minimumInterval: 1 / 60, paused: room.playing?.id != voice.id || isStill)) { line in
            let level = room.levels[voice.id] ?? 0
            Bird()
                .fill(Ink.text)
                .frame(width: 32, height: 23)
                .offset(y: isStill ? 0 : level * 7 * sin(line.date.timeIntervalSinceReferenceDate * 11))
        }
        .keyframeAnimator(initialValue: Hop(), trigger: isStill ? 0 : place) { view, hop in
            view.scaleEffect(x: 1, y: hop.tall, anchor: .bottom).rotationEffect(.degrees(hop.turn)).offset(x: hop.x, y: hop.y)
        } keyframes: { _ in
            KeyframeTrack(\.y) { CubicKeyframe(-26, duration: 0.28); CubicKeyframe(0, duration: 0.27); LinearKeyframe(0, duration: 0.07) }
            KeyframeTrack(\.x) { CubicKeyframe(20, duration: 0.28); CubicKeyframe(0, duration: 0.27) }
            KeyframeTrack(\.turn) { CubicKeyframe(14, duration: 0.28); CubicKeyframe(0, duration: 0.27) }
            KeyframeTrack(\.tall) { CubicKeyframe(1.1, duration: 0.28); CubicKeyframe(0.86, duration: 0.27); SpringKeyframe(1, duration: 0.2) }
        }
    }

    private struct Hop {
        var x = 0.0
        var y = 0.0
        var turn = 0.0
        var tall = 1.0
    }
}
