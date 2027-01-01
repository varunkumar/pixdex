import XCTest
@testable import PixdeX

final class SigningExpiryTests: XCTestCase {
    /// The profile is a signed binary blob with a plist inside.
    private func profile(_ body: String) -> Data {
        var data = Data([0x30, 0x80, 0xff, 0x00])
        data.append(Data(#"<?xml version="1.0" encoding="UTF-8"?><plist version="1.0"><dict>\#(body)</dict></plist>"#.utf8))
        data.append(Data([0x00, 0xfe]))
        return data
    }

    func testReadsTheExpiryDateFromTheProfile() {
        let data = profile("<key>ExpirationDate</key><date>2027-01-08T13:22:00Z</date>")
        XCTAssertEqual(SigningExpiry.date(inProfile: data), ISO8601DateFormatter().date(from: "2027-01-08T13:22:00Z"))
    }

    func testNoDateWithoutAUsableProfile() {
        XCTAssertNil(SigningExpiry.date(inProfile: Data("nothing".utf8)))
        XCTAssertNil(SigningExpiry.date(inProfile: profile("<key>Name</key><string>x</string>")))
    }
}
