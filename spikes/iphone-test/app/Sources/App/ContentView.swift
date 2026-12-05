import Photos
import SwiftUI

struct ContentView: View {
    @State private var filters = PhotoFilters()
    @State private var from2025 = true
    @State private var status = "Tap Count photos."
    @State private var busy = false

    var body: some View {
        NavigationStack {
            Form {
                Section("Filters") {
                    Toggle("Favourites only", isOn: $filters.favouritesOnly)
                    Toggle("Taken from 2025 onwards", isOn: $from2025)
                    Toggle("Taken on an iPhone", isOn: $filters.iPhoneOnly)
                }
                Section {
                    Button("Count photos") { Task { await count() } }.disabled(busy)
                    Text(status)
                }
            }
            .navigationTitle("PixdeX Test")
        }
    }

    private func count() async {
        busy = true
        defer {
            busy = false
            UIApplication.shared.isIdleTimerDisabled = false
        }
        let access = await PHPhotoLibrary.requestAuthorization(for: .readWrite)
        guard access == .authorized || access == .limited else {
            status = "No access to photos. Allow it in Settings."
            return
        }
        UIApplication.shared.isIdleTimerDisabled = true
        var chosen = filters
        chosen.fromYear = from2025 ? 2025 : nil
        status = "Searching..."
        let selection = await PhotoLibrary.select(chosen) { done, total in
            await MainActor.run { status = "Reading camera model: \(done) of \(total)" }
        }
        var lines = ["\(selection.assets.count) photos match."]
        if chosen.iPhoneOnly { lines.append("\(selection.candidates) before the iPhone filter.") }
        if selection.unreadable > 0 { lines.append("\(selection.unreadable) could not be read.") }
        if access == .limited { lines.append("Access is limited to selected photos.") }
        status = lines.joined(separator: "\n")
    }
}
