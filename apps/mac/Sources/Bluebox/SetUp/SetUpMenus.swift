// spec/mac/index.md, "Story: Get this Mac ready without Terminal"
import BlueboxKit
import SwiftUI

struct SetUpMenuStrip: View {
    let app: String?
    var isAppleLit = false
    var isAppLit = false
    var scale = 1.0

    var body: some View {
        HStack(spacing: 10 * scale) {
            Image(systemName: "apple.logo").font(.system(size: 21 * scale)).foregroundStyle(SetUpInk.text).frame(width: 44 * scale, height: 34 * scale).background { Capsule().fill(SetUpInk.strongFill).opacity(isAppleLit ? 1 : 0) }
            if let app { Text(app).setUpSmall(20 * scale, .bold).foregroundStyle(SetUpInk.text).fixedSize().padding(.horizontal, 13 * scale).frame(height: 34 * scale).background { Capsule().fill(SetUpInk.strongFill).opacity(isAppLit ? 1 : 0) } }
            ForEach([44.0, 52, 40, 60], id: \.self) { SetUpBone(width: $0 * scale, height: 10 * scale).padding(.horizontal, 5 * scale) }
            Spacer(minLength: 0)
        }
        .padding(.horizontal, 14 * scale)
        .frame(height: 48 * scale)
        .background(SetUpInk.pane)
        .overlay(alignment: .bottom) { Rectangle().fill(SetUpInk.hair).frame(height: 1) }
    }
}

struct SetUpMenuDrop: View {
    let rows: [String]
    let lit: Int
    let share: Double
    var scale = 1.0
    var width = 270.0

    var body: some View {
        SetUpPane(width: width * scale, radius: 17 * scale) {
            VStack(spacing: 0) {
                ForEach(Array(rows.enumerated()), id: \.offset) { at, words in
                    let on = at == lit && share > 0.9
                    Text(words)
                        .setUpSmall(19 * scale, at == lit ? .medium : .regular)
                        .foregroundStyle(on ? AnyShapeStyle(SetUpInk.onBlue) : AnyShapeStyle(SetUpInk.text))
                        .padding(.horizontal, 15 * scale)
                        .frame(maxWidth: .infinity, minHeight: 46 * scale, alignment: .leading)
                        .background { RoundedRectangle(cornerRadius: 11 * scale, style: .continuous).fill(SetUpInk.blue).opacity(on ? 1 : 0) }
                }
            }
            .padding(9 * scale)
        }
    }
}

struct SetUpMacSwitchPicture: View {
    let appName: String
    let time: Double
    let isDone: Bool
    @Environment(\.setUpIsStill) private var isStill

    var body: some View {
        let loop = isDone ? 4.5 : SetUpLoop.at(time, every: 6.4, isStill: isStill, showing: 4.5)
        let menu = SetUpMotion.between(loop, 0.8, 1.05)
        let pick = SetUpMotion.between(loop, 1.3, 1.9)
        let page = SetUpMotion.between(loop, 2.3, 2.7)
        let go = SetUpMotion.between(loop, 2.9, 3.6)
        let tick = SetUpMotion.between(loop, 3.8, 4.1)
        ZStack(alignment: .topLeading) {
            SetUpMenuStrip(app: appName, isAppLit: menu > 0.5).frame(width: SetUpLayout.canvas.width)
            SetUpAt(x: 62, y: 54) { SetUpMenuDrop(rows: ["About \(appName)", "Settings\u{2026}", "Hide \(appName)"], lit: 1, share: pick) }.opacity(menu)
            SetUpAt(x: 122, y: 236) {
                SetUpPane(width: 480, height: 270, radius: 22) {
                    VStack(alignment: .leading, spacing: 30) {
                        SetUpDots()
                        HStack(spacing: 15) {
                            RoundedRectangle(cornerRadius: 9, style: .continuous)
                                .fill(tick > 0.4 ? AnyShapeStyle(SetUpInk.blue) : AnyShapeStyle(SetUpInk.strongFill))
                                .overlay { SetUpTick(share: tick).stroke(SetUpInk.onBlue, style: StrokeStyle(lineWidth: 3.4, lineCap: .round, lineJoin: .round)).padding(8) }
                                .frame(width: 34, height: 34)
                            Text("Calls from iPhone").setUpSmall(23, .semibold).foregroundStyle(SetUpInk.text)
                        }
                        SetUpBone(width: 210)
                        SetUpBone(width: 160)
                    }
                    .padding(26)
                }
            }
            .opacity(page)
            if !isDone { SetUpHand(isPressed: (loop > 0.65 && loop < 0.95) || (loop > 2 && loop < 2.3) || (loop > 3.75 && loop < 4.05), side: 38).offset(x: 104 + 60 * pick + 1 * go, y: 26 + 96 * pick + 194 * go).opacity(isStill ? 0 : 1) }
        }
    }
}

struct SetUpRestartPicture: View {
    let time: Double
    @Environment(\.setUpIsStill) private var isStill

    var body: some View {
        let loop = SetUpLoop.at(time, every: 4.6, isStill: isStill, showing: 2.4)
        let menu = SetUpMotion.between(loop, 0.7, 0.95) - SetUpMotion.between(loop, 4.1, 4.4)
        let reach = SetUpMotion.between(loop, 1.1, 2) - SetUpMotion.between(loop, 4.1, 4.5)
        ZStack(alignment: .topLeading) {
            SetUpMenuStrip(app: "Finder", isAppleLit: menu > 0.5).frame(width: SetUpLayout.canvas.width)
            SetUpAt(x: 14, y: 54) {
                SetUpMenuDrop(rows: ["About This Mac", "System Settings\u{2026}", "App Store\u{2026}", "Force Quit\u{2026}", "Sleep", "Restart\u{2026}", "Shut Down\u{2026}"], lit: 5, share: reach, width: 330)
            }
            .opacity(menu)
            SetUpHand(side: 38).offset(x: 38 + 170 * reach, y: 26 + 276 * reach)
        }
    }
}
