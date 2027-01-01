import XCTest
@testable import PixdeX

final class TrackExportTests: XCTestCase {
    private let dir = TrackFixtures.directory()
    private let calendar = TrackFixtures.kolkata
    private let sessions = [
        TrackSession(id: "1", points: [TrackFixtures.point("2027-01-01T03:30:00Z")]),
        TrackSession(id: "2", points: [TrackFixtures.point("2027-01-03T03:30:00Z")]),
    ]

    override func tearDown() { try? FileManager.default.removeItem(at: dir) }

    private func day(_ iso: String) -> Date { calendar.startOfDay(for: TrackFixtures.date(iso)) }

    func testDayIntervalsUseLocalMidnight() {
        let intervals = dayIntervals([day("2027-01-01T03:30:00Z")], calendar: calendar)
        XCTAssertEqual(intervals, [DateInterval(start: TrackFixtures.date("2026-12-31T18:30:00Z"), duration: 86_400)])
    }

    func testExportNames() throws {
        let one = try XCTUnwrap(exportFile(sessions, intervals: dayIntervals([day("2027-01-01T03:30:00Z")], calendar: calendar),
                                           calendar: calendar, directory: dir))
        XCTAssertEqual(one.lastPathComponent, "PixdeX 2027-01-01.gpx")
        XCTAssertTrue(try String(contentsOf: one, encoding: .utf8).contains("2027-01-01T03:30:00Z"))
        let both = dayIntervals([day("2027-01-01T03:30:00Z"), day("2027-01-03T03:30:00Z")], calendar: calendar)
        XCTAssertEqual(try exportFile(sessions, intervals: both, calendar: calendar, directory: dir)?.lastPathComponent,
                       "PixdeX 2027-01-01 to 2027-01-03.gpx")
    }

    func testExportEmptyRangeIsNil() throws {
        XCTAssertNil(try exportFile(sessions, intervals: dayIntervals([day("2027-02-01T03:30:00Z")], calendar: calendar),
                                    calendar: calendar, directory: dir))
    }
}
