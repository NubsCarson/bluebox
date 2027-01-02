import SwiftUI

/// Exact Bluebox visual brand palette:
/// - `#0f0c0a` obsidian canvas
/// - `#f4ead5` warm cream ink
/// - `#1450f0` electric Bluebox blue
/// - `#d3271a` hangup red
/// - `#ff9a1f` caller amber
public enum BlueboxTheme {
    public static let obsidian = Color(hex: 0x0F0C0A)
    public static let obsidianElevated = Color(hex: 0x181310)
    public static let obsidianCard = Color(hex: 0x1F1915)
    public static let obsidianInput = Color(hex: 0x14100D)
    public static let hairline = Color(hex: 0xF4EAD5, opacity: 0.12)
    public static let hairlineStrong = Color(hex: 0xF4EAD5, opacity: 0.22)

    public static let cream = Color(hex: 0xF4EAD5)
    public static let creamMuted = Color(hex: 0xF4EAD5, opacity: 0.68)
    public static let creamFaint = Color(hex: 0xF4EAD5, opacity: 0.42)

    public static let electricBlue = Color(hex: 0x1450F0)
    public static let electricBlueSoft = Color(hex: 0x1450F0, opacity: 0.18)
    public static let electricBlueGlow = Color(hex: 0x3D73FF)

    public static let hangupRed = Color(hex: 0xD3271A)
    public static let hangupRedSoft = Color(hex: 0xD3271A, opacity: 0.18)

    public static let callerAmber = Color(hex: 0xFF9A1F)
    public static let callerAmberSoft = Color(hex: 0xFF9A1F, opacity: 0.16)

    public static let verifiedGreen = Color(hex: 0x22C55E)
    public static let verifiedGreenSoft = Color(hex: 0x22C55E, opacity: 0.16)
}

public extension Color {
    init(hex: UInt32, opacity: Double = 1.0) {
        let r = Double((hex >> 16) & 0xFF) / 255.0
        let g = Double((hex >> 8) & 0xFF) / 255.0
        let b = Double(hex & 0xFF) / 255.0
        self.init(.sRGB, red: r, green: g, blue: b, opacity: opacity)
    }
}

public struct BlueboxPrimaryButtonStyle: ButtonStyle {
    public enum Kind {
        case electricBlue
        case hangupRed
        case cream
        case obsidianOutline
    }

    public let kind: Kind
    @Environment(\.isEnabled) private var isEnabled

    public init(kind: Kind = .electricBlue) {
        self.kind = kind
    }

    public func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .font(.system(size: 16, weight: .semibold, design: .rounded))
            .foregroundStyle(foregroundColor)
            .frame(maxWidth: .infinity)
            .frame(minHeight: 50)
            .padding(.horizontal, 18)
            .background(backgroundView)
            .clipShape(RoundedRectangle(cornerRadius: 16, style: .continuous))
            .overlay {
                if kind == .obsidianOutline {
                    RoundedRectangle(cornerRadius: 16, style: .continuous)
                        .strokeBorder(BlueboxTheme.hairlineStrong, lineWidth: 1)
                }
            }
            .scaleEffect(configuration.isPressed ? 0.975 : 1.0)
            .opacity(isEnabled ? (configuration.isPressed ? 0.88 : 1.0) : 0.42)
            .animation(.spring(response: 0.22, dampingFraction: 0.82), value: configuration.isPressed)
    }

    private var foregroundColor: Color {
        switch kind {
        case .electricBlue, .hangupRed:
            return .white
        case .cream:
            return BlueboxTheme.obsidian
        case .obsidianOutline:
            return BlueboxTheme.cream
        }
    }

    @ViewBuilder
    private var backgroundView: some View {
        switch kind {
        case .electricBlue:
            LinearGradient(
                colors: [BlueboxTheme.electricBlueGlow, BlueboxTheme.electricBlue],
                startPoint: .top,
                endPoint: .bottom
            )
        case .hangupRed:
            BlueboxTheme.hangupRed
        case .cream:
            BlueboxTheme.cream
        case .obsidianOutline:
            BlueboxTheme.obsidianCard
        }
    }
}

/// Minimal tactile Bluebox slab badge used in Sign-In and headers.
public struct BlueboxMark: View {
    public var size: CGFloat = 46

    public init(size: CGFloat = 46) {
        self.size = size
    }

    public var body: some View {
        ZStack {
            RoundedRectangle(cornerRadius: size * 0.28, style: .continuous)
                .fill(
                    LinearGradient(
                        colors: [BlueboxTheme.electricBlueGlow, BlueboxTheme.electricBlue],
                        startPoint: .topLeading,
                        endPoint: .bottomTrailing
                    )
                )
                .shadow(color: BlueboxTheme.electricBlue.opacity(0.45), radius: 14, y: 6)

            VStack(spacing: size * 0.09) {
                Circle()
                    .fill(BlueboxTheme.callerAmber)
                    .frame(width: size * 0.14, height: size * 0.14)
                    .shadow(color: BlueboxTheme.callerAmber.opacity(0.9), radius: 4)

                HStack(spacing: size * 0.07) {
                    Capsule().fill(BlueboxTheme.cream).frame(width: size * 0.08, height: size * 0.20)
                    Capsule().fill(BlueboxTheme.cream).frame(width: size * 0.08, height: size * 0.34)
                    Capsule().fill(BlueboxTheme.cream).frame(width: size * 0.08, height: size * 0.24)
                }
            }
        }
        .frame(width: size, height: size)
        .accessibilityHidden(true)
    }
}

public struct LivePulseDot: View {
    public let color: Color
    @State private var pulsing = false

    public init(color: Color) {
        self.color = color
    }

    public var body: some View {
        ZStack {
            Circle()
                .fill(color.opacity(0.32))
                .frame(width: 14, height: 14)
                .scaleEffect(pulsing ? 1.45 : 0.85)
                .opacity(pulsing ? 0.0 : 0.8)
            Circle()
                .fill(color)
                .frame(width: 8, height: 8)
        }
        .onAppear {
            withAnimation(.easeOut(duration: 1.35).repeatForever(autoreverses: false)) {
                pulsing = true
            }
        }
    }
}

public struct BlueboxCard<Content: View>: View {
    private let content: Content

    public init(@ViewBuilder content: () -> Content) {
        self.content = content()
    }

    public var body: some View {
        content
            .padding(18)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(BlueboxTheme.obsidianCard, in: RoundedRectangle(cornerRadius: 22, style: .continuous))
            .overlay {
                RoundedRectangle(cornerRadius: 22, style: .continuous)
                    .strokeBorder(BlueboxTheme.hairline, lineWidth: 1)
            }
    }
}
