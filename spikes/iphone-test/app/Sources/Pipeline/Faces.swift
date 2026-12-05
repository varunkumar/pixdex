import CoreML
import Foundation

/// The same steps as insightface FaceAnalysis(buffalo_l) in agent/sidecar/server.py.
struct Face: Codable {
    var bbox: [Float] // x1, y1, x2, y2 in pixels of the input image
    var detScore: Float
    var embedding: [Float] // 512 values, length 1
}

struct FacePipeline {
    static let detectSide = 640
    static let scoreThreshold: Float = 0.5
    static let overlapThreshold: Float = 0.4
    static let template: [(Double, Double)] = [
        (38.2946, 51.6963), (73.5318, 51.5014), (56.0252, 71.7366), (41.5493, 92.3655), (70.7299, 92.2041),
    ]

    let detector: MLModel
    let embedder: MLModel

    private struct Candidate {
        var box: [Float]
        var score: Float
        var points: [Float]
    }

    func faces(in image: Raster) throws -> [Face] {
        try detect(image).map { candidate in
            let output = try Models.run(embedder, image: align(image, candidate.points).pixelBuffer(side: 112))
            let raw = Models.floats(output, "embedding")
            let length = raw.reduce(0) { $0 + $1 * $1 }.squareRoot()
            return Face(bbox: candidate.box, detScore: candidate.score, embedding: raw.map { $0 / length })
        }
    }

    private func detect(_ image: Raster) throws -> [Candidate] {
        let side = Self.detectSide
        let ratio = Double(image.height) / Double(image.width)
        let width = ratio > 1 ? Int(Double(side) / ratio) : side
        let height = ratio > 1 ? side : Int(Double(side) * ratio)
        let scale = Float(height) / Float(image.height)
        let input = image.resized(width: width, height: height).pixelBuffer(side: side)
        let output = try Models.run(detector, image: input)

        var found: [Candidate] = []
        for stride in [8, 16, 32] {
            let scores = Models.floats(output, "scores\(stride)")
            let boxes = Models.floats(output, "boxes\(stride)")
            let points = Models.floats(output, "points\(stride)")
            let cells = side / stride
            for i in scores.indices where scores[i] >= Self.scoreThreshold {
                // Two anchors for each cell, with the same centre.
                let cx = Float((i / 2) % cells * stride), cy = Float((i / 2) / cells * stride)
                let s = Float(stride)
                let box = [cx - boxes[i * 4] * s, cy - boxes[i * 4 + 1] * s,
                           cx + boxes[i * 4 + 2] * s, cy + boxes[i * 4 + 3] * s].map { $0 / scale }
                let marks = (0..<10).map { k in ((k % 2 == 0 ? cx : cy) + points[i * 10 + k] * s) / scale }
                found.append(Candidate(box: box, score: scores[i], points: marks))
            }
        }
        var keep: [Candidate] = []
        for candidate in found.sorted(by: { $0.score > $1.score })
        where keep.allSatisfy({ overlap($0.box, candidate.box) <= Self.overlapThreshold }) {
            keep.append(candidate)
        }
        return keep
    }

    private func overlap(_ a: [Float], _ b: [Float]) -> Float {
        func area(_ r: [Float]) -> Float { (r[2] - r[0] + 1) * (r[3] - r[1] + 1) }
        let w = max(0, min(a[2], b[2]) - max(a[0], b[0]) + 1)
        let h = max(0, min(a[3], b[3]) - max(a[1], b[1]) + 1)
        return w * h / (area(a) + area(b) - w * h)
    }

    /// The least-squares similarity transform from the five points to the ArcFace template.
    private func align(_ image: Raster, _ points: [Float]) -> Raster {
        let from = (0..<5).map { (Double(points[$0 * 2]), Double(points[$0 * 2 + 1])) }
        let to = Self.template
        let fx = from.map(\.0).reduce(0, +) / 5, fy = from.map(\.1).reduce(0, +) / 5
        let tx = to.map(\.0).reduce(0, +) / 5, ty = to.map(\.1).reduce(0, +) / 5
        var dot = 0.0, cross = 0.0, norm = 0.0
        for (p, q) in zip(from, to) {
            let px = p.0 - fx, py = p.1 - fy, qx = q.0 - tx, qy = q.1 - ty
            dot += px * qx + py * qy
            cross += px * qy - py * qx
            norm += px * px + py * py
        }
        let a = dot / norm, b = cross / norm
        let det = a * a + b * b
        // Inverse map: from a template pixel back to the image.
        return image.sample(width: 112, height: 112, clampToEdge: false) { x, y in
            let dx = x - (tx - a * fx + b * fy), dy = y - (ty - b * fx - a * fy)
            return ((a * dx + b * dy) / det, (-b * dx + a * dy) / det)
        }
    }
}
