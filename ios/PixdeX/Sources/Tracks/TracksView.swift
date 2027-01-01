import SwiftUI
import UIKit

/// Start and Stop, the map and the history of days.
struct TracksView: View {
    @ObservedObject var recorder: TrackRecorder
    @State private var sessions: [TrackSession] = []
    @State private var days: [TrackDay] = []
    @State private var selected: Date?
    @State private var toDelete: Date?
    @State private var showExport = false
    @Environment(\.openURL) private var openURL

    private let calendar = Calendar.current
    private var recording: Bool { recorder.startedAt != nil }

    /// The current session while recording, else the selected day.
    private var segments: [[TrackPoint]] {
        if let selected { return trackSegments(sessions, in: dayIntervals([selected], calendar: calendar)) }
        return recording ? [recorder.points] : []
    }

    var body: some View {
        NavigationStack {
            List {
                if let notice = recorder.notice {
                    Section {
                        Text(notice)
                        Button("Dismiss") { recorder.notice = nil }
                    }
                }
                Section { TrackMap(segments: segments, showsUser: recording && selected == nil) }
                Section { status }
                if !days.isEmpty {
                    Section("History") { ForEach(days) { row($0) } }
                }
            }
            .navigationTitle("Tracks")
            .toolbar { if !days.isEmpty { Button("Export") { showExport = true } } }
            .sheet(isPresented: $showExport) { TrackExportView(sessions: sessions, days: days, selected: selected) }
            .confirmationDialog("Delete the track of this day? You cannot get it back.",
                                isPresented: Binding(get: { toDelete != nil }, set: { if !$0 { toDelete = nil } }),
                                titleVisibility: .visible) {
                Button("Delete", role: .destructive) { delete() }
            }
        }
        .onAppear(perform: reload)
        .onChange(of: recorder.startedAt) { selected = nil; reload() }
    }

    @ViewBuilder private var status: some View {
        if let start = recorder.startedAt {
            LabeledContent("Started", value: start.formatted(date: .omitted, time: .shortened))
            LabeledContent("Points", value: "\(recorder.points.count)")
            LabeledContent("Accuracy", value: recorder.lastAccuracy.map { "\(Int($0)) m" } ?? "waiting for GPS")
            Button("Stop", role: .destructive) { _ = recorder.stop() }
        } else if recorder.access == .ready {
            Button("Start") { _ = recorder.start() }
        } else {
            Text(spokenAnswer(StartResult.blocked(recorder.access)))
            if recorder.access == .notAsked || recorder.access == .notAlways {
                Button("Allow location") { recorder.requestAccess() }
            }
            Button("Open iOS Settings") {
                if let url = URL(string: UIApplication.openSettingsURLString) { openURL(url) }
            }
        }
    }

    private func row(_ day: TrackDay) -> some View {
        Button { selected = selected == day.date ? nil : day.date } label: {
            HStack {
                VStack(alignment: .leading) {
                    Text(day.date.formatted(date: .abbreviated, time: .omitted))
                    Text(trackSummary(day)).font(.footnote).foregroundStyle(.secondary)
                }
                Spacer()
                if selected == day.date { Image(systemName: "checkmark") }
            }
        }
        .foregroundStyle(.primary)
        .swipeActions {
            // The day of a running session has no delete: the session still writes to it.
            if !(recording && calendar.isDateInToday(day.date)) {
                Button("Delete") { toDelete = day.date }.tint(.red)
            }
        }
    }

    /// Reads the files. Not in `body`: a long history is many points.
    private func reload() {
        sessions = recorder.store.sessions()
        days = trackDays(sessions, calendar: calendar)
    }

    private func delete() {
        guard let day = toDelete else { return }
        do {
            try recorder.store.delete(day: day, calendar: calendar)
        } catch {
            recorder.notice = "The track was not deleted."
        }
        if selected == day { selected = nil }
        toDelete = nil
        reload()
    }
}

func trackSummary(_ day: TrackDay) -> String {
    let duration = Duration.seconds(day.duration).formatted(.units(allowed: [.hours, .minutes], width: .abbreviated))
    let distance = Measurement(value: day.distance, unit: UnitLength.meters)
        .formatted(.measurement(width: .abbreviated, usage: .road))
    return "\(duration), \(distance), \(day.count) points"
}
