import Combine
import Foundation
import Photos
import UIKit

/// One photo to process. Only the Photos local identifier crosses actors: the processor looks up the `PHAsset`.
struct AssetRef: Equatable, Sendable {
    let localIdentifier: String
}

protocol AssetListing {
    /// Identifiers only. The real listing runs off the main thread.
    func list(since: Date?) async -> [AssetRef]
}

/// Asks iOS for a short time to finish the current photo after the app goes to the background. This is not a
/// background mode.
protocol BackgroundTasking {
    /// `expiration` runs on the main thread when the time is over. It must end the task.
    func begin(name: String, expiration: @escaping () -> Void) -> Int
    func end(_ task: Int)
}

struct UIKitBackgroundTasks: BackgroundTasking {
    func begin(name: String, expiration: @escaping () -> Void) -> Int {
        UIApplication.shared.beginBackgroundTask(withName: name, expirationHandler: expiration).rawValue
    }

    func end(_ task: Int) {
        UIApplication.shared.endBackgroundTask(UIBackgroundTaskIdentifier(rawValue: task))
    }
}

protocol PhotoProcessing: Sendable {
    func process(_ ref: AssetRef) async -> PhotoOutcome
    /// Problems that stop every photo. Empty when ready.
    func availability() async -> [String]
}

/// The photos of one `SourceFilter`, newest first.
struct PhotoKitListing: AssetListing {
    let filter: SourceFilter
    func list(since: Date?) async -> [AssetRef] {
        let filter = filter
        return await Task.detached(priority: .utility) {
            let result = filter.fetch(since: since)
            var refs: [AssetRef] = []
            refs.reserveCapacity(result.count)
            result.enumerateObjects { asset, _, _ in refs.append(AssetRef(localIdentifier: asset.localIdentifier)) }
            return refs
        }.value
    }
}

/// `PhotoPipeline` for the engine: finds the asset again by its local identifier, so no PHAsset crosses actors.
struct PipelineProcessor: PhotoProcessing {
    let pipeline: PhotoPipeline

    func process(_ ref: AssetRef) async -> PhotoOutcome {
        guard let asset = PHAsset.fetchAssets(withLocalIdentifiers: [ref.localIdentifier], options: nil).firstObject else {
            return .failed("asset not found")
        }
        return await pipeline.process(AssetInfo(asset))
    }

    func availability() async -> [String] { await pipeline.availability() }
}

/// The system parts of the engine. Tests replace them.
struct SyncEnvironment {
    var thermalState: () -> ProcessInfo.ThermalState
    var isCharging: () -> Bool
    var center: NotificationCenter
    var setIdleTimerDisabled: (Bool) -> Void
    var setBatteryMonitoring: (Bool) -> Void
    var now: () -> Date
    var background: BackgroundTasking = UIKitBackgroundTasks()
    /// Lets the main thread run other work. Called at least every `SyncEngine.yieldEvery` skipped photos.
    var yield: () async -> Void = { await Task.yield() }

    @MainActor static var live: SyncEnvironment {
        SyncEnvironment(
            thermalState: { ProcessInfo.processInfo.thermalState },
            isCharging: { [.charging, .full].contains(UIDevice.current.batteryState) },
            center: .default,
            setIdleTimerDisabled: { UIApplication.shared.isIdleTimerDisabled = $0 },
            setBatteryMonitoring: { UIDevice.current.isBatteryMonitoringEnabled = $0 },
            now: { Date() })
    }
}

enum SyncStatus: Equatable {
    case idle
    case running
    /// Stop was asked. The current photo finishes first.
    case stopping
    /// Paused for heat (serious or critical).
    case paused
    /// Waiting for the charger (charging only).
    case waiting
    /// A model or the description is not available. See `SyncEngine.blocked`.
    case blocked
    case needsToken
    case finished
}

struct SyncProgress: Equatable {
    var total = 0
    /// Photos that are finished for this run: sent, skipped (known, cloud only) and resumed from a past run.
    var done: Int { sent + skippedKnown + skippedCloudOnly + resumed }
    var sent = 0
    var skippedKnown = 0
    var skippedCloudOnly = 0
    /// Photos that a past run finished. A resume skips them with no request.
    var resumed = 0
    var failed = 0
    /// The last 20 failure reasons, with no paths or identifiers.
    var failureReasons: [String] = []
    var status = SyncStatus.idle
    var thermal = "nominal"
    var elapsedSeconds = 0.0
}

/// Walks the chosen photos, one at a time, and sends each with `PhotoProcessing`. Foreground only: iOS suspends the
/// app in the background, so the engine stops at the end of the current photo and the user taps Start again.
@MainActor
final class SyncEngine: ObservableObject {
    static let batchSize = 25
    static let maxFailureReasons = 20
    static let yieldEvery = 200
    static let overlap: TimeInterval = 24 * 60 * 60

    @Published private(set) var progress = SyncProgress() {
        didSet { updateActiveMarker() }
    }
    @Published private(set) var needsToken = false
    @Published private(set) var blocked: [String] = []

    private let listing: AssetListing
    private let processor: PhotoProcessing
    private let state: SyncState
    private let chargingOnly: () -> Bool
    private let onlyChanged: () -> Bool
    private let env: SyncEnvironment
    /// A file that exists while a sync is active. `scripts/install-ios.sh` reads it before it closes the app.
    private let activeMarker: URL?
    private var marked = false
    private let policy = ThermalPolicy()

    private var task: Task<Void, Never>?
    private var runID = 0
    private var wakeContinuation: CheckedContinuation<Void, Never>?
    private var observers: [NSObjectProtocol] = []
    private var startedAt = Date()
    private var stopRequested = false
    private var expired = false

    init(listing: AssetListing, processor: PhotoProcessing, state: SyncState, chargingOnly: @escaping () -> Bool,
         onlyChanged: @escaping () -> Bool = { false }, environment: SyncEnvironment, activeMarker: URL? = nil) {
        (self.listing, self.processor, self.state) = (listing, processor, state)
        (self.chargingOnly, self.onlyChanged, self.env) = (chargingOnly, onlyChanged, environment)
        self.activeMarker = activeMarker
    }

    var isActive: Bool { [.running, .paused, .waiting, .stopping].contains(progress.status) }

    static var defaultActiveMarker: URL { URL.applicationSupportDirectory.appending(path: "PixdeX/sync-active") }

    private func updateActiveMarker() {
        guard let activeMarker, marked != isActive else { return }
        marked = isActive
        if marked {
            try? FileManager.default.createDirectory(at: activeMarker.deletingLastPathComponent(),
                                                     withIntermediateDirectories: true)
            FileManager.default.createFile(atPath: activeMarker.path, contents: Data())
        } else {
            try? FileManager.default.removeItem(at: activeMarker)
        }
    }

    func start() {
        guard !isActive else { return }
        runID += 1
        let id = runID
        stopRequested = false
        expired = false
        progress = SyncProgress()
        progress.status = .running
        needsToken = false
        blocked = []
        startedAt = env.now()
        let previous = task
        task = Task { [weak self] in
            await previous?.value
            await self?.run(id)
        }
    }

    /// Ends the run after the photo in flight. The photo is never cancelled: a cancelled request could leave a photo
    /// on the Worker without faces, and only a later run would send them.
    func stop() {
        guard isActive, !stopRequested else { return }
        stopRequested = true
        progress.status = .stopping
        wake()
    }

    /// Resolves when the current run is over. For tests and for callers that must wait.
    func waitForRun() async { await task?.value }

    // MARK: Run

    private func current(_ id: Int) -> Bool { id == runID && !stopRequested }

    private func run(_ id: Int) async {
        guard id == runID else { return }
        env.setIdleTimerDisabled(true)
        env.setBatteryMonitoring(true)
        installObservers()
        await work(id)
        removeObservers()
        env.setBatteryMonitoring(false)
        env.setIdleTimerDisabled(false)
        state.saveInBackground()
        await state.flush()
        if progress.status == .stopping { progress.status = .idle }
    }

    private func work(_ id: Int) async {
        // Models load here (seconds). Without this check every photo would fail.
        let problems = await processor.availability()
        guard current(id) else { return }
        guard problems.isEmpty else {
            blocked = problems
            progress.status = .blocked
            return
        }

        // Incremental run: only photos that changed since the last complete run, with a one-day overlap so that a
        // photo that was in flight at the last stop is not lost. The known-hash check makes the overlap cheap.
        let since = onlyChanged() ? state.lastSyncDate?.addingTimeInterval(-Self.overlap) : nil
        let refs = await listing.list(since: since)
        guard current(id) else { return }
        progress.total = refs.count
        // Done photos need no request and no PHAsset: drop them by identifier, and let the main thread breathe.
        var todo: [(index: Int, ref: AssetRef)] = []
        var resumed = 0
        for (i, ref) in refs.enumerated() {
            if state.isDone(ref.localIdentifier) { resumed += 1 } else { todo.append((i, ref)) }
            if (i + 1) % Self.yieldEvery == 0 {
                await env.yield()
                guard current(id) else { return }
            }
        }
        progress.resumed = resumed

        var inBatch = 0
        for item in todo {
            guard await gate(id) else { return }
            let outcome = await processWithTime(item.ref)
            if !handle(outcome, for: item.ref, id: id) { return }
            state.setLastIndex(item.index)
            updateElapsed()
            inBatch += 1
            if inBatch == Self.batchSize {
                inBatch = 0
                state.saveInBackground()
            }
        }
        guard id == runID else { return }
        // Only a run with no failure and no iCloud-only photo may move the date: those photos are still to do.
        if progress.failed == 0 && progress.skippedCloudOnly == 0 { state.setLastSyncDate(startedAt) }
        progress.status = .finished
        updateElapsed()
    }

    /// One photo, inside a background task so that iOS gives time to finish it after the app leaves the foreground.
    /// If that time runs out, the photo may be half sent: do not count it as done.
    private func processWithTime(_ ref: AssetRef) async -> PhotoOutcome {
        let box = TaskBox()
        let token = env.background.begin(name: "pixdex-photo") { [weak self] in
            MainActor.assumeIsolated {
                self?.expired = true
                self?.stop()
                if let id = box.id { self?.env.background.end(id); box.id = nil }
            }
        }
        box.id = token
        let outcome = await processor.process(ref)
        if let id = box.id { env.background.end(id); box.id = nil }
        if expired, case .sent = outcome { return .failed("ran out of background time") }
        return outcome
    }

    /// Counts one outcome. False when the run must end.
    private func handle(_ outcome: PhotoOutcome, for ref: AssetRef, id: Int) -> Bool {
        switch outcome {
        case .sent(let photoId):
            progress.sent += 1
            state.markDone(localIdentifier: ref.localIdentifier, id: photoId)
        case .skippedKnown(let photoId):
            progress.skippedKnown += 1
            state.markDone(localIdentifier: ref.localIdentifier, id: photoId)
        case .skippedCloudOnly:
            progress.skippedCloudOnly += 1
        case .failed(let reason):
            progress.failed += 1
            progress.failureReasons.append(Self.clean(reason))
            if progress.failureReasons.count > Self.maxFailureReasons {
                progress.failureReasons.removeFirst(progress.failureReasons.count - Self.maxFailureReasons)
            }
        case .unauthorized:
            guard id == runID else { return false }
            needsToken = true
            progress.status = .needsToken
            return false
        }
        return current(id)
    }

    /// Checks the thermal policy. Sleeps (no timer, no polling) while paused or waiting. False when the run is over.
    private func gate(_ id: Int) async -> Bool {
        while current(id) {
            let thermal = env.thermalState()
            progress.thermal = Self.name(thermal)
            switch policy.action(state: thermal, charging: env.isCharging(), chargingOnly: chargingOnly()) {
            case .run:
                progress.status = .running
                return true
            case .pause:
                progress.status = .paused
            case .wait:
                progress.status = .waiting
            }
            updateElapsed()
            await sleepUntilWake()
        }
        return false
    }

    /// Resumes on the next thermal, battery or stop signal. No code runs between the policy check and this
    /// registration, because both run on the main actor, so no signal is lost.
    private func sleepUntilWake() async {
        await withCheckedContinuation { wakeContinuation = $0 }
    }

    private func wake() {
        let continuation = wakeContinuation
        wakeContinuation = nil
        continuation?.resume()
    }

    private func installObservers() {
        removeObservers()
        let signals = [ProcessInfo.thermalStateDidChangeNotification, UIDevice.batteryStateDidChangeNotification]
        for name in signals {
            observers.append(env.center.addObserver(forName: name, object: nil, queue: .main) { [weak self] _ in
                MainActor.assumeIsolated { self?.wake() }
            })
        }
        // iOS suspends the app in the background: finish the current photo, save and stop.
        observers.append(env.center.addObserver(forName: UIApplication.didEnterBackgroundNotification, object: nil,
                                                queue: .main) { [weak self] _ in
            MainActor.assumeIsolated { self?.stop() }
        })
    }

    private func removeObservers() {
        observers.forEach(env.center.removeObserver)
        observers = []
    }

    private func updateElapsed() { progress.elapsedSeconds = env.now().timeIntervalSince(startedAt) }

    static func name(_ state: ProcessInfo.ThermalState) -> String {
        switch state {
        case .nominal: return "nominal"
        case .fair: return "fair"
        case .serious: return "serious"
        case .critical: return "critical"
        @unknown default: return "unknown"
        }
    }

    /// A short reason with no path, file name or quoted text. An error with a domain and a code keeps only those.
    static func clean(_ reason: String) -> String {
        let text = reason as NSString
        let whole = NSRange(location: 0, length: text.length)
        if let match = domainPattern.firstMatch(in: reason, range: whole) {
            let head = text.substring(to: match.range.location).trimmingCharacters(in: .whitespaces)
                .replacingOccurrences(of: "\"", with: "")
            let prefix = head.split(separator: ":").first.map(String.init) ?? ""
            let domain = text.substring(with: match.range(at: 1)), code = text.substring(with: match.range(at: 2))
            return String("\(prefix.isEmpty ? "error" : prefix + ": error") \(domain) \(code)".prefix(120))
        }
        let unquoted = quotedPattern.stringByReplacingMatches(in: reason, range: whole, withTemplate: "<name>")
        let words = unquoted.split(separator: " ").map { word -> String in
            word.contains("/") || filePattern.firstMatch(in: String(word), range: NSRange(location: 0, length: word.utf16.count)) != nil
                ? "<name>" : String(word)
        }
        return String(words.joined(separator: " ").prefix(120))
    }

    private static let domainPattern = try! NSRegularExpression(pattern: "Error Domain=(\\S+) Code=(-?\\d+)")
    private static let quotedPattern = try! NSRegularExpression(pattern: "[“\"][^”\"]*[”\"]")
    private static let filePattern = try! NSRegularExpression(pattern: "\\w\\.[A-Za-z0-9]{2,5}\\b")
}

/// Holds the background task identifier, so the expiration handler can end it.
private final class TaskBox { var id: Int? }
