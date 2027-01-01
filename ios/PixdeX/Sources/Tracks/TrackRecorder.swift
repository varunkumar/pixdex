import CoreLocation

enum StartResult: Equatable { case started, alreadyRunning, failed, blocked(LocationAccess) }
enum StopResult: Equatable { case stopped(points: Int), notRunning }

/// Records one session from Start to Stop. The Tracks tab and the Siri intents use `shared`.
@MainActor
final class TrackRecorder: ObservableObject {
    static let shared = TrackRecorder(source: CoreLocationSource(), store: TrackStore(),
                                      distance: { Double(Settings().trackDistance) })

    @Published private(set) var startedAt: Date?
    /// The saved points of the current session.
    @Published private(set) var points: [TrackPoint] = []
    @Published private(set) var lastAccuracy: Double?
    @Published private(set) var access: LocationAccess
    /// Kept on disk until Dismiss: iOS can end a background launch before the owner opens the app.
    @Published var notice: String? {
        didSet { defaults.set(notice, forKey: Self.noticeKey) }
    }

    let store: TrackStore
    private let source: LocationSource
    private let defaults: UserDefaults
    private static let noticeKey = "trackNotice"
    private let distance: () -> Double
    private let now: () -> Date
    private var sessionID = ""
    private var step = 5.0
    private var latest: TrackPoint?

    /// A fix worse than this is not saved.
    private static let worstAccuracy = 50.0
    /// A fix this much older than Start is a cached position.
    private static let staleAge = 5.0

    init(source: LocationSource, store: TrackStore, distance: @escaping () -> Double = { 5 },
         now: @escaping () -> Date = Date.init, defaults: UserDefaults = .standard) {
        self.source = source
        self.store = store
        self.distance = distance
        self.now = now
        self.defaults = defaults
        access = source.access
        // No write back: property observers do not run in an initializer.
        notice = defaults.string(forKey: Self.noticeKey)
        if store.takeInterrupted() {
            notice = "The last session ended without Stop. It ends at its last saved point."
            defaults.set(notice, forKey: Self.noticeKey)
        }
        source.onFix = { [weak self] point in MainActor.assumeIsolated { self?.receive(point) } }
        source.onAccessChange = { [weak self] in MainActor.assumeIsolated { self?.accessChanged() } }
    }

    func requestAccess() { source.requestAccess() }

    func start() -> StartResult {
        if startedAt != nil { return .alreadyRunning }
        access = source.access
        guard access == .ready else { return .blocked(access) }
        let date = now()
        do {
            sessionID = try store.begin(at: date)
        } catch {
            notice = "The track file could not be made. Check the free space."
            return .failed
        }
        startedAt = date
        points = []
        latest = nil
        lastAccuracy = nil
        step = distance()
        source.start()
        return .started
    }

    /// Saves the latest position with the stop time, so that photos after the last movement have a point.
    func stop() -> StopResult {
        guard startedAt != nil else { return .notRunning }
        if var last = latest {
            last.time = now()
            if last.time > points.last?.time ?? .distantPast { save(last) }
        }
        source.stop()
        try? store.end(sessionID)
        startedAt = nil
        return .stopped(points: points.count)
    }

    private func receive(_ point: TrackPoint) {
        guard let startedAt, point.accuracy >= 0, point.accuracy <= Self.worstAccuracy,
              point.time >= startedAt.addingTimeInterval(-Self.staleAge) else { return }
        latest = point
        lastAccuracy = point.accuracy
        if let last = points.last {
            let moved = CLLocation(latitude: last.latitude, longitude: last.longitude)
                .distance(from: CLLocation(latitude: point.latitude, longitude: point.longitude))
            if moved < step { return }
        }
        save(point)
    }

    /// A write error keeps the session: the next point can succeed.
    private func save(_ point: TrackPoint) {
        do {
            try store.append(point, to: sessionID)
            points.append(point)
        } catch {
            notice = "A point could not be saved. Check the free space."
        }
    }

    private func accessChanged() {
        access = source.access
        guard startedAt != nil, access != .ready else { return }
        _ = stop()
        notice = "Recording stopped: the app lost access to your precise location."
    }
}
