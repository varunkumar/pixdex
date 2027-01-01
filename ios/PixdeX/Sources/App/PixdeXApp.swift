import SwiftUI

@main
struct PixdeXApp: App {
    @StateObject private var model = AppModel()

    // Also runs when Siri starts the app in the background.
    init() { UpdateNotice.listen() }

    var body: some Scene {
        WindowGroup {
            RootView(model: model)
                .onOpenURL { model.open($0) }
                .task { await UpdateNotice.askPermission() }
        }
    }
}
