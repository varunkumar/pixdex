import XCTest
@testable import PixdeX

/// The Mac's scheduled install reads this file to know that it must not close the app.
@MainActor
final class SyncMarkerTests: XCTestCase {
    func testTheMarkerExistsOnlyWhileASyncRuns() async {
        let dir = FileManager.default.temporaryDirectory.appendingPathComponent("marker-\(UUID().uuidString)")
        addTeardownBlock { try? FileManager.default.removeItem(at: dir) }
        let marker = dir.appendingPathComponent("PixdeX/sync-active")
        let processor = FakeProcessor()
        processor.blockOn = "L0"
        let world = FakeWorld()
        let engine = SyncEngine(listing: FakeListing(ids: ["L0"]), processor: processor,
                                state: SyncState(directory: dir), chargingOnly: { false },
                                environment: world.environment, activeMarker: marker)
        XCTAssertFalse(FileManager.default.fileExists(atPath: marker.path))

        engine.start()
        XCTAssertTrue(FileManager.default.fileExists(atPath: marker.path))
        engine.stop()
        XCTAssertTrue(FileManager.default.fileExists(atPath: marker.path), "the photo in flight still runs")

        processor.release()
        await engine.waitForRun()
        XCTAssertFalse(FileManager.default.fileExists(atPath: marker.path))
    }
}
