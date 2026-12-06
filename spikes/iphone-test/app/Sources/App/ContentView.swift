import Photos
import SwiftUI

struct ContentView: View {
    @AppStorage("source") private var source = PhotoFilters.favourites
    @AppStorage("from2025") private var from2025 = false
    @AppStorage("iPhoneOnly") private var iPhoneOnly = false
    @AppStorage("speciesStep") private var speciesStep = true
    @State private var albums: [UserAlbum] = []
    @State private var hasAccess = false
    @State private var status = "Tap Count photos."
    @State private var busy = false
    @State private var selected: [PHAsset] = []
    @State private var faceStatus = ""
    @State private var hasReport = FileManager.default.fileExists(atPath: TestRun.reportFile.path)

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    VStack(spacing: 4) {
                        Image("Logo").resizable().scaledToFit().frame(maxHeight: 72)
                            .accessibilityLabel("PixdeX")
                        Text("On-device test").font(.footnote).foregroundStyle(.secondary)
                    }
                    .frame(maxWidth: .infinity)
                    .listRowBackground(Color.clear)
                }
                Section("Photos from") {
                    Picker("Source", selection: $source) {
                        Text("Favourites").tag(PhotoFilters.favourites)
                        Text("All photos").tag(PhotoFilters.all)
                        ForEach(albums) { Text("Album: \($0.title)").tag($0.id) }
                    }
                    if hasAccess && !albums.contains(where: { $0.title == PhotoLibrary.albumName }) {
                        Button("Create a PixdeX album") { Task { await createAlbum() } }
                    }
                }
                Section("Also filter") {
                    Toggle("Taken from 2025 onwards", isOn: $from2025)
                    Toggle("Taken on an iPhone", isOn: $iPhoneOnly)
                    Toggle("Find species (uses about 2 GB more memory)", isOn: $speciesStep)
                }
                Section {
                    Button("Count photos") { Task { await count() } }.disabled(busy)
                    Text(status)
                }
                Section("Face and species test") {
                    if !TestRun.modelsPresent {
                        Text("The models are not on this iPhone yet.")
                    } else if selected.isEmpty {
                        Text("Count photos first.")
                    } else if !busy {
                        Button("Index \(min(selected.count, TestRun.limit)) photos") { Task { await index() } }
                    }
                    if !faceStatus.isEmpty { Text(faceStatus) }
                    if hasReport && !busy { ShareLink("Share the report", item: TestRun.reportFile) }
                }
            }
            .navigationBarTitleDisplayMode(.inline)
        }
        .task { await load() }
    }

    private func load() async {
        let access = await PHPhotoLibrary.requestAuthorization(for: .readWrite)
        hasAccess = access == .authorized || access == .limited
        if !hasAccess {
            status = "No access to photos. Allow it in Settings."
            return
        }
        albums = PhotoLibrary.userAlbums()
        // A saved album that no longer exists falls back to favourites.
        let known = [PhotoFilters.favourites, PhotoFilters.all] + albums.map(\.id)
        if !known.contains(source) { source = PhotoFilters.favourites }
    }

    private func createAlbum() async {
        do {
            try await PhotoLibrary.createAlbum()
            albums = PhotoLibrary.userAlbums()
            status = "Album created. In Photos, add photos to the PixdeX album."
        } catch {
            status = "Could not create the album: \(error.localizedDescription)"
        }
    }

    private func count() async {
        busy = true
        defer {
            busy = false
            UIApplication.shared.isIdleTimerDisabled = false
        }
        await load()
        guard hasAccess else { return }
        UIApplication.shared.isIdleTimerDisabled = true
        let filters = PhotoFilters(source: source, fromYear: from2025 ? 2025 : nil, iPhoneOnly: iPhoneOnly)
        status = "Searching..."
        selected = []
        let selection = await PhotoLibrary.select(filters) { done, total in
            await MainActor.run { status = "Reading camera model: \(done) of \(total)" }
        }
        var lines = ["\(selection.assets.count) photos match."]
        if filters.iPhoneOnly { lines.append("\(selection.candidates) before the iPhone filter.") }
        if selection.unreadable > 0 { lines.append("\(selection.unreadable) could not be read.") }
        if PHPhotoLibrary.authorizationStatus(for: .readWrite) == .limited {
            lines.append("Access is limited to selected photos.")
        }
        status = lines.joined(separator: "\n")
        selected = selection.assets
    }

    private func index() async {
        busy = true
        UIApplication.shared.isIdleTimerDisabled = true
        defer {
            busy = false
            UIApplication.shared.isIdleTimerDisabled = false
        }
        faceStatus = "Loading the models. The first time can take minutes."
        do {
            let report = try await TestRun.run(selected, species: speciesStep) { done, total, faces in
                await MainActor.run { faceStatus = "\(done) of \(total) photos, \(faces) faces" }
            }
            let done = report.photos.filter { $0.error == nil }
            let each = done.map(\.faceSeconds).reduce(0, +) / Double(max(done.count, 1))
            faceStatus = """
            \(done.count) photos, \(done.map(\.faces.count).reduce(0, +)) faces.
            \(String(format: "%.2f", each)) s for each photo. Peak memory \(Int(report.peakMemoryMB)) MB.
            \(report.photos.count - done.count) photos failed.
            \(String(format: "%.2f", done.map(\.speciesSeconds).reduce(0, +) / Double(max(done.count, 1)))) s for species. \
            \(done.compactMap(\.species).reduce(0) { $0 + $1.boxes.count }) bird boxes.
            """
            hasReport = true
        } catch {
            faceStatus = "Failed: \(error.localizedDescription)"
        }
    }
}
