// spec/cloud/voices.md, "Story: Speak with my own copied voice"
import AppKit
import BlueboxKit
import SwiftUI

/// Read, hear, done. The bar at the bottom carries the one thing to do.
struct OwnVoice: View {
    let desk: Desk
    let own: VoiceRoom.Own
    let size: CGSize
    @State private var pluck: Date?

    private var room: VoiceRoom { desk.voices }
    private var isLow: Bool { size.height < 720 }

    var body: some View {
        ZStack(alignment: .bottom) {
            ScrollView {
                VStack(alignment: .leading, spacing: 0) {
                    Head(headline: headline).column()
                    PhoneLine(reach: reach, isBlue: true, isMoving: own.isOn) { [room, own] _ in
                        if case let .hear(voice) = own.step { Hum(bluebox: room.levels[voice.id] ?? 0, pluck: pluck) } else { Hum(bluebox: room.earLevel, pluck: pluck) }
                    }
                    .padding(.top, -10)
                    .padding(.bottom, -27)
                    page.column()
                }
                .padding(.top, isLow ? 80 : 98)
                .padding(.bottom, 150)
            }
            .scrollIndicators(.never)
            .softEdges(top: 24, bottom: 82)
            bar.column().padding(.bottom, 24)
        }
        .onChange(of: own.step) { pluck = .now }
    }

    private var reach: Double {
        switch own.step {
        case .read: own.isOn ? 0.333 + 0.333 * Double(own.out) / Double(max(1, own.page?.count ?? 1)) : 0.333
        case .finger: 0.667
        case .hear: 1
        }
    }

    private var headline: Headline {
        if room.isCallOn, own.step != .finger { return Headline("After the call.", "Your microphone belongs to the call right now.") }
        return switch (own.step, own.trouble) {
        case let (.read, .notHeard(words)): Headline("I didn't catch all of it.", words)
        case (.read, .earIsOff): Headline("I can't hear you.", "The microphone is switched off for Bluebox.")
        case let (.read, .noAnswer(words)): Headline("That didn't work.", words)
        case (.read, nil): Headline("Read this out loud.", "Like you talk to a friend, not like you talk to a computer.")
        case (.finger, _): Headline("Got it.", "Your finger on the key is the yes. Then I need a moment to learn how you talk.")
        case (.hear, _): Headline("Hear yourself.", "A computer says this, in your voice.")
        }
    }

    // MARK: The page

    @ViewBuilder private var page: some View {
        if case .hear = own.step {
            let words = room.playing.map { $0.words.prefix($0.out).joined(separator: " ") }
            Group {
                Text("\(words ?? "Hi, it's me. I never said this out loud. I just typed it.")”").title(38).lineSpacing(6).fixedSize(horizontal: false, vertical: true).hangingQuote { Text("“").title(38) }.foregroundStyle(own.isOn || own.hasHeard ? Ink.text : Ink.soft)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(.top, 34)
        } else if let page = own.page {
            VStack(alignment: .leading, spacing: 15) {
                ForEach(Array(page.parts.enumerated()), id: \.offset) { at, part in
                    let before = page.parts.prefix(at).reduce(0) { $0 + $1.split(separator: " ").count }
                    Lit(words: part, out: own.isOn || own.step == .finger ? own.out - before : nil, marksTheKeys: at == 0 && isNotHeard)
                        .words(isLow ? 20 : 22)
                        .lineSpacing(isLow ? 6 : 7)
                        .fixedSize(horizontal: false, vertical: true)
                }
            }
            .padding(.top, 14)
            .opacity(own.step == .finger ? 0.4 : 1)
            .moves(Motion.still, own.step)
        } else if own.trouble == nil {
            ProgressView().controlSize(.small).padding(.top, 40)
        }
    }

    private var isNotHeard: Bool { if case .notHeard = own.trouble { true } else { false } }

    // MARK: The bar

    private var bar: some View {
        HStack(spacing: 14) {
            switch own.step {
            case .read:
                Image(systemName: own.isOn ? "mic.fill" : "mic").font(.system(size: 17, weight: .medium)).foregroundStyle(own.isOn ? Ink.blue : Ink.soft).frame(width: 30).accessibilityHidden(true)
                Text(own.isOn ? (own.out >= (own.page?.count ?? .max) ? "That was all of it." : "I'm listening.") : "Only your own voice, and only if you are 18 or older.").words(16).foregroundStyle(Ink.soft).lineLimit(2).frame(maxWidth: .infinity, alignment: .leading)
                if own.isOn {
                    Text(clockWords(own.seconds)).words(15).monospacedDigit().foregroundStyle(Ink.soft)
                    Button("Start over") { room.stopReading() }.buttonStyle(QuietKey())
                    Button("Done") { room.finishReading() }.buttonStyle(Key(high: 40)).disabled(!room.mayFinishReading)
                } else {
                    Button("Not now") { room.leaveOwn() }.buttonStyle(QuietKey())
                    if own.trouble == .earIsOff { Button("Open the list") { openMicrophones() }.buttonStyle(Key(high: 40)) } else { Button("Start reading") { room.startReading() }.buttonStyle(Key(high: 40)).disabled(own.page == nil && own.trouble == nil || room.isCallOn) }
                }
            case .finger:
                Keypad(life: .looks)
                Text("One moment. I'm learning how you talk.").words(16).foregroundStyle(Ink.soft).frame(maxWidth: .infinity, alignment: .leading)
            case .hear:
                Button { room.hearOwn() } label: { Image(systemName: own.isOn ? "stop.fill" : "play.fill").font(.system(size: 15, weight: .semibold)).foregroundStyle(Ink.onBlue).frame(width: 40, height: 40).background(Ink.blue, in: Circle()) }
                    .buttonStyle(.plain).padding(.leading, -6).accessibilityLabel(own.isOn ? "Stop" : "Hear yourself")
                Text(own.hasHeard ? "Is that you?" : "You never said this. Press play.").words(16).foregroundStyle(Ink.soft).frame(maxWidth: .infinity, alignment: .leading)
                Button("Read it again") { room.readAgain() }.buttonStyle(QuietKey()).disabled(room.isCallOn)
                Button("That's me") { room.keepOwn() }.buttonStyle(Key(kind: own.hasHeard ? .main : .second, high: 40))
            }
        }
        .padding(.leading, 17)
        .padding(.trailing, 12)
        .frame(minHeight: 64)
        .glass(in: RoundedRectangle(cornerRadius: 32))
        .moves(Motion.snappy, own.step)
        .moves(Motion.snappy, own.isOn)
    }

    private func openMicrophones() {
        if let page = URL(string: "x-apple.systempreferences:com.apple.preference.security?Privacy_Microphone") { NSWorkspace.shared.open(page) }
    }
}

/// The words light up as they are read.
private struct Lit: View {
    let words: String
    /// Nil: nobody reads yet, so all of them are clear.
    let out: Int?
    let marksTheKeys: Bool
    @Environment(\.colorScheme) private var scheme

    var body: some View { Text(lit) }

    private var lit: AttributedString {
        var text = AttributedString()
        let parts = words.split(separator: " ")
        for (at, word) in parts.enumerated() {
            var one = AttributedString(at == 0 ? String(word) : " \(word)")
            one.foregroundColor = marksTheKeys && at >= parts.count - 3 ? Ink.blue.of(scheme) : Ink.text.of(scheme).opacity(out.map { at < $0 ? 1 : 0.36 } ?? 0.92)
            text += one
        }
        return text
    }
}
