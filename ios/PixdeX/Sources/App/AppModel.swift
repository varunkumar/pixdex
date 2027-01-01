import Photos
import SwiftUI

enum AppTab: Hashable { case site, sync, tracks, settings }

/// The state of the app shell: the tab, the page to show and the sync engine. Plain on purpose.
@MainActor
final class AppModel: ObservableObject {
    @Published var tab = AppTab.site
    @Published private(set) var pageURL: URL
    @Published private(set) var loadID = 0
    @Published private(set) var signedIn = false
    @Published var message: String?
    @Published private(set) var engine: SyncEngine

    let settings: Settings
    let state: SyncState
    let auth: Authenticating
    let handler: OriginalSchemeHandler

    init(settings: Settings = Settings(), state: SyncState = SyncState(), auth: Authenticating? = nil) {
        self.settings = settings
        self.state = state
        self.auth = auth ?? AuthSession(siteURL: { settings.siteURL })
        self.handler = OriginalSchemeHandler(lookup: SyncStateLookup(state: state))
        self.pageURL = settings.siteURL
        // A sync cannot outlive the app: a marker from a past launch is stale.
        try? FileManager.default.removeItem(at: SyncEngine.defaultActiveMarker)
        self.engine = AppModel.makeEngine(settings: settings, state: state)
        Task { await refreshSession() }
    }

    static func makeEngine(settings: Settings, state: SyncState) -> SyncEngine {
        let ingest = IngestClient(base: settings.workerURL, session: .shared)
        let pipeline = PhotoPipeline(source: PhotoKitSource(), models: CoreMLModels(), describer: AppleDescriber(),
                                     ingest: ingest, ownerEmail: settings.ownerEmail, speciesOn: settings.speciesOn)
        return SyncEngine(listing: PhotoKitListing(filter: settings.filter), processor: PipelineProcessor(pipeline: pipeline),
                          state: state, chargingOnly: { settings.chargingOnly },
                          onlyChanged: { settings.onlyChanged }, environment: .live,
                          activeMarker: SyncEngine.defaultActiveMarker)
    }

    /// New settings reach the engine only when it is idle: a running sync keeps the settings it started with.
    func rebuildEngineIfIdle() {
        if !engine.isActive { engine = Self.makeEngine(settings: settings, state: state) }
    }

    func refreshSession() async { signedIn = await auth.hasSession() }

    func signIn() async {
        message = nil
        do {
            if try await auth.signIn() == .signedIn { show(settings.siteURL) }
        } catch {
            message = "Sign-in failed."
        }
        await refreshSession()
    }

    func signOut() async {
        await auth.signOut()
        await refreshSession()
    }

    /// The web view went to the Access login page with no tap: the token ended. Remove the session, show Sign in.
    func sessionEnded() async {
        await auth.signOut()
        await refreshSession()
    }

    var siteConfigured: Bool { settings.siteURL != Settings.placeholderURL }

    func show(_ url: URL) {
        tab = .site
        pageURL = url
        loadID += 1
    }

    /// A `pixdex://` link. A bad link does nothing. Never log the link: it can hold the token.
    func open(_ url: URL) {
        switch DeepLink.parse(url) {
        case .photo(let id)?:
            show(SiteRoutes.photoURL(id: id, siteURL: settings.siteURL))
        case .auth?, nil:
            // A token never comes from a link: any app or web page can open one. The sign-in sheet gets the token.
            break
        }
    }

    func requestPhotoAccess() async {
        if PHPhotoLibrary.authorizationStatus(for: .readWrite) == .notDetermined {
            _ = await PHPhotoLibrary.requestAuthorization(for: .readWrite)
        }
    }
}
