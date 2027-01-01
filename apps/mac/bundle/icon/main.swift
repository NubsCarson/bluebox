import AppKit

let folder = URL(fileURLWithPath: CommandLine.arguments[1], isDirectory: true)
try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)

func draw(in square: NSRect) {
    let unit = square.width / 30
    NSColor(srgbRed: 0x1F / 255, green: 0x5F / 255, blue: 0xD6 / 255, alpha: 1).setFill()
    NSBezierPath(roundedRect: square, xRadius: 6.75 * unit, yRadius: 6.75 * unit).fill()
    NSColor.white.setFill()
    for x in [9.3, 15, 20.7] {
        for y in [9.3, 15, 20.7] { NSBezierPath(ovalIn: NSRect(x: square.minX + (x - 2.2) * unit, y: square.minY + (y - 2.2) * unit, width: 4.4 * unit, height: 4.4 * unit)).fill() }
    }
}

for points in [16, 32, 128, 256, 512] {
    for scale in [1, 2] {
        let pixels = points * scale
        guard let place = NSBitmapImageRep(
            bitmapDataPlanes: nil, pixelsWide: pixels, pixelsHigh: pixels, bitsPerSample: 8, samplesPerPixel: 4,
            hasAlpha: true, isPlanar: false, colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0
        ), let context = NSGraphicsContext(bitmapImageRep: place) else { fatalError("No room for \(pixels) pixels") }
        NSGraphicsContext.current = context
        let side = Double(pixels) * 824 / 1024
        draw(in: NSRect(x: (Double(pixels) - side) / 2, y: (Double(pixels) - side) / 2, width: side, height: side))
        context.flushGraphics()
        let name = "icon_\(points)x\(points)\(scale == 2 ? "@2x" : "").png"
        try place.representation(using: .png, properties: [:])?.write(to: folder.appending(path: name))
    }
}
