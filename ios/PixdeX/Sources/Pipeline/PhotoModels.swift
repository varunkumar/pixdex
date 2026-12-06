import CoreGraphics
import CoreML
import Foundation

/// Face and species models. A missing model throws `ModelError.missing`: the pipeline logs it as a failed step.
protocol PhotoModels: Sendable {
    func faces(in image: CGImage) async throws -> [Face]
    func species(in image: CGImage, region: String) async throws -> SpeciesDetection
}

enum ModelError: Error, LocalizedError, Equatable {
    case missing(String)
    var errorDescription: String? {
        switch self { case .missing(let name): return "models missing: \(name)" }
    }
}

/// Core ML models from the `models` folder in the app bundle (copied from `ios/PixdeX/models/` at build time).
/// A model loads on its first use. `release()` frees them (species models are most of the 2.6 GB peak).
actor CoreMLModels: PhotoModels {
    private let folder: URL?
    private let cache: URL
    private var facePipeline: FacePipeline?
    private var speciesPipeline: SpeciesPipeline?
    private var regions: [String: SpeciesRegion] = [:]

    init(folder: URL? = Bundle.main.url(forResource: "models", withExtension: nil)) {
        self.folder = folder
        self.cache = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
            .appendingPathComponent("models")
    }

    func faces(in image: CGImage) async throws -> [Face] {
        if facePipeline == nil {
            facePipeline = FacePipeline(detector: try await model("FaceDetector"), embedder: try await model("FaceEmbedder"))
        }
        let pipeline = facePipeline!
        return try autoreleasepool { try pipeline.faces(in: Raster(image)) }
    }

    func species(in image: CGImage, region: String) async throws -> SpeciesDetection {
        if speciesPipeline == nil {
            speciesPipeline = SpeciesPipeline(classifier: try await model("BioCLIPImage"), detector: try await model("OWLv2Bird"))
        }
        if regions[region] == nil {
            guard let folder, FileManager.default.fileExists(atPath: folder.appendingPathComponent("species/\(region).bin").path) else {
                throw ModelError.missing("species/\(region)")
            }
            regions[region] = try SpeciesRegion(folder: folder.appendingPathComponent("species"), name: region)
        }
        let pipeline = speciesPipeline!, loaded = regions[region]!
        return try autoreleasepool { try pipeline.identify(Raster(image), region: loaded) }
    }

    func release() {
        facePipeline = nil
        speciesPipeline = nil
        regions = [:]
    }

    private func model(_ name: String) async throws -> MLModel {
        guard let folder else { throw ModelError.missing(name) }
        let package = folder.appendingPathComponent("\(name).mlpackage")
        guard FileManager.default.fileExists(atPath: package.path) else { throw ModelError.missing(name) }
        return try await Models.load(package, cache: cache)
    }
}

/// The same rule as agent/species/regions.json, for the photo position only. The album pattern rule is not used.
func speciesRegion(latitude: Double?, longitude: Double?) -> String {
    guard let latitude, let longitude, (11.5...18.5).contains(latitude), (74.0...78.6).contains(longitude) else { return "IN" }
    return "IN-KA"
}
