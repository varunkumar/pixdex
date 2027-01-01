import CoreLocation

/// The totals of one local day.
struct TrackDay: Identifiable, Equatable {
    var date: Date
    var duration: TimeInterval
    var distance: Double
    var count: Int
    var id: Date { date }
}

private func metres(_ a: TrackPoint, _ b: TrackPoint) -> Double {
    CLLocation(latitude: a.latitude, longitude: a.longitude)
        .distance(from: CLLocation(latitude: b.latitude, longitude: b.longitude))
}

/// Newest first. Duration and distance are summed inside sessions, never across them.
func trackDays(_ sessions: [TrackSession], calendar: Calendar) -> [TrackDay] {
    var days: [Date: TrackDay] = [:]
    for session in sessions {
        var previous: TrackPoint?
        for point in session.points {
            let date = calendar.startOfDay(for: point.time)
            var day = days[date] ?? TrackDay(date: date, duration: 0, distance: 0, count: 0)
            day.count += 1
            if let previous, calendar.startOfDay(for: previous.time) == date {
                day.duration += point.time.timeIntervalSince(previous.time)
                day.distance += metres(previous, point)
            }
            days[date] = day
            previous = point
        }
    }
    return days.values.sorted { $0.date > $1.date }
}

/// One segment for each session that has points in the intervals. An interval is `[start, end)`.
func trackSegments(_ sessions: [TrackSession], in intervals: [DateInterval]) -> [[TrackPoint]] {
    sessions.map { session in
        session.points.filter { point in intervals.contains { point.time >= $0.start && point.time < $0.end } }
    }
    .filter { !$0.isEmpty }
}
