import XCTest
@testable import PixdeX

final class TrackIntentTests: XCTestCase {
    func testAnswers() {
        XCTAssertEqual(spokenAnswer(StartResult.started), "GPS tracking started.")
        XCTAssertEqual(spokenAnswer(StartResult.failed),
                       "The track file could not be made. GPS tracking did not start.")
        XCTAssertEqual(spokenAnswer(StartResult.alreadyRunning), "GPS tracking is already on.")
        for access in [LocationAccess.notAlways, .notAsked, .denied] {
            XCTAssertEqual(spokenAnswer(StartResult.blocked(access)), "Open PixdeX and allow location access Always.")
        }
        XCTAssertEqual(spokenAnswer(StartResult.blocked(.approximate)), "Turn on Precise Location for PixdeX.")
        XCTAssertEqual(spokenAnswer(StopResult.stopped(points: 12)), "GPS tracking stopped. 12 points saved.")
        XCTAssertEqual(spokenAnswer(StopResult.notRunning), "GPS tracking is not on.")
    }
}
