import SwiftUI

private struct Presses: ViewModifier {
    let isPressed: Bool
    @Environment(\.accessibilityReduceMotion) private var isStill

    func body(content: Content) -> some View { content.scaleEffect(isPressed && !isStill ? 0.965 : 1).animation(.spring(response: 0.25, dampingFraction: 0.8), value: isPressed) }
}

/// White in the dark, black in the light: the one thing to do. Blue: it calls. Grey: the other thing.
struct Key: ButtonStyle {
    enum Kind {
        case main
        case second
        case blue
        case hangUp
    }

    var kind = Kind.main
    var high = 38.0
    @State private var isOver = false
    @Environment(\.isEnabled) private var isEnabled
    @Environment(\.textScale) private var scale

    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .words(15, .semibold)
            .lineLimit(1)
            .fixedSize()
            .foregroundStyle(front)
            .padding(.horizontal, high * 0.48)
            .frame(minHeight: high * min(scale, 1.4))
            .background(back, in: Capsule())
            .clipShape(Capsule())
            .contentShape(Capsule())
            .opacity(isEnabled ? 1 : 0.45)
            .modifier(Presses(isPressed: configuration.isPressed))
            .onHover { isOver = $0 }
    }

    private var front: Ink {
        switch kind {
        case .main: Ink.onMain
        case .second: Ink.text
        case .blue: Ink.onBlue
        case .hangUp: Ink(.white, .white)
        }
    }

    private var back: AnyShapeStyle {
        switch kind {
        case .main: AnyShapeStyle(Ink.main.opacity(isOver ? 0.88 : 1))
        case .second: AnyShapeStyle(isOver && isEnabled ? Ink.strongFill : Ink.fill)
        case .blue: AnyShapeStyle(Ink.blue.opacity(isOver ? 0.88 : 1))
        case .hangUp: AnyShapeStyle(isOver ? Ink.overHangUp : Ink.hangUp)
        }
    }
}

/// Only words. They become clear under the pointer.
struct QuietKey: ButtonStyle {
    var size = 15.0
    var color = Ink.soft
    @State private var isOver = false

    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .words(size, .medium)
            .lineLimit(1)
            .foregroundStyle(isOver ? Ink.text : color)
            .padding(.horizontal, 8)
            .padding(.vertical, 6)
            .contentShape(Rectangle())
            .opacity(configuration.isPressed ? 0.6 : 1)
            .onHover { isOver = $0 }
    }
}

/// A round one with a sign in it.
struct RoundKey: ButtonStyle {
    var side = 36.0
    var isOn = false
    var isBare = false
    @State private var isOver = false
    @Environment(\.isEnabled) private var isEnabled

    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .font(.system(size: side * 0.42, weight: .medium))
            .foregroundStyle(isOn ? Ink.onBlue : isOver ? Ink.text : Ink.soft)
            .frame(width: side, height: side)
            .background(isOn ? AnyShapeStyle(Ink.blue) : AnyShapeStyle((isOver ? Ink.strongFill : Ink.fill).opacity(isBare && !isOver ? 0 : 1)), in: Circle())
            .contentShape(Circle())
            .opacity(isEnabled ? 1 : 0.4)
            .modifier(Presses(isPressed: configuration.isPressed))
            .onHover { isOver = $0 }
    }
}

/// A whole row that can be pressed.
struct RowKey: ButtonStyle {
    var radius = 14.0
    var isPicked = false
    @State private var isOver = false
    @Environment(\.isEnabled) private var isEnabled

    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .contentShape(RoundedRectangle(cornerRadius: radius))
            .background(isPicked ? AnyShapeStyle(Ink.strongFill) : AnyShapeStyle((configuration.isPressed ? Ink.fill : Ink.hover).opacity(isOver && isEnabled ? 1 : 0)), in: RoundedRectangle(cornerRadius: radius, style: .continuous))
            .onHover { isOver = $0 }
    }
}

/// Red runs through it while it is held. Nothing that is gone for good happens with one press.
struct HoldKey: View {
    let words: String
    let done: () -> Void
    @State private var isHeld = false
    @State private var wasHeld = false
    @State private var asks = false
    @State private var count = 0
    static let time = 1.5

    var body: some View {
        // A screen reader presses without a hand, so it gets a question instead.
        Button {
            if !wasHeld { asks = true }
            wasHeld = false
        } label: { Text(words) }
            .buttonStyle(Holding(isHeld: isHeld) { if $0 { hold() } else { letGo() } })
            .confirmationDialog("This can't be undone.", isPresented: $asks) { Button("Delete", role: .destructive, action: done) }
    }

    private func hold() {
        (isHeld, wasHeld) = (true, true)
        count += 1
        let mine = count
        Task {
            try? await Task.sleep(for: .seconds(HoldKey.time))
            guard mine == count, isHeld else { return }
            isHeld = false
            done()
        }
    }

    private func letGo() {
        isHeld = false
        count += 1
    }
}

private struct Holding: ButtonStyle {
    let isHeld: Bool
    let change: (Bool) -> Void
    @Environment(\.isEnabled) private var isEnabled

    func makeBody(configuration: Configuration) -> some View {
        face(configuration.label, Ink.red)
            .background(Ink.fill, in: Capsule())
            .overlay {
                face(configuration.label, Ink(.white, .white))
                    .background(Ink.hangUp, in: Capsule())
                    .mask(alignment: .leading) { Rectangle().scaleEffect(x: isHeld ? 1 : 0, anchor: .leading) }
                    .accessibilityHidden(true)
            }
            .animation(isHeld ? .linear(duration: HoldKey.time) : .easeOut(duration: 0.22), value: isHeld)
            .contentShape(Capsule())
            .opacity(isEnabled ? 1 : 0.45)
            .onChange(of: configuration.isPressed) { _, now in change(now) }
    }

    private func face(_ label: Configuration.Label, _ color: Ink) -> some View { label.words(15, .semibold).lineLimit(1).fixedSize().foregroundStyle(color).padding(.horizontal, 18).frame(height: 38) }
}
