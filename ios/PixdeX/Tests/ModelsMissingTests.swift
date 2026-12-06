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
                XCTAssertEqual(error as? ModelError, .missing("BioCLIPImage"))
            }
        }
    }

    func testAvailabilityIsAFileCheckWithNoLoad() async throws {
        let none = CoreMLModels(folder: nil)
        let a = await none.availability(species: false)
        let b = await none.availability(species: true)
        XCTAssertEqual(a, ["faces model missing"])
        XCTAssertEqual(b, ["faces model missing", "species models missing"])
        // A folder with the face models only: faces are ready, species are not.
        let folder = FileManager.default.temporaryDirectory.appendingPathComponent("models-\(UUID().uuidString)")
        for name in ["FaceDetector", "FaceEmbedder"] {
            try FileManager.default.createDirectory(at: folder.appendingPathComponent("\(name).mlpackage"), withIntermediateDirectories: true)
        }
        defer { try? FileManager.default.removeItem(at: folder) }
        let part = CoreMLModels(folder: folder)
        let c = await part.availability(species: false)
        let d = await part.availability(species: true)
        XCTAssertEqual(c, [])
        XCTAssertEqual(d, ["species models missing"])
    }

    func testSpeciesRegionUsesTheKarnatakaBox() {
        XCTAssertEqual(speciesRegion(latitude: 12.0, longitude: 76.0), "IN-KA")
        XCTAssertEqual(speciesRegion(latitude: 28.6, longitude: 77.2), "IN")
        XCTAssertEqual(speciesRegion(latitude: nil, longitude: nil), "IN")
    }
}
