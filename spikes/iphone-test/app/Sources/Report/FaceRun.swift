import CoreImage
import Photos
import UIKit

struct FaceReport: Codable {
    struct Photo: Codable {
        var id: String
        var file: String? // the 1280 px copy in the compare folder, which the face step read
        var takenAt: Date?
        var readSeconds = 0.0 // includes any iCloud download
        var faceSeconds = 0.0
        var faces: [Face] = []
        var error: String?
    }

    var device = UIDevice.current.model
    var system = UIDevice.current.systemVersion
    var started = Date()
    var seconds = 0.0
    var modelLoadSeconds = 0.0
    var peakMemoryMB = 0.0
    var batteryStart: Float = -1
    var batteryEnd: Float = -1
    var charging = false
    var thermal: [Int] = [] // ProcessInfo.ThermalState after each photo: 0 normal to 3 critical
    var photos: [Photo] = []
}

enum FaceRun {
    static let limit = 100

    static var documents: URL { FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0] }
    static var models: URL { documents.appendingPathComponent("models") }
    static var reportFile: URL { documents.appendingPathComponent("report-faces.json") }
    static var copies: URL { documents.appendingPathComponent("compare") }

    static var modelsPresent: Bool {
        ["FaceDetector", "FaceEmbedder"].allSatisfy {
            FileManager.default.fileExists(atPath: models.appendingPathComponent("\($0).mlpackage").path)
        }
    }

    /// Runs the face step on up to `limit` photos and writes the report after each photo.
    static func run(_ assets: [PHAsset], progress: @escaping (Int, Int, Int) async -> Void) async throws -> FaceReport {
        var report = await MainActor.run { () -> FaceReport in
            UIDevice.current.isBatteryMonitoringEnabled = true
            var report = FaceReport()
            report.batteryStart = UIDevice.current.batteryLevel
            report.charging = UIDevice.current.batteryState != .unplugged
            return report
        }
        let start = Date()
        let pipeline = FacePipeline(
            detector: try await Models.load(models.appendingPathComponent("FaceDetector.mlpackage")),
            embedder: try await Models.load(models.appendingPathComponent("FaceEmbedder.mlpackage")))
        report.modelLoadSeconds = Date().timeIntervalSince(start)
        try? FileManager.default.removeItem(at: copies)
        try FileManager.default.createDirectory(at: copies, withIntermediateDirectories: true)

        let chosen = Array(assets.prefix(limit))
        var faceCount = 0
        for (index, asset) in chosen.enumerated() {
            var photo = FaceReport.Photo(id: asset.localIdentifier, takenAt: asset.creationDate)
            let readStart = Date()
            let data = await PhotoLibrary.originalData(asset)
            photo.readSeconds = Date().timeIntervalSince(readStart)
            autoreleasepool {
                do {
                    guard let data, let image = Raster.upright(data, maxSide: 1280) else {
                        photo.error = "could not read the photo"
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
