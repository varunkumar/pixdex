import XCTest
@testable import PixdeX

final class DeepLinkTests: XCTestCase {
    let id = "0b9c7f3e-52a1-4d8e-9a64-3f1c2b7d8e90"
    let state = "abcdEFGH1234_-xyz0123456789"

    func testParsesPhotoLink() {
        XCTAssertEqual(DeepLink.parse(URL(string: "pixdex://photo/\(id)")!), .photo(id: id))
    }

    func testParsesAuthLink() {
        XCTAssertEqual(DeepLink.parse(URL(string: "pixdex://auth?token=a.b.c&state=\(state)")!), .auth(token: "a.b.c", state: state))
    }

    func testRejectsUnknownHostOrSchemeOrEmptyId() {
        for text in ["pixdex://other/\(id)", "https://photo/\(id)", "pixdex-original://photo/\(id)",
                     "pixdex://photo", "pixdex://photo/", "pixdex://auth", "pixdex://auth?token=",
                     "pixdex://auth?other=x", "pixdex://auth?token=a.b.c", "pixdex://auth?token=a.b.c&state=",
                     "pixdex://auth?token=a.b.c&state=a%20b", "pixdex://auth?token=a.b.c&state=\(String(repeating: "a", count: 65))"] {
            XCTAssertNil(DeepLink.parse(URL(string: text)!), text)
        }
    }

    func testRejectsBadIds() {
        let long = String(repeating: "a", count: 65)
        for text in ["pixdex://photo/\(id)/extra", "pixdex://photo/..", "pixdex://photo/a%2Fb", "pixdex://photo/\(long)",
                     "pixdex://photo/ZZZ", "pixdex://photo/\(id.uppercased())", "pixdex://photo/abc.def"] {
            XCTAssertNil(DeepLink.parse(URL(string: text)!), text)
        }
        XCTAssertNotNil(DeepLink.parse(URL(string: "pixdex://photo/\(String(repeating: "a", count: 64))")!))
    }

    func testRejectsTokenOver8KB() {
        let ok = String(repeating: "a", count: DeepLink.maxTokenBytes)
        XCTAssertNotNil(DeepLink.parse(URL(string: "pixdex://auth?token=\(ok)&state=\(state)")!))
        XCTAssertNil(DeepLink.parse(URL(string: "pixdex://auth?token=\(ok)a&state=\(state)")!))
    }

    func testTokenNeverShowsInDescription() {
        let link = DeepLink.auth(token: "secret.token.value", state: state)
        var dumped = ""
        dump(link, to: &dumped)
        for text in [dumped, link.description, link.debugDescription, String(describing: link), "\(link)", String(reflecting: link), String(describing: Mirror(reflecting: link).children.map { "\($0.label ?? "")\($0.value)" })] {
            XCTAssertFalse(text.contains("secret"), text)
        }
    }
}
