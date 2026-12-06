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

    func testSpeciesRegionUsesTheKarnatakaBox() {
        XCTAssertEqual(speciesRegion(latitude: 12.0, longitude: 76.0), "IN-KA")
        XCTAssertEqual(speciesRegion(latitude: 28.6, longitude: 77.2), "IN")
        XCTAssertEqual(speciesRegion(latitude: nil, longitude: nil), "IN")
    }
}
