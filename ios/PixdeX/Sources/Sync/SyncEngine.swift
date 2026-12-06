import Combine
import Foundation
import Photos
import UIKit

/// One photo to process. Only the Photos local identifier crosses actors: the processor looks up the `PHAsset`.
struct AssetRef: Equatable, Sendable {
    let localIdentifier: String
}

protocol AssetListing {
    func list() -> [AssetRef]
}

protocol PhotoProcessing: Sendable {
    func process(_ ref: AssetRef) async -> PhotoOutcome
    /// Problems that stop every photo. Empty when ready.
    func availability() async -> [String]
}

/// The photos of one `SourceFilter`, newest first.
struct PhotoKitListing: AssetListing {
    let filter: SourceFilter
    func list() -> [AssetRef] {
        let result = filter.fetch()
        return (0..<result.count).map { AssetRef(localIdentifier: result.object(at: $0).localIdentifier) }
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

    @Published private(set) var progress = SyncProgress()
    @Published private(set) var needsToken = false
    @Published private(set) var blocked: [String] = []

    private let listing: AssetListing
    private let processor: PhotoProcessing
    private let state: SyncState
    private let chargingOnly: () -> Bool
    private let env: SyncEnvironment
    private let policy = ThermalPolicy()

    private var task: Task<Void, Never>?
    private var runID = 0
    private var wakeContinuation: CheckedContinuation<Void, Never>?
    private var observers: [NSObjectProtocol] = []
    private var startedAt = Date()

    init(listing: AssetListing, processor: PhotoProcessing, state: SyncState, chargingOnly: @escaping () -> Bool,
         environment: SyncEnvironment) {
        (self.listing, self.processor, self.state) = (listing, processor, state)
        (self.chargingOnly, self.env) = (chargingOnly, environment)
    }

    var isActive: Bool { [.running, .paused, .waiting].contains(progress.status) }

    func start() {
        guard !isActive else { return }
        runID += 1
        let id = runID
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

    /// Stops after the current photo (its request is cancelled) and saves the state.
    func stop() {
        guard isActive else { return }
        endRun(cancel: true)
    }

    /// Resolves when the current run is over. For tests and for callers that must wait.
    func waitForRun() async { await task?.value }

    // MARK: Run

    private func endRun(cancel: Bool) {
        runID += 1
        if cancel { task?.cancel() }
        progress.status = .idle
        state.save()
        wake()
    }

    private func current(_ id: Int) -> Bool { id == runID && !Task.isCancelled }

    private func run(_ id: Int) async {
        guard id == runID else { return }
        env.setIdleTimerDisabled(true)
        env.setBatteryMonitoring(true)
        installObservers()
        defer {
            removeObservers()
            // A newer run may already hold the idle timer: only let go when no run is active.
            if !isActive { env.setIdleTimerDisabled(false) }
            state.save()
        }

        // Models load here (seconds). Without this check every photo would fail.
        let problems = await processor.availability()
        guard current(id) else { return }
        guard problems.isEmpty else {
            blocked = problems
            progress.status = .blocked
            return
        }

        let refs = listing.list()
        progress.total = refs.count
        var index = 0
        while index < refs.count {
            let end = min(index + Self.batchSize, refs.count)
            for i in index..<end {
                guard await gate(id) else { return }
                let ref = refs[i]
                if state.isDone(ref.localIdentifier) {
                    progress.resumed += 1
                    continue
                }
                let outcome = await processor.process(ref)
                if !handle(outcome, for: ref, id: id) { return }
                state.setLastIndex(i)
                updateElapsed()
            }
            index = end
            state.save()
        }
        guard id == runID else { return }
        progress.status = .finished
        updateElapsed()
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
            // A photo that fails because the user stopped the run is not a failure.
            if current(id) {
                progress.failed += 1
                progress.failureReasons.append(Self.clean(reason))
                if progress.failureReasons.count > Self.maxFailureReasons {
                    progress.failureReasons.removeFirst(progress.failureReasons.count - Self.maxFailureReasons)
                }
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
            MainActor.assumeIsolated { if self?.isActive == true { self?.endRun(cancel: false) } }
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

    /// A short reason with no path: a word that holds a slash is dropped.
    static func clean(_ reason: String) -> String {
        let words = reason.split(separator: " ").map { $0.contains("/") ? "<path>" : String($0) }
        return String(words.joined(separator: " ").prefix(120))
    }
}
