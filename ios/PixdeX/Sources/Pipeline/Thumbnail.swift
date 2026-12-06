import CoreGraphics
import Foundation
import ImageIO
import UniformTypeIdentifiers

/// Same rules as `generateThumbnail` in agent/src/thumbnail.ts: long edge at most 400 px (fit inside, never enlarged),
/// JPEG quality 80. The input is already upright (see `ImageDecode`), so the JPEG has no orientation tag.
func makeThumbnail(_ cg: CGImage) -> Data {
    let longEdge = 400.0
    let scale = min(1, longEdge / Double(max(cg.width, cg.height)))
    let width = max(1, Int((Double(cg.width) * scale).rounded()))
    let height = max(1, Int((Double(cg.height) * scale).rounded()))
    let space = CGColorSpace(name: CGColorSpace.sRGB)!
    guard let context = CGContext(data: nil, width: width, height: height, bitsPerComponent: 8, bytesPerRow: 0,
                                  space: space, bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue) else { return Data() }
    context.interpolationQuality = .high
    context.draw(cg, in: CGRect(x: 0, y: 0, width: width, height: height))
    guard let small = context.makeImage() else { return Data() }
    let out = NSMutableData()
    guard let destination = CGImageDestinationCreateWithData(out, UTType.jpeg.identifier as CFString, 1, nil) else {
        return Data()
    }
    CGImageDestinationAddImage(destination, small, [kCGImageDestinationLossyCompressionQuality: 0.8] as CFDictionary)
    CGImageDestinationFinalize(destination)
    return out as Data
}
