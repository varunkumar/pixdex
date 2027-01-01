import XCTest
@testable import PixdeX

final class TrackSettingsTests: XCTestCase {
    func testTrackDistanceDefaultsAndRejectsOtherValues() {
        let suite = "track-\(UUID().uuidString)"
        let defaults = UserDefaults(suiteName: suite)!
        defer { defaults.removePersistentDomain(forName: suite) }
        let settings = Settings(defaults: defaults)
        XCTAssertEqual(settings.trackDistance, 5)
        settings.trackDistance = 25
        XCTAssertEqual(Settings(defaults: defaults).trackDistance, 25)
        settings.trackDistance = 7
        XCTAssertEqual(settings.trackDistance, 5)
    }
}
