// 画图标：一个想法长出三条线
import AppKit
let out = CommandLine.arguments[1]
for (name, px) in [("16x16", 16), ("16x16@2x", 32), ("32x32", 32), ("32x32@2x", 64), ("128x128", 128), ("128x128@2x", 256), ("256x256", 256), ("256x256@2x", 512), ("512x512", 512), ("512x512@2x", 1024)] {
    let r = NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: px, pixelsHigh: px, bitsPerSample: 8, samplesPerPixel: 4, hasAlpha: true, isPlanar: false, colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0)!
    NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: r); let c = NSGraphicsContext.current!.cgContext; c.scaleBy(x: CGFloat(px) / 1024, y: CGFloat(px) / 1024)
    let ink = NSColor(red: 0.106, green: 0.122, blue: 0.137, alpha: 1), ai = NSColor(red: 0.09, green: 0.4, blue: 0.76, alpha: 1)
    let plate = NSBezierPath(roundedRect: NSRect(x: 100, y: 100, width: 824, height: 824), xRadius: 186, yRadius: 186)
    c.saveGState(); c.setShadow(offset: CGSize(width: 0, height: -10), blur: 22, color: NSColor(white: 0, alpha: 0.28).cgColor); NSColor.white.setFill(); plate.fill(); c.restoreGState()
    for (y, col) in [(742.0, ink), (512.0, ai), (282.0, ink)] {
        let p = NSBezierPath(); p.lineWidth = 44; p.lineCapStyle = .round; p.move(to: NSPoint(x: 330, y: 512)); p.curve(to: NSPoint(x: 690, y: y), controlPoint1: NSPoint(x: 510, y: 512), controlPoint2: NSPoint(x: 510, y: y)); col.setStroke(); p.stroke()
        col.setFill(); NSBezierPath(ovalIn: NSRect(x: 690 - 62, y: y - 62, width: 124, height: 124)).fill()
    }
    ink.setFill(); NSBezierPath(ovalIn: NSRect(x: 330 - 100, y: 412, width: 200, height: 200)).fill()
    try! r.representation(using: .png, properties: [:])!.write(to: URL(fileURLWithPath: "\(out)/icon_\(name).png"))
}
