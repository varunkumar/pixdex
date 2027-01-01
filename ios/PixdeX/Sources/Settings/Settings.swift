import Foundation

/// Which photos the app indexes. The album case holds a Photos album local identifier. The year case holds a
/// calendar year. Stored values from older builds (favourites, album) still decode.
enum SourceFilter: Codable, Equatable {
    case favourites
    case album(String)
    case year(Int)
    case all
}

/// App settings in UserDefaults. Pass a test suite to keep tests away from the app defaults.
final class Settings {
    // Placeholders: no public Worker or site URL is in the tracked files.
    static let placeholderURL = URL(string: "https://example.invalid")!

    private let defaults: UserDefaults

    init(defaults: UserDefaults = .standard) {
        self.defaults = defaults
    }

    var workerURL: URL {
        get { defaults.url(forKey: "workerURL") ?? Self.placeholderURL }
        set { defaults.set(newValue, forKey: "workerURL") }
    }

    var siteURL: URL {
        get { defaults.url(forKey: "siteURL") ?? Self.placeholderURL }
        set { defaults.set(newValue, forKey: "siteURL") }
    }

    var ownerEmail: String {
        get { defaults.string(forKey: "ownerEmail") ?? "" }
        set { defaults.set(newValue, forKey: "ownerEmail") }
    }

    var filter: SourceFilter {
        get {
            guard let data = defaults.data(forKey: "filter"),
                  let value = try? JSONDecoder().decode(SourceFilter.self, from: data) else { return .favourites }
            return value
        }
        set { defaults.set(try? JSONEncoder().encode(newValue), forKey: "filter") }
    }

    var speciesOn: Bool {
        get { defaults.bool(forKey: "speciesOn") }
        set { defaults.set(newValue, forKey: "speciesOn") }
    }

    /// Index only photos that changed since the last complete run. The first run is always full.
    var onlyChanged: Bool {
        get { defaults.bool(forKey: "onlyChanged") }
        set { defaults.set(newValue, forKey: "onlyChanged") }
    }

    var chargingOnly: Bool {
        get { defaults.object(forKey: "chargingOnly") as? Bool ?? true }
        set { defaults.set(newValue, forKey: "chargingOnly") }
    }

    static let trackDistances = [5, 10, 25]

    /// Metres of movement between two GPS track points.
    var trackDistance: Int {
        get {
            let value = defaults.integer(forKey: "trackDistance")
            return Self.trackDistances.contains(value) ? value : Self.trackDistances[0]
        }
        set { defaults.set(newValue, forKey: "trackDistance") }
    }
}
