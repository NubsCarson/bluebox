// spec/mac/index.md, "Story: Get this Mac ready without Terminal"
import BlueboxKit
import SwiftUI

struct SetUpPhonePicture: View {
    let show: SetUpPhoneShow
    let macName: String
    let now: Double
    let isDone: Bool
    var press: (SetUpPress) -> Void = { _ in }
    @Environment(\.setUpIsStill) private var isStill

    private static let wide = 304.0
    private static let high = 366.0
    private static let rowHigh = 46.0

    private var at: SetUpPhoneShow.Now {
        if isDone { return SetUpPhoneShow.Now(page: SetUpPhoneShow.pages - 1, time: SetUpPhoneShow.each) }
        let now = show.now(at: now)
        return isStill ? SetUpPhoneShow.Now(page: now.page, time: 2.2) : now
    }

    var body: some View {
        let at = at
        ZStack(alignment: .topLeading) {
            phone(at).offset(x: (SetUpLayout.canvas.width - Self.wide - 18) / 2, y: 26).contentShape(Rectangle()).onTapGesture { press(.nextPage) }
            caption(at)
        }
    }

    // MARK: What to tap now

    private func caption(_ at: SetUpPhoneShow.Now) -> some View {
        HStack(spacing: 10) {
            turn("chevron.left", "The step before", .earlierPage, isOff: at.page == 0)
            VStack(spacing: 11) {
                SetUpRich.text(SetUpWords.phoneLine(at.page, macName: macName), weight: .bold)
                    .setUpSmall(18, .medium)
                    .foregroundStyle(SetUpInk.soft)
                    .multilineTextAlignment(.center)
                    .fixedSize(horizontal: false, vertical: true)
                    .setUpMark("tap now")
                HStack(spacing: 8) {
                    ForEach(0..<SetUpPhoneShow.pages, id: \.self) { page in
                        Capsule().fill(page == at.page ? AnyShapeStyle(SetUpInk.blue) : AnyShapeStyle(SetUpInk.strongFill)).frame(width: page == at.page ? 22 : 8, height: 8)
                    }
                }
                .accessibilityHidden(true)
            }
            .frame(maxWidth: .infinity)
            turn("chevron.right", "The next step", .nextPage, isOff: at.page == SetUpPhoneShow.pages - 1)
        }
        .padding(.horizontal, 20)
        .frame(width: SetUpLayout.canvas.width, height: 92)
        .background(SetUpInk.plate)
        .overlay(alignment: .top) { Rectangle().fill(SetUpInk.hair).frame(height: 1) }
        .offset(y: SetUpLayout.canvas.height - 92)
    }

    private func turn(_ sign: String, _ words: String, _ press: SetUpPress, isOff: Bool) -> some View {
        Button { self.press(press) } label: { Image(systemName: sign).font(.system(size: 17, weight: .semibold)) }
            .buttonStyle(SetUpRoundKey())
            .disabled(isOff || isDone)
            .accessibilityLabel(words)
            .setUpMark(words, .button)
    }

    // MARK: The iPhone

    private func phone(_ at: SetUpPhoneShow.Now) -> some View {
        let push = at.page == 0 || at.page == 4 || isStill ? 1 : SetUpSpring.smooth.value(after: at.time)
        let form = UnevenRoundedRectangle(topLeadingRadius: 52, topTrailingRadius: 52, style: .continuous)
        return ZStack(alignment: .topLeading) {
            if push < 0.995 { page(at.page - 1, 9).offset(x: -90 * push).overlay { Color.black.opacity(0.12 * push) } }
            page(at.page, at.time).offset(x: Self.wide * (1 - push))
            Capsule().fill(.black).frame(width: 84, height: 24).offset(x: (Self.wide - 84) / 2, y: 13)
            finger(at)
        }
        .frame(width: Self.wide, height: Self.high, alignment: .topLeading)
        .clipShape(UnevenRoundedRectangle(topLeadingRadius: 44, topTrailingRadius: 44, style: .continuous))
        .padding([.top, .horizontal], 9)
        .background { form.fill(SetUpInk(Color(white: 0.1), Color(white: 0.02))).setUpShadow(0.7) }
        .overlay { form.strokeBorder(SetUpInk(.black.opacity(0.3), .white.opacity(0.28)), lineWidth: 1.5) }
    }

    private static let touched: [(x: Double, y: Double)] = [(236, 283), (236, 239), (262, 185), (251, 146), (251, 216)]

    @ViewBuilder private func finger(_ at: SetUpPhoneShow.Now) -> some View {
        if at.time < SetUpPhoneShow.each, !isDone, !isStill {
            let place = Self.touched[at.page]
            let hasScroll = at.page < 2
            let swipe = hasScroll ? SetUpMotion.between(at.time, 0.4, 0.95) - SetUpMotion.between(at.time, 1.05, 1.1) + SetUpMotion.between(at.time, 1.15, 1.7) : 0
            let come = SetUpMotion.between(at.time, hasScroll ? 1.8 : 0.5, hasScroll ? 2.3 : 1.2)
            let press = SetUpMotion.between(at.time, 2.6, 2.76) - SetUpMotion.between(at.time, 2.84, 3.05)
            let shows = hasScroll ? SetUpMotion.between(at.time, 0.2, 0.4) : come
            SetUpFinger(press: hasScroll && at.time < 1.75 ? 0.6 : press)
                .position(x: hasScroll ? 150 + (place.x - 150) * come : place.x, y: hasScroll && at.time < 1.8 ? 310 - 150 * swipe : (hasScroll ? 160 : place.y + 80) + ((hasScroll ? place.y - 160 : -80) * come))
                .opacity(shows * (1 - (hasScroll ? SetUpMotion.between(at.time, 0.98, 1.05) - SetUpMotion.between(at.time, 1.12, 1.2) : 0)) - SetUpMotion.between(at.time, 3.2, 3.5))
        }
    }

    private func scroll(_ time: Double, _ far: Double) -> Double {
        isStill ? far : far * 0.5 * (SetUpMotion.between(time, 0.4, 1.0) + SetUpMotion.between(time, 1.15, 1.75))
    }

    @ViewBuilder private func page(_ page: Int, _ time: Double) -> some View {
        let isLit = time > 2.68 && time < SetUpPhoneShow.each + 0.2
        ZStack(alignment: .topLeading) {
            switch page {
            case 0: settings(isLit).offset(y: -scroll(time, 510))
            case 1: apps(isLit).offset(y: -scroll(time, 360))
            case 2:
                VStack(alignment: .leading, spacing: 14) {
                    title("Phone")
                    card { row(bone: 96, hasIcon: false); row("Calls on Other Devices", isLit: isLit); row(bone: 130, hasIcon: false); row(bone: 80, hasIcon: false) }
                }
            default:
                let allowed = page == 4 ? 1 : SetUpMotion.between(time, 2.72, 2.94)
                let on = page == 4 ? SetUpMotion.between(time, 2.72, 2.94) : 0
                VStack(alignment: .leading, spacing: 14) {
                    title("Other Devices")
                    card { toggle("Allow Calls on\nOther Devices", allowed, high: 60) }
                    card { toggle(macName, on, high: 52); toggle(nil, 1, high: 52) }.opacity(allowed)
                }
            }
        }
        .padding(.horizontal, 14)
        .frame(width: Self.wide, height: Self.high, alignment: .topLeading)
        .clipped()
        .background { Rectangle().fill(SetUpInk(Color(red: 0.95, green: 0.95, blue: 0.97), Color(white: 0.055))) }
    }

    private func settings(_ isLit: Bool) -> some View {
        VStack(alignment: .leading, spacing: 14) {
            title("Settings", hasBack: false)
            card { row(bone: 60); row(bone: 90); row(bone: 74); row(bone: 52) }
            card { row(bone: 70); row(bone: 100); row(bone: 84); row(bone: 62); row(bone: 94) }
            card { row(bone: 80); row(bone: 56) }
            card { row(bone: 98); row(bone: 66) }
            card { row("Apps", icon: "square.grid.2x2.fill", isLit: isLit) }
        }
    }

    private func apps(_ isLit: Bool) -> some View {
        VStack(alignment: .leading, spacing: 14) {
            title("Apps")
            card {
                ForEach(Array([54.0, 82, 66, 48, 90, 72, 58, 86, 64, 76].enumerated()), id: \.offset) { row(bone: $1) }
                row("Phone", icon: "phone.fill", isLit: isLit)
                row(bone: 70)
                row(bone: 52)
                row(bone: 88)
            }
        }
    }

    private func title(_ words: String, hasBack: Bool = true) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            Image(systemName: "chevron.left").font(.system(size: 16, weight: .semibold)).foregroundStyle(SetUpInk.blue).opacity(hasBack ? 1 : 0)
            Text(words).setUpSmall(26, .bold).foregroundStyle(SetUpInk.text).lineLimit(1).fixedSize()
        }
        .padding(.leading, 4)
        .padding(.top, 46)
        .frame(height: 102, alignment: .topLeading)
    }

    private func card(@ViewBuilder _ rows: () -> some View) -> some View {
        VStack(spacing: 0) { rows() }
            .clipShape(RoundedRectangle(cornerRadius: 18, style: .continuous))
            .background { RoundedRectangle(cornerRadius: 18, style: .continuous).fill(SetUpInk(.white, Color(white: 0.135))) }
    }

    private func row(_ name: String? = nil, bone: Double = 0, icon: String? = nil, hasIcon: Bool = true, isLit: Bool = false) -> some View {
        HStack(spacing: 12) {
            if let icon {
                Image(systemName: icon).font(.system(size: 14, weight: .semibold)).foregroundStyle(.white).frame(width: 27, height: 27).background { RoundedRectangle(cornerRadius: 7.5, style: .continuous).fill(icon == "phone.fill" ? SetUpInk.green : SetUpInk.blue) }
            } else if name == nil, hasIcon {
                RoundedRectangle(cornerRadius: 7.5, style: .continuous).fill(SetUpInk.bone).frame(width: 27, height: 27)
            }
            if let name { Text(name).setUpSmall(17.5, .semibold).foregroundStyle(SetUpInk.text).lineLimit(1).fixedSize() } else { SetUpBone(width: bone, height: 9) }
            Spacer(minLength: 0)
            Image(systemName: "chevron.right").font(.system(size: 12, weight: .bold)).foregroundStyle(name == nil ? SetUpInk.bone : SetUpInk.faint)
        }
        .padding(.horizontal, 14)
        .frame(height: Self.rowHigh)
        .background { Rectangle().fill(SetUpInk.blue).opacity(isLit ? 0.24 : 0) }
    }

    private func toggle(_ name: String?, _ on: Double, high: Double) -> some View {
        HStack(spacing: 8) {
            if let name { Text(name).setUpSmall(17.5, .semibold).foregroundStyle(SetUpInk.text).lineLimit(2).minimumScaleFactor(0.94) } else { SetUpBone(width: 100, height: 9) }
            Spacer(minLength: 0)
            SetUpSwitch(on: on, high: 28, ink: SetUpInk.green).opacity(name == nil ? 0.35 : 1)
        }
        .padding(.horizontal, 14)
        .frame(height: high)
    }
}

struct SetUpRoundKey: ButtonStyle {
    @State private var isOver = false
    @Environment(\.isEnabled) private var isEnabled

    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .foregroundStyle(SetUpInk.text)
            .frame(width: 42, height: 42)
            .background { Circle().fill(isOver && isEnabled ? SetUpInk.strongFill : SetUpInk.fill) }
            .opacity(!isEnabled ? 0.3 : configuration.isPressed ? 0.6 : 1)
            .contentShape(Circle())
            .contentShape(.focusEffect, Circle())
            .onHover { isOver = $0 }
    }
}

struct SetUpAccountsPicture: View {
    let time: Double
    let isDone: Bool
    @Environment(\.setUpIsStill) private var isStill

    var body: some View {
        let loop = SetUpLoop.at(time, every: 5.6, isStill: isStill, showing: 1.2)
        let same = isDone ? 1 : SetUpMotion.between(loop, 2.2, 2.7) - SetUpMotion.between(loop, 5.2, 5.6)
        ZStack(alignment: .topLeading) {
            Text("On your iPhone").setUpSmall(17, .semibold).foregroundStyle(SetUpInk.text).frame(width: 236).offset(x: 30, y: 34)
            Text("On this Mac").setUpSmall(17, .semibold).foregroundStyle(SetUpInk.text).frame(width: 236).offset(x: 296, y: 34)
            SetUpAt(x: 30, y: 76) {
                SetUpPane(width: 236, height: 420, radius: 40) {
                    VStack(alignment: .leading, spacing: 16) {
                        Text("Settings").setUpSmall(25, .bold).foregroundStyle(SetUpInk.text).padding(.leading, 4)
                        person(isBlue: 1, glow: 1)
                        ForEach([88.0, 60, 104, 74], id: \.self) { bone($0) }
                    }
                    .padding(18)
                    .padding(.top, 14)
                }
            }
            SetUpAt(x: 296, y: 76) {
                SetUpPane(width: 400, height: 420, radius: 22) {
                    VStack(alignment: .leading, spacing: 16) {
                        SetUpDots()
                        RoundedRectangle(cornerRadius: 9, style: .continuous).fill(SetUpInk.paneFill).frame(width: 200, height: 26).padding(.top, 4)
                        person(isBlue: same, glow: 1 - same).frame(width: 200)
                        ForEach([96.0, 70, 110], id: \.self) { bone($0) }
                    }
                    .padding(18)
                }
            }
        }
    }

    private func person(isBlue: Double, glow: Double) -> some View {
        HStack(spacing: 11) {
            Image(systemName: "person.fill")
                .font(.system(size: 21, weight: .semibold))
                .foregroundStyle(.white)
                .frame(width: 44, height: 44)
                .background { Circle().fill(Color(white: 0.5)); Circle().fill(SetUpInk.blue).opacity(isBlue) }
            VStack(alignment: .leading, spacing: 7) {
                SetUpBone(width: 82, height: 10)
                SetUpBone(width: 56, height: 8)
            }
            Spacer(minLength: 0)
        }
        .padding(9)
        .background { RoundedRectangle(cornerRadius: 16, style: .continuous).fill(SetUpInk.paneFill) }
        .overlay { RoundedRectangle(cornerRadius: 16, style: .continuous).strokeBorder(SetUpInk.blue, lineWidth: 2.5).opacity(glow * (isStill ? 1 : 0.45 + 0.55 * SetUpLoop.breath(time))) }
    }

    private func bone(_ width: Double) -> some View {
        HStack(spacing: 12) {
            RoundedRectangle(cornerRadius: 7, style: .continuous).fill(SetUpInk.bone).frame(width: 24, height: 24)
            SetUpBone(width: width, height: 9)
        }
        .padding(.leading, 6)
    }
}
