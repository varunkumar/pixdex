import XCTest
@testable import PixdeX

final class GPXTests: XCTestCase {
    func testGPX() {
        // 09:00 in Kolkata.
        let xml = gpx([[TrackFixtures.point("2027-01-01T03:30:00Z")], [TrackFixtures.point("2027-01-01T04:00:00Z")]])
        XCTAssertTrue(XMLParser(data: Data(xml.utf8)).parse())
        XCTAssertTrue(xml.contains("version=\"1.1\""))
        XCTAssertTrue(xml.contains("creator=\"PixdeX\""))
        XCTAssertEqual(xml.components(separatedBy: "<trkseg>").count - 1, 2)
        XCTAssertTrue(xml.contains("<ele>900.0</ele>"))
        XCTAssertTrue(xml.contains("<time>2027-01-01T03:30:00Z</time>"))
        XCTAssertTrue(xml.contains("<trkpt lat=\"12.0\" lon=\"77.0\">"))
    }
}
