import CoreLocation
import CoreML
import ImageIO
import Photos
import UIKit

struct TestReport: Codable {
    struct Photo: Codable {
        var id: String
        var file: String? // the 1280 px copy in the compare folder, which the face step read
        var takenAt: Date?
        var readSeconds = 0.0 // includes any iCloud download
        var faceSeconds = 0.0
        var faces: [Face] = []
        var type: String? // the type of the original file
        var source: String? // "original", or "rendered" when the original could not be decoded
        var apple: DescribeResult? // the Apple Foundation Models description
        var appleSeconds = 0.0
        var appleError: String?
        var decoderType: String? // the type that Image I/O found in the bytes
        var error: String?
        var speciesFile: String? // the 1600 px sRGB copy, which the species step read
        var region: String?
        var speciesSeconds = 0.0
        var species: SpeciesDetection?
        var speciesError: String?
    }

    var device = UIDevice.current.model
    var system = UIDevice.current.systemVersion
    var started = Date()
    var seconds = 0.0
    var modelLoadSeconds = 0.0
    var speciesLoadSeconds = 0.0
    var appleStatus = ""
    var peakMemoryMB = 0.0
    var batteryStart: Float = -1
    var batteryEnd: Float = -1
    var charging = false
    var thermal: [Int] = [] // ProcessInfo.ThermalState after each photo: 0 normal to 3 critical
    var photos: [Photo] = []
}

enum TestRun {
    static let limit = 100

    static var documents: URL { FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0] }
    static var models: URL { documents.appendingPathComponent("models") }
    static var regions: URL { documents.appendingPathComponent("species") }
    static var reportFile: URL { documents.appendingPathComponent("report.json") }
    static var copies: URL { documents.appendingPathComponent("compare") }
    static var speciesCopies: URL { documents.appendingPathComponent("compare-species") }
    static var compiled: URL {
        FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0].appendingPathComponent("models")
    }

    private static func model(_ name: String) async throws -> MLModel {
        try await Models.load(models.appendingPathComponent("\(name).mlpackage"), cache: compiled)
    }

    /// The same rule as agent/species/regions.json, for the photo position only.
    private static func regionName(_ location: CLLocation?) -> String {
        guard let at = location?.coordinate,
              (11.5...18.5).contains(at.latitude), (74.0...78.6).contains(at.longitude) else { return "IN" }
        return "IN-KA"
    }

    static var modelsPresent: Bool {
        let needed = ["FaceDetector", "FaceEmbedder", "BioCLIPImage", "OWLv2Bird"]
            .map { models.appendingPathComponent("\($0).mlpackage") }
            + ["IN.json", "IN.bin", "IN-KA.json", "IN-KA.bin"].map { regions.appendingPathComponent($0) }
        return needed.allSatisfy { FileManager.default.fileExists(atPath: $0.path) }
    }

    /// Runs the face and species steps on up to `limit` photos and writes the report after each photo.
    static func run(_ assets: [PHAsset], species: Bool = true, progress: @escaping (Int, Int, Int) async -> Void) async throws -> TestReport {
        var report = await MainActor.run { () -> TestReport in
            UIDevice.current.isBatteryMonitoringEnabled = true
            var report = TestReport()
            report.batteryStart = UIDevice.current.batteryLevel
            report.charging = UIDevice.current.batteryState != .unplugged
            return report
        }
        let start = Date()
        let pipeline = FacePipeline(detector: try await model("FaceDetector"), embedder: try await model("FaceEmbedder"))
        report.modelLoadSeconds = Date().timeIntervalSince(start)
        let speciesStart = Date()
        // The species models are about 1.4 GB on disk and most of the peak memory. Off: they are not loaded.
        let speciesPipeline = species ? SpeciesPipeline(classifier: try await model("BioCLIPImage"),
                                                        detector: try await model("OWLv2Bird")) : nil
        let loadedRegions = species ? ["IN": try SpeciesRegion(folder: regions, name: "IN"),
                                       "IN-KA": try SpeciesRegion(folder: regions, name: "IN-KA")] : [:]
        report.speciesLoadSeconds = Date().timeIntervalSince(speciesStart)
        report.appleStatus = AppleDescribe.status
        for folder in [copies, speciesCopies] {
            try? FileManager.default.removeItem(at: folder)
            try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        }

        let chosen = Array(assets.prefix(limit))
        var faceCount = 0
        for (index, asset) in chosen.enumerated() {
            var photo = TestReport.Photo(id: asset.localIdentifier, takenAt: asset.creationDate)
            let readStart = Date()
            var (data, type, reason) = await PhotoLibrary.original(asset)
            photo.type = type
            photo.readSeconds = Date().timeIntervalSince(readStart)
            photo.source = "original"
            if let bytes = data, Raster.upright(bytes, maxSide: 1280) == nil {
                // Some originals (for example very large RAW files) do not decode. Use the picture Photos shows.
                photo.decoderType = CGImageSourceCreateWithData(bytes as CFData, nil).flatMap { CGImageSourceGetType($0) as String? }
                if let shown = await PhotoLibrary.rendered(asset, maxSide: 1600) {
                    data = shown
                    photo.source = "rendered"
                }
            }
            autoreleasepool {
                do {
                    guard let data else {
                        photo.error = reason ?? "no file from Photos"
                        return
                    }
                    guard let image = Raster.upright(data, maxSide: 1280) else {
                        photo.error = "cannot decode \(data.count) bytes"
                        return
                    }
                    // The copy goes through JPEG first, so the Mac reads the same pixels as the phone.
                    let name = String(format: "%03d.jpg", index)
                    let url = copies.appendingPathComponent(name)
                    guard let jpeg = UIImage(cgImage: image).jpegData(compressionQuality: 0.9),
                          let copy = Raster.upright(jpeg, maxSide: 1280) else {
                        photo.error = "could not make the copy"
                        return
                    }
                    try jpeg.write(to: url)
                    photo.file = name
                    let faceStart = Date()
                    photo.faces = try pipeline.faces(in: Raster(copy))
                    photo.faceSeconds = Date().timeIntervalSince(faceStart)
                } catch {
                    photo.error = error.localizedDescription
                }
            }
            autoreleasepool {
                // A separate step, so that a species failure keeps the face result.
                guard let data, photo.file != nil else { return }
                do {
                    let name = String(format: "%03d.jpg", index)
                    let url = speciesCopies.appendingPathComponent(name)
                    guard let full = Raster.upright(data, maxSide: 1600),
                          let srgb = Raster(full).cgImage(),
                          let jpeg = UIImage(cgImage: srgb).jpegData(compressionQuality: 0.9),
                          let copy = Raster.upright(jpeg, maxSide: 1600) else {
                        photo.speciesError = "could not make the copy"
                        return
                    }
                    try jpeg.write(to: url)
                    photo.speciesFile = name
                    let region = regionName(asset.location)
                    photo.region = region
                    let began = Date()
                    guard let speciesPipeline, let loaded = loadedRegions[region] else { return }
                    photo.species = try speciesPipeline.identify(Raster(copy), region: loaded)
                    photo.speciesSeconds = Date().timeIntervalSince(began)
                } catch {
                    photo.speciesError = error.localizedDescription
                }
            }
            if AppleDescribe.isAvailable, photo.speciesFile != nil,
               let bytes = try? Data(contentsOf: speciesCopies.appendingPathComponent(photo.speciesFile!)),
               let image = Raster.upright(bytes, maxSide: 1536) {
                let began = Date()
                do {
                    photo.apple = try await AppleDescribe.describe(image)
                } catch {
                    photo.appleError = "\(error)"
                }
                photo.appleSeconds = Date().timeIntervalSince(began)
            }
            faceCount += photo.faces.count
            report.photos.append(photo)
            report.thermal.append(ProcessInfo.processInfo.thermalState.rawValue)
            report.peakMemoryMB = max(report.peakMemoryMB, peakMemoryMB())
            report.seconds = Date().timeIntervalSince(start)
            report.batteryEnd = await MainActor.run { UIDevice.current.batteryLevel }
            let encoder = JSONEncoder()
            encoder.dateEncodingStrategy = .iso8601
            try encoder.encode(report).write(to: reportFile)
            await progress(index + 1, chosen.count, faceCount)
        }
        return report
    }

    private static func peakMemoryMB() -> Double {
        var info = task_vm_info_data_t()
        var count = mach_msg_type_number_t(MemoryLayout<task_vm_info_data_t>.size / MemoryLayout<natural_t>.size)
        let result = withUnsafeMutablePointer(to: &info) {
            $0.withMemoryRebound(to: integer_t.self, capacity: Int(count)) {
                task_info(mach_task_self_, task_flavor_t(TASK_VM_INFO), $0, &count)
            }
        }
        return result == KERN_SUCCESS ? Double(info.ledger_phys_footprint_peak) / 1_048_576 : 0
    }
}
