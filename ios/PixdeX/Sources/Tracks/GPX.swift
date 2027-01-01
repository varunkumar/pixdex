import Foundation

/// GPX 1.1. One session is one track segment. Times are UTC.
func gpx(_ segments: [[TrackPoint]]) -> String {
    let time = ISO8601DateFormatter()
    var lines = ["<?xml version=\"1.0\" encoding=\"UTF-8\"?>",
                 "<gpx version=\"1.1\" creator=\"PixdeX\" xmlns=\"http://www.topografix.com/GPX/1/1\">",
                 "<trk>"]
    for segment in segments {
        lines.append("<trkseg>")
        for point in segment {
            lines.append("<trkpt lat=\"\(point.latitude)\" lon=\"\(point.longitude)\">"
                + "<ele>\(point.elevation)</ele><time>\(time.string(from: point.time))</time></trkpt>")
        }
        lines.append("</trkseg>")
    }
    lines += ["</trk>", "</gpx>", ""]
    return lines.joined(separator: "\n")
}
