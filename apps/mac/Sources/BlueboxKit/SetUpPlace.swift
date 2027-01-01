// spec/mac/index.md, "Story: Get this Mac ready without Terminal"
import CoreGraphics

public struct SetUpPlace: Equatable, Sendable {
    public enum Side: Sendable {
        case right
        case left
        case below
        case corner
    }

    public let frame: CGRect
    public let side: Side
    public var gap = 0.0

    public static let tie = 46.0
    public static let tight = 14.0
    public static let down = 96.0
    public static let width = 344.0
    static let edge = 12.0

    public var isTied: Bool { gap >= SetUpPlace.tie }

    public var withTie: CGRect {
        guard isTied else { return frame }
        return CGRect(x: side == .right ? frame.minX - gap : frame.minX, y: frame.minY, width: frame.width + gap, height: frame.height)
    }

    public static func beside(_ window: CGRect?, on screen: CGRect, size: CGSize) -> SetUpPlace {
        guard let window else { return corner(of: screen, size: size) }
        let y = max(screen.minY + edge, min(window.minY + down, screen.maxY - size.height - edge))
        let x = max(screen.minX + edge, min(window.midX - size.width / 2, screen.maxX - size.width - edge))
        func right(_ gap: Double) -> SetUpPlace { SetUpPlace(frame: CGRect(x: window.maxX + gap, y: y, width: size.width, height: size.height), side: .right, gap: gap) }
        func left(_ gap: Double) -> SetUpPlace { SetUpPlace(frame: CGRect(x: window.minX - gap - size.width, y: y, width: size.width, height: size.height), side: .left, gap: gap) }
        let below = SetUpPlace(frame: CGRect(x: x, y: window.maxY + tight, width: size.width, height: size.height), side: .below, gap: tight)
        return [right(tie), left(tie), right(tight), left(tight), below].first { fits($0, screen) } ?? corner(of: screen, size: size)
    }

    public static func near(_ question: CGRect?, on screen: CGRect, size: CGSize) -> SetUpPlace {
        guard let question else {
            return SetUpPlace(frame: CGRect(x: screen.midX - size.width / 2, y: screen.maxY - size.height - 48, width: size.width, height: size.height), side: .corner)
        }
        let x = max(screen.minX + edge, min(question.midX - size.width / 2, screen.maxX - size.width - edge))
        let below = SetUpPlace(frame: CGRect(x: x, y: question.maxY + tight, width: size.width, height: size.height), side: .below, gap: tight)
        return fits(below, screen) ? below : beside(question, on: screen, size: size)
    }

    public static func corner(of screen: CGRect, size: CGSize) -> SetUpPlace {
        SetUpPlace(frame: CGRect(x: screen.maxX - size.width - 24, y: screen.maxY - size.height - 24, width: size.width, height: size.height), side: .corner)
    }

    private static func fits(_ place: SetUpPlace, _ screen: CGRect) -> Bool { screen.insetBy(dx: edge - 0.5, dy: edge - 0.5).contains(place.frame) }

    public static func flipped(_ frame: CGRect, height: CGFloat) -> CGRect {
        CGRect(x: frame.minX, y: height - frame.maxY, width: frame.width, height: frame.height)
    }
}

public struct SetUpLayout: Equatable, Sendable {
    public static let smallest = CGSize(width: 900, height: 560)
    public static let canvas = CGSize(width: 560, height: 456)
    public static let draggedIcon = CGRect(x: 428, y: 176, width: 88, height: 88)

    public let size: CGSize
    public let scale: Double

    public init(_ size: CGSize, scale: Double = 1) { (self.size, self.scale) = (size, scale) }

    public var isLow: Bool { size.height < 680 }
    public var isNarrow: Bool { size.width < 1000 }
    public var isRoomy: Bool { scale <= 1.1 }
    public var showsPicture: Bool { size.width >= 820 * min(scale, 1.25) && size.height >= 500 }

    public var line: Double { isLow ? 62 : 92 }
    public var width: Double { min(1000, size.width - 96) }
    public var left: Double { (size.width - width) / 2 }
    public var headline: Double { (isNarrow ? 34 : 44) * min(scale, 1.2) }

    public var bar: CGRect { CGRect(x: left, y: size.height - (isLow ? 20 : 28) - 64, width: width, height: 64) }

    private var stage: (top: Double, bottom: Double) { (line + (isLow ? 20 : 36), bar.minY - (isLow ? 18 : 32)) }

    public var pictureScale: Double { min(1.08, width * 0.56 / SetUpLayout.canvas.width, (stage.bottom - stage.top) / SetUpLayout.canvas.height) }

    public var plate: CGRect {
        let (wide, high) = (SetUpLayout.canvas.width * pictureScale, SetUpLayout.canvas.height * pictureScale)
        return CGRect(x: left + width - wide, y: (stage.top + stage.bottom - high) / 2, width: wide, height: high)
    }

    public var words: CGRect {
        let top = isRoomy ? plate.minY + (isLow ? 30 : 60) * pictureScale : stage.top
        return CGRect(x: left, y: top, width: showsPicture ? plate.minX - (isNarrow ? 32 : 40) - left : width, height: stage.bottom - top)
    }

    public var headTop: Double { words.minY + 18 * scale + 12 }

    public func wishBar(lines: Int = 1) -> CGRect {
        CGRect(x: left, y: headTop + headline * 1.22 + 12 + 24 * scale * Double(lines) + 34, width: width, height: 64)
    }
}
