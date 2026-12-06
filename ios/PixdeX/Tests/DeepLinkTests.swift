import XCTest
@testable import PixdeX

final class DeepLinkTests: XCTestCase {
    let id = "0b9c7f3e-52a1-4d8e-9a64-3f1c2b7d8e90"

    func testParsesPhotoLink() {
        XCTAssertEqual(DeepLink.parse(URL(string: "pixdex://photo/\(id)")!), .photo(id: id))
    }

    func testParsesAuthLink() {
        XCTAssertEqual(DeepLink.parse(URL(string: "pixdex://auth?token=a.b.c")!), .auth(token: "a.b.c"))
    }

    func testRejectsUnknownHostOrSchemeOrEmptyId() {
        for text in ["pixdex://other/\(id)", "https://photo/\(id)", "pixdex-original://photo/\(id)",
                     "pixdex://photo", "pixdex://photo/", "pixdex://auth", "pixdex://auth?token=",
                     "pixdex://auth?other=x"] {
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
        XCTAssertNotNil(DeepLink.parse(URL(string: "pixdex://auth?token=\(ok)")!))
        XCTAssertNil(DeepLink.parse(URL(string: "pixdex://auth?token=\(ok)a")!))
    }

    func testTokenNeverShowsInDescription() {
        let link = DeepLink.auth(token: "secret.token.value")
        for text in [link.description, link.debugDescription, String(describing: link), "\(link)", String(reflecting: link)] {
            XCTAssertFalse(text.contains("secret"), text)
        }
    }
}
