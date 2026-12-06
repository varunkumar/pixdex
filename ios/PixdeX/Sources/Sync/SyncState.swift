import Foundation

/// What a sync keeps on the phone between runs. One JSON file in Application Support, never in UserDefaults and
/// never in a log. The map holds private ids, so the file is excluded from iCloud backup.
/// Task 8 reads `idToLocalIdentifier` to open an original in Photos.
final class SyncState {
    struct Stored: Codable, Equatable {
        var version = 1
        /// Photo id (see `photoId(forLocalIdentifier:)`) to Photos local identifier.
        var idToLocalIdentifier: [String: String] = [:]
        /// Local identifiers that ended `sent` or `skippedKnown`. A resume skips them with no request.
        var doneIdentifiers: [String] = []
        /// Index in the fetch list of the last photo that the engine handled.
        var lastIndex = 0
        /// When the last complete run started. Nil until one run ends with no failure and no iCloud-only photo.
        var lastSyncDate: Date?
    }

    /// What the writer gets. A copy, so that encoding and writing run off the main actor.
    struct Snapshot {
        var idToLocalIdentifier: [String: String]
        var doneIdentifiers: Set<String>
        var lastIndex: Int
        var lastSyncDate: Date?
    }

    static let fileName = "sync-state.json"

    let url: URL
    private(set) var idToLocalIdentifier: [String: String]
    private(set) var doneIdentifiers: Set<String>
    private(set) var lastIndex: Int
    private(set) var lastSyncDate: Date?
    /// True when memory holds a change that the file does not. Read and written on the main actor only.
    private var dirty = false
    private let writer: (Snapshot, URL) -> Bool
    private let queue = DispatchQueue(label: "app.pixdex.sync-state", qos: .utility)

    /// `directory` is Application Support/PixdeX by default. Tests pass a temporary folder and may count writes.
    init(directory: URL = SyncState.defaultDirectory, writer: @escaping (Snapshot, URL) -> Bool = SyncState.writeFile) {
        url = directory.appendingPathComponent(Self.fileName)
        self.writer = writer
        let stored = (try? Data(contentsOf: url)).flatMap { try? JSONDecoder().decode(Stored.self, from: $0) } ?? Stored()
        idToLocalIdentifier = stored.idToLocalIdentifier
        doneIdentifiers = Set(stored.doneIdentifiers)
        lastIndex = stored.lastIndex
        lastSyncDate = stored.lastSyncDate
    }

    static var defaultDirectory: URL {
        let base = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
        return base.appendingPathComponent("PixdeX", isDirectory: true)
    }

    func isDone(_ localIdentifier: String) -> Bool { doneIdentifiers.contains(localIdentifier) }

    /// A photo ended `sent`, or `skippedKnown`. `id` is nil when the Worker knows the bytes under another id.
    func markDone(localIdentifier: String, id: String?) {
        if doneIdentifiers.insert(localIdentifier).inserted { dirty = true }
        if let id, idToLocalIdentifier[id] != localIdentifier {
            idToLocalIdentifier[id] = localIdentifier
            dirty = true
        }
    }

    func setLastIndex(_ index: Int) {
        if index != lastIndex { lastIndex = index; dirty = true }
    }

    func setLastSyncDate(_ date: Date) {
        if date != lastSyncDate { lastSyncDate = date; dirty = true }
    }

    /// Forgets which photos are done, and when the last run was. Keeps the id map: the web view needs it to open
    /// the original of every photo that is on the server.
    func forgetProgress() {
        doneIdentifiers = []
        lastIndex = 0
        lastSyncDate = nil
        dirty = true
    }

    private func takeSnapshot() -> Snapshot? {
        guard dirty else { return nil }
        dirty = false
        return Snapshot(idToLocalIdentifier: idToLocalIdentifier, doneIdentifiers: doneIdentifiers, lastIndex: lastIndex,
                        lastSyncDate: lastSyncDate)
    }

    /// Writes on a background queue, in order, only when something changed.
    func saveInBackground() {
        guard let snapshot = takeSnapshot() else { return }
        queue.async { [writer, url] in _ = writer(snapshot, url) }
    }

    /// Waits until every write that was started has finished.
    func flush() async {
        await withCheckedContinuation { continuation in queue.async { continuation.resume() } }
    }

    /// Writes now and waits. Does nothing when nothing changed.
    @discardableResult
    func save() -> Bool {
        guard let snapshot = takeSnapshot() else { return true }
        return queue.sync { [writer, url] in writer(snapshot, url) }
    }

    /// Atomic write. A failure is returned, not thrown, so that a full disk does not stop the sync.
    static func writeFile(_ snapshot: Snapshot, to url: URL) -> Bool {
        let stored = Stored(idToLocalIdentifier: snapshot.idToLocalIdentifier,
                            doneIdentifiers: snapshot.doneIdentifiers.sorted(), lastIndex: snapshot.lastIndex,
                            lastSyncDate: snapshot.lastSyncDate)
        do {
            try FileManager.default.createDirectory(at: url.deletingLastPathComponent(), withIntermediateDirectories: true)
            let encoder = JSONEncoder()
            encoder.outputFormatting = [.sortedKeys]
            try encoder.encode(stored).write(to: url, options: .atomic)
            var values = URLResourceValues()
            values.isExcludedFromBackup = true
            var target = url
            try target.setResourceValues(values)
            return true
        } catch {
            return false
        }
    }
}
