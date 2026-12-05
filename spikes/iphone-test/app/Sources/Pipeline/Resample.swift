import CoreGraphics
import Foundation

/// The resize of Pillow, which the Mac species code uses: the filter widens when the image shrinks.
enum ResampleFilter {
    case bilinear, bicubic

    var support: Double { self == .bilinear ? 1 : 2 }

    func weight(_ x: Double) -> Double {
        let d = abs(x)
        if self == .bilinear { return max(0, 1 - d) }
        let a = -0.5
        if d < 1 { return ((a + 2) * d - (a + 3)) * d * d + 1 }
        if d < 2 { return (((d - 5) * d + 8) * d - 4) * a }
        return 0
    }

    /// For each output position: the first input position and the weights from there.
    func table(from input: Int, to output: Int) -> [(Int, [Double])] {
        let scale = Double(input) / Double(output)
        let filterScale = max(scale, 1)
        let reach = support * filterScale
        return (0..<output).map { position in
            let centre = (Double(position) + 0.5) * scale
            let first = max(Int(centre - reach + 0.5), 0)
            let last = min(Int(centre + reach + 0.5), input)
            let weights = (first..<last).map { weight((Double($0) - centre + 0.5) / filterScale) }
            let total = weights.reduce(0, +)
            return (first, weights.map { total == 0 ? 0 : $0 / total })
        }
    }
}

extension Raster {
    func filtered(width outWidth: Int, height outHeight: Int, filter: ResampleFilter) -> Raster {
        var middle = Raster(width: outWidth, height: height)
        let columns = filter.table(from: width, to: outWidth)
        let rows = filter.table(from: height, to: outHeight)
        func byte(_ v: Double) -> UInt8 { UInt8(min(max(v + 0.5, 0), 255)) }
        pixels.withUnsafeBufferPointer { source in
            for y in 0..<height {
                for (x, (first, weights)) in columns.enumerated() {
                    var r = 0.0, g = 0.0, b = 0.0
                    var i = (y * width + first) * 3
                    for w in weights {
                        r += Double(source[i]) * w
                        g += Double(source[i + 1]) * w
                        b += Double(source[i + 2]) * w
                        i += 3
                    }
                    let o = (y * outWidth + x) * 3
                    middle.pixels[o] = byte(r)
                    middle.pixels[o + 1] = byte(g)
                    middle.pixels[o + 2] = byte(b)
                }
            }
        }
        var out = Raster(width: outWidth, height: outHeight)
        middle.pixels.withUnsafeBufferPointer { source in
            for (y, (first, weights)) in rows.enumerated() {
                for x in 0..<(outWidth * 3) {
                    var v = 0.0
                    for (k, w) in weights.enumerated() { v += Double(source[(first + k) * outWidth * 3 + x]) * w }
                    out.pixels[y * outWidth * 3 + x] = byte(v)
                }
            }
        }
        return out
    }

    func cropped(x: Int, y: Int, width outWidth: Int, height outHeight: Int) -> Raster {
        var out = Raster(width: max(outWidth, 1), height: max(outHeight, 1))
        for row in 0..<out.height {
            let from = ((y + row) * width + x) * 3
            out.pixels.replaceSubrange(row * out.width * 3..<(row + 1) * out.width * 3,
                                       with: pixels[from..<from + out.width * 3])
        }
        return out
    }

    /// A square canvas with the image at the top left.
    func padded(side: Int, value: UInt8) -> Raster {
        var out = Raster(width: side, height: side)
        out.pixels = [UInt8](repeating: value, count: side * side * 3)
        for row in 0..<height {
            out.pixels.replaceSubrange(row * side * 3..<(row * side + width) * 3,
                                       with: pixels[row * width * 3..<(row + 1) * width * 3])
        }
        return out
    }

    /// An sRGB image of these bytes, to save a copy that other tools read the same way.
    func cgImage() -> CGImage? {
        guard let provider = CGDataProvider(data: Data(pixels) as CFData) else { return nil }
        return CGImage(width: width, height: height, bitsPerComponent: 8, bitsPerPixel: 24, bytesPerRow: width * 3,
                       space: CGColorSpace(name: CGColorSpace.sRGB)!, bitmapInfo: CGBitmapInfo(rawValue: 0),
                       provider: provider, decode: nil, shouldInterpolate: false, intent: .defaultIntent)
    }
}
