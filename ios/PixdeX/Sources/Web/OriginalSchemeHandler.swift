import ImageIO
import Photos
import UniformTypeIdentifiers
import WebKit

/// Photo id to Photos local identifier. The real one reads `SyncState`.
protocol LocalIdentifierLookup {
    func localIdentifier(forPhotoId id: String) -> String?
}

/// Reads from the sync state that the engine writes. Call it on the main thread, as the engine does.
struct SyncStateLookup: LocalIdentifierLookup {
    let state: SyncState
    func localIdentifier(forPhotoId id: String) -> String? { state.idToLocalIdentifier[id] }
}

enum OriginalError: Error {
    /// No asset for the identifier (removed, or no access).
    case notFound
    case failed
    /// The read did not end in time.
    case timeout
}

protocol OriginalProviding: Sendable {
    /// The bytes of the full-size picture and its MIME type. Must honour task cancellation.
    func data(forLocalIdentifier id: String) async throws -> (Data, String)
}

/// Gives WebKit the picture formats that it shows. Others (TIFF, RAW) become a full-size JPEG (q 0.92).
enum OriginalFormat {
    static let direct: [String: String] = [
        UTType.jpeg.identifier: "image/jpeg", UTType.png.identifier: "image/png", UTType.heic.identifier: "image/heic",
        UTType.heif.identifier: "image/heif", UTType.gif.identifier: "image/gif", UTType.webP.identifier: "image/webp",
    ]

    static func prepare(data: Data, uti: String) throws -> (Data, String) {
        if let mime = direct[uti] { return (data, mime) }
        guard let source = CGImageSourceCreateWithData(data as CFData, nil), CGImageSourceGetCount(source) > 0 else {
            throw OriginalError.failed
        }
        let output = NSMutableData()
        guard let destination = CGImageDestinationCreateWithData(output, UTType.jpeg.identifier as CFString, 1, nil) else {
            throw OriginalError.failed
        }
        // Copies the metadata, including the orientation, so the page shows the picture upright.
        CGImageDestinationAddImageFromSource(destination, source, 0,
                                             [kCGImageDestinationLossyCompressionQuality: 0.92] as CFDictionary)
        guard CGImageDestinationFinalize(destination) else { throw OriginalError.failed }
        return (output as Data, "image/jpeg")
    }
}

/// Reads the full picture from Photos. `isNetworkAccessAllowed` is true because the user opened this photo.
struct PhotoLibraryOriginals: OriginalProviding {
    func data(forLocalIdentifier id: String) async throws -> (Data, String) {
        guard let asset = PHAsset.fetchAssets(withLocalIdentifiers: [id], options: nil).firstObject else {
            throw OriginalError.notFound
        }
        let options = PHImageRequestOptions()
        options.isNetworkAccessAllowed = true
        options.deliveryMode = .highQualityFormat
        options.version = .current
        let request = RequestBox()
        let (data, uti): (Data, String) = try await withTaskCancellationHandler {
            try await withCheckedThrowingContinuation { continuation in
                let once = Once(continuation)
                request.set(PHImageManager.default().requestImageDataAndOrientation(for: asset, options: options) { data, uti, _, info in
                    if (info?[PHImageCancelledKey] as? Bool) == true { return once.fail(CancellationError()) }
                    if let error = info?[PHImageErrorKey] as? Error { return once.fail(error) }
                    guard let data, let uti else { return once.fail(OriginalError.failed) }
                    once.succeed((data, uti))
                })
                if Task.isCancelled { request.cancel(); once.fail(CancellationError()) }
            }
        } onCancel: {
            request.cancel()
        }
        return try OriginalFormat.prepare(data: data, uti: uti)
    }

    /// Holds the PhotoKit request id so that a cancel can reach it, even if it comes before the id exists.
    private final class RequestBox: @unchecked Sendable {
        private let lock = NSLock()
        private var id: PHImageRequestID?
        private var cancelled = false
        func set(_ id: PHImageRequestID) {
            lock.lock(); self.id = id; let now = cancelled; lock.unlock()
            if now { PHImageManager.default().cancelImageRequest(id) }
        }
        func cancel() {
            lock.lock(); cancelled = true; let id = self.id; lock.unlock()
            if let id { PHImageManager.default().cancelImageRequest(id) }
        }
    }

    /// Resumes a continuation once. PhotoKit may call back after a cancel.
    private final class Once: @unchecked Sendable {
        private let lock = NSLock()
        private var continuation: CheckedContinuation<(Data, String), Error>?
        init(_ continuation: CheckedContinuation<(Data, String), Error>) { self.continuation = continuation }
        private func take() -> CheckedContinuation<(Data, String), Error>? {
            lock.lock(); defer { lock.unlock() }
            let value = continuation; continuation = nil; return value
        }
        func succeed(_ value: (Data, String)) { take()?.resume(returning: value) }
        func fail(_ error: Error) { take()?.resume(throwing: error) }
    }
}

/// Serves `pixdex-original://<photo id>` to the web view. Same-origin use only: the answer has no CORS header, so
/// `<img src>` works and `fetch` from the page does not. Only ids in the sync state get an answer: an id that is not
/// in the map gives 404 and never reaches PhotoKit. Never log an id or a local identifier.
///
/// One original runs at a time (a second request waits). A stop cancels the request, and the handler never calls
/// `didReceive` or `didFinish` on a stopped task (WebKit raises an exception for that).
final class OriginalSchemeHandler: NSObject, WKURLSchemeHandler {
    static let scheme = "pixdex-original"

    private struct Job {
        let task: WKURLSchemeTask
        let work: Task<Void, Never>
    }

    private let lookup: LocalIdentifierLookup
    private let provider: OriginalProviding
    private let timeout: TimeInterval
    private let lock = NSLock()
    private var jobs: [ObjectIdentifier: Job] = [:]
    private var tail: Task<Void, Never>?

    init(lookup: LocalIdentifierLookup, provider: OriginalProviding = PhotoLibraryOriginals(), timeout: TimeInterval = 60) {
        self.lookup = lookup
        self.provider = provider
        self.timeout = timeout
    }

    /// The photo id of `pixdex-original://<id>`, or nil if the URL is not valid.
    static func photoId(from url: URL) -> String? {
        guard url.scheme == scheme, let host = url.host, url.path.isEmpty || url.path == "/", url.query == nil,
              DeepLink.isValidId(host) else { return nil }
        return host
    }

    func webView(_ webView: WKWebView, start urlSchemeTask: WKURLSchemeTask) {
        guard let url = urlSchemeTask.request.url, let id = Self.photoId(from: url),
              let localIdentifier = lookup.localIdentifier(forPhotoId: id) else {
            return respond(urlSchemeTask, status: 404)
        }
        let key = ObjectIdentifier(urlSchemeTask)
        lock.lock()
        let previous = tail
        let provider = provider, timeout = timeout
        let work = Task { [weak self] in
            await previous?.value // one at a time
            if Task.isCancelled { return }
            let result: Result<(Data, String), Error>
            do { result = .success(try await Self.read(localIdentifier, provider: provider, timeout: timeout)) }
            catch { result = .failure(error) }
            await self?.finish(key, result)
        }
        tail = work
        jobs[key] = Job(task: urlSchemeTask, work: work)
        lock.unlock()
    }

    /// The read, with a time limit. The timer and the provider run as separate tasks and race for one answer, so the
    /// timeout does not wait for the provider (PhotoKit may never call back). A cancel answers at once too.
    private static func read(_ id: String, provider: OriginalProviding, timeout: TimeInterval) async throws -> (Data, String) {
        let gate = ReadGate()
        return try await withTaskCancellationHandler {
            try await withCheckedThrowingContinuation { (continuation: CheckedContinuation<(Data, String), Error>) in
                guard gate.install(continuation) else { return }
                let reader = Task {
                    do { gate.finish(.success(try await provider.data(forLocalIdentifier: id))) }
                    catch { gate.finish(.failure(error)) }
                }
                let timer = Task {
                    try? await Task.sleep(nanoseconds: UInt64(timeout * 1_000_000_000))
                    gate.finish(.failure(OriginalError.timeout))
                }
                gate.setTasks([reader, timer])
            }
        } onCancel: {
            gate.finish(.failure(CancellationError()))
        }
    }

    /// Answers once: the first of provider, timer and cancel wins. Later calls do nothing. The first answer cancels
    /// the other tasks.
    private final class ReadGate: @unchecked Sendable {
        private let lock = NSLock()
        private var continuation: CheckedContinuation<(Data, String), Error>?
        private var tasks: [Task<Void, Never>] = []
        private var done = false

        /// False if the gate is already answered (cancel came first); then the continuation is resumed here.
        func install(_ continuation: CheckedContinuation<(Data, String), Error>) -> Bool {
            lock.lock()
            if done { lock.unlock(); continuation.resume(throwing: CancellationError()); return false }
            self.continuation = continuation
            lock.unlock()
            return true
        }

        func setTasks(_ new: [Task<Void, Never>]) {
            lock.lock(); let late = done; if !late { tasks = new }; lock.unlock()
            if late { new.forEach { $0.cancel() } }
        }

        func finish(_ result: Result<(Data, String), Error>) {
            lock.lock()
            if done { lock.unlock(); return }
            done = true
            let c = continuation, running = tasks
            continuation = nil; tasks = []
            lock.unlock()
            running.forEach { $0.cancel() }
            c?.resume(with: result)
        }
    }

    func webView(_ webView: WKWebView, stop urlSchemeTask: WKURLSchemeTask) {
        lock.lock()
        let job = jobs.removeValue(forKey: ObjectIdentifier(urlSchemeTask))
        lock.unlock()
        job?.work.cancel()
    }

    /// Runs on the main thread. A task that is no longer in the table was stopped: touch nothing.
    @MainActor
    private func finish(_ key: ObjectIdentifier, _ result: Result<(Data, String), Error>) {
        lock.lock()
        let job = jobs.removeValue(forKey: key)
        lock.unlock()
        guard let task = job?.task else { return }
        switch result {
        case .success(let (data, mime)):
            guard let url = task.request.url,
                  let response = HTTPURLResponse(url: url, statusCode: 200, httpVersion: "HTTP/1.1", headerFields: [
                      "Content-Type": mime, "Content-Length": String(data.count), "Cache-Control": "private, no-store",
                  ]) else { return respond(task, status: 500) }
            task.didReceive(response)
            task.didReceive(data) // once: one copy in memory, no chunks
            task.didFinish()
        case .failure(let error):
            let status: Int
            switch error as? OriginalError {
            case .notFound?: status = 404
            case .timeout?: status = 504
            default: status = 500
            }
            respond(task, status: status)
        }
    }

    private func respond(_ task: WKURLSchemeTask, status: Int) {
        let url = task.request.url ?? URL(string: "\(Self.scheme)://invalid")!
        let response = HTTPURLResponse(url: url, statusCode: status, httpVersion: "HTTP/1.1", headerFields: [
            "Content-Length": "0", "Cache-Control": "private, no-store",
        ])!
        task.didReceive(response)
        task.didFinish()
    }
}

extension OriginalError: Equatable {}
