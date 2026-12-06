import CoreGraphics
import Foundation
import ImageIO
import UniformTypeIdentifiers

/// A padded square JPEG of one face, as the agent makes it (`cropFace` in `agent/src/faces/scanFaces.ts`).
/// The box is in fractions of the upright picture. The square is 1.6 times the longer box side, clamped inside the
/// picture, and is shrunk to 192 px (never enlarged). Returns empty data when the crop cannot be made.
func makeFaceCrop(_ image: CGImage, x: Double, y: Double, w: Double, h: Double) -> Data {
    let width = Double(image.width), height = Double(image.height)
    let side = max(1, min(min(width, height), max(w * width, h * height) * 1.6).rounded())
    let cx = (x + w / 2) * width, cy = (y + h / 2) * height
    let left = min(max(0, (cx - side / 2).rounded()), width - side)
    let top = min(max(0, (cy - side / 2).rounded()), height - side)
    guard let square = image.cropping(to: CGRect(x: left, y: top, width: side, height: side)) else { return Data() }
    let target = max(1, Int(min(192, side)))
    let space = CGColorSpace(name: CGColorSpace.sRGB)!
    guard let context = CGContext(data: nil, width: target, height: target, bitsPerComponent: 8, bytesPerRow: 0,
                                  space: space, bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue) else { return Data() }
    context.interpolationQuality = .high
    context.draw(square, in: CGRect(x: 0, y: 0, width: target, height: target))
    guard let small = context.makeImage() else { return Data() }
    let out = NSMutableData()
    guard let destination = CGImageDestinationCreateWithData(out, UTType.jpeg.identifier as CFString, 1, nil) else {
        return Data()
    }
    CGImageDestinationAddImage(destination, small, [kCGImageDestinationLossyCompressionQuality: 0.85] as CFDictionary)
    CGImageDestinationFinalize(destination)
    return out as Data
}
