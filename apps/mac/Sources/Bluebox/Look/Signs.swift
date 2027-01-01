import AppKit
import BlueboxKit
import SwiftUI

/// The keypad of the Bluebox. While it looks for something its keys light up one after the other, while somebody talks they flicker.
struct Keypad: View {
    enum Life: Equatable {
        case still
        case looks
        case talks
    }

    var side = 30.0
    var life = Life.still
    @Environment(\.accessibilityReduceMotion) private var isStill

    var body: some View {
        TimelineView(.animation(minimumInterval: 1 / 30, paused: life == .still || isStill)) { line in
            let time = line.date.timeIntervalSinceReferenceDate
            Canvas { page, size in
                let unit = size.width / 30
                for row in 0..<3 {
                    for column in 0..<3 {
                        let middle = CGPoint(x: (8.7 + 6.3 * Double(column)) * unit, y: (8.7 + 6.3 * Double(row)) * unit)
                        page.opacity = clear(row * 3 + column, time)
                        page.fill(Path(ellipseIn: CGRect(x: middle.x - 1.95 * unit, y: middle.y - 1.95 * unit, width: 3.9 * unit, height: 3.9 * unit)), with: .style(Ink.onSign))
                    }
                }
            }
        }
        .frame(width: side, height: side)
        .background(Ink.sign, in: RoundedRectangle(cornerRadius: side * 0.283, style: .continuous))
        .accessibilityHidden(true)
    }

    private func clear(_ key: Int, _ time: Double) -> Double {
        guard !isStill else { return 1 }
        switch life {
        case .still: return 1
        case .looks:
            let share = (time - Double(key) * 0.09).truncatingRemainder(dividingBy: 1.08) / 1.08
            return share < 0.45 ? 1 - 0.85 * sin(.pi * share / 0.45) : 1
        case .talks: return 0.6 + 0.4 * abs(sin(time * 4.5 + Double(key) * 1.7))
        }
    }
}

/// It sits on the wire of the voice that speaks for you.
struct Bird: Shape {
    func path(in box: CGRect) -> Path {
        let unit = box.width / 28
        func at(_ x: Double, _ y: Double) -> CGPoint { CGPoint(x: box.minX + (13 - (x * 0.94 - 1)) * unit + 2 * unit, y: box.minY + (15 + (y * 0.94 - 1.5)) * unit) }
        return Path { path in
            path.move(to: at(-9, 1))
            path.addCurve(to: at(2, -10), control1: at(-8, -6), control2: at(-3, -10))
            path.addCurve(to: at(11, -11), control1: at(3, -14), control2: at(9, -15))
            path.addLine(to: at(15, -9.5))
            path.addLine(to: at(11, -8))
            path.addCurve(to: at(0, 2), control1: at(11, -2), control2: at(6, 2))
            path.addLine(to: at(-3, 2))
            path.addLine(to: at(-11, 9))
            path.addLine(to: at(-11, 4))
            path.closeSubpath()
            for leg in [(-1.5, 0.0), (1.8, -0.3)] {
                path.addRect(CGRect(x: at(leg.0, 0).x - 0.55 * unit, y: at(0, leg.1).y, width: 1.1 * unit, height: 4.6 * unit))
            }
        }
    }
}

/// How a call ended, before anybody reads a word. Blue as long as nobody has seen it.
struct EndingMark: View {
    enum Kind {
        case gotIt
        case no
        case nobodyCouldSay
        case nobodyPickedUp
        case stopped
        case trouble
    }

    let kind: Kind
    var isNew = false
    var side = 18.0
    @Environment(\.textScale) private var scale

    var body: some View {
        Image(systemName: sign)
            .font(.system(size: side * 0.66 * scale, weight: .bold))
            .foregroundStyle(isNew ? Ink.blue : Ink.faint)
            .frame(width: side * scale)
            .accessibilityHidden(true)
    }

    private var sign: String {
        switch kind {
        case .gotIt: "checkmark"
        case .no: "xmark"
        case .nobodyCouldSay: "questionmark"
        case .nobodyPickedUp: "bell.slash.fill"
        case .stopped: "phone.down.fill"
        case .trouble: "exclamationmark"
        }
    }
}

extension EndingMark.Kind {
    init(_ outcome: Outcome) {
        self = switch outcome {
        case .gotIt: .gotIt
        case .theySaidNo: .no
        case .nobodyCouldSay: .nobodyCouldSay
        case .nobodyPickedUp: .nobodyPickedUp
        case .youHungUp: .stopped
        case .noPhone, .notPressed, .noMoney, .freeCallOver, .tooLong, .brokeOff: .trouble
        }
    }

    init(_ ending: Ending?) {
        self = switch ending {
        case .gotIt: .gotIt
        case .theySaidNo: .no
        case .nobodyPickedUp: .nobodyPickedUp
        case .nobodyCouldSay, nil: .nobodyCouldSay
        }
    }
}

/// A tick that draws itself.
struct Tick: View {
    var side = 14.0
    @State private var share = 0.0
    @Environment(\.accessibilityReduceMotion) private var isStill
    @Environment(\.isPicture) private var isPicture

    var body: some View {
        SetUpTick(share: isPicture ? 1 : share)
            .stroke(style: StrokeStyle(lineWidth: side * 0.15, lineCap: .round, lineJoin: .round))
            .frame(width: side, height: side)
            .onAppear { withAnimation(isStill ? nil : .easeOut(duration: 0.34).delay(0.08)) { share = 1 } }
            .accessibilityHidden(true)
    }
}

/// The nine keys for the Dock and the menu bar.
enum BlueBox {
    static func menuPicture(filled: Double = 1) -> NSImage {
        let image = NSImage(size: NSSize(width: 18, height: 18), flipped: false) { square in
            NSColor.black.setFill()
            for x in [3.6, 9, 14.4] {
                for y in [3.6, 9, 14.4] { NSBezierPath(ovalIn: NSRect(x: square.minX + x - 1.75, y: square.minY + y - 1.75, width: 3.5, height: 3.5)).fill() }
            }
            return true
        }
        image.isTemplate = true
        return image
    }
}
