// spec/mac/index.md, "Story: Get this Mac ready without Terminal"
import BlueboxKit
import SwiftUI

struct SetUpListRow: View {
    var name: String?
    var bone = 90.0
    var on = 0.0
    var glow = 0.0
    var scale = 1.0

    var body: some View {
        HStack(spacing: 13 * scale) {
            if let name {
                SetUpAppIcon(side: 30 * scale)
                Text(name).setUpSmall(18 * scale, .semibold).foregroundStyle(SetUpInk.text)
            } else {
                RoundedRectangle(cornerRadius: 8 * scale, style: .continuous).fill(SetUpInk.bone).frame(width: 30 * scale, height: 30 * scale)
                SetUpBone(width: bone * scale, height: 10 * scale)
            }
            Spacer(minLength: 0)
            SetUpSwitch(on: on, high: 26 * scale).opacity(name == nil ? 0.45 : 1)
        }
        .padding(.horizontal, 15 * scale)
        .frame(height: 56 * scale)
        .background { RoundedRectangle(cornerRadius: 13 * scale, style: .continuous).fill(SetUpInk.blue).opacity(0.18 * glow) }
    }
}

struct SetUpListPane<Rows: View>: View {
    let title: String
    var plus = 0.0
    var summary = SetUpPressingPicture.summary
    @ViewBuilder let rows: Rows

    var body: some View {
        SetUpPane(width: 370, height: 440, radius: 22) {
            VStack(alignment: .leading, spacing: 0) {
                Text(title).setUpSmall(20, .semibold).foregroundStyle(SetUpInk.text).lineLimit(2).fixedSize(horizontal: false, vertical: true)
                Text(summary).setUpSmall(16.5).foregroundStyle(SetUpInk.paneSoft).fixedSize(horizontal: false, vertical: true).padding(.top, 8)
                VStack(spacing: 0) {
                    rows.frame(maxHeight: .infinity, alignment: .top)
                    HStack(spacing: 18) {
                        Image(systemName: "plus").foregroundStyle(plus > 0.5 ? AnyShapeStyle(SetUpInk.onBlue) : AnyShapeStyle(SetUpInk.paneSoft)).frame(width: 34, height: 28).background { Capsule().fill(SetUpInk.blue).opacity(plus) }
                        Image(systemName: "minus").foregroundStyle(SetUpInk.paneSoft)
                        Spacer()
                    }
                    .font(.system(size: 17, weight: .semibold))
                    .padding(.horizontal, 12)
                    .frame(height: 46)
                    .overlay(alignment: .top) { Rectangle().fill(SetUpInk.hair).frame(height: 1) }
                }
                .background { RoundedRectangle(cornerRadius: 15, style: .continuous).fill(SetUpInk.paneFill) }
                .frame(height: 262)
                .padding(.top, 14)
            }
            .padding(20)
        }
    }
}

struct SetUpPressingPicture: View {
    let way: SetUpWay
    let time: Double
    let isDone: Bool
    @Environment(\.setUpIsStill) private var isStill

    static let summary = "Allow the applications below to control your computer."
    static let noItems = "No Items"

    var body: some View {
        switch way.pressing {
        case .pull: pull
        case .threeApps: threeApps
        case .plus: plus
        }
    }

    private var pull: some View {
        let loop = isDone ? 4.4 : SetUpLoop.at(time, every: 6.2, isStill: isStill, showing: 1.35)
        let away = isDone ? 0 : SetUpMotion.between(loop, 5.7, 6.2)
        let lift = SetUpMotion.between(loop, 0.7, 0.95)
        let flight = SetUpMotion.between(loop, 1, 2.1)
        let landed = SetUpMotion.between(loop, 2.15, 2.4)
        let finger = SetUpMotion.between(loop, 2.5, 2.75) - SetUpMotion.between(loop, 3.4, 3.6)
        let on = SetUpMotion.between(loop, 3.55, 3.85)
        let home = SetUpLayout.draggedIcon
        let x = home.minX - (home.minX - 60) * flight
        let y = home.minY + (188 - home.minY) * flight - 60 * sin(.pi * flight)
        return ZStack(alignment: .topLeading) {
            SetUpAt(x: 26, y: 34) {
                SetUpListPane(title: way.listName) {
                    ZStack(alignment: .top) {
                        Text(Self.noItems).setUpSmall(17).foregroundStyle(SetUpInk.paneSoft).frame(maxWidth: .infinity, maxHeight: .infinity).opacity(1 - landed)
                        SetUpListRow(name: "Bluebox", on: on, glow: max(0, landed - SetUpMotion.between(loop, 2.8, 3.2))).opacity(landed)
                    }
                    .overlay { RoundedRectangle(cornerRadius: 15, style: .continuous).strokeBorder(SetUpInk.blue, lineWidth: 2.5).opacity(max(0, SetUpMotion.between(loop, 1.5, 1.8) - landed)) }
                }
            }
            VStack(spacing: 16) {
                SetUpAppIcon(side: home.width).opacity(lift > 0.01 && !isDone ? 0.22 + 0.78 * away : 1).scaleEffect(1 + 0.03 * SetUpLoop.breath(time, 2.4))
                Text("That's me.").setUpSmall(17, .medium).foregroundStyle(SetUpInk.paneSoft).fixedSize()
            }
            .frame(width: home.width)
            .offset(x: home.minX, y: home.minY)
            if lift > 0.01, landed < 0.99, !isDone {
                SetUpAppIcon(side: home.width - 50 * flight).shadow(color: .black.opacity(0.35), radius: 14 * lift, y: 9 * lift).offset(x: x, y: y).opacity(1 - landed)
                SetUpHand(isPressed: true, side: 36).offset(x: x + 52 - 24 * flight, y: y + 54 - 26 * flight).opacity(1 - landed)
            }
            if finger > 0.01 {
                Image(systemName: "touchid").font(.system(size: 48, weight: .regular)).foregroundStyle(SetUpInk.blue).frame(width: 96, height: 96).background { Circle().fill(SetUpInk.pane).setUpShadow(0.8) }
                    .scaleEffect(0.9 + 0.1 * finger)
                    .offset(x: 163, y: 226)
                    .opacity(finger)
            }
        }
        .opacity(1 - away * 0.9)
    }

    private var threeApps: some View {
        let loop = isDone ? 5 : SetUpLoop.at(time, every: 6.4, isStill: isStill, showing: 5)
        return SetUpPane(width: 480, radius: 26) {
            VStack(alignment: .leading, spacing: 0) {
                HStack(spacing: 16) {
                    SetUpAppIcon(side: 46)
                    Text("May Bluebox press buttons here?").setUpSmall(20, .semibold).foregroundStyle(SetUpInk.text)
                }
                .padding(.bottom, 18)
                ForEach(Array(["Notification Center", "Phone", "FaceTime"].enumerated()), id: \.offset) { at, name in
                    let on = SetUpMotion.between(loop, 0.9 + Double(at) * 1.3, 1.2 + Double(at) * 1.3)
                    HStack {
                        Text(name).setUpSmall(18).foregroundStyle(SetUpInk.text)
                        Spacer()
                        ZStack(alignment: .trailing) {
                            Text("Ask First").setUpSmall(17, .medium).foregroundStyle(SetUpInk.paneSoft).opacity(1 - on)
                            HStack(spacing: 9) {
                                Text("At Any Time").setUpSmall(17, .semibold).foregroundStyle(SetUpInk.text)
                                SetUpRoundTick(side: 24, share: on)
                            }
                            .opacity(on)
                        }
                    }
                    .frame(height: 66)
                    .overlay(alignment: .top) { Rectangle().fill(SetUpInk.hair).frame(height: 1) }
                }
            }
            .padding(26)
        }
        .frame(width: SetUpLayout.canvas.width, height: SetUpLayout.canvas.height)
    }

    private var plus: some View {
        let loop = isDone ? 4 : SetUpLoop.at(time, every: 5.4, isStill: isStill, showing: 1.5)
        let pressed = SetUpMotion.between(loop, 1.3, 1.5) - SetUpMotion.between(loop, 2, 2.3)
        let reach = SetUpMotion.between(loop, 0.4, 1.2)
        return ZStack(alignment: .topLeading) {
            SetUpAt(x: 95, y: 26) {
                SetUpListPane(title: way.listName, plus: pressed) {
                    SetUpListRow(name: "Bluebox", on: SetUpMotion.between(loop, 3.2, 3.5), glow: SetUpMotion.between(loop, 2.3, 2.6) - SetUpMotion.between(loop, 3.6, 4)).opacity(SetUpMotion.between(loop, 2.3, 2.6))
                }
            }
            SetUpHand(isPressed: pressed > 0.5, side: 38).offset(x: 400 - 254 * reach, y: 300 + 82 * reach).opacity(1 - SetUpMotion.between(loop, 2.1, 2.4))
        }
    }
}

struct SetUpHearingPicture: View {
    let time: Double
    let isDone: Bool
    @Environment(\.setUpIsStill) private var isStill

    var body: some View {
        let loop = isDone ? 3 : SetUpLoop.at(time, every: 4.6, isStill: isStill, showing: 1.2)
        let reach = SetUpMotion.between(loop, 0.5, 1.4)
        let on = SetUpMotion.between(loop, 1.55, 1.85) - (isDone ? 0 : SetUpMotion.between(loop, 4.25, 4.55))
        ZStack(alignment: .topLeading) {
            SetUpAt(x: 50, y: -60) {
                SetUpPane(width: 460, height: 470, radius: 22) {
                    VStack(alignment: .leading, spacing: 0) {
                        section {
                            SetUpListRow(bone: 130, on: 1)
                            SetUpListRow(bone: 96)
                        }
                        Text("System Audio Recording Only").setUpSmall(20, .semibold).foregroundStyle(SetUpInk.text).padding(.top, 34)
                        Text("Allow the applications below to access and record your system audio.").setUpSmall(16.5).foregroundStyle(SetUpInk.paneSoft).fixedSize(horizontal: false, vertical: true).padding(.top, 7)
                        section {
                            SetUpListRow(name: "Bluebox", on: on, glow: isDone ? 0 : 0.5 + 0.5 * SetUpLoop.breath(time), scale: 1.12)
                            SetUpListRow(bone: 90)
                        }
                        .padding(.top, 18)
                    }
                    .padding(26)
                }
            }
            if !isDone { SetUpHand(isPressed: loop > 1.5 && loop < 1.85, side: 38).offset(x: 340 + 98 * reach, y: 400 - 102 * reach) }
        }
    }

    private func section(@ViewBuilder _ rows: () -> some View) -> some View {
        VStack(spacing: 0) { rows() }.background { RoundedRectangle(cornerRadius: 15, style: .continuous).fill(SetUpInk.paneFill) }
    }
}
