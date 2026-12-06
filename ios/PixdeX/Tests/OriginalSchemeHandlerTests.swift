import ImageIO
import UniformTypeIdentifiers
import WebKit
import XCTest
@testable import PixdeX

struct FakeLookup: LocalIdentifierLookup {
    let map: [String: String]
    init(_ map: [String: String]) { self.map = map }
    func localIdentifier(forPhotoId id: String) -> String? { map[id] }
}

final class FakeProvider: OriginalProviding, @unchecked Sendable {
    var calls: [String] = []
    var result: Result<(Data, String), Error> = .success((Data("img".utf8), "image/jpeg"))
    /// When set, the provider waits for `release()` before it answers.
    var gated = false
    private var waiter: CheckedContinuation<Void, Never>?
    private(set) var started = false
    private(set) var sawCancel = false

    func data(forLocalIdentifier id: String) async throws -> (Data, String) {
        calls.append(id)
        started = true
        if gated {
            await withTaskCancellationHandler {
                await withCheckedContinuation { waiter = $0 }
            } onCancel: { [self] in sawCancel = true; release() }
        }
        return try result.get()
    }

    func release() { let w = waiter; waiter = nil; w?.resume() }
}

/// The first call never returns and ignores cancellation (like a stuck PhotoKit read). Later calls answer.
final class StuckProvider: OriginalProviding, @unchecked Sendable {
    private let lock = NSLock()
    private var count = 0
    func data(forLocalIdentifier id: String) async throws -> (Data, String) {
        lock.lock(); count += 1; let first = count == 1; lock.unlock()
        if first { await withCheckedContinuation { (_: CheckedContinuation<Void, Never>) in } }
        return (Data("img".utf8), "image/jpeg")
    }
}

final class FakeSchemeTask: NSObject, WKURLSchemeTask {
    let request: URLRequest
    var events: [String] = []
    var response: HTTPURLResponse?
    var body = Data()
    init(_ text: String) { request = URLRequest(url: URL(string: text)!) }
    func didReceive(_ response: URLResponse) { events.append("response"); self.response = response as? HTTPURLResponse }
    func didReceive(_ data: Data) { events.append("data"); body.append(data) }
    func didFinish() { events.append("finish") }
    func didFailWithError(_ error: Error) { events.append("fail") }
}

@MainActor
final class OriginalSchemeHandlerTests: XCTestCase {
    let id = "0b9c7f3e-52a1-4d8e-9a64-3f1c2b7d8e90"

    func waitFor(_ condition: @autoclosure @escaping () -> Bool) async {
        var tries = 0
        while !condition() && tries < 300 {
            tries += 1
            try? await Task.sleep(nanoseconds: 10_000_000)
        }
    }

    func testUnknownIdGives404AndNoPhotoKit() {
        let provider = FakeProvider()
        let handler = OriginalSchemeHandler(lookup: FakeLookup([:]), provider: provider)
        let task = FakeSchemeTask("pixdex-original://\(id)")
        handler.webView(WKWebView(), start: task)
        XCTAssertEqual(task.response?.statusCode, 404)
        XCTAssertEqual(task.events, ["response", "finish"])
        XCTAssertTrue(provider.calls.isEmpty)
        XCTAssertTrue(task.body.isEmpty)
    }

    func testBadIdGives404() {
        let provider = FakeProvider()
        let handler = OriginalSchemeHandler(lookup: FakeLookup(["../x": "L1"]), provider: provider)
        for text in ["pixdex-original://..", "pixdex-original://\(id)/more", "pixdex-original://ABC"] {
            let task = FakeSchemeTask(text)
            handler.webView(WKWebView(), start: task)
            XCTAssertEqual(task.response?.statusCode, 404, text)
        }
        XCTAssertTrue(provider.calls.isEmpty)
    }

    func testRemovedAssetGives404() async {
        let provider = FakeProvider()
        provider.result = .failure(OriginalError.notFound)
        let handler = OriginalSchemeHandler(lookup: FakeLookup([id: "L1"]), provider: provider)
        let task = FakeSchemeTask("pixdex-original://\(id)")
        handler.webView(WKWebView(), start: task)
        await waitFor(task.events.contains("finish"))
        XCTAssertEqual(task.response?.statusCode, 404)
        XCTAssertTrue(task.body.isEmpty)
    }

    func testReadErrorGives500() async {
        let provider = FakeProvider()
        provider.result = .failure(OriginalError.failed)
        let handler = OriginalSchemeHandler(lookup: FakeLookup([id: "L1"]), provider: provider)
        let task = FakeSchemeTask("pixdex-original://\(id)")
        handler.webView(WKWebView(), start: task)
        await waitFor(task.events.contains("finish"))
        XCTAssertEqual(task.response?.statusCode, 500)
    }

    func testAnswersOnlyIdsInSyncState() async throws {
        let dir = FileManager.default.temporaryDirectory.appendingPathComponent("orig-\(UUID().uuidString)")
        addTeardownBlock { try? FileManager.default.removeItem(at: dir) }
        let state = SyncState(directory: dir)
        state.markDone(localIdentifier: "LOCAL-1", id: id)
        let provider = FakeProvider()
        let handler = OriginalSchemeHandler(lookup: SyncStateLookup(state: state), provider: provider)

        let other = FakeSchemeTask("pixdex-original://11111111-2222-4333-8444-555555555555")
        handler.webView(WKWebView(), start: other)
        XCTAssertEqual(other.response?.statusCode, 404)
        XCTAssertTrue(provider.calls.isEmpty)

        let known = FakeSchemeTask("pixdex-original://\(id)")
        handler.webView(WKWebView(), start: known)
        await waitFor(known.events.contains("finish"))
        XCTAssertEqual(known.response?.statusCode, 200)
        XCTAssertEqual(provider.calls, ["LOCAL-1"])
    }

    func testOkResponseHeaders() async {
        let provider = FakeProvider()
        provider.result = .success((Data(repeating: 7, count: 1234), "image/heic"))
        let handler = OriginalSchemeHandler(lookup: FakeLookup([id: "L1"]), provider: provider)
        let task = FakeSchemeTask("pixdex-original://\(id)")
        handler.webView(WKWebView(), start: task)
        await waitFor(task.events.contains("finish"))
        XCTAssertEqual(task.events, ["response", "data", "finish"])
        let fields = task.response?.allHeaderFields as? [String: String]
        XCTAssertEqual(task.response?.statusCode, 200)
        XCTAssertEqual(fields?["Content-Type"], "image/heic")
        XCTAssertEqual(fields?["Content-Length"], "1234")
        XCTAssertEqual(fields?["Cache-Control"], "private, no-store")
        XCTAssertNil(fields?["Access-Control-Allow-Origin"])
        XCTAssertEqual(task.body.count, 1234)
    }

    func testStopBeforeDataCallsNothingAfter() async {
        let provider = FakeProvider()
        provider.gated = true
        let handler = OriginalSchemeHandler(lookup: FakeLookup([id: "L1"]), provider: provider)
        let webView = WKWebView()
        let task = FakeSchemeTask("pixdex-original://\(id)")
        handler.webView(webView, start: task)
        await waitFor(provider.started)
        handler.webView(webView, stop: task)
        provider.release()
        try? await Task.sleep(nanoseconds: 300_000_000)
        XCTAssertTrue(task.events.isEmpty, "\(task.events)")
        XCTAssertTrue(provider.sawCancel)
    }

    func testOneAtATime() async {
        let provider = FakeProvider()
        provider.gated = true
        let id2 = "11111111-2222-4333-8444-555555555555"
        let handler = OriginalSchemeHandler(lookup: FakeLookup([id: "L1", id2: "L2"]), provider: provider)
        let a = FakeSchemeTask("pixdex-original://\(id)")
        let b = FakeSchemeTask("pixdex-original://\(id2)")
        handler.webView(WKWebView(), start: a)
        handler.webView(WKWebView(), start: b)
        await waitFor(provider.started)
        try? await Task.sleep(nanoseconds: 100_000_000)
        XCTAssertEqual(provider.calls, ["L1"])
        provider.gated = false
        provider.release()
        await waitFor(b.events.contains("finish"))
        XCTAssertEqual(provider.calls, ["L1", "L2"])
    }

    func testUnsupportedFormatBecomesJPEG() throws {
        let png = TestImages.cgImage(width: 20, height: 20)
        let tiff = NSMutableData()
        let dest = CGImageDestinationCreateWithData(tiff, UTType.tiff.identifier as CFString, 1, nil)!
        CGImageDestinationAddImage(dest, png, nil)
        CGImageDestinationFinalize(dest)
        let (data, mime) = try OriginalFormat.prepare(data: tiff as Data, uti: UTType.tiff.identifier)
        XCTAssertEqual(mime, "image/jpeg")
        XCTAssertEqual(data.prefix(2), Data([0xFF, 0xD8]))
        let (same, heicMime) = try OriginalFormat.prepare(data: Data("x".utf8), uti: "public.heic")
        XCTAssertEqual(heicMime, "image/heic")
        XCTAssertEqual(same, Data("x".utf8))
    }

    func testTimeoutGives504AndQueueMovesOn() async {
        let provider = FakeProvider()
        provider.gated = true
        let id2 = "11111111-2222-4333-8444-555555555555"
        let handler = OriginalSchemeHandler(lookup: FakeLookup([id: "L1", id2: "L2"]), provider: provider, timeout: 0.05)
        let a = FakeSchemeTask("pixdex-original://\(id)")
        handler.webView(WKWebView(), start: a)
        await waitFor(a.events.contains("finish"))
        XCTAssertEqual(a.response?.statusCode, 504)
        XCTAssertTrue(a.body.isEmpty)
        XCTAssertTrue(provider.sawCancel)
        provider.gated = false
        let b = FakeSchemeTask("pixdex-original://\(id2)")
        handler.webView(WKWebView(), start: b)
        await waitFor(b.events.contains("finish"))
        XCTAssertEqual(b.response?.statusCode, 200)
    }

    func testTimeoutAnswersWhenProviderNeverReturns() async {
        let id2 = "11111111-2222-4333-8444-555555555555"
        let handler = OriginalSchemeHandler(lookup: FakeLookup([id: "L1", id2: "L2"]), provider: StuckProvider(), timeout: 0.05)
        let a = FakeSchemeTask("pixdex-original://\(id)")
        handler.webView(WKWebView(), start: a)
        await waitFor(a.events.contains("finish"))
        XCTAssertEqual(a.response?.statusCode, 504)
        XCTAssertEqual(a.events, ["response", "finish"])
        let b = FakeSchemeTask("pixdex-original://\(id2)")
        handler.webView(WKWebView(), start: b)
        await waitFor(b.events.contains("finish"))
        XCTAssertEqual(b.response?.statusCode, 200)
    }

    func testStopWhenProviderNeverReturnsReleasesQueue() async {
        let id2 = "11111111-2222-4333-8444-555555555555"
        let handler = OriginalSchemeHandler(lookup: FakeLookup([id: "L1", id2: "L2"]), provider: StuckProvider(), timeout: 30)
        let a = FakeSchemeTask("pixdex-original://\(id)")
        handler.webView(WKWebView(), start: a)
        let b = FakeSchemeTask("pixdex-original://\(id2)")
        handler.webView(WKWebView(), start: b)
        try? await Task.sleep(nanoseconds: 50_000_000)
        handler.webView(WKWebView(), stop: a)
        await waitFor(b.events.contains("finish"))
        XCTAssertEqual(b.response?.statusCode, 200)
        XCTAssertTrue(a.events.isEmpty)
    }
}
