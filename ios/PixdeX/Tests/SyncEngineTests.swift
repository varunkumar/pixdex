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
    var events: EventLog?
    /// The photo that waits for `release()`.
    var blockOn: String?
    private var released = false
    private var waiter: CheckedContinuation<Void, Never>?
    private(set) var sawCancelled = false

    func release() {
        lock.lock(); released = true; let w = waiter; waiter = nil; lock.unlock()
        w?.resume()
    }

    private func blockUntilReleased() async {
        await withCheckedContinuation { (c: CheckedContinuation<Void, Never>) in
            lock.lock()
            if released { lock.unlock(); c.resume() } else { waiter = c; lock.unlock() }
        }
    }
    var calls: [String] { lock.lock(); defer { lock.unlock() }; return _calls }

    func availability() async -> [String] { problems }
    func process(_ ref: AssetRef) async -> PhotoOutcome {
        lock.lock(); _calls.append(ref.localIdentifier); lock.unlock()
        events?.add("process \(ref.localIdentifier)")
        if blockOn == ref.localIdentifier { await blockUntilReleased() }
        if Task.isCancelled { lock.lock(); sawCancelled = true; lock.unlock() }
        events?.add("done \(ref.localIdentifier)")
        return outcomes[ref.localIdentifier] ?? defaultOutcome(ref.localIdentifier)
    }
}

final class EventLog: @unchecked Sendable {
    private let lock = NSLock()
    private var items: [String] = []
    func add(_ e: String) { lock.lock(); items.append(e); lock.unlock() }
    var all: [String] { lock.lock(); defer { lock.unlock() }; return items }
}

final class FakeBackground: BackgroundTasking {
    let events: EventLog
    private var handlers: [Int: () -> Void] = [:]
    private var next = 1
    init(_ events: EventLog) { self.events = events }
    func begin(name: String, expiration: @escaping () -> Void) -> Int {
        let id = next; next += 1
        handlers[id] = expiration
        events.add("begin")
        return id
    }
    func end(_ task: Int) { handlers[task] = nil; events.add("end") }
    func expire() { handlers.values.forEach { $0() } }
}

final class FakeListing: AssetListing, @unchecked Sendable {
    let ids: [String]
    private let lock = NSLock()
    private var _since: [Date?] = []
    init(ids: [String]) { self.ids = ids }
    /// The `since` value of each call.
    var sinceCalls: [Date?] { lock.lock(); defer { lock.unlock() }; return _since }
    func list(since: Date?) async -> [AssetRef] {
        lock.lock(); _since.append(since); lock.unlock()
        return ids.map(AssetRef.init)
    }
}

/// Thermal, charging and the idle timer, with a private notification center.
final class FakeWorld {
    var thermal = ProcessInfo.ThermalState.nominal
    var charging = true
    var idleDisabled = false
    var chargingOnly = true
    let center = NotificationCenter()
    let events = EventLog()
    lazy var background = FakeBackground(events)
    var batteryMonitoring = false
    var yields = 0
    var environment: SyncEnvironment {
        SyncEnvironment(thermalState: { self.thermal }, isCharging: { self.charging }, center: center,
                        setIdleTimerDisabled: { self.idleDisabled = $0 },
                        setBatteryMonitoring: { self.batteryMonitoring = $0 },
                        now: { Date() }, background: background, yield: { self.yields += 1 })
    }
}

final class WriteCounter: @unchecked Sendable {
    private let lock = NSLock()
    private var n = 0
    func add() { lock.lock(); n += 1; lock.unlock() }
    var count: Int { lock.lock(); defer { lock.unlock() }; return n }
}

@MainActor
final class SyncEngineTests: XCTestCase {
    func makeState() -> SyncState {
        let dir = FileManager.default.temporaryDirectory.appendingPathComponent("engine-\(UUID().uuidString)")
        addTeardownBlock { try? FileManager.default.removeItem(at: dir) }
        return SyncState(directory: dir)
    }

    func ids(_ count: Int) -> [String] { (0..<count).map { "L\($0)" } }

    func makeEngine(_ list: [String], _ processor: FakeProcessor, _ world: FakeWorld, _ state: SyncState,
                    listing: FakeListing? = nil, onlyChanged: Bool = false) -> SyncEngine {
        SyncEngine(listing: listing ?? FakeListing(ids: list), processor: processor, state: state,
                   chargingOnly: { world.chargingOnly }, onlyChanged: { onlyChanged }, environment: world.environment)
    }

    func testACleanRunSavesTheStartDateAndAFailedRunDoesNot() async {
        let world = FakeWorld()
        let clean = makeState()
        let before = Date()
        let engine1 = makeEngine(ids(3), FakeProcessor(), world, clean)
        engine1.start()
        await engine1.waitForRun()
        XCTAssertNotNil(clean.lastSyncDate)
        XCTAssertGreaterThanOrEqual(clean.lastSyncDate!, before)

        let failing = FakeProcessor()
        failing.outcomes["L1"] = .failed("boom")
        let dirty = makeState()
        let engine2 = makeEngine(ids(3), failing, world, dirty)
        engine2.start()
        await engine2.waitForRun()
        XCTAssertNil(dirty.lastSyncDate)

        let cloud = FakeProcessor()
        cloud.outcomes["L2"] = .skippedCloudOnly
        let onlyCloud = makeState()
        let engine3 = makeEngine(ids(3), cloud, world, onlyCloud)
        engine3.start()
        await engine3.waitForRun()
        XCTAssertNil(onlyCloud.lastSyncDate)
    }

    func testOnlyChangedListsFromOneDayBeforeTheLastSyncAndTheFirstRunIsFull() async {
        let world = FakeWorld()
        let state = makeState()
        let first = FakeListing(ids: ids(2))
        let engine1 = makeEngine([], FakeProcessor(), world, state, listing: first, onlyChanged: true)
        engine1.start()
        await engine1.waitForRun()
        XCTAssertEqual(first.sinceCalls.count, 1)
        XCTAssertNil(first.sinceCalls[0] ?? nil, "no last sync date yet, so the run lists every photo")

        let saved = state.lastSyncDate!
        let second = FakeListing(ids: ids(2))
        let engine2 = makeEngine([], FakeProcessor(), world, state, listing: second, onlyChanged: true)
        engine2.start()
        await engine2.waitForRun()
        XCTAssertEqual(second.sinceCalls[0], saved.addingTimeInterval(-24 * 60 * 60))

        let off = FakeListing(ids: ids(2))
        let engine3 = makeEngine([], FakeProcessor(), world, state, listing: off, onlyChanged: false)
        engine3.start()
        await engine3.waitForRun()
        XCTAssertNil(off.sinceCalls[0] ?? nil, "the switch is off, so the run lists every photo")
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

    func testStopWhileWaitingSavesStateAndStartsNoPhoto() async {
        let processor = FakeProcessor(), world = FakeWorld(), state = makeState()
        world.charging = false
        let engine = makeEngine(ids(4), processor, world, state)
        state.markDone(localIdentifier: "Lx", id: "id-x")
        engine.start()
        await waitFor(engine, .waiting)
        engine.stop()
        await engine.waitForRun()
        XCTAssertEqual(engine.progress.status, .idle)
        XCTAssertTrue(SyncState(directory: state.url.deletingLastPathComponent()).isDone("Lx"))
        XCTAssertEqual(processor.calls, [])
        XCTAssertFalse(world.batteryMonitoring)
    }

    func testStopMidPhotoLetsThatPhotoFinishAndStartsNoLaterPhoto() async {
        let processor = FakeProcessor(), world = FakeWorld(), state = makeState()
        processor.blockOn = "L1"
        let engine = makeEngine(ids(4), processor, world, state)
        engine.start()
        for _ in 0..<2000 where !processor.calls.contains("L1") { try? await Task.sleep(nanoseconds: 5_000_000) }
        engine.stop()
        XCTAssertEqual(engine.progress.status, .stopping)
        XCTAssertTrue(engine.isActive)
        engine.start() // ignored while stopping
        processor.release()
        await engine.waitForRun()
        XCTAssertEqual(processor.calls, ["L0", "L1"])
        XCTAssertFalse(processor.sawCancelled)
        XCTAssertEqual(engine.progress.sent, 2)
        XCTAssertEqual(engine.progress.status, .idle)
        let reloaded = SyncState(directory: state.url.deletingLastPathComponent())
        XCTAssertTrue(reloaded.isDone("L1"))
        XCTAssertFalse(reloaded.isDone("L2"))
        XCTAssertFalse(world.idleDisabled)
    }

    func testResumeOver5000DonePhotosMakesNoCallYieldsAndSavesOnlyTheDate() async {
        let world = FakeWorld(), processor = FakeProcessor()
        let dir = FileManager.default.temporaryDirectory.appendingPathComponent("big-\(UUID().uuidString)")
        addTeardownBlock { try? FileManager.default.removeItem(at: dir) }
        let writes = WriteCounter()
        let state = SyncState(directory: dir, writer: { snapshot, url in
            writes.add()
            return SyncState.writeFile(snapshot, to: url)
        })
        let list = ids(5000)
        for id in list { state.markDone(localIdentifier: id, id: "id-\(id)") }
        state.save()
        XCTAssertEqual(writes.count, 1)
        let engine = makeEngine(list, processor, world, state)
        engine.start()
        await engine.waitForRun()
        XCTAssertEqual(processor.calls, [])
        XCTAssertEqual(engine.progress.done, 5000)
        XCTAssertEqual(engine.progress.status, .finished)
        XCTAssertGreaterThanOrEqual(world.yields, 5000 / SyncEngine.yieldEvery)
        XCTAssertEqual(writes.count, 2, "only the new last sync date is written, once")
    }

    func testBackgroundTaskBeginsBeforeAndEndsAfterEachPhoto() async {
        let processor = FakeProcessor(), world = FakeWorld()
        processor.events = world.events
        processor.outcomes["L1"] = .failed("x")
        let engine = makeEngine(ids(3), processor, world, makeState())
        engine.start()
        await engine.waitForRun()
        XCTAssertEqual(world.events.all, ["begin", "process L0", "done L0", "end",
                                          "begin", "process L1", "done L1", "end",
                                          "begin", "process L2", "done L2", "end"])
    }

    func testBackgroundTaskEndsWhenTheEngineStops() async {
        let processor = FakeProcessor(), world = FakeWorld()
        processor.events = world.events
        processor.blockOn = "L0"
        let engine = makeEngine(ids(2), processor, world, makeState())
        engine.start()
        for _ in 0..<2000 where !processor.calls.contains("L0") { try? await Task.sleep(nanoseconds: 5_000_000) }
        engine.stop()
        processor.release()
        await engine.waitForRun()
        XCTAssertEqual(world.events.all, ["begin", "process L0", "done L0", "end"])
    }

    func testExpiredBackgroundTimeEndsTheTaskStopsAndDoesNotMarkThePhotoDone() async {
        let processor = FakeProcessor(), world = FakeWorld(), state = makeState()
        processor.events = world.events
        processor.blockOn = "L0"
        let engine = makeEngine(ids(3), processor, world, state)
        engine.start()
        for _ in 0..<2000 where !processor.calls.contains("L0") { try? await Task.sleep(nanoseconds: 5_000_000) }
        world.background.expire()
        XCTAssertEqual(world.events.all.filter { $0 == "end" }.count, 1, "the handler ends the task")
        processor.release()
        await engine.waitForRun()
        XCTAssertEqual(processor.calls, ["L0"])
        XCTAssertEqual(world.events.all.filter { $0 == "end" }.count, 1)
        XCTAssertEqual(engine.progress.failed, 1)
        XCTAssertFalse(state.isDone("L0"))
        XCTAssertEqual(engine.progress.status, .idle)
    }

    func testErrorTextWithAFileNameIsCleaned() {
        let ns = "read original: Error Domain=NSCocoaErrorDomain Code=260 \"The file “IMG_0042.HEIC” couldn’t be opened.\" UserInfo={NSFilePath=/var/mobile/Media/IMG_0042.HEIC}"
        let a = SyncEngine.clean(ns)
        XCTAssertEqual(a, "read original: error NSCocoaErrorDomain 260")
        let b = SyncEngine.clean("cannot open “My Holiday.jpg” at /x/y z.png and IMG_1.HEIC")
        for leak in ["Holiday", "IMG", "/x", "z.png", ".jpg"] { XCTAssertFalse(b.contains(leak), b) }
        XCTAssertEqual(SyncEngine.clean("cannot decode"), "cannot decode")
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
