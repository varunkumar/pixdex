import Foundation

struct TrackPoint: Equatable {
    var time: Date
    var latitude: Double
    var longitude: Double
    var elevation: Double
    var accuracy: Double
}

/// One Start to Stop.
struct TrackSession: Identifiable, Equatable {
    var id: String
    var points: [TrackPoint]
}

/// One append-only file for each session, so that a point is on disk when it arrives. The marker file `open` holds
/// the id of the session that is not ended. Tracks are private: excluded from iCloud backup and never logged.
final class TrackStore {
    static var defaultDirectory: URL {
        URL.applicationSupportDirectory.appending(path: "PixdeX/tracks", directoryHint: .isDirectory)
    }

    private let directory: URL
    private var marker: URL { directory.appending(path: "open") }

    init(directory: URL = TrackStore.defaultDirectory) { self.directory = directory }

    private func file(_ id: String) -> URL { directory.appending(path: "\(id).csv") }

    func begin(at date: Date) throws -> String {
        try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
        var folder = directory
        var values = URLResourceValues()
        values.isExcludedFromBackup = true
        try folder.setResourceValues(values)
        let id = String(Int(date.timeIntervalSince1970 * 1000))
        try write(Data(), to: file(id))
        try write(Data(id.utf8), to: marker)
        return id
    }

    func append(_ point: TrackPoint, to id: String) throws {
        let url = file(id)
        if !FileManager.default.fileExists(atPath: url.path) { try write(Data(), to: url) }
        let handle = try FileHandle(forWritingTo: url)
        defer { try? handle.close() }
        try handle.seekToEnd()
        try handle.write(contentsOf: Data(line(point).utf8))
    }

    func end(_ id: String) throws {
        try? FileManager.default.removeItem(at: marker)
        // By size, not by content: a file that cannot be read can still hold the track.
        let size = try? FileManager.default.attributesOfItem(atPath: file(id).path)[.size] as? Int
        if size == 0 { try? FileManager.default.removeItem(at: file(id)) }
    }

    /// True one time after a session that was never ended (the app was killed).
    func takeInterrupted() -> Bool {
        guard FileManager.default.fileExists(atPath: marker.path) else { return false }
        try? FileManager.default.removeItem(at: marker)
        return true
    }

    /// Oldest first. Sessions with no point are left out.
    func sessions() -> [TrackSession] {
        let names = (try? FileManager.default.contentsOfDirectory(atPath: directory.path)) ?? []
        return names.filter { $0.hasSuffix(".csv") }
            .map { String($0.dropLast(4)) }
            .sorted { (Int($0) ?? 0) < (Int($1) ?? 0) }
            .compactMap { id in
                let points = points(id)
                return points.isEmpty ? nil : TrackSession(id: id, points: points)
            }
    }

    /// Removes the points of one local day. A session that crosses midnight keeps its other points.
    func delete(day: Date, calendar: Calendar) throws {
        for session in sessions() {
            let kept = session.points.filter { !calendar.isDate($0.time, inSameDayAs: day) }
            if kept.count == session.points.count { continue }
            if kept.isEmpty {
                try FileManager.default.removeItem(at: file(session.id))
            } else {
                // One atomic write: a kill or a full disk leaves the old file.
                try write(Data(kept.map(line).joined().utf8), to: file(session.id))
            }
        }
    }

    private func line(_ point: TrackPoint) -> String {
        "\(point.time.timeIntervalSince1970),\(point.latitude),\(point.longitude),"
            + "\(point.elevation),\(point.accuracy)\n"
    }

    /// Readable and writable with the phone locked, after the first unlock.
    private func write(_ data: Data, to url: URL) throws {
        try data.write(to: url, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
    }

    private func points(_ id: String) -> [TrackPoint] {
        guard let text = try? String(contentsOf: file(id), encoding: .utf8) else { return [] }
        return text.split(separator: "\n").compactMap { line in
            let values = line.split(separator: ",").compactMap { Double($0) }
            guard values.count == 5 else { return nil }
            return TrackPoint(time: Date(timeIntervalSince1970: values[0]), latitude: values[1], longitude: values[2],
                              elevation: values[3], accuracy: values[4])
        }
    }
}
