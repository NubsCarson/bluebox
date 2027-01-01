import BlueboxKit
import SwiftUI

/// The colours of the app. Blue means the phone, red means hang up or gone for good, white is the next step.
typealias Ink = SetUpInk

extension SetUpInk {
    static func own(_ light: UInt32, _ lightShare: Double = 1, _ dark: UInt32, _ darkShare: Double = 1) -> SetUpInk {
        func colour(_ value: UInt32, _ share: Double) -> Color {
            Color(.sRGB, red: Double(value >> 16 & 0xFF) / 255, green: Double(value >> 8 & 0xFF) / 255, blue: Double(value & 0xFF) / 255, opacity: share)
        }
        return SetUpInk(colour(light, lightShare), colour(dark, darkShare))
    }

    static let hover = own(0x000000, 0.032, 0xFFFFFF, 0.05)
    static let red = own(0xC22A1A, 1, 0xFF7A6C, 1)
    static let hangUp = own(0xD2301F, 1, 0xDC3527, 1)
    static let overHangUp = own(0xBD2716, 1, 0xEC4839, 1)
    static let quietLine = own(0xCACAC9, 1, 0x3B3B3D, 1)
    static let hit = own(0xFFD046, 0.6, 0x6EA8FF, 0.34)
    static let side = own(0x141828, 0.042, 0xFFFFFF, 0.042)
    static let sideRim = own(0x000000, 0.045, 0xFFFFFF, 0.07)
    static let place = own(0x000000, 0.075, 0xFFFFFF, 0.15)
    static let sign = own(0x2F74F5, 1, 0x6EA8FF, 1)
    static let onSign = own(0xFFFFFF, 1, 0x0A0F1C, 1)
    static let floatTint = own(0xF4F6FC, 0.55, 0x0E1118, 0.45)
    static let floating = own(0xF8FAFF, 0.97, 0x1C1F27, 0.97)
}

enum Motion {
    static let smooth = Animation.spring(response: 0.46, dampingFraction: 1)
    static let snappy = Animation.spring(response: 0.42, dampingFraction: 0.84)
    static let soft = Animation.spring(response: 0.70, dampingFraction: 1)
    static let bar = Animation.spring(response: 0.42, dampingFraction: 0.86)
    static let body = Animation.spring(response: 0.46, dampingFraction: 0.84)
    static let still = Animation.easeOut(duration: 0.18)
}

extension EnvironmentValues {
    /// Text of macOS can be made larger. Every size grows with it.
    @Entry var textScale = 1.0
    /// Pictures made without a screen show no real glass, so it is drawn.
    @Entry var drawnGlass = false
    /// Stands still at one moment, for pictures.
    @Entry var fixedTime: Date?
    @Entry var isPicture = false
}

private struct Words: ViewModifier {
    let size: Double
    let weight: Font.Weight
    let width: Font.Width
    let tracking: Double
    @Environment(\.textScale) private var scale

    func body(content: Content) -> some View {
        content.font(.system(size: size * scale, weight: weight).width(width)).tracking(tracking * size * scale)
    }
}

/// Moves with a spring, or fades when the person wants less motion.
private struct Moves<Value: Equatable>: ViewModifier {
    let animation: Animation
    let value: Value
    @Environment(\.accessibilityReduceMotion) private var isStill

    func body(content: Content) -> some View { content.animation(isStill ? Motion.still : animation, value: value) }
}

extension View {
    /// The wide cut of the system font.
    func title(_ size: Double) -> some View { modifier(Words(size: size, weight: .semibold, width: Font.Width(0.12), tracking: -0.026)) }
    func words(_ size: Double, _ weight: Font.Weight = .regular) -> some View { modifier(Words(size: size, weight: weight, width: .standard, tracking: size >= 17 ? -0.012 : 0)) }
    func moves(_ animation: Animation, _ value: some Equatable) -> some View { modifier(Moves(animation: animation, value: value)) }
    func column() -> some View { frame(maxWidth: 720).padding(.horizontal, 48).frame(maxWidth: .infinity) }
}

/// New words come out of a blur, old ones go into one.
struct SwapsWords<Id: Hashable>: ViewModifier {
    let id: Id
    @Environment(\.accessibilityReduceMotion) private var isStill

    func body(content: Content) -> some View {
        content.id(id).transition(isStill ? .inTurn : .asymmetric(insertion: .unblurs(from: 9).animation(Motion.smooth.delay(0.1)), removal: .unblurs(from: -7).animation(.easeIn(duration: 0.12))))
    }
}

private struct Blurry: ViewModifier {
    let share: Double
    let height: Double

    func body(content: Content) -> some View { content.opacity(1 - share).blur(radius: 8 * share).offset(y: height * share) }
}

extension AnyTransition {
    static func unblurs(from height: Double) -> AnyTransition { .modifier(active: Blurry(share: 1, height: height), identity: Blurry(share: 0, height: height)) }

    /// First the old words go, then the new ones come. Words never lie on words.
    static var inTurn: AnyTransition { .asymmetric(insertion: .opacity.animation(.easeOut(duration: 0.28).delay(0.11)), removal: .opacity.animation(.easeOut(duration: 0.11))) }
}

extension View {
    func swaps(_ id: some Hashable) -> some View { modifier(SwapsWords(id: id)) }
}
