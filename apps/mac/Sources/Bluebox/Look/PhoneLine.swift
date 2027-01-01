// spec/mac/index.md, "Story: Use Bluebox like any other app / One phone line runs through the window"
import BlueboxKit
import SwiftUI

/// Carries the line from one picture to the next. Nothing watches it, so it costs nothing while it stands still.
@MainActor
private final class LineLife {
    private var last: Date?
    private var bluebox = 0.0
    private var them = 0.0
    private var ring = 0.0
    private(set) var lit = 0.0
    private(set) var on = 0.0
    private(set) var reach: Double?

    func step(to date: Date, _ hum: Hum, isBlue: Bool, reach wanted: Double, swing: Swing, isStill: Bool, isPicture: Bool) -> Wave {
        let time = date.timeIntervalSinceReferenceDate
        let passed = isPicture ? 9 : min(0.05, max(0, last.map { date.timeIntervalSince($0) } ?? 0.016))
        last = date
        reach = isStill || reach == nil ? wanted : Wave.near(reach ?? wanted, wanted, 5.5, passed)
        on = Wave.near(on, isBlue ? 1 : 0, isBlue ? 14 : 3.2, passed)
        lit = isBlue ? Wave.near(lit, 1, 5, passed) : on < 0.02 ? 0 : lit
        bluebox = Wave.near(bluebox, hum.bluebox, hum.bluebox > bluebox ? 16 : 7, passed)
        them = Wave.near(them, hum.them, hum.them > them ? 16 : 7, passed)
        ring = Wave.near(ring, hum.isRinging && (isPicture || Wave.rings(at: time)) ? 1 : 0, 12, passed)
        var wave = Wave(time: time)
        guard !isStill else { return wave }
        (wave.bluebox, wave.them, wave.ring, wave.swing) = (bluebox, them, ring, swing)
        wave.since = hum.pluck.map { date.timeIntervalSince($0) }
        return wave
    }
}

/// One thin line from one edge of the window to the other. It hums while somebody talks and swings out like a string when a call is over.
struct PhoneLine: View {
    static let height = 88.0

    var reach = 1.0
    var isBlue = false
    var swing = Swing.line
    /// False: it lies flat, and nothing is drawn again.
    let isMoving: Bool
    let hum: (Date) -> Hum

    @State private var life = LineLife()
    @State private var rests = true
    @Environment(\.colorScheme) private var scheme
    @Environment(\.accessibilityReduceMotion) private var isStill
    @Environment(\.fixedTime) private var fixed

    var body: some View {
        TimelineView(.animation(minimumInterval: 1 / 60, paused: fixed != nil || rests)) { line in
            let time = fixed ?? line.date
            let wave = life.step(to: time, hum(time), isBlue: isBlue, reach: reach, swing: swing, isStill: isStill, isPicture: fixed != nil)
            let (lit, on, end) = (life.lit, life.on, life.reach ?? reach)
            drawn(wave, lit: lit, on: on, end: end)
        }
        .frame(height: PhoneLine.height)
        .allowsHitTesting(false)
        .accessibilityHidden(true)
        .task(id: Change(isMoving: isMoving, isBlue: isBlue, reach: reach)) {
            rests = false
            if isMoving { return }
            try? await Task.sleep(for: .seconds(Wave.pluckLasts + 0.6))
            if !Task.isCancelled { rests = true }
        }
    }

    private struct Change: Equatable {
        let isMoving: Bool
        let isBlue: Bool
        let reach: Double
    }

    private func drawn(_ wave: Wave, lit: Double, on: Double, end: Double) -> some View {
        ZStack {
            Swinging(wave: wave, end: end).stroke(Ink.quietLine, style: StrokeStyle(lineWidth: 1.6, lineCap: .round)).opacity(1 - on * lit * 0.9)
            if on > 0.01, lit > 0.001 {
                let blue = Swinging(wave: wave, end: min(end, lit))
                Canvas { page, size in
                    page.addFilter(.blur(radius: 4 + 5 * max(wave.bluebox, wave.them)))
                    page.stroke(blue.path(in: CGRect(origin: .zero, size: size)), with: .style(Ink.line), lineWidth: 2.6)
                }
                .opacity(on * (scheme == .dark ? 0.85 : 0.38))
                blue.stroke(Ink.line, style: StrokeStyle(lineWidth: 1.7, lineCap: .round)).opacity(on)
            }
        }
    }
}

private struct Swinging: Shape {
    let wave: Wave
    let end: Double

    func path(in box: CGRect) -> Path {
        let last = max(1, box.width * min(1, max(0, end)))
        return Path { path in
            for x in stride(from: 0, to: last, by: 3) {
                let point = CGPoint(x: x, y: box.midY + wave.height(at: x, of: box.width))
                if x == 0 { path.move(to: point) } else { path.addLine(to: point) }
            }
            path.addLine(to: CGPoint(x: last, y: box.midY + wave.height(at: last, of: box.width)))
        }
    }
}
