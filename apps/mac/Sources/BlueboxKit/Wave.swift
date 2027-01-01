// spec/mac/index.md, "Story: Use Bluebox like any other app / One phone line runs through the window"
import Foundation

/// What a wire does right now. All from 0 to 1.
public struct Hum: Equatable, Sendable {
    public var bluebox = 0.0
    public var them = 0.0
    public var isRinging = false
    /// When somebody let go of it.
    public var pluck: Date?

    public init(bluebox: Double = 0, them: Double = 0, isRinging: Bool = false, pluck: Date? = nil) {
        (self.bluebox, self.them, self.isRinging, self.pluck) = (bluebox, them, isRinging, pluck)
    }
}

/// How one voice makes its wire swing: long and slow for a deep one, short and quick for a bright one.
public struct Swing: Equatable, Sendable {
    public let long: Double
    public let fast: Double
    public let far: Double

    public static let line = Swing(long: 190, fast: 13, far: 1)

    /// Always the same for the same voice.
    public init(of voiceId: String) {
        let sum = voiceId.utf8.reduce(5381) { ($0 &* 33) ^ UInt64($1) }
        let share = Double(sum % 97) / 96
        self.init(long: 130 + 280 * share, fast: 14 - 8 * share, far: 0.82 + 0.4 * share)
    }

    init(long: Double, fast: Double, far: Double) { (self.long, self.fast, self.far) = (long, fast, far) }
}

/// The line in one moment. It is held at both ends. Bluebox's words run to the right, theirs come back to the left.
public struct Wave: Equatable, Sendable {
    public var time: Double
    public var bluebox = 0.0
    public var them = 0.0
    public var ring = 0.0
    public var since: Double?
    public var swing = Swing.line

    public init(time: Double) { self.time = time }

    public static let pluckLasts = 2.2

    public func height(at x: Double, of width: Double) -> Double {
        let share = min(1, max(0, x / width))
        let held = pow(sin(.pi * share), 0.7)
        func run(_ way: Double) -> Double {
            let hill = 0.5 + 0.5 * sin(share * 7.5 - way * time * 3.1 + way)
            return hill * (sin(x * 6.4 / swing.long - way * time * swing.fast) * 0.62 + sin(x * 15.4 / swing.long - way * time * swing.fast * 1.46 + 1.3) * 0.38)
        }
        var total = (bluebox * run(1) + them * run(-1)) * 19 * swing.far
        total += ring * 4.2 * sin(x * 0.21) * sin(time * 46)
        if let since, since > 0, since < Wave.pluckLasts {
            total += exp(-3.4 * since) * 15 * (sin(.pi * share) * cos(since * 24) + 0.35 * sin(2 * .pi * share) * cos(since * 49))
        }
        return held * total
    }

    /// 1.25 seconds of shiver, 1.15 of rest.
    public static func rings(at time: Double) -> Bool { time.truncatingRemainder(dividingBy: 2.4) < 1.25 }

    /// Towards a target, the same on every screen.
    public static func near(_ now: Double, _ wanted: Double, _ rate: Double, _ passed: Double) -> Double { wanted + (now - wanted) * exp(-rate * passed) }
}
