import SwiftUI

/// Start and stop, the counts and the reasons. Plain on purpose: the app shell wires the navigation.
struct SyncView: View {
    @ObservedObject var engine: SyncEngine

    var body: some View {
        let progress = engine.progress
        List {
            Section {
                if !engine.isActive {
                    Button("Start") { engine.start() }
                } else if progress.status != .stopping {
                    Button("Stop", role: .destructive) { engine.stop() }
                }
                Text(statusText(progress))
            }
            if engine.needsToken {
                Section { Text("Enter a new token").bold() }
            }
            if !engine.blocked.isEmpty {
                Section("Cannot start") { ForEach(engine.blocked, id: \.self) { Text($0) } }
            }
            Section("Progress") {
                row("Done", "\(progress.done) of \(progress.total)")
                row("Sent", progress.sent)
                row("Already on the server", progress.skippedKnown)
                row("Only in iCloud", progress.skippedCloudOnly)
                row("Failed", progress.failed)
                row("Phone heat", progress.thermal)
                row("Time", String(format: "%d:%02d", Int(progress.elapsedSeconds) / 60, Int(progress.elapsedSeconds) % 60))
            }
            if !progress.failureReasons.isEmpty {
                Section("Last failures") {
                    ForEach(Array(progress.failureReasons.enumerated()), id: \.offset) { Text($0.element) }
                }
            }
        }
    }

    private func row(_ title: String, _ value: Int) -> some View { row(title, String(value)) }

    private func row(_ title: String, _ value: String) -> some View {
        HStack { Text(title); Spacer(); Text(value).foregroundStyle(.secondary) }
    }

    private func statusText(_ progress: SyncProgress) -> String {
        switch progress.status {
        case .idle: return "Not running"
        case .running: return "Running"
        case .stopping: return "Stopping after this photo"
        case .paused: return "Paused: the phone is hot"
        case .waiting: return "Waiting for the charger"
        case .blocked: return "Blocked"
        case .needsToken: return "Stopped: sign in again"
        case .finished: return "Finished"
        }
    }
}
