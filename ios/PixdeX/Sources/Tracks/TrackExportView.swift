import SwiftUI

/// Days or a time range, on a map, to one GPX file for the share sheet.
struct TrackExportView: View {
    let sessions: [TrackSession]
    let days: [TrackDay]

    private enum Mode: Hashable { case days, range }

    @State private var mode = Mode.days
    @State private var picked: Set<Date>
    @State private var from: Date
    @State private var to: Date
    @State private var file: URL?
    @State private var failed = false
    @Environment(\.dismiss) private var dismiss

    private let calendar = Calendar.current

    init(sessions: [TrackSession], days: [TrackDay], selected: Date?) {
        self.sessions = sessions
        self.days = days
        _picked = State(initialValue: selected.map { [$0] } ?? [])
        let times = sessions.flatMap { $0.points.map(\.time) }
        _from = State(initialValue: times.min() ?? Date())
        _to = State(initialValue: (times.max() ?? Date()).addingTimeInterval(60))
    }

    private var intervals: [DateInterval] {
        switch mode {
        case .days: dayIntervals(picked, calendar: calendar)
        case .range: from < to ? [DateInterval(start: from, end: to)] : []
        }
    }

    var body: some View {
        NavigationStack {
            List {
                Picker("Export", selection: $mode) {
                    Text("Days").tag(Mode.days)
                    Text("Time range").tag(Mode.range)
                }
                .pickerStyle(.segmented)
                Section { TrackMap(segments: trackSegments(sessions, in: intervals)) }
                Section {
                    if let file {
                        ShareLink("Share GPX file", item: file)
                    } else {
                        Text(failed ? "The file could not be made." : "No points are selected.")
                            .foregroundStyle(.secondary)
                    }
                }
                if mode == .days {
                    Section("Days") { ForEach(days) { row($0) } }
                } else {
                    Section {
                        DatePicker("From", selection: $from)
                        DatePicker("To", selection: $to)
                    }
                }
            }
            .navigationTitle("Export")
            .toolbar { Button("Done") { dismiss() } }
        }
        .onAppear(perform: write)
        .onChange(of: intervals) { write() }
    }

    private func row(_ day: TrackDay) -> some View {
        Button {
            if picked.remove(day.date) == nil { picked.insert(day.date) }
        } label: {
            HStack {
                VStack(alignment: .leading) {
                    Text(day.date.formatted(date: .abbreviated, time: .omitted))
                    Text(trackSummary(day)).font(.footnote).foregroundStyle(.secondary)
                }
                Spacer()
                Image(systemName: picked.contains(day.date) ? "checkmark.circle.fill" : "circle")
            }
        }
        .foregroundStyle(.primary)
    }

    private func write() {
        let directory = FileManager.default.temporaryDirectory.appending(path: "gpx", directoryHint: .isDirectory)
        // Only the file to share stays in the temporary folder.
        try? FileManager.default.removeItem(at: directory)
        do {
            file = try exportFile(sessions, intervals: intervals, calendar: calendar, directory: directory)
            failed = false
        } catch {
            file = nil
            failed = true
        }
    }
}
