import SwiftUI

/// Four tabs: the site, the sync, the GPS tracks and the settings.
struct RootView: View {
    @ObservedObject var model: AppModel
    @Environment(\.scenePhase) private var scenePhase

    var body: some View {
        TabView(selection: $model.tab) {
            SiteScreen(model: model)
                .tabItem { Label("Site", systemImage: "photo.on.rectangle") }
                .tag(AppTab.site)
            SyncScreen(model: model)
                .tabItem { Label("Sync", systemImage: "arrow.triangle.2.circlepath") }
                .tag(AppTab.sync)
            TracksView(recorder: .shared)
                .tabItem { Label("Tracks", systemImage: "map") }
                .tag(AppTab.tracks)
            NavigationStack { SettingsView(model: model) }
                .tabItem { Label("Settings", systemImage: "gearshape") }
                .tag(AppTab.settings)
        }
        .onChange(of: scenePhase) { _, phase in
            if phase == .active { Task { await model.refreshSession() } }
        }
    }
}

private struct SiteScreen: View {
    @ObservedObject var model: AppModel
    @State private var original: URL?

    var body: some View {
        VStack(spacing: 0) {
            if let message = model.message {
                Text(message).font(.footnote).padding(8).frame(maxWidth: .infinity).background(.thinMaterial)
            }
            if model.signedIn {
                SiteWebView(siteURL: model.settings.siteURL, url: model.pageURL, loadID: model.loadID, handler: model.handler,
                            hasSession: model.signedIn, onSessionEnded: { Task { await model.sessionEnded() } },
                            onOpenOriginal: { original = $0 })
            } else if !model.siteConfigured {
                Text("Open Settings and enter the site URL.")
                    .multilineTextAlignment(.center).padding()
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
            } else {
                // No cookie: the site would redirect to the Access login page, which Google blocks here.
                VStack(spacing: 16) {
                    Text("Sign in to see your photos")
                    Button("Sign in") { Task { await model.signIn() } }.buttonStyle(.borderedProminent)
                }
                .frame(maxWidth: .infinity, maxHeight: .infinity)
            }
        }
        .task { await model.refreshSession() }
        .fullScreenCover(item: $original) { url in
            OriginalViewer(url: url, handler: model.handler, siteURL: model.settings.siteURL) { original = nil }
        }
    }
}

extension URL: @retroactive Identifiable { public var id: String { absoluteString } }

private struct SyncScreen: View {
    @ObservedObject var model: AppModel

    var body: some View {
        NavigationStack {
            SyncView(engine: model.engine)
                .navigationTitle("Sync")
        }
        .task {
            await model.requestPhotoAccess()
            model.rebuildEngineIfIdle()
        }
    }
}
