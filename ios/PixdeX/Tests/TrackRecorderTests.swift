import XCTest
@testable import PixdeX

final class FakeLocationSource: LocationSource {
    var access = LocationAccess.ready
    var onFix: ((TrackPoint) -> Void)?
    var onAccessChange: (() -> Void)?
    var running = false
    var requests = 0
    func requestAccess() { requests += 1 }
    func start() { running = true }
    func stop() { running = false }
}

@MainActor
final class TrackRecorderTests: XCTestCase {
    private let dir = TrackFixtures.directory()
    private let source = FakeLocationSource()
    private let t0 = TrackFixtures.date("2027-01-01T03:30:00Z")
    private var clock = TrackFixtures.date("2027-01-01T03:30:00Z")
    private var distance = 5.0
    private let suite = "recorder-\(UUID().uuidString)"
    private lazy var defaults = UserDefaults(suiteName: suite)!
    private lazy var store = TrackStore(directory: dir)
    private lazy var recorder = makeRecorder()

    private func makeRecorder() -> TrackRecorder {
        TrackRecorder(source: source, store: store, distance: { [unowned self] in distance },
                      now: { [unowned self] in clock }, defaults: defaults)
    }

    override func tearDown() {
        try? FileManager.default.removeItem(at: dir)
        defaults.removePersistentDomain(forName: suite)
    }

    /// A fix `metres` north of the first one, `seconds` after the start.
    private func fix(_ metres: Double, at seconds: Double = 1, accuracy: Double = 5) {
        source.onFix?(TrackPoint(time: t0.addingTimeInterval(seconds), latitude: 12 + metres / 111_000, longitude: 77,
                                 elevation: 900, accuracy: accuracy))
    }

    private var saved: [TrackPoint] { store.sessions().flatMap(\.points) }

    func testFiveMetreRule() {
        XCTAssertEqual(recorder.start(), .started)
        XCTAssertTrue(source.running)
        fix(0); fix(3); fix(6)
        XCTAssertEqual(saved.count, 2)
        XCTAssertEqual(recorder.points, saved)
        XCTAssertEqual(recorder.lastAccuracy, 5)
    }

    func testDistanceIsReadAtStart() {
        distance = 25
        _ = recorder.start()
        distance = 5
        fix(0); fix(10); fix(26)
        XCTAssertEqual(saved.count, 2)
    }

    func testStaleAndInaccurateFixesIgnored() {
        _ = recorder.start()
        fix(0, at: -60); fix(0, accuracy: -1); fix(0, accuracy: 51)
        XCTAssertEqual(saved.count, 0)
    }

    func testStopSavesLatestPosition() {
        _ = recorder.start()
        fix(0); fix(3, at: 2)
        clock = t0.addingTimeInterval(600)
        XCTAssertEqual(recorder.stop(), .stopped(points: 2))
        XCTAssertFalse(source.running)
        XCTAssertNil(recorder.startedAt)
        XCTAssertEqual(saved.last?.time, clock)
        XCTAssertEqual(saved.last?.latitude ?? 0, 12 + 3 / 111_000, accuracy: 1e-9)
    }

    func testStopBeforeFirstFix() {
        _ = recorder.start()
        XCTAssertEqual(recorder.stop(), .stopped(points: 0))
        XCTAssertEqual(store.sessions(), [])
        XCTAssertFalse(store.takeInterrupted())
    }

    func testStartTwice() {
        _ = recorder.start()
        fix(0)
        clock = t0.addingTimeInterval(5)
        XCTAssertEqual(recorder.start(), .alreadyRunning)
        XCTAssertEqual(store.sessions().count, 1)
        XCTAssertEqual(recorder.startedAt, t0)
    }

    func testStopWhenIdle() { XCTAssertEqual(recorder.stop(), .notRunning) }

    func testBlocked() {
        for access in [LocationAccess.notAlways, .approximate, .denied, .notAsked] {
            source.access = access
            XCTAssertEqual(recorder.start(), .blocked(access))
            XCTAssertFalse(source.running)
        }
        XCTAssertNil(recorder.startedAt)
    }

    func testAccessLostEndsSession() {
        _ = recorder.start()
        fix(0)
        source.access = .approximate
        source.onAccessChange?()
        XCTAssertNil(recorder.startedAt)
        XCTAssertFalse(source.running)
        XCTAssertNotNil(recorder.notice)
    }

    /// The folder is a file, so no track file can be made.
    func testNoTrackFileMeansNoSession() throws {
        try Data().write(to: dir)
        XCTAssertEqual(recorder.start(), .failed)
        XCTAssertNil(recorder.startedAt)
        XCTAssertFalse(source.running)
        XCTAssertNotNil(recorder.notice)
    }

    func testNoticeStaysUntilDismissed() throws {
        _ = try store.begin(at: t0)
        XCTAssertNotNil(makeRecorder().notice)
        let next = makeRecorder()
        XCTAssertNotNil(next.notice)
        next.notice = nil
        XCTAssertNil(makeRecorder().notice)
    }

    func testInterruptedNotice() throws {
        _ = try store.begin(at: t0)
        XCTAssertNotNil(recorder.notice)
    }
}
