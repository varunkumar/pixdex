import Photos
import SwiftUI

/// The settings that the sync and the web view use. Plain on purpose.
struct SettingsView: View {
    @ObservedObject var model: AppModel
    @Environment(\.scenePhase) private var scenePhase

    @State private var workerURL = ""
    @State private var siteURL = ""
    @State private var ownerEmail = ""
    @State private var filterKind = FilterKind.favourites
    @State private var year = Calendar.current.component(.year, from: Date())
    @State private var albumID = ""
    @State private var albums: [(id: String, title: String)] = []
    @State private var speciesOn = false
    @State private var chargingOnly = true
    @State private var onlyChanged = false
    @State private var trackDistance = Settings.trackDistances[0]
    @State private var confirmForget = false
    @State private var token = ""
    @State private var hasToken = Keychain.token() != nil
    @State private var tokenError = false

    /// The PixdeX version (MARKETING_VERSION in project.yml, set by npm run bump).
    static let version = Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "unknown"

    private enum FilterKind: Hashable { case favourites, album, year, all }

    var body: some View {
        Form {
            Section("Servers") {
                TextField("Worker URL", text: $workerURL).keyboardType(.URL).textInputAutocapitalization(.never).autocorrectionDisabled()
                TextField("Site URL", text: $siteURL).keyboardType(.URL).textInputAutocapitalization(.never).autocorrectionDisabled()
                TextField("Owner email", text: $ownerEmail).keyboardType(.emailAddress).textInputAutocapitalization(.never).autocorrectionDisabled()
            }
            Section("Ingest token") {
                SecureField(hasToken ? "Token saved. Enter a new one to replace it" : "Token", text: $token)
                if !token.isEmpty { Button("Save token") { saveToken() } }
                if hasToken { Button("Remove token", role: .destructive) { Keychain.clear(); hasToken = false } }
                if tokenError { Text("The token was not saved.").foregroundStyle(.red) }
            }
            Section("Photos to index") {
                Picker("Filter", selection: $filterKind) {
                    Text("Favourites").tag(FilterKind.favourites)
                    Text("Album").tag(FilterKind.album)
                    Text("Year").tag(FilterKind.year)
                    Text("All photos").tag(FilterKind.all)
                }
                if filterKind == .year { Stepper("Year \(String(year))", value: $year, in: 1990...2100) }
                if filterKind == .album {
                    Picker("Album", selection: $albumID) {
                        ForEach(albums, id: \.id) { Text($0.title).tag($0.id) }
                    }
                }
                Toggle("Find species", isOn: $speciesOn)
                Toggle("Only while charging", isOn: $chargingOnly)
                Toggle("Only new and changed photos", isOn: $onlyChanged)
                if let date = model.state.lastSyncDate {
                    Text("Last complete sync: \(date.formatted(date: .abbreviated, time: .shortened))").font(.footnote)
                }
                if !model.engine.isActive {
                    Button("Forget sync progress", role: .destructive) { confirmForget = true }
                }
            }
            Section("GPS tracks") {
                Picker("Point distance", selection: $trackDistance) {
                    ForEach(Settings.trackDistances, id: \.self) { Text("\($0) m").tag($0) }
                }
                Text("A change applies to the next Start.").font(.footnote)
            }
            if model.signedIn {
                Section("Site") { Button("Sign out", role: .destructive) { Task { await model.signOut() } } }
            }
            Section("About") {
                LabeledContent("Version", value: Self.version)
                // A free Apple account signs for 7 days. The app does not open after this time.
                if let expiry = SigningExpiry.current {
                    LabeledContent("Signed until", value: expiry.formatted(date: .abbreviated, time: .shortened))
                }
            }
        }
        .navigationTitle("Settings")
        .onAppear(perform: load)
        // A tab has no Done button: leaving the tab or the app saves.
        .onDisappear { commit(); model.rebuildEngineIfIdle() }
        .onChange(of: scenePhase) { _, phase in if phase == .background { commit() } }
        // The distance applies at once, so that a voice Start just after a change uses it.
        .onChange(of: trackDistance) { model.settings.trackDistance = trackDistance }
        .confirmationDialog("Forget which photos are done? The next sync checks every photo again. Photos on the server stay.",
                            isPresented: $confirmForget, titleVisibility: .visible) {
            Button("Forget sync progress", role: .destructive) { model.state.forgetProgress(); model.state.saveInBackground() }
        }
    }

    private func load() {
        let s = model.settings
        workerURL = s.workerURL == Settings.placeholderURL ? "" : s.workerURL.absoluteString
        siteURL = s.siteURL == Settings.placeholderURL ? "" : s.siteURL.absoluteString
        ownerEmail = s.ownerEmail
        speciesOn = s.speciesOn
        chargingOnly = s.chargingOnly
        onlyChanged = s.onlyChanged
        trackDistance = s.trackDistance
        albums = PHAssetCollection.fetchAssetCollections(with: .album, subtype: .albumRegular, options: nil)
            .objects(at: IndexSet(0..<PHAssetCollection.fetchAssetCollections(with: .album, subtype: .albumRegular, options: nil).count))
            .map { ($0.localIdentifier, $0.localizedTitle ?? "Untitled") }
        switch s.filter {
        case .favourites: filterKind = .favourites
        case .all: filterKind = .all
        case .year(let value): filterKind = .year; year = value
        case .album(let id): filterKind = .album; albumID = id
        }
    }

    private func commit() {
        let s = model.settings
        if let url = URL(string: workerURL.trimmingCharacters(in: .whitespaces)), url.scheme == "https" { s.workerURL = url }
        if let url = URL(string: siteURL.trimmingCharacters(in: .whitespaces)), url.scheme == "https" { s.siteURL = url }
        s.ownerEmail = ownerEmail.trimmingCharacters(in: .whitespaces).lowercased()
        s.speciesOn = speciesOn
        s.chargingOnly = chargingOnly
        s.onlyChanged = onlyChanged
        switch filterKind {
        case .favourites: s.filter = .favourites
        case .all: s.filter = .all
        case .year: s.filter = .year(year)
        case .album: s.filter = albumID.isEmpty ? .favourites : .album(albumID)
        }
        Task { await model.refreshSession() }
    }

    private func saveToken() {
        do {
            try Keychain.set(token.trimmingCharacters(in: .whitespacesAndNewlines))
            token = ""
            hasToken = true
            tokenError = false
        } catch {
            tokenError = true
        }
    }
}
