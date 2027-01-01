import Foundation

/// One `[midnight, next midnight)` interval for each day.
func dayIntervals(_ days: Set<Date>, calendar: Calendar) -> [DateInterval] {
    days.sorted().compactMap { calendar.dateInterval(of: .day, for: $0) }
}

/// Writes the points of the intervals to one GPX file. Nil when they hold no point.
func exportFile(_ sessions: [TrackSession], intervals: [DateInterval], calendar: Calendar,
                directory: URL) throws -> URL? {
    let segments = trackSegments(sessions, in: intervals)
    let times = segments.flatMap { $0.map(\.time) }
    guard let first = times.min(), let last = times.max() else { return nil }
    let format = DateFormatter()
    format.locale = Locale(identifier: "en_US_POSIX")
    format.calendar = calendar
    format.timeZone = calendar.timeZone
    format.dateFormat = "yyyy-MM-dd"
    var name = "PixdeX \(format.string(from: first))"
    if !calendar.isDate(first, inSameDayAs: last) { name += " to \(format.string(from: last))" }
    try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
    let url = directory.appending(path: "\(name).gpx")
    try Data(gpx(segments).utf8).write(to: url, options: .atomic)
    return url
}
