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
    }

    static let fileName = "sync-state.json"

    let url: URL
    private(set) var idToLocalIdentifier: [String: String]
    private(set) var doneIdentifiers: Set<String>
    private(set) var lastIndex: Int

    /// `directory` is Application Support/PixdeX by default. Tests pass a temporary folder.
    init(directory: URL = SyncState.defaultDirectory) {
        url = directory.appendingPathComponent(Self.fileName)
        let stored = (try? Data(contentsOf: url)).flatMap { try? JSONDecoder().decode(Stored.self, from: $0) } ?? Stored()
        idToLocalIdentifier = stored.idToLocalIdentifier
        doneIdentifiers = Set(stored.doneIdentifiers)
        lastIndex = stored.lastIndex
    }

    static var defaultDirectory: URL {
        let base = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
        return base.appendingPathComponent("PixdeX", isDirectory: true)
    }

    func isDone(_ localIdentifier: String) -> Bool { doneIdentifiers.contains(localIdentifier) }

    /// A photo ended `sent`, or `skippedKnown`. `id` is nil when the Worker knows the bytes under another id.
    func markDone(localIdentifier: String, id: String?) {
        doneIdentifiers.insert(localIdentifier)
        if let id { idToLocalIdentifier[id] = localIdentifier }
    }

    func setLastIndex(_ index: Int) { lastIndex = index }

    /// Atomic write. A failure is returned, not thrown, so that a full disk does not stop the sync.
    @discardableResult
    func save() -> Bool {
        let stored = Stored(idToLocalIdentifier: idToLocalIdentifier, doneIdentifiers: doneIdentifiers.sorted(),
                            lastIndex: lastIndex)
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
