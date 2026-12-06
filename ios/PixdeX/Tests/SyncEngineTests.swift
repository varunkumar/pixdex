import UIKit
import XCTest
@testable import PixdeX

/// A processor that returns scripted outcomes and records each call.
final class FakeProcessor: PhotoProcessing, @unchecked Sendable {
    private let lock = NSLock()
    private var _calls: [String] = []
    var problems: [String] = []
    var outcomes: [String: PhotoOutcome] = [:]
    var defaultOutcome: (String) -> PhotoOutcome = { .sent(id: "id-\($0)") }
    var calls: [String] { lock.lock(); defer { lock.unlock() }; return _calls }

    func availability() async -> [String] { problems }
    func process(_ ref: AssetRef) async -> PhotoOutcome {
        lock.lock(); _calls.append(ref.localIdentifier); lock.unlock()
        return outcomes[ref.localIdentifier] ?? defaultOutcome(ref.localIdentifier)
    }
}

struct FakeListing: AssetListing {
    let ids: [String]
    func list() -> [AssetRef] { ids.map(AssetRef.init) }
}

/// Thermal, charging and the idle timer, with a private notification center.
final class FakeWorld {
    var thermal = ProcessInfo.ThermalState.nominal
    var charging = true
    var idleDisabled = false
    var chargingOnly = true
    let center = NotificationCenter()
    var environment: SyncEnvironment {
        SyncEnvironment(thermalState: { self.thermal }, isCharging: { self.charging }, center: center,
                        setIdleTimerDisabled: { self.idleDisabled = $0 }, setBatteryMonitoring: { _ in },
                        now: { Date() })
    }
}

@MainActor
final class SyncEngineTests: XCTestCase {
    func makeState() -> SyncState {
        let dir = FileManager.default.temporaryDirectory.appendingPathComponent("engine-\(UUID().uuidString)")
        addTeardownBlock { try? FileManager.default.removeItem(at: dir) }
        return SyncState(directory: dir)
    }

    func ids(_ count: Int) -> [String] { (0..<count).map { "L\($0)" } }

    func makeEngine(_ list: [String], _ processor: FakeProcessor, _ world: FakeWorld, _ state: SyncState) -> SyncEngine {
        SyncEngine(listing: FakeListing(ids: list), processor: processor, state: state,
                   chargingOnly: { world.chargingOnly }, environment: world.environment)
    }

    func waitFor(_ engine: SyncEngine, _ status: SyncStatus, file: StaticString = #filePath, line: UInt = #line) async {
        for _ in 0..<2000 {
            if engine.progress.status == status { return }
            try? await Task.sleep(nanoseconds: 5_000_000)
        }
        XCTFail("status stayed \(engine.progress.status), wanted \(status)", file: file, line: line)
    }

    func testRunsAllPhotosOneBatchAfterAnotherAndFinishes() async {
        let processor = FakeProcessor(), world = FakeWorld(), state = makeState()
        let list = ids(60)
        let engine = makeEngine(list, processor, world, state)
        engine.start()
        await engine.waitForRun()
        XCTAssertEqual(processor.calls, list)
        XCTAssertEqual(engine.progress.status, .finished)
        XCTAssertEqual(engine.progress.total, 60)
        XCTAssertEqual(engine.progress.sent, 60)
        XCTAssertEqual(engine.progress.done, 60)
        XCTAssertFalse(world.idleDisabled)
        XCTAssertEqual(SyncEngine.batchSize, 25)
        XCTAssertEqual(SyncState(directory: state.url.deletingLastPathComponent()).doneIdentifiers.count, 60)
    }

    func testIdleTimerIsOffWhileRunning() async {
        let processor = FakeProcessor(), world = FakeWorld()
        world.chargingOnly = true; world.charging = false
        let engine = makeEngine(ids(2), processor, world, makeState())
        engine.start()
        await waitFor(engine, .waiting)
        XCTAssertTrue(world.idleDisabled)
        engine.stop()
        await engine.waitForRun()
        XCTAssertFalse(world.idleDisabled)
    }

    func testAvailabilityProblemsBlockTheRunWithZeroProcessCalls() async {
        let processor = FakeProcessor(), world = FakeWorld()
        processor.problems = ["faces model missing"]
        let engine = makeEngine(ids(5), processor, world, makeState())
        engine.start()
        await engine.waitForRun()
        XCTAssertEqual(processor.calls, [])
        XCTAssertEqual(engine.progress.status, .blocked)
        XCTAssertEqual(engine.blocked, ["faces model missing"])
        XCTAssertFalse(world.idleDisabled)
    }

    func testAFailedPhotoDoesNotStopTheRun() async {
        let processor = FakeProcessor(), world = FakeWorld(), state = makeState()
        processor.outcomes["L1"] = .failed("cannot decode /var/mobile/Media/IMG_1.HEIC")
        let engine = makeEngine(ids(3), processor, world, state)
        engine.start()
        await engine.waitForRun()
        XCTAssertEqual(processor.calls, ["L0", "L1", "L2"])
        XCTAssertEqual(engine.progress.failed, 1)
        XCTAssertEqual(engine.progress.sent, 2)
        XCTAssertEqual(engine.progress.status, .finished)
        XCTAssertFalse(engine.progress.failureReasons.joined().contains("/var"))
        XCTAssertFalse(state.isDone("L1"))
    }

    func testAFailedPhotoIsNotRetriedInTheSameRun() async {
        let processor = FakeProcessor(), world = FakeWorld()
        processor.outcomes["L0"] = .failed("x")
        let engine = makeEngine(ids(1), processor, world, makeState())
        engine.start()
        await engine.waitForRun()
        XCTAssertEqual(processor.calls, ["L0"])
    }

    func testKeepsOnlyTheLast20FailureReasons() async {
        let processor = FakeProcessor(), world = FakeWorld()
        processor.defaultOutcome = { .failed("reason \($0)") }
        let engine = makeEngine(ids(30), processor, world, makeState())
        engine.start()
        await engine.waitForRun()
        XCTAssertEqual(engine.progress.failed, 30)
        XCTAssertEqual(engine.progress.failureReasons.count, 20)
        XCTAssertEqual(engine.progress.failureReasons.last, "reason L29")
    }

    func testA401StopsAndSetsNeedsTokenAndLaterPhotosAreNotProcessed() async {
        let processor = FakeProcessor(), world = FakeWorld(), state = makeState()
        processor.outcomes["L1"] = .unauthorized
        let engine = makeEngine(ids(5), processor, world, state)
        engine.start()
        await engine.waitForRun()
        XCTAssertEqual(processor.calls, ["L0", "L1"])
        XCTAssertTrue(engine.needsToken)
        XCTAssertEqual(engine.progress.status, .needsToken)
        XCTAssertFalse(world.idleDisabled)
        XCTAssertTrue(state.isDone("L0"))
        XCTAssertFalse(state.isDone("L1"))
    }

    func testCloudOnlyCountsAsSkippedAndIsNotRetriedInTheSameRun() async {
        let processor = FakeProcessor(), world = FakeWorld(), state = makeState()
        processor.outcomes["L0"] = .skippedCloudOnly
        let engine = makeEngine(ids(2), processor, world, state)
        engine.start()
        await engine.waitForRun()
        XCTAssertEqual(processor.calls, ["L0", "L1"])
        XCTAssertEqual(engine.progress.skippedCloudOnly, 1)
        XCTAssertEqual(engine.progress.failed, 0)
        XCTAssertFalse(state.isDone("L0"))
    }

    func testResumeSkipsPhotosAlreadyInSyncState() async {
        let processor = FakeProcessor(), world = FakeWorld(), state = makeState()
        state.markDone(localIdentifier: "L0", id: "id-L0")
        state.markDone(localIdentifier: "L1", id: nil)
        let engine = makeEngine(ids(4), processor, world, state)
        engine.start()
        await engine.waitForRun()
        XCTAssertEqual(processor.calls, ["L2", "L3"])
        XCTAssertEqual(engine.progress.done, 4)
        XCTAssertEqual(engine.progress.sent, 2)
    }

    func testSecondRunSendsNothingWhenCheckHashesKnowsAll() async {
        let world = FakeWorld()
        let first = FakeProcessor()
        let engine1 = makeEngine(ids(3), first, world, makeState())
        engine1.start()
        await engine1.waitForRun()
        XCTAssertEqual(engine1.progress.sent, 3)

        // The Worker now knows every hash, and the phone lost its state.
        let second = FakeProcessor()
        second.defaultOutcome = { .skippedKnown(id: "id-\($0)") }
        let state = makeState()
        let engine2 = makeEngine(ids(3), second, world, state)
        engine2.start()
        await engine2.waitForRun()
        XCTAssertEqual(engine2.progress.sent, 0)
        XCTAssertEqual(engine2.progress.skippedKnown, 3)
        XCTAssertEqual(state.idToLocalIdentifier["id-L2"], "L2")
    }

    func testSentAndKnownFillTheIdMapKnownWithoutIdDoesNot() async {
        let processor = FakeProcessor(), world = FakeWorld(), state = makeState()
        processor.outcomes["L1"] = .skippedKnown(id: nil)
        let engine = makeEngine(ids(2), processor, world, state)
        engine.start()
        await engine.waitForRun()
        XCTAssertEqual(state.idToLocalIdentifier, ["id-L0": "L0"])
        XCTAssertTrue(state.isDone("L1"))
    }

    func testSeriousThermalPausesThenResumesOnNotification() async {
        let processor = FakeProcessor(), world = FakeWorld()
        world.thermal = .serious
        let engine = makeEngine(ids(3), processor, world, makeState())
        engine.start()
        await waitFor(engine, .paused)
        XCTAssertEqual(processor.calls, [])
        XCTAssertEqual(engine.progress.thermal, "serious")
        world.thermal = .fair
        world.center.post(name: ProcessInfo.thermalStateDidChangeNotification, object: nil)
        await engine.waitForRun()
        XCTAssertEqual(processor.calls.count, 3)
        XCTAssertEqual(engine.progress.status, .finished)
    }

    func testNotChargingWaitsThenResumesOnBatteryNotification() async {
        let processor = FakeProcessor(), world = FakeWorld()
        world.charging = false
        let engine = makeEngine(ids(2), processor, world, makeState())
        engine.start()
        await waitFor(engine, .waiting)
        XCTAssertEqual(processor.calls, [])
        world.charging = true
        world.center.post(name: UIDevice.batteryStateDidChangeNotification, object: nil)
        await engine.waitForRun()
        XCTAssertEqual(processor.calls.count, 2)
    }

    func testStopSavesStateAndStopsBetweenPhotos() async {
        let processor = FakeProcessor(), world = FakeWorld(), state = makeState()
        world.charging = false
        let engine = makeEngine(ids(4), processor, world, state)
        state.markDone(localIdentifier: "Lx", id: "id-x")
        engine.start()
        await waitFor(engine, .waiting)
        engine.stop()
        XCTAssertEqual(engine.progress.status, .idle)
        let reloaded = SyncState(directory: state.url.deletingLastPathComponent())
        XCTAssertTrue(reloaded.isDone("Lx"))
        await engine.waitForRun()
        XCTAssertEqual(processor.calls, [])
    }

    func testBackgroundStopsTheRun() async {
        let processor = FakeProcessor(), world = FakeWorld()
        world.charging = false
        let engine = makeEngine(ids(3), processor, world, makeState())
        engine.start()
        await waitFor(engine, .waiting)
        world.center.post(name: UIApplication.didEnterBackgroundNotification, object: nil)
        await engine.waitForRun()
        XCTAssertEqual(engine.progress.status, .idle)
        XCTAssertFalse(world.idleDisabled)
    }

    func testStartWhileRunningIsIgnored() async {
        let processor = FakeProcessor(), world = FakeWorld()
        world.charging = false
        let engine = makeEngine(ids(2), processor, world, makeState())
        engine.start()
        await waitFor(engine, .waiting)
        engine.start()
        world.charging = true
        world.center.post(name: UIDevice.batteryStateDidChangeNotification, object: nil)
        await engine.waitForRun()
        XCTAssertEqual(processor.calls, ["L0", "L1"])
    }
}
