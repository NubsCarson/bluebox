// spec/mac/index.md, "Story: Get this Mac ready without Terminal"
import BlueboxKit
import SwiftUI

struct SetUpPlate<Content: View>: View {
    @ViewBuilder let content: Content

    var body: some View {
        let form = RoundedRectangle(cornerRadius: 30, style: .continuous)
        ZStack(alignment: .topLeading) { content }
            .frame(width: SetUpLayout.canvas.width, height: SetUpLayout.canvas.height, alignment: .topLeading)
            .background(SetUpInk.plate)
            .clipShape(form)
            .overlay { form.strokeBorder(SetUpInk.hair, lineWidth: 1).allowsHitTesting(false) }
    }
}

struct SetUpPane<Content: View>: View {
    var width: CGFloat?
    var height: CGFloat?
    var radius = 20.0
    @ViewBuilder let content: Content

    var body: some View {
        let form = RoundedRectangle(cornerRadius: radius, style: .continuous)
        content
            .frame(width: width, height: height, alignment: .topLeading)
            .background { form.fill(SetUpInk.pane).setUpShadow(0.7) }
            .clipShape(form)
            .overlay { form.strokeBorder(SetUpInk.paneRim, lineWidth: 1) }
            .setUpMark("a drawn window", .part)
    }
}

struct SetUpBone: View {
    let width: Double
    var height = 10.0

    var body: some View { Capsule().fill(SetUpInk.bone).frame(width: width, height: height) }
}

struct SetUpDots: View {
    var body: some View {
        HStack(spacing: 8) { ForEach(0..<3, id: \.self) { _ in Circle().fill(SetUpInk.bone).frame(width: 12, height: 12) } }
    }
}

struct SetUpSwitch: View {
    var on = 0.0
    var high = 26.0
    var ink = SetUpInk.blue

    var body: some View {
        Capsule()
            .fill(SetUpInk.strongFill)
            .overlay { Capsule().fill(ink).opacity(min(1, max(0, on))) }
            .overlay(alignment: .leading) { Circle().fill(.white).shadow(color: .black.opacity(0.25), radius: 1.5, y: 1).padding(high * 0.1).offset(x: high * 0.78 * on) }
            .frame(width: high * 1.78, height: high)
    }
}

struct SetUpKeyPicture: View {
    let words: String
    var isBlue = false
    var glow = 0.0

    var body: some View {
        Text(words)
            .setUpSmall(16.5, .semibold)
            .foregroundStyle(isBlue ? AnyShapeStyle(SetUpInk.onBlue) : AnyShapeStyle(SetUpInk.text))
            .lineLimit(1)
            .frame(maxWidth: .infinity)
            .frame(height: 42)
            .background { Capsule().fill(isBlue ? SetUpInk.blue : SetUpInk.paneFill) }
            .overlay { if glow > 0.01 { Capsule().strokeBorder(SetUpInk.blue, lineWidth: 2.5).padding(-4 - 3 * glow).opacity(0.75 * (1 - glow * 0.6)) } }
    }
}

struct SetUpPointer: Shape {
    func path(in box: CGRect) -> Path {
        let points = [(0.0, 0.0), (0.0, 0.82), (0.2, 0.64), (0.33, 0.96), (0.47, 0.9), (0.34, 0.58), (0.6, 0.57)]
        return Path { path in
            path.addLines(points.map { CGPoint(x: box.minX + $0.0 * box.width, y: box.minY + $0.1 * box.height) })
            path.closeSubpath()
        }
    }
}

struct SetUpHand: View {
    var isPressed = false
    var side = 32.0

    var body: some View {
        SetUpPointer()
            .fill(.black)
            .overlay { SetUpPointer().stroke(.white, style: StrokeStyle(lineWidth: side * 0.06, lineJoin: .round)) }
            .frame(width: side, height: side)
            .scaleEffect(isPressed ? 0.88 : 1, anchor: .topLeading)
            .shadow(color: .black.opacity(0.35), radius: 3, y: 2)
    }
}

struct SetUpFinger: View {
    var press = 0.0

    var body: some View {
        Circle()
            .fill(SetUpInk.blue)
            .opacity(0.28 + 0.3 * press)
            .overlay { Circle().strokeBorder(SetUpInk.blue, lineWidth: 2.5) }
            .frame(width: 42, height: 42)
            .scaleEffect(1 - 0.24 * press)
    }
}

struct SetUpAt<Content: View>: View {
    let x: Double
    let y: Double
    @ViewBuilder let content: Content

    var body: some View { content.fixedSize().offset(x: x, y: y) }
}

struct SetUpCap: View {
    let words: String
    let isDown: Bool
    @Environment(\.setUpScale) private var scale

    var body: some View {
        let form = RoundedRectangle(cornerRadius: 9, style: .continuous)
        Text(words)
            .setUpText(14, .semibold)
            .lineLimit(1)
            .fixedSize()
            .foregroundStyle(isDown ? SetUpInk.onBlue : SetUpInk.text)
            .padding(.horizontal, 13)
            .frame(minWidth: 34 * scale, minHeight: 32 * scale)
            .background { form.fill(isDown ? SetUpInk.blue : SetUpInk.fill) }
            .overlay { form.strokeBorder(isDown ? AnyShapeStyle(.clear) : AnyShapeStyle(SetUpInk.barRim), lineWidth: 1) }
            .offset(y: isDown ? 1.5 : 0)
            .shadow(color: SetUpInk.blue.dark.opacity(isDown ? 0.5 : 0), radius: 9)
            .animation(.easeOut(duration: 0.12), value: isDown)
    }
}

enum SetUpLoop {
    static func at(_ time: Double, every length: Double, isStill: Bool, showing: Double) -> Double {
        isStill ? showing : max(0, time).truncatingRemainder(dividingBy: length)
    }

    static func breath(_ time: Double, _ length: Double = 1.6) -> Double { 0.5 - 0.5 * cos(2 * .pi * time / length) }
}
