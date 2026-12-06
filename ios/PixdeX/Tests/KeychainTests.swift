import XCTest
@testable import PixdeX

final class KeychainTests: XCTestCase {
    override func setUp() { Keychain.clear() }
    override func tearDown() { Keychain.clear() }

    func testTokenRoundTrip() throws {
        XCTAssertNil(Keychain.token())
        try Keychain.set("first")
        XCTAssertEqual(Keychain.token(), "first")
        try Keychain.set("second")
        XCTAssertEqual(Keychain.token(), "second")
    }

    func testClearRemovesToken() throws {
        try Keychain.set("abc")
        Keychain.clear()
        XCTAssertNil(Keychain.token())
    }

    func testSettingsDefaults() {
        let suite = "app.pixdex.ios.tests.defaults"
        let defaults = UserDefaults(suiteName: suite)!
        defaults.removePersistentDomain(forName: suite)
        defer { defaults.removePersistentDomain(forName: suite) }
        let s = Settings(defaults: defaults)
        XCTAssertEqual(s.filter, .favourites)
        XCTAssertFalse(s.speciesOn)
        XCTAssertTrue(s.chargingOnly)
        XCTAssertEqual(s.ownerEmail, "")
        s.speciesOn = true
        s.filter = .album("abc")
        let again = Settings(defaults: defaults)
        XCTAssertTrue(again.speciesOn)
        XCTAssertEqual(again.filter, .album("abc"))
    }
}
