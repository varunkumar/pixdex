// Draws the app icon and launch mark from public/favicon.svg. Run: swift make-assets.swift (in app/)
import AppKit

func rgb(_ hex: Int) -> CGColor {
    CGColor(srgbRed: CGFloat(hex >> 16 & 255) / 255, green: CGFloat(hex >> 8 & 255) / 255,
            blue: CGFloat(hex & 255) / 255, alpha: 1)
}

/// The PixdeX mark in its 512-unit space. `background` is nil for a transparent image.
func draw(size: Int, background: Int?, to path: String) throws {
    let info = background == nil ? CGImageAlphaInfo.premultipliedLast : CGImageAlphaInfo.noneSkipLast
    let c = CGContext(data: nil, width: size, height: size, bitsPerComponent: 8, bytesPerRow: 0,
                      space: CGColorSpace(name: CGColorSpace.sRGB)!, bitmapInfo: info.rawValue)!
    c.translateBy(x: 0, y: CGFloat(size))
    c.scaleBy(x: CGFloat(size) / 512, y: -CGFloat(size) / 512)
    if let background {
        c.setFillColor(rgb(background))
        c.fill(CGRect(x: 0, y: 0, width: 512, height: 512))
    }
    c.setLineWidth(44)
    c.setLineCap(.round)
    c.setLineJoin(.round)
    // start, line end, curve control, curve end, line end, colour
    let corners: [(CGPoint, CGPoint, CGPoint, CGPoint, CGPoint, Int)] = [
        (.init(x: 104, y: 184), .init(x: 104, y: 112), .init(x: 104, y: 96), .init(x: 120, y: 96), .init(x: 192, y: 96), 0x00E5F5),
        (.init(x: 320, y: 96), .init(x: 392, y: 96), .init(x: 408, y: 96), .init(x: 408, y: 112), .init(x: 408, y: 184), 0xFFFFFF),
        (.init(x: 104, y: 328), .init(x: 104, y: 400), .init(x: 104, y: 416), .init(x: 120, y: 416), .init(x: 192, y: 416), 0xFFFFFF),
        (.init(x: 320, y: 416), .init(x: 392, y: 416), .init(x: 408, y: 416), .init(x: 408, y: 400), .init(x: 408, y: 328), 0xA855F7),
    ]
    for (start, a, control, b, end, colour) in corners {
        c.setStrokeColor(rgb(colour))
        c.move(to: start)
        c.addLine(to: a)
        c.addQuadCurve(to: b, control: control)
        c.addLine(to: end)
        c.strokePath()
    }
    c.setFillColor(rgb(0x00E5F5))
    c.fillEllipse(in: CGRect(x: 220, y: 220, width: 72, height: 72))
    let png = NSBitmapImageRep(cgImage: c.makeImage()!).representation(using: .png, properties: [:])!
    try png.write(to: URL(fileURLWithPath: path))
}

// iOS rounds the corners itself, so the icon is a full opaque square.
try draw(size: 1024, background: 0x0B1220, to: "Assets.xcassets/AppIcon.appiconset/icon.png")
try draw(size: 360, background: nil, to: "Assets.xcassets/LaunchMark.imageset/mark.png")
