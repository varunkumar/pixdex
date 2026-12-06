import XCTest
@testable import PixdeX

final class ModelsMissingTests: XCTestCase {
    func testMissingModelsAreAStepFailureNotACrash() async {
        let empty = FileManager.default.temporaryDirectory.appendingPathComponent("no-models-\(UUID().uuidString)")
        for folder in [nil, empty] as [URL?] {
            let models = CoreMLModels(folder: folder)
            do {
                _ = try await models.faces(in: TestImages.cgImage(width: 64, height: 64))
                XCTFail("expected an error")
            } catch {
                XCTAssertEqual(error as? ModelError, .missing("FaceDetector"))
            }
            do {
                _ = try await models.species(in: TestImages.cgImage(width: 64, height: 64), region: "IN")
                XCTFail("expected an error")
            } catch {
                XCTAssertEqual(error as? ModelError, .missing("species/regions"))
            }
        }
    }

    func testAvailabilityReportsMissingAndUnloadableModels() async throws {
        let none = CoreMLModels(folder: nil)
        let a = await none.availability(species: false)
        let b = await none.availability(species: true)
        XCTAssertEqual(a, ["faces model missing: FaceDetector"])
        XCTAssertEqual(b, ["faces model missing: FaceDetector", "species model missing: species/regions"])
        // The packages exist but are empty folders: Core ML cannot load them. The reason is short.
        let folder = FileManager.default.temporaryDirectory.appendingPathComponent("models-\(UUID().uuidString)")
        for name in ["FaceDetector", "FaceEmbedder"] {
            try FileManager.default.createDirectory(at: folder.appendingPathComponent("\(name).mlpackage"), withIntermediateDirectories: true)
        }
        defer { try? FileManager.default.removeItem(at: folder) }
        let broken = CoreMLModels(folder: folder)
        let c = await broken.availability(species: false)
        XCTAssertEqual(c.count, 1)
        XCTAssertTrue(c[0].hasPrefix("faces model failed to load: "), c[0])
        XCTAssertLessThanOrEqual(c[0].count, 120)
        // Species are not touched when they are off.
        XCTAssertFalse(c[0].contains("species"))
    }

    func testLoadGateRunsEachLoadOnceAndKeepsTheAnswer() async {
        final class Counter: @unchecked Sendable { var n = 0 }
        struct Bad: Error, LocalizedError { var errorDescription: String? { "bad weights" } }
        let gate = LoadGate()
        let ok = Counter(), bad = Counter()
        // Four callers at the same time share one load.
        await withTaskGroup(of: String?.self) { group in
            for _ in 0..<4 { group.addTask { await gate.problem("faces") { ok.n += 1 } } }
            for await answer in group { XCTAssertNil(answer) }
        }
        let first = await gate.problem("species") { bad.n += 1; throw Bad() }
        let second = await gate.problem("species") { bad.n += 1; throw Bad() }
        XCTAssertEqual(ok.n, 1)
        XCTAssertEqual(bad.n, 1)
        XCTAssertEqual(first, "species model failed to load: bad weights")
        XCTAssertEqual(second, first)
    }

    func testSpeciesRegionUsesTheKarnatakaBox() {
        XCTAssertEqual(speciesRegion(latitude: 12.0, longitude: 76.0), "IN-KA")
        XCTAssertEqual(speciesRegion(latitude: 28.6, longitude: 77.2), "IN")
        XCTAssertEqual(speciesRegion(latitude: nil, longitude: nil), "IN")
    }
}
