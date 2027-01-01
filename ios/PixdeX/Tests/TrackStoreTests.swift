import XCTest
@testable import PixdeX

/// Shared by the track tests.
enum TrackFixtures {
    static var kolkata: Calendar {
        var c = Calendar(identifier: .gregorian)
        c.timeZone = TimeZone(identifier: "Asia/Kolkata")!
        return c
    }

    static func date(_ iso: String) -> Date { ISO8601DateFormatter().date(from: iso)! }

    static func point(_ iso: String, lat: Double = 12, lon: Double = 77) -> TrackPoint {
        TrackPoint(time: date(iso), latitude: lat, longitude: lon, elevation: 900, accuracy: 5)
    }

    static func directory() -> URL {
        FileManager.default.temporaryDirectory.appending(path: "tracks-\(UUID().uuidString)", directoryHint: .isDirectory)
    }
}

final class TrackStoreTests: XCTestCase {
    private let dir = TrackFixtures.directory()
    private lazy var store = TrackStore(directory: dir)

    override func tearDown() { try? FileManager.default.removeItem(at: dir) }

    private func record(_ points: [TrackPoint]) throws -> String {
        let id = try store.begin(at: points[0].time)
        for p in points { try store.append(p, to: id) }
        try store.end(id)
        return id
    }

    func testAppendAndReload() throws {
        let points = [TrackFixtures.point("2027-01-01T03:30:00Z"), TrackFixtures.point("2027-01-01T03:31:00Z", lat: 12.001)]
        _ = try record(points)
        XCTAssertEqual(TrackStore(directory: dir).sessions().map(\.points), [points])
    }

    /// A failed delete must not lose the day that it keeps. A read-only folder stops an atomic replace.
    func testFailedDeleteKeepsAllPoints() throws {
        let dir = TrackFixtures.directory()
        defer {
            try? FileManager.default.setAttributes([.posixPermissions: 0o755], ofItemAtPath: dir.path)
            try? FileManager.default.removeItem(at: dir)
        }
        let store = TrackStore(directory: dir)
        let id = try store.begin(at: TrackFixtures.date("2027-01-01T18:00:00Z"))
        try store.append(TrackFixtures.point("2027-01-01T18:00:00Z"), to: id)
        try store.append(TrackFixtures.point("2027-01-01T19:00:00Z"), to: id)
        try store.end(id)
        try FileManager.default.setAttributes([.posixPermissions: 0o555], ofItemAtPath: dir.path)
        XCTAssertThrowsError(try store.delete(day: TrackFixtures.date("2027-01-01T18:00:00Z"),
                                              calendar: TrackFixtures.kolkata))
        XCTAssertEqual(store.sessions().first?.points.count, 2)
    }

    func testEndKeepsAFileThatCannotBeRead() throws {
        let dir = TrackFixtures.directory()
        defer { try? FileManager.default.removeItem(at: dir) }
        let store = TrackStore(directory: dir)
        let id = try store.begin(at: TrackFixtures.date("2027-01-01T03:30:00Z"))
        try store.append(TrackFixtures.point("2027-01-01T03:30:00Z"), to: id)
        let path = dir.appending(path: "\(id).csv").path
        try FileManager.default.setAttributes([.posixPermissions: 0o000], ofItemAtPath: path)
        try store.end(id)
        try FileManager.default.setAttributes([.posixPermissions: 0o644], ofItemAtPath: path)
        XCTAssertEqual(store.sessions().first?.points.count, 1)
    }

    func testBrokenLastLineIsSkipped() throws {
        let point = TrackFixtures.point("2027-01-01T03:30:00Z")
        let id = try record([point])
        let file = try XCTUnwrap(FileManager.default.contentsOfDirectory(at: dir, includingPropertiesForKeys: nil)
            .first { $0.lastPathComponent.hasPrefix(id) })
        let handle = try FileHandle(forWritingTo: file)
        try handle.seekToEnd()
        try handle.write(contentsOf: Data("17987,12.".utf8))
        try handle.close()
        XCTAssertEqual(store.sessions().first?.points, [point])
    }

    func testDirectoryIsExcludedFromBackup() throws {
        _ = try record([TrackFixtures.point("2027-01-01T03:30:00Z")])
        XCTAssertEqual(try URL(fileURLWithPath: dir.path).resourceValues(forKeys: [.isExcludedFromBackupKey])
            .isExcludedFromBackup, true)
    }

    func testSessionOverMidnight() throws {
        // 23:59 and 00:01 in Kolkata.
        _ = try record([TrackFixtures.point("2027-01-01T18:29:00Z"), TrackFixtures.point("2027-01-01T18:31:00Z")])
        let days = trackDays(store.sessions(), calendar: TrackFixtures.kolkata)
        XCTAssertEqual(days.map(\.count), [1, 1])
        XCTAssertGreaterThan(days[0].date, days[1].date)
        try store.delete(day: days[1].date, calendar: TrackFixtures.kolkata)
        XCTAssertEqual(store.sessions().flatMap(\.points), [TrackFixtures.point("2027-01-01T18:31:00Z")])
    }

    func testDayTotalsStayInsideSessions() throws {
        _ = try record([TrackFixtures.point("2027-01-01T03:00:00Z"), TrackFixtures.point("2027-01-01T03:10:00Z", lat: 12.001)])
        _ = try record([TrackFixtures.point("2027-01-01T09:00:00Z", lat: 13), TrackFixtures.point("2027-01-01T09:05:00Z", lat: 13)])
        let day = try XCTUnwrap(trackDays(store.sessions(), calendar: TrackFixtures.kolkata).first)
        XCTAssertEqual(day.duration, 900)
        XCTAssertEqual(day.distance, 111, accuracy: 2)
    }

    func testInterrupted() throws {
        let id = try store.begin(at: Date())
        XCTAssertTrue(TrackStore(directory: dir).takeInterrupted())
        XCTAssertFalse(TrackStore(directory: dir).takeInterrupted())
        try store.end(id)
        _ = try store.begin(at: Date().addingTimeInterval(1))
        XCTAssertTrue(store.takeInterrupted())
        let ended = try store.begin(at: Date().addingTimeInterval(2))
        try store.end(ended)
        XCTAssertFalse(store.takeInterrupted())
    }

    func testSegmentsAcrossSessions() throws {
        _ = try record([TrackFixtures.point("2027-01-01T03:00:00Z"), TrackFixtures.point("2027-01-01T03:10:00Z")])
        _ = try record([TrackFixtures.point("2027-01-01T05:00:00Z"), TrackFixtures.point("2027-01-01T06:00:00Z")])
        let range = DateInterval(start: TrackFixtures.date("2027-01-01T03:10:00Z"), end: TrackFixtures.date("2027-01-01T06:00:00Z"))
        let segments = trackSegments(store.sessions(), in: [range])
        XCTAssertEqual(segments.map { $0.map(\.time) },
                       [[TrackFixtures.date("2027-01-01T03:10:00Z")], [TrackFixtures.date("2027-01-01T05:00:00Z")]])
    }
}
