import CoreGraphics
import CoreML
import CoreVideo
import Foundation
import ImageIO

/// An 8-bit sRGB image as plain bytes, so resizing matches OpenCV on the Mac.
struct Raster {
    let width: Int
    let height: Int
    var pixels: [UInt8] // RGB, row by row

    init(width: Int, height: Int) {
        self.width = width
        self.height = height
        pixels = [UInt8](repeating: 0, count: width * height * 3)
    }

    init(_ image: CGImage) {
        self.init(width: image.width, height: image.height)
        var rgba = [UInt8](repeating: 0, count: width * height * 4)
        rgba.withUnsafeMutableBytes { buffer in
            let context = CGContext(data: buffer.baseAddress, width: width, height: height, bitsPerComponent: 8,
                                    bytesPerRow: width * 4, space: CGColorSpace(name: CGColorSpace.sRGB)!,
                                    bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue)!
            context.draw(image, in: CGRect(x: 0, y: 0, width: width, height: height))
        }
        for i in 0..<(width * height) {
            for c in 0..<3 { pixels[i * 3 + c] = rgba[i * 4 + c] }
        }
    }

    /// An upright copy with the longest side capped, as the Mac agent makes before each step.
    static func upright(_ data: Data, maxSide: Int) -> CGImage? {
        guard let source = CGImageSourceCreateWithData(data as CFData, nil) else { return nil }
        let options: [CFString: Any] = [
            kCGImageSourceCreateThumbnailFromImageAlways: true,
            kCGImageSourceCreateThumbnailWithTransform: true,
            kCGImageSourceThumbnailMaxPixelSize: maxSide,
        ]
        return CGImageSourceCreateThumbnailAtIndex(source, 0, options as CFDictionary)
    }

    /// Writes into the top left of a canvas, using the map from output to input pixel coordinates.
    /// Bilinear. Points outside the input are black.
    func sample(width outWidth: Int, height outHeight: Int, clampToEdge: Bool,
                map: (Double, Double) -> (Double, Double)) -> Raster {
        var out = Raster(width: outWidth, height: outHeight)
        for y in 0..<outHeight {
            for x in 0..<outWidth {
                var (u, v) = map(Double(x), Double(y))
                if clampToEdge {
                    u = min(max(u, 0), Double(width - 1))
                    v = min(max(v, 0), Double(height - 1))
                }
                let x0 = Int(u.rounded(.down)), y0 = Int(v.rounded(.down))
                let fx = u - Double(x0), fy = v - Double(y0)
                for c in 0..<3 {
                    func at(_ px: Int, _ py: Int) -> Double {
                        px >= 0 && py >= 0 && px < width && py < height ? Double(pixels[(py * width + px) * 3 + c]) : 0
                    }
                    let top = at(x0, y0) * (1 - fx) + at(x0 + 1, y0) * fx
                    let bottom = at(x0, y0 + 1) * (1 - fx) + at(x0 + 1, y0 + 1) * fx
                    out.pixels[(y * outWidth + x) * 3 + c] = UInt8(min(max((top * (1 - fy) + bottom * fy).rounded(), 0), 255))
                }
            }
        }
        return out
    }

    /// The same sampling grid as cv2.resize with its default (bilinear, no smoothing).
    func resized(width outWidth: Int, height outHeight: Int) -> Raster {
        let sx = Double(width) / Double(outWidth), sy = Double(height) / Double(outHeight)
        return sample(width: outWidth, height: outHeight, clampToEdge: true) { x, y in
            ((x + 0.5) * sx - 0.5, (y + 0.5) * sy - 0.5)
        }
    }

    /// A Core ML input of the given side. The image goes top left, the rest stays black.
    func pixelBuffer(side: Int) -> CVPixelBuffer {
        var buffer: CVPixelBuffer?
        CVPixelBufferCreate(nil, side, side, kCVPixelFormatType_32BGRA, nil, &buffer)
        CVPixelBufferLockBaseAddress(buffer!, [])
        defer { CVPixelBufferUnlockBaseAddress(buffer!, []) }
        let base = CVPixelBufferGetBaseAddress(buffer!)!.assumingMemoryBound(to: UInt8.self)
        let stride = CVPixelBufferGetBytesPerRow(buffer!)
        for y in 0..<side {
            for x in 0..<side {
                let o = y * stride + x * 4
                let inside = x < width && y < height
                let i = inside ? (y * width + x) * 3 : 0
                base[o] = inside ? pixels[i + 2] : 0
                base[o + 1] = inside ? pixels[i + 1] : 0
                base[o + 2] = inside ? pixels[i] : 0
                base[o + 3] = 255
            }
        }
        return buffer!
    }
}

enum Models {
    /// Compiles a .mlpackage file and loads it. The caller releases it to free the memory.
    /// With a cache folder, the compiled model stays there for the next run.
    static func load(_ package: URL, cache: URL? = nil) async throws -> MLModel {
        let kept = cache?.appendingPathComponent(package.deletingPathExtension().lastPathComponent + ".mlmodelc")
        let files = FileManager.default
        func changed(_ url: URL) -> Date {
            (try? files.attributesOfItem(atPath: url.path)[.modificationDate] as? Date) ?? .distantPast
        }
        var compiled: URL
        if let kept, files.fileExists(atPath: kept.path), changed(kept) >= changed(package) {
            compiled = kept
        } else {
            compiled = try await MLModel.compileModel(at: package)
            if let kept {
                try files.createDirectory(at: kept.deletingLastPathComponent(), withIntermediateDirectories: true)
                try? files.removeItem(at: kept)
                try files.moveItem(at: compiled, to: kept)
                compiled = kept
            }
        }
        let configuration = MLModelConfiguration()
        configuration.computeUnits = .all
        return try MLModel(contentsOf: compiled, configuration: configuration)
    }

    static func run(_ model: MLModel, image: CVPixelBuffer) throws -> MLFeatureProvider {
        let input = try MLDictionaryFeatureProvider(dictionary: ["image": MLFeatureValue(pixelBuffer: image)])
        return try model.prediction(from: input)
    }

    static func floats(_ output: MLFeatureProvider, _ name: String) -> [Float] {
        MLShapedArray<Float>(converting: output.featureValue(for: name)!.multiArrayValue!).scalars
    }
}
