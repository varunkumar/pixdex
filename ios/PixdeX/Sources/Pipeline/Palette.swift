import CoreGraphics
import Foundation

/// The dominant colors of a photo. A Swift copy of `paletteFromRgb` in shared/colors.ts: change both together.
/// `PaletteTests` runs shared/colors.golden.json against this copy. The method: docs/agents/colors.md.
enum Palette {
    static let names = ["Red", "Orange", "Yellow", "Green", "Teal", "Blue", "Purple", "Pink", "Brown", "Beige",
                        "White", "Grey", "Black"]
    static let version = 1
    static let sample = 64
    static let maxColors = 3
    static let minShare = 10

    struct Color: Equatable {
        var name: String
        var hex: String
        var share: Int
    }

    private static func linear(_ c: Double) -> Double {
        let v = c / 255
        return v <= 0.04045 ? v / 12.92 : pow((v + 0.055) / 1.055, 2.4)
    }

    /// sRGB (0 to 255) to OKLCH: L 0 to 1, C about 0 to 0.37, h in degrees 0 to 360.
    static func oklch(_ r: Double, _ g: Double, _ b: Double) -> (Double, Double, Double) {
        let (R, G, B) = (linear(r), linear(g), linear(b))
        let l = cbrt(0.4122214708 * R + 0.5363325363 * G + 0.0514459929 * B)
        let m = cbrt(0.2119034982 * R + 0.6806995451 * G + 0.1073969566 * B)
        let s = cbrt(0.0883024619 * R + 0.2817188376 * G + 0.6299787005 * B)
        let L = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s
        let A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s
        let Bb = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s
        var h = atan2(Bb, A) * 180 / Double.pi
        if h < 0 { h += 360 }
        return (L, hypot(A, Bb), h)
    }

    /// The name of one OKLCH color. The first rule that applies wins.
    static func nameOf(_ L: Double, _ C: Double, _ h: Double) -> String {
        if L < 0.25 { return "Black" }
        if C < 0.035 { return L > 0.9 ? "White" : L < 0.35 ? "Black" : "Grey" }
        if h >= 30 && h < 100 && C < 0.13 { return L > 0.72 ? "Beige" : "Brown" }
        if h < 12 || h >= 345 { return L > 0.68 ? "Pink" : "Red" }
        if h < 45 { return "Red" }
        if h < 75 { return "Orange" }
        if h < 115 { return "Yellow" }
        if h < 170 { return "Green" }
        if h < 215 { return "Teal" }
        if h < 280 { return "Blue" }
        if h < 320 { return "Purple" }
        return "Pink"
    }

    /// At most 3 names with a share of at least 10%, biggest first. `channels` is 3 (RGB) or 4 (alpha ignored).
    static func fromRgb(_ rgb: [UInt8], width: Int, height: Int, channels: Int = 3) -> [Color] {
        var weight = [Double](repeating: 0, count: names.count)
        var sums = [[Double]](repeating: [0, 0, 0], count: names.count)
        var total = 0.0
        for y in 0..<max(height, 0) {
            let fy = height > 1 ? Double(y) / Double(height - 1) : 0.5
            for x in 0..<max(width, 0) {
                let fx = width > 1 ? Double(x) / Double(width - 1) : 0.5
                let i = (y * width + x) * channels
                let (r, g, b) = (Double(rgb[i]), Double(rgb[i + 1]), Double(rgb[i + 2]))
                let (L, C, h) = oklch(r, g, b)
                let center = 1 - 0.5 * min(1, hypot(fx - 0.5, fy - 0.5) / 0.7071)
                let w = (0.15 + pow(min(1, C / 0.15), 2) * 2) * center
                let n = names.firstIndex(of: nameOf(L, C, h))!
                weight[n] += w
                sums[n][0] += r * w
                sums[n][1] += g * w
                sums[n][2] += b * w
                total += w
            }
        }
        if total == 0 { return [] }
        var kept: [(n: Int, share: Int)] = []
        for n in names.indices {
            let share = Int((weight[n] / total * 100).rounded())
            if share >= minShare { kept.append((n: n, share: share)) }
        }
        kept.sort { $0.share != $1.share ? $0.share > $1.share : $0.n < $1.n }
        return kept.prefix(maxColors).map { c -> Color in
            let w = weight[c.n]
            let hex = sums[c.n].map { (s: Double) -> String in String(format: "%02X", Int((s / w).rounded())) }
            return Color(name: names[c.n], hex: "#" + hex.joined(), share: c.share)
        }
    }

    /// The colors of the thumbnail JPEG (as the agent does, so each source gives the same result), as the Worker
    /// stores them: lowercase names. Nil when the JPEG does not decode. Cost: one 64 x 64 draw and 4,096 pixels.
    static func payload(thumbnailJpeg: Data) -> PalettePayload? {
        guard let image = ImageDecode.upright(data: thumbnailJpeg, maxSide: 400) else { return nil }
        var pixels = [UInt8](repeating: 0, count: sample * sample * 4)
        let drawn = pixels.withUnsafeMutableBytes { buffer -> Bool in
            guard let context = CGContext(data: buffer.baseAddress, width: sample, height: sample, bitsPerComponent: 8,
                                          bytesPerRow: sample * 4, space: CGColorSpace(name: CGColorSpace.sRGB)!,
                                          bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue) else { return false }
            context.interpolationQuality = .high
            context.draw(image, in: CGRect(x: 0, y: 0, width: sample, height: sample))
            return true
        }
        guard drawn else { return nil }
        let colors = fromRgb(pixels, width: sample, height: sample, channels: 4)
        return PalettePayload(version: version, colors: colors.map {
            PaletteEntry(name: $0.name.lowercased(), hex: $0.hex, share: $0.share)
        })
    }
}
