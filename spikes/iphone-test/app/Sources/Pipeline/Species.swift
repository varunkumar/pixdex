import Accelerate
import CoreML
import Foundation

/// [common name, scientific name, class, score], the same JSON shape as the Mac sidecar.
struct Candidate: Codable {
    var common: String
    var scientific: String
    var kind: String
    var score: Double

    func encode(to encoder: Encoder) throws {
        var values = encoder.unkeyedContainer()
        try values.encode(common)
        try values.encode(scientific)
        try values.encode(kind)
        try values.encode(score)
    }

    init(common: String, scientific: String, kind: String, score: Double) {
        (self.common, self.scientific, self.kind, self.score) = (common, scientific, kind, score)
    }

    init(from decoder: Decoder) throws {
        var values = try decoder.unkeyedContainer()
        common = try values.decode(String.self)
        scientific = try values.decode(String.self)
        kind = try values.decode(String.self)
        score = try values.decode(Double.self)
    }
}

struct SpeciesBox: Codable {
    var box: [Double] // x0, y0, x1, y1 as fractions of the image
    var det: Double
    var kind = "bird"
    var preds: [Candidate]
}

struct SpeciesDetection: Codable {
    var model = "bioclip-2.5"
    var whole: [Candidate]
    var boxes: [SpeciesBox]
}

/// The text embeddings of one region's species, made on the Mac by convert/regions.py.
struct SpeciesRegion {
    private struct Info: Decodable {
        var logitScale: Float
        var dimensions: Int
        var meta: [[String]]
    }

    let logitScale: Float
    let dimensions: Int
    let meta: [[String]]
    let all: [Float] // one row for each species
    let birdRows: [Int]
    let birds: [Float]

    init(folder: URL, name: String) throws {
        let info = try JSONDecoder().decode(Info.self, from: Data(contentsOf: folder.appendingPathComponent("\(name).json")))
        let bytes = try Data(contentsOf: folder.appendingPathComponent("\(name).bin"))
        let values = bytes.withUnsafeBytes { Array($0.bindMemory(to: Float.self)) }
        let rows = info.meta.indices.filter { info.meta[$0][2] == "Aves" }
        (logitScale, dimensions, meta, all, birdRows) = (info.logitScale, info.dimensions, info.meta, values, rows)
        birds = rows.flatMap { values[($0 * info.dimensions)..<(($0 + 1) * info.dimensions)] }
    }

    /// The three best species: softmax over the candidates, as the sidecar does.
    func top(_ feature: [Float], birdsOnly: Bool) -> [Candidate] {
        let matrix = birdsOnly ? birds : all
        let count = matrix.count / dimensions
        var similarity = [Float](repeating: 0, count: count)
        vDSP_mmul(matrix, 1, feature, 1, &similarity, 1, vDSP_Length(count), 1, vDSP_Length(dimensions))
        let logits = similarity.map { $0 * logitScale }
        let largest = logits.max() ?? 0
        let weights = logits.map { exp($0 - largest) }
        let total = weights.reduce(0, +)
        return weights.indices.sorted { weights[$0] > weights[$1] }.prefix(3).map { index in
            let row = meta[birdsOnly ? birdRows[index] : index]
            return Candidate(common: row[0], scientific: row[1], kind: row[2],
                             score: (Double(weights[index] / total) * 1000).rounded() / 1000)
        }
    }
}

/// The same steps as identify() in agent/sidecar/species_server.py.
struct SpeciesPipeline {
    static let classifySide = 224
    static let detectSide = 960
    static let scoreThreshold: Float = 0.15
    static let overlapThreshold = 0.6
    static let maxBoxes = 5
    static let minArea = 0.003

    let classifier: MLModel
    let detector: MLModel

    func identify(_ image: Raster, region: SpeciesRegion) throws -> SpeciesDetection {
        let width = Double(image.width), height = Double(image.height)
        var boxes: [SpeciesBox] = []
        for (b, score) in try birdBoxes(image) {
            let pad = 0.1 * max(b[2] - b[0], b[3] - b[1])
            let x0 = Int(max(0, b[0] - pad)), y0 = Int(max(0, b[1] - pad))
            let crop = image.cropped(x: x0, y: y0,
                                     width: Int(min(width, b[2] + pad)) - x0, height: Int(min(height, b[3] + pad)) - y0)
            boxes.append(SpeciesBox(
                box: [b[0] / width, b[1] / height, b[2] / width, b[3] / height].map { ($0 * 10000).rounded() / 10000 },
                det: (Double(score) * 100).rounded() / 100,
                preds: region.top(try feature(crop), birdsOnly: true)))
        }
        return SpeciesDetection(whole: region.top(try feature(image), birdsOnly: false), boxes: boxes)
    }

    /// CLIP preprocessing: shortest side to 224 (bicubic), then the centre square.
    private func feature(_ image: Raster) throws -> [Float] {
        let side = Self.classifySide
        let short = min(image.width, image.height)
        let width = image.width == short ? side : side * image.width / short
        let height = image.height == short ? side : side * image.height / short
        let square = image.filtered(width: width, height: height, filter: .bicubic).cropped(
            x: Int((Double(width - side) / 2).rounded(.toNearestOrEven)),
            y: Int((Double(height - side) / 2).rounded(.toNearestOrEven)),
            width: side, height: side)
        let raw = Models.floats(try Models.run(classifier, image: square.pixelBuffer(side: side)), "embedding")
        let length = raw.reduce(0) { $0 + $1 * $1 }.squareRoot()
        return raw.map { $0 / length }
    }

    /// Bird boxes in image pixels, best first.
    private func birdBoxes(_ image: Raster) throws -> [([Double], Float)] {
        let side = max(image.width, image.height)
        let input = image.padded(side: side, value: 128)
            .filtered(width: Self.detectSide, height: Self.detectSide, filter: .bilinear)
        let output = try Models.run(detector, image: input.pixelBuffer(side: Self.detectSide))
        let scores = Models.floats(output, "scores")
        let boxes = Models.floats(output, "boxes") // centre x, centre y, width, height of the padded square

        var found: [([Double], Float)] = []
        for i in scores.indices where scores[i] > Self.scoreThreshold {
            let cx = Double(boxes[i * 4]), cy = Double(boxes[i * 4 + 1])
            let w = Double(boxes[i * 4 + 2]), h = Double(boxes[i * 4 + 3])
            func clamp(_ v: Double, _ limit: Int) -> Double { min(max(v * Double(side), 0), Double(limit)) }
            found.append(([clamp(cx - w / 2, image.width), clamp(cy - h / 2, image.height),
                           clamp(cx + w / 2, image.width), clamp(cy + h / 2, image.height)], scores[i]))
        }
        var keep: [([Double], Float)] = []
        for candidate in found.sorted(by: { $0.1 > $1.1 })
        where keep.allSatisfy({ overlap($0.0, candidate.0) <= Self.overlapThreshold }) {
            keep.append(candidate)
        }
        return keep.prefix(Self.maxBoxes).filter { b, _ in
            (b[2] - b[0]) * (b[3] - b[1]) / Double(image.width * image.height) >= Self.minArea
        }
    }

    private func overlap(_ a: [Double], _ b: [Double]) -> Double {
        func area(_ r: [Double]) -> Double { (r[2] - r[0]) * (r[3] - r[1]) }
        let inner = max(0, min(a[2], b[2]) - max(a[0], b[0])) * max(0, min(a[3], b[3]) - max(a[1], b[1]))
        let union = area(a) + area(b) - inner
        return union > 0 ? inner / union : 0
    }
}
