import CoreGraphics
import Foundation
import ImageIO
import UniformTypeIdentifiers

/// Pictures for tests: a flat colour with a bright block in the top left corner.
enum TestImages {
    static func cgImage(width: Int, height: Int) -> CGImage {
        let context = CGContext(data: nil, width: width, height: height, bitsPerComponent: 8, bytesPerRow: 0,
                                space: CGColorSpace(name: CGColorSpace.sRGB)!,
                                bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue)!
        context.setFillColor(CGColor(red: 0.1, green: 0.4, blue: 0.2, alpha: 1))
        context.fill(CGRect(x: 0, y: 0, width: width, height: height))
        context.setFillColor(CGColor(red: 1, green: 1, blue: 1, alpha: 1))
        // Top left in the image (Core Graphics origin is bottom left).
        context.fill(CGRect(x: 0, y: height - height / 4, width: width / 4, height: height / 4))
        return context.makeImage()!
    }

    static func jpeg(width: Int, height: Int, orientation: Int = 1) -> Data {
        let data = NSMutableData()
        let destination = CGImageDestinationCreateWithData(data, UTType.jpeg.identifier as CFString, 1, nil)!
        CGImageDestinationAddImage(destination, cgImage(width: width, height: height),
                                   [kCGImagePropertyOrientation: orientation] as CFDictionary)
        CGImageDestinationFinalize(destination)
        return data as Data
    }
}
