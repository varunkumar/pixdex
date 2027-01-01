import XCTest
@testable import PixdeX

/// The Mac posts a Darwin notification to the phone when an install waits for the app to be idle.
@MainActor
final class UpdateNoticeTests: XCTestCase {
    func testTheMacSignalRunsTheHandler() async {
        let heard = expectation(description: "signal")
        UpdateNotice.listen { heard.fulfill() }
        CFNotificationCenterPostNotification(CFNotificationCenterGetDarwinNotifyCenter(),
                                             CFNotificationName(UpdateNotice.signal as CFString), nil, nil, true)
        await fulfillment(of: [heard], timeout: 5)
    }

    func testTheNoticeSaysWhatToStop() {
        XCTAssertEqual(UpdateNotice.signal, "app.pixdex.ios.update-waiting")
        XCTAssertEqual(UpdateNotice.content.title, "PixdeX update is waiting")
        XCTAssertTrue(UpdateNotice.content.body.contains("Stop GPS tracking or the sync"))
    }
}
