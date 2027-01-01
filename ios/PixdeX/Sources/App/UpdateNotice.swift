import UserNotifications

/// `scripts/install-ios.sh` does not close a busy app. `mac/scheduled-install.sh` then sends `signal` to the phone,
/// and the app, which runs because it is busy, asks the user to stop.
enum UpdateNotice {
    static let signal = "app.pixdex.ios.update-waiting"

    static var content: UNMutableNotificationContent {
        let content = UNMutableNotificationContent()
        content.title = "PixdeX update is waiting"
        content.body = "Stop GPS tracking or the sync. The Mac then installs the update."
        content.sound = .default
        return content
    }

    private static var handler: () -> Void = {}
    private static let presenter = Presenter()

    static func listen(_ handler: @escaping () -> Void = post) {
        let center = CFNotificationCenterGetDarwinNotifyCenter()
        let observer = Unmanaged.passUnretained(presenter).toOpaque()
        CFNotificationCenterRemoveEveryObserver(center, observer)
        Self.handler = handler
        CFNotificationCenterAddObserver(center, observer, { _, _, _, _, _ in UpdateNotice.handler() },
                                        signal as CFString, nil, .deliverImmediately)
        // A sync runs in the foreground: without a delegate iOS shows no banner there.
        UNUserNotificationCenter.current().delegate = presenter
    }

    static func askPermission() async {
        _ = try? await UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .sound])
    }

    static func post() {
        UNUserNotificationCenter.current().add(UNNotificationRequest(identifier: signal, content: content, trigger: nil))
    }

    private final class Presenter: NSObject, UNUserNotificationCenterDelegate {
        func userNotificationCenter(_ center: UNUserNotificationCenter,
                                    willPresent notification: UNNotification) async -> UNNotificationPresentationOptions {
            [.banner, .sound]
        }
    }
}
