// spec/mac/index.md, "Story: Get this Mac ready without Terminal"
#if DEBUG
import AppKit
import BlueboxKit
import SwiftUI

@MainActor
final class SetUpFilm {
    private enum Beat {
        case wait(Double)
        case move(String, Double)
        case press(SetUpPress)
        case act(SetUpPretendMac.Act)
        case type(String, Double)
        case carry(Bool)
        case until(SetUpScene)
        case card(SetUpHelp)
        case away(Double, Double)
    }

    private static let perSecond = 30.0
    private static let kind = SetUpShots.Kind(name: "film", size: SetUpDeskShot.size)
    private static let wish = SetUpWords.examples[0].wish

    private static let beats: [Beat] = [
        .wait(2.2), .move("wish", 0.7), .type(wish, 2.6), .wait(0.5), .move("go on", 0.6), .press(.takeWish), .away(560, 640),
        .until(.account), .wait(7), .move("Open my browser", 0.6), .press(.openBrowser), .card(.browser), .wait(1.6), .move("Send code", 0.6), .act(.typeEmail), .wait(1.4), .move("Sign in", 0.4), .act(.typeCode), .wait(1.4), .move("Yes, this is my Mac", 0.5), .act(.sayYes),
        .until(.iPhone), .away(700, 800), .wait(20.5), .move("I switched it on", 0.7), .press(.itIsOn), .wait(2), .move("It is on, go on", 0.5), .press(.goOnAnyway), .until(.sound), .away(560, 640), .wait(7.4),
        .move("Go ahead", 0.6), .press(.goAhead), .card(.password), .wait(1.8), .move("OK", 0.7), .act(.givePassword), .until(.soundAllow), .card(.allow), .wait(1.4), .move("Allow", 0.6), .act(.allow), .away(640, 700), .until(.pressing), .wait(6.4),
        .move("Open the list", 0.6), .press(.openList), .card(.pull), .wait(2), .move("helper grip", 0.8), .carry(true), .move("the box", 1.1), .carry(false), .act(.dropInTheBox), .wait(1.5), .move("Here you go", 0.6), .act(.giveFinger), .until(.ready), .away(760, 700),
        .wait(4), .move("go", 0.7), .press(.go), .wait(0.6),
    ]

    private var walk = SetUpWalk()
    private var now = 1000.0
    private var pointer = CGPoint(x: 980, y: 740)
    private var pressedAt = -9.0
    private var carries = false
    private let found = SetUpFound()
    private var output: FileHandle?
    private var frames = 0

    func write(to file: String) {
        output = FileHandle(forWritingAtPath: file)
        guard output != nil else { return print("No place for the film") }
        draw()
        for beat in Self.beats { play(beat) }
        try? output?.close()
        print("\(frames) frames, \(Int(SetUpDeskShot.size.width)) x \(Int(SetUpDeskShot.size.height))")
    }

    private func glide(to: CGPoint, _ seconds: Double) {
        let from = pointer
        run(seconds) { [self] share in
            let eased = SetUpMotion.between(share, 0, 1)
            pointer = CGPoint(x: from.x + (to.x - from.x) * eased, y: from.y + (to.y - from.y) * eased - 18 * sin(.pi * eased))
        }
    }

    private func play(_ beat: Beat) {
        switch beat {
        case let .away(x, y): glide(to: CGPoint(x: x, y: y), 0.7)
        case let .wait(seconds): run(seconds)
        case let .move(name, seconds):
            guard let to = found.middle(of: name) else { return print("The film does not find \(name)") }
            glide(to: to, seconds)
            run(0.12)
        case let .press(press):
            pressedAt = now
            run(0.1)
            walk.press(press)
        case let .act(act):
            pressedAt = now
            run(0.1)
            walk.person(does: act)
        case let .type(words, seconds):
            run(seconds) { [self] share in walk.write(String(words.prefix(Int(Double(words.count) * share)))) }
            walk.write(words)
        case let .carry(yes): carries = yes
        case let .until(scene):
            for _ in 0..<Int(25 * Self.perSecond) where walk.tour.scene != scene { run(1 / Self.perSecond) }
        case let .card(help):
            for _ in 0..<Int(8 * Self.perSecond) where walk.tour.card != help { run(1 / Self.perSecond) }
        }
    }

    private func run(_ seconds: Double, _ change: (Double) -> Void = { _ in }) {
        let count = max(1, Int((seconds * Self.perSecond).rounded()))
        for at in 1...count {
            now += 1 / Self.perSecond
            change(Double(at) / Double(count))
            while walk.time + 0.05 <= now { walk.wait(0.05) }
            draw()
        }
    }

    private func draw() {
        autoreleasepool {
            let shot = SetUpShot(walk: walk, now: now, pointer: pointer, isPressed: carries || now - pressedAt < 0.16, carries: carries)
            guard let image = SetUpShots.image(SetUpDeskShot(shot: shot), SetUpDeskShot.size, now: now, kind: Self.kind, pixels: 1, found: found) else { return }
            let (wide, high) = (Int(SetUpDeskShot.size.width), Int(SetUpDeskShot.size.height))
            var pixels = Data(count: wide * high * 4)
            pixels.withUnsafeMutableBytes { room in
                let page = CGContext(data: room.baseAddress, width: wide, height: high, bitsPerComponent: 8, bytesPerRow: wide * 4, space: CGColorSpace(name: CGColorSpace.sRGB) ?? CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue)
                page?.draw(image, in: CGRect(x: 0, y: 0, width: wide, height: high))
            }
            try? output?.write(contentsOf: pixels)
            frames += 1
        }
    }
}
#endif
