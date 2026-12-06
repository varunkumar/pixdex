import CoreGraphics
import Foundation
import ImageIO

/// Reads pictures with Image I/O. The result is upright (EXIF orientation applied) with the long edge at most `maxSide`.
enum ImageDecode {
    static func upright(url: URL, maxSide: Int) -> CGImage? {
        CGImageSourceCreateWithURL(url as CFURL, nil).flatMap { upright($0, maxSide: maxSide) }
    }

    static func upright(data: Data, maxSide: Int) -> CGImage? {
        CGImageSourceCreateWithData(data as CFData, nil).flatMap { upright($0, maxSide: maxSide) }
    }

    private static func upright(_ source: CGImageSource, maxSide: Int) -> CGImage? {
        guard CGImageSourceGetCount(source) > 0 else { return nil }
        let size = (CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [CFString: Any]).flatMap { p -> Int? in
            guard let w = p[kCGImagePropertyPixelWidth] as? Int, let h = p[kCGImagePropertyPixelHeight] as? Int else { return nil }
            return max(w, h)
        }
        let options: [CFString: Any] = [
            kCGImageSourceCreateThumbnailFromImageAlways: true,
            kCGImageSourceCreateThumbnailWithTransform: true,
            // Never ask for more pixels than the picture has.
            kCGImageSourceThumbnailMaxPixelSize: min(maxSide, size ?? maxSide),
        ]
        return CGImageSourceCreateThumbnailAtIndex(source, 0, options as CFDictionary)
    }
}

/// Facts that the agent reads from EXIF (agent/src/exif.ts), read here with Image I/O. Fields stay nil when absent.
struct FileMetadata: Equatable {
    var dateTime: String?
    var width: Int?
    var height: Int?
    var format: String?
    var cameraMake: String?
    var cameraModel: String?
    var lensModel: String?
    var focalLength: Double?
    var fNumber: Double?
    var exposureTime: Double?
    var iso: Int?
    var latitude: Double?
    var longitude: Double?

    init() {}

    init(url: URL) {
        guard let source = CGImageSourceCreateWithURL(url as CFURL, nil),
              let p = CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [CFString: Any] else { return }
        let exif = p[kCGImagePropertyExifDictionary] as? [CFString: Any] ?? [:]
        let tiff = p[kCGImagePropertyTIFFDictionary] as? [CFString: Any] ?? [:]
        let gps = p[kCGImagePropertyGPSDictionary] as? [CFString: Any] ?? [:]

        // As the agent: the displayed size, so a quarter turn (orientation 5 to 8) swaps width and height.
        let w = p[kCGImagePropertyPixelWidth] as? Int, h = p[kCGImagePropertyPixelHeight] as? Int
        if (p[kCGImagePropertyOrientation] as? Int ?? 1) >= 5 { (width, height) = (h, w) } else { (width, height) = (w, h) }
        format = Self.format(CGImageSourceGetType(source) as String?)
        dateTime = Self.cameraTime((exif[kCGImagePropertyExifDateTimeOriginal] ?? exif[kCGImagePropertyExifDateTimeDigitized]) as? String)
        cameraMake = Self.text(tiff[kCGImagePropertyTIFFMake])
        cameraModel = Self.text(tiff[kCGImagePropertyTIFFModel])
        lensModel = Self.text(exif[kCGImagePropertyExifLensModel])
        focalLength = Self.number(exif[kCGImagePropertyExifFocalLength])
        fNumber = Self.number(exif[kCGImagePropertyExifFNumber])
        exposureTime = Self.number(exif[kCGImagePropertyExifExposureTime])
        iso = (exif[kCGImagePropertyExifISOSpeedRatings] as? [Any])?.first.flatMap(Self.number).map { Int($0.rounded()) }
        if let lat = Self.number(gps[kCGImagePropertyGPSLatitude]), let lon = Self.number(gps[kCGImagePropertyGPSLongitude]) {
            latitude = (gps[kCGImagePropertyGPSLatitudeRef] as? String) == "S" ? -lat : lat
            longitude = (gps[kCGImagePropertyGPSLongitudeRef] as? String) == "W" ? -lon : lon
        }
    }

    private static func text(_ value: Any?) -> String? {
        guard let s = (value as? String)?.trimmingCharacters(in: .whitespacesAndNewlines), !s.isEmpty else { return nil }
        return s
    }

    private static func number(_ value: Any?) -> Double? {
        guard let n = (value as? NSNumber)?.doubleValue, n.isFinite else { return nil }
        return n
    }

    /// `YYYY-MM-DDTHH:MM:SS`, the camera clock with no time zone. Empty and impossible dates give nil.
    static func cameraTime(_ value: String?) -> String? {
        guard let value, let m = value.wholeMatch(of: /(\d{4})[:-](\d{2})[:-](\d{2})[ T](\d{2}):(\d{2}):(\d{2}).*/) else { return nil }
        guard let year = Int(m.1), let month = Int(m.2), let day = Int(m.3),
              let hour = Int(m.4), let minute = Int(m.5), let second = Int(m.6),
              year > 0, (1...12).contains(month), hour < 24, minute < 60, second < 60 else { return nil }
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = TimeZone(identifier: "UTC")!
        guard let date = calendar.date(from: DateComponents(year: year, month: month, day: 1)),
              let days = calendar.range(of: .day, in: .month, for: date), days.contains(day) else { return nil }
        return "\(m.1)-\(m.2)-\(m.3)T\(m.4):\(m.5):\(m.6)"
    }

    /// The names that sharp gives, so the Worker sees the same words from both sources.
    static func format(_ type: String?) -> String? {
        switch type {
        case "public.jpeg": return "jpeg"
        case "public.heic", "public.heif": return "heif"
        case "public.png": return "png"
        case "public.tiff", "com.adobe.raw-image": return "tiff"
        case "com.compuserve.gif": return "gif"
        case "org.webmproject.webp": return "webp"
        default: return nil
        }
    }
}
