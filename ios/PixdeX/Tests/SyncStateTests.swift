import XCTest
@testable import PixdeX

final class SyncStateTests: XCTestCase {
    func makeDirectory() -> URL {
        let dir = FileManager.default.temporaryDirectory.appendingPathComponent("sync-\(UUID().uuidString)")
        addTeardownBlock { try? FileManager.default.removeItem(at: dir) }
        return dir
    }

    func testStateSurvivesAKillReloadFromDisk() {
        let dir = makeDirectory()
        let first = SyncState(directory: dir)
        first.markDone(localIdentifier: "L1/001", id: "id-1")
        first.markDone(localIdentifier: "L2/001", id: nil)
        first.setLastIndex(7)
        XCTAssertTrue(first.save())

        let second = SyncState(directory: dir)
        XCTAssertEqual(second.idToLocalIdentifier, ["id-1": "L1/001"])
        XCTAssertTrue(second.isDone("L1/001"))
        XCTAssertTrue(second.isDone("L2/001"))
        XCTAssertFalse(second.isDone("L3/001"))
        XCTAssertEqual(second.lastIndex, 7)
    }

    func testFileIsExcludedFromBackupAndNotInDefaults() throws {
        let dir = makeDirectory()
        let state = SyncState(directory: dir)
        state.markDone(localIdentifier: "L1", id: "id-1")
        XCTAssertTrue(state.save())
        let values = try state.url.resourceValues(forKeys: [.isExcludedFromBackupKey])
        XCTAssertEqual(values.isExcludedFromBackup, true)
        XCTAssertNil(UserDefaults.standard.object(forKey: "idToLocalIdentifier"))
    }

    func testBrokenFileGivesEmptyState() throws {
        let dir = makeDirectory()
        try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        try Data("not json".utf8).write(to: dir.appendingPathComponent(SyncState.fileName))
        let state = SyncState(directory: dir)
        XCTAssertTrue(state.idToLocalIdentifier.isEmpty)
        XCTAssertEqual(state.lastIndex, 0)
    }

    func testLastSyncDateSurvivesReloadAndForgetKeepsTheIdMap() {
        let dir = makeDirectory()
        let first = SyncState(directory: dir)
        first.markDone(localIdentifier: "L1/001", id: "id-1")
        first.setLastIndex(5)
        first.setLastSyncDate(Date(timeIntervalSince1970: 1_800_000_000))
        XCTAssertTrue(first.save())
        XCTAssertEqual(SyncState(directory: dir).lastSyncDate, Date(timeIntervalSince1970: 1_800_000_000))

        first.forgetProgress()
        XCTAssertTrue(first.save())
        let reloaded = SyncState(directory: dir)
        XCTAssertFalse(reloaded.isDone("L1/001"))
        XCTAssertEqual(reloaded.lastIndex, 0)
        XCTAssertNil(reloaded.lastSyncDate)
        XCTAssertEqual(reloaded.idToLocalIdentifier, ["id-1": "L1/001"], "originals must still open")
    }

    func testAnOldFileWithoutADateStillLoads() throws {
        let dir = makeDirectory()
        try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        let old = #"{"version":1,"doneIdentifiers":["L1"],"idToLocalIdentifier":{"a":"L1"},"lastIndex":2}"#
        try Data(old.utf8).write(to: dir.appendingPathComponent(SyncState.fileName))
        let state = SyncState(directory: dir)
        XCTAssertTrue(state.isDone("L1"))
        XCTAssertNil(state.lastSyncDate)
    }
}
