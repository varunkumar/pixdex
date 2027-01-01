import AppIntents

func spokenAnswer(_ result: StartResult) -> String {
    switch result {
    case .failed: "The track file could not be made. GPS tracking did not start."
    case .started: "GPS tracking started."
    case .alreadyRunning: "GPS tracking is already on."
    case .blocked(.approximate): "Turn on Precise Location for PixdeX."
    case .blocked: "Open PixdeX and allow location access Always."
    }
}

func spokenAnswer(_ result: StopResult) -> String {
    switch result {
    case .stopped(let points): "GPS tracking stopped. \(points) points saved."
    case .notRunning: "GPS tracking is not on."
    }
}

// Both work with the phone locked and do not open the app.
struct StartTrackingIntent: AppIntent {
    static let title: LocalizedStringResource = "Start GPS tracking"
    static let openAppWhenRun = false
    static let authenticationPolicy = IntentAuthenticationPolicy.alwaysAllowed

    @MainActor
    func perform() async throws -> some IntentResult & ProvidesDialog {
        .result(dialog: "\(spokenAnswer(TrackRecorder.shared.start()))")
    }
}

struct StopTrackingIntent: AppIntent {
    static let title: LocalizedStringResource = "Stop GPS tracking"
    static let openAppWhenRun = false
    static let authenticationPolicy = IntentAuthenticationPolicy.alwaysAllowed

    @MainActor
    func perform() async throws -> some IntentResult & ProvidesDialog {
        .result(dialog: "\(spokenAnswer(TrackRecorder.shared.stop()))")
    }
}

struct PixdeXShortcuts: AppShortcutsProvider {
    static var appShortcuts: [AppShortcut] {
        AppShortcut(intent: StartTrackingIntent(), phrases: ["Start GPS tracking using \(.applicationName)"],
                    shortTitle: "Start GPS tracking", systemImageName: "location")
        AppShortcut(intent: StopTrackingIntent(), phrases: ["Stop GPS tracking using \(.applicationName)"],
                    shortTitle: "Stop GPS tracking", systemImageName: "location.slash")
    }
}
