import CoreGraphics
import CoreML
import Foundation

/// Face and species models. A missing model throws `ModelError.missing`: the pipeline logs it as a failed step.
protocol PhotoModels: Sendable {
    /// Problems that stop a photo: a missing or unloadable face model, and the same for the species models when
    /// `species` is true. The first call loads the models. The answer is cached, so later calls cost nothing.
    func availability(species: Bool) async -> [String]
    func faces(in image: CGImage) async throws -> [Face]
    func species(in image: CGImage, region: String) async throws -> SpeciesDetection
}

enum ModelError: Error, LocalizedError, Equatable {
    case missing(String)
    var errorDescription: String? {
        switch self { case .missing(let name): return "model missing: \(name)" }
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
    private let gate = LoadGate()

    init(folder: URL? = Bundle.main.url(forResource: "models", withExtension: nil)) {
        self.folder = folder
        self.cache = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
            .appendingPathComponent("models")
    }

    func availability(species: Bool) async -> [String] {
        var problems: [String] = []
        if let p = await gate.problem("faces", load: { try await self.ensureFaces() }) { problems.append(p) }
        if species, let p = await gate.problem("species", load: { try await self.ensureSpecies() }) { problems.append(p) }
        return problems
    }

    private func ensureFaces() async throws {
        if facePipeline == nil {
            facePipeline = FacePipeline(detector: try await model("FaceDetector"), embedder: try await model("FaceEmbedder"))
        }
    }

    private func ensureSpecies() async throws {
        guard let folder, ["species/IN.bin", "species/IN.json", "species/IN-KA.bin", "species/IN-KA.json"].allSatisfy({
            FileManager.default.fileExists(atPath: folder.appendingPathComponent($0).path)
        }) else { throw ModelError.missing("species/regions") }
        if speciesPipeline == nil {
            speciesPipeline = SpeciesPipeline(classifier: try await model("BioCLIPImage"), detector: try await model("OWLv2Bird"))
        }
    }

    func faces(in image: CGImage) async throws -> [Face] {
        try await ensureFaces()
        let pipeline = facePipeline!
        return try autoreleasepool { try pipeline.faces(in: Raster(image)) }
    }

    func species(in image: CGImage, region: String) async throws -> SpeciesDetection {
        try await ensureSpecies()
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

/// Runs each named load once and keeps the answer (nil for success, else a short reason). Actor isolation keeps the
/// table safe. The stored `Task` makes two callers at the same time wait for one load, not start two.
actor LoadGate {
    private var tasks: [String: Task<String?, Never>] = [:]

    func problem(_ name: String, load: @escaping @Sendable () async throws -> Void) async -> String? {
        if let task = tasks[name] { return await task.value }
        let task = Task<String?, Never> {
            do {
                try await load()
                return nil
            } catch let error as ModelError {
                return "\(name) \(error.localizedDescription)"
            } catch {
                return "\(name) model failed to load: \(String(error.localizedDescription.prefix(80)))"
            }
        }
        tasks[name] = task
        return await task.value
    }
}
