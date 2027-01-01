// spec/mac/index.md, "Story: Get this Mac ready without Terminal"
import BlueboxKit
import SwiftUI

struct SetUpBrowserPicture: View {
    let picture: SetUpPicture
    let word: String?
    let time: Double
    let isDone: Bool
    @Environment(\.setUpIsStill) private var isStill

    var body: some View {
        switch picture {
        case .browserAsks: asks
        case .plans: page { plans }
        case .noInternet: noInternet
        default: page { story }
        }
    }

    private var asks: some View {
        VStack(spacing: 34) {
            SetUpAppIcon(side: 112)
            Text(word ?? " ").setUpSmall(64, .bold).kerning(6).foregroundStyle(SetUpInk.text).lineLimit(1).minimumScaleFactor(0.6)
        }
        .padding(.horizontal, 40)
        .frame(width: SetUpLayout.canvas.width, height: SetUpLayout.canvas.height)
    }

    private var noInternet: some View {
        Image(systemName: "wifi.slash")
            .font(.system(size: 104, weight: .medium))
            .foregroundStyle(SetUpInk.faint)
            .opacity(isStill ? 1 : 0.55 + 0.45 * SetUpLoop.breath(time, 2.6))
            .frame(width: SetUpLayout.canvas.width, height: SetUpLayout.canvas.height)
    }

    private func page(@ViewBuilder _ content: () -> some View) -> some View {
        SetUpAt(x: 40, y: 40) {
            SetUpPane(width: 480, height: 460) {
                VStack(spacing: 0) {
                    HStack(spacing: 18) {
                        SetUpDots()
                        Text("blueboxphone.com").setUpSmall(16.5, .medium).foregroundStyle(SetUpInk.paneSoft).frame(maxWidth: .infinity).frame(height: 32).background { Capsule().fill(SetUpInk.paneFill) }
                    }
                    .padding(.horizontal, 20)
                    .frame(height: 58)
                    Rectangle().fill(SetUpInk.hair).frame(height: 1)
                    content().frame(width: 400, height: 357)
                }
            }
        }
    }

    // MARK: Email, code, yes

    private var story: some View {
        let loop = isDone ? 9 : SetUpLoop.at(time, every: 11, isStill: isStill, showing: 1.9)
        let (toCode, toYes) = (SetUpMotion.between(loop, 2.5, 2.9), SetUpMotion.between(loop, 6, 6.4))
        return ZStack {
            form("Your email", typed(loop, "ann@example.com", from: 0.5, isMono: false), "Send code", press(loop, 2.1)).opacity(1 - toCode)
            form("Code from the email", typed(loop, "K7QM-29XD", from: 3.5, isMono: true), "Sign in", press(loop, 5.5)).opacity(toCode - toYes)
            yes(press(loop, 8.4), isDone ? 1 : SetUpMotion.between(loop, 8.7, 9.1)).opacity(toYes)
        }
    }

    private func press(_ loop: Double, _ at: Double) -> Double { SetUpMotion.between(loop, at, at + 0.15) - SetUpMotion.between(loop, at + 0.25, at + 0.4) }

    private func typed(_ loop: Double, _ words: String, from: Double, isMono: Bool) -> some View {
        Text(words.prefix(Int(max(0, loop - from) / 0.085)))
            .font(.system(size: 21, weight: .medium, design: isMono ? .monospaced : .default))
            .foregroundStyle(SetUpInk.text)
            .lineLimit(1)
    }

    private func form(_ label: String, _ typed: some View, _ button: String, _ press: Double) -> some View {
        VStack(alignment: .leading, spacing: 16) {
            Text(label).setUpSmall(20, .semibold).foregroundStyle(SetUpInk.text)
            typed.padding(.horizontal, 18).frame(maxWidth: .infinity, minHeight: 58, maxHeight: 58, alignment: .leading)
                .background { RoundedRectangle(cornerRadius: 14, style: .continuous).fill(SetUpInk.paneFill) }
                .overlay { RoundedRectangle(cornerRadius: 14, style: .continuous).strokeBorder(SetUpInk.blue.opacity(0.8), lineWidth: 2) }
            Text(button).setUpSmall(18, .semibold).foregroundStyle(SetUpInk.onMain).frame(maxWidth: .infinity).frame(height: 52).background { Capsule().fill(SetUpInk.main) }.scaleEffect(1 - 0.05 * press)
        }
        .padding(.bottom, 26)
    }

    private func yes(_ press: Double, _ done: Double) -> some View {
        VStack(spacing: 24) {
            Text("Is this your Mac?").setUpSmall(24, .semibold).foregroundStyle(SetUpInk.text)
            SetUpBone(width: 190, height: 30)
            ZStack {
                Text("Yes, this is my Mac").setUpSmall(18, .semibold).foregroundStyle(SetUpInk.onBlue).frame(width: 260, height: 54).background { Capsule().fill(SetUpInk.blue) }.scaleEffect(1 - 0.05 * press).opacity(1 - done)
                SetUpRoundTick(side: 54, share: done)
            }
        }
        .padding(.bottom, 26)
    }

    // MARK: Plans

    private var plans: some View {
        let loop = SetUpLoop.at(time, every: 4.4, isStill: isStill, showing: 2)
        let pick = isDone ? 1 : SetUpMotion.between(loop, 1, 1.3) - SetUpMotion.between(loop, 4, 4.3)
        return VStack(spacing: 14) {
            ForEach(Array(["Starter", "Creator", "Studio"].enumerated()), id: \.offset) { at, name in
                HStack(spacing: 16) {
                    ZStack {
                        Circle().strokeBorder(SetUpInk.faint, lineWidth: 2).opacity(at == 0 ? 1 - pick : 1)
                        SetUpRoundTick(side: 28, share: at == 0 ? pick : 0)
                    }
                    .frame(width: 28, height: 28)
                    Text(name).setUpSmall(21, .semibold).foregroundStyle(SetUpInk.text)
                    Spacer()
                    SetUpBone(width: 76, height: 12)
                }
                .padding(.horizontal, 22)
                .frame(height: 86)
                .background { RoundedRectangle(cornerRadius: 18, style: .continuous).fill(SetUpInk.paneFill) }
                .overlay { if at == 0 { RoundedRectangle(cornerRadius: 18, style: .continuous).strokeBorder(SetUpInk.blue, lineWidth: 2.5).opacity(pick) } }
            }
        }
        .frame(width: 416)
    }
}
