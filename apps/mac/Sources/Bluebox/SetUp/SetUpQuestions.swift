// spec/mac/index.md, "Story: Get this Mac ready without Terminal"
import BlueboxKit
import SwiftUI

struct SetUpPasswordQuestion: View {
    var letters = 0
    var glow = 0.0

    var body: some View {
        SetUpPane(width: 400, radius: 30) {
            VStack(alignment: .leading, spacing: 0) {
                HStack(alignment: .top, spacing: 16) {
                    SetUpAppIcon(side: 50)
                    VStack(alignment: .leading, spacing: 5) {
                        Text("Bluebox wants to make changes.").setUpSmall(18, .semibold).foregroundStyle(SetUpInk.text)
                        Text("Enter your password to allow this.").setUpSmall(16.5).foregroundStyle(SetUpInk.paneSoft)
                    }
                    .fixedSize(horizontal: false, vertical: true)
                }
                field { Text("Ann").setUpSmall(17).foregroundStyle(SetUpInk.text) }.padding(.top, 20)
                field {
                    HStack(spacing: 7) {
                        ForEach(0..<letters, id: \.self) { _ in Circle().fill(SetUpInk.text).frame(width: 9, height: 9) }
                        Capsule().fill(SetUpInk.blue).frame(width: 2, height: 20)
                    }
                }
                .padding(.top, 9)
                HStack(spacing: 10) {
                    SetUpKeyPicture(words: "Cancel")
                    SetUpKeyPicture(words: "OK", isBlue: true, glow: glow)
                }
                .padding(.top, 20)
            }
            .padding(24)
        }
    }

    private func field(@ViewBuilder _ content: () -> some View) -> some View {
        content().padding(.horizontal, 14).frame(maxWidth: .infinity, minHeight: 42, alignment: .leading).background { RoundedRectangle(cornerRadius: 12, style: .continuous).fill(SetUpInk.paneFill) }
    }
}

struct SetUpAllowQuestion: View {
    var glow = 0.0

    static let why = "Bluebox listens to your calls so it can answer. It keeps the words, not the sound."

    var body: some View {
        SetUpPane(width: 400, radius: 30) {
            VStack(alignment: .leading, spacing: 0) {
                HStack(alignment: .top, spacing: 16) {
                    SetUpAppIcon(side: 50)
                    VStack(alignment: .leading, spacing: 8) {
                        Text("\u{201C}Bluebox\u{201D} would like access to record your system audio.").setUpSmall(18, .semibold).foregroundStyle(SetUpInk.text)
                        Text(Self.why).setUpSmall(16.5).foregroundStyle(SetUpInk.paneSoft)
                    }
                    .fixedSize(horizontal: false, vertical: true)
                }
                HStack(spacing: 10) {
                    SetUpKeyPicture(words: "Don\u{2019}t Allow")
                    SetUpKeyPicture(words: "Allow", isBlue: true, glow: glow)
                }
                .padding(.top, 24)
            }
            .padding(24)
        }
    }
}

struct SetUpSoundPicture: View {
    let picture: SetUpPicture
    let time: Double
    let hasSound: Bool
    let isQuiet: Bool
    @Environment(\.setUpIsStill) private var isStill

    var body: some View { if picture == .inACall { inACall } else { questions } }

    private var questions: some View {
        let loop = SetUpLoop.at(time, every: 7.4, isStill: isStill, showing: 0.5)
        let second = hasSound ? 1 : isQuiet ? 0 : SetUpMotion.between(loop, 3.2, 3.8) - SetUpMotion.between(loop, 6.8, 7.2)
        let typed = isQuiet ? 0 : isStill ? 7 : min(8, Int(max(0, loop - 0.7) / 0.2))
        let glow = isQuiet ? 0 : SetUpLoop.breath(time)
        return ZStack {
            if second > 0.01 { SetUpAllowQuestion(glow: second > 0.99 ? glow : 0).opacity(second).blur(radius: 8 * (1 - second)).offset(y: 34 * (1 - second)) }
            if second < 0.99 { SetUpPasswordQuestion(letters: typed, glow: second > 0.01 ? 0 : glow).opacity(1 - second).blur(radius: 8 * second).offset(y: -34 * second) }
        }
        .frame(width: SetUpLayout.canvas.width, height: SetUpLayout.canvas.height)
        .opacity(isQuiet ? 0.55 : 1)
    }

    private var inACall: some View {
        Image(systemName: "phone.fill")
            .font(.system(size: 70, weight: .semibold))
            .foregroundStyle(SetUpInk.onBlue)
            .frame(width: 168, height: 168)
            .background { Circle().fill(SetUpInk.blue) }
            .scaleEffect(isStill ? 1 : 1 + 0.03 * SetUpLoop.breath(time, 2.4))
            .frame(width: SetUpLayout.canvas.width, height: SetUpLayout.canvas.height)
    }
}
