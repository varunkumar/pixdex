import XCTest
@testable import PixdeX

/// Answers every request from a closure and records the requests. No network.
final class StubProtocol: URLProtocol {
    nonisolated(unsafe) static var handler: ((URLRequest, Data) -> (Int, Data))?
    nonisolated(unsafe) static var seen: [(request: URLRequest, body: Data)] = []

    override class func canInit(with request: URLRequest) -> Bool { true }
    override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }

    override func startLoading() {
        var body = request.httpBody ?? Data()
        if let stream = request.httpBodyStream {
            stream.open()
            var buffer = [UInt8](repeating: 0, count: 65536)
            while stream.hasBytesAvailable {
                let n = stream.read(&buffer, maxLength: buffer.count)
                if n <= 0 { break }
                body.append(buffer, count: n)
            }
            stream.close()
        }
        Self.seen.append((request, body))
        let (status, data) = Self.handler?(request, body) ?? (200, Data("{}".utf8))
        let response = HTTPURLResponse(url: request.url!, statusCode: status, httpVersion: nil, headerFields: nil)!
        client?.urlProtocol(self, didReceive: response, cacheStoragePolicy: .notAllowed)
        client?.urlProtocol(self, didLoad: data)
        client?.urlProtocolDidFinishLoading(self)
    }

    override func stopLoading() {}
}

final class IngestClientTests: XCTestCase {
    private let token = "secret-token-123"
    private let base = URL(string: "https://worker.example")!

    override func setUp() {
        StubProtocol.seen = []
        StubProtocol.handler = nil
        try? Keychain.set(token)
    }

    override func tearDown() {
        Keychain.clear()
        StubProtocol.handler = nil
    }

    private func makeClient() -> IngestClient {
        let config = URLSessionConfiguration.ephemeral
        config.protocolClasses = [StubProtocol.self]
        return IngestClient(base: base, session: URLSession(configuration: config))
    }

    private func fixture(_ name: String) throws -> Data {
        let url = try XCTUnwrap(Bundle(for: IngestClientTests.self).url(forResource: name, withExtension: "json"))
        return try Data(contentsOf: url)
    }

    private func json(_ data: Data) throws -> NSDictionary {
        try XCTUnwrap(JSONSerialization.jsonObject(with: data) as? NSDictionary)
    }

    func testChunksCheckHashesIn100s() async throws {
        StubProtocol.handler = { _, body in
            let hashes = ((try? JSONSerialization.jsonObject(with: body)) as? [String: Any])?["hashes"] as? [String] ?? []
            let known = hashes.filter { $0.hasSuffix("0") }
            return (200, try! JSONSerialization.data(withJSONObject: ["known": known]))
        }
        let hashes = (0..<250).map { "h\($0)" }
        let known = try await makeClient().check(hashes, facesModel: "m").known
        let sizes = try StubProtocol.seen.map { (try json($0.body)["hashes"] as! [String]).count }
        XCTAssertEqual(sizes, [100, 100, 50])
        XCTAssertEqual(known.count, 25)
        XCTAssertTrue(known.contains("h240"))
        XCTAssertEqual(StubProtocol.seen[0].request.url?.path, "/ingest/check-hashes")
        XCTAssertEqual(StubProtocol.seen[0].request.httpMethod, "POST")
    }

    func testSendsBearerTokenAndNeverLogsIt() async throws {
        StubProtocol.handler = { _, _ in (200, Data("{\"known\":[]}".utf8)) }
        _ = try await makeClient().check(["a"], facesModel: "m")
        let request = try XCTUnwrap(StubProtocol.seen.first?.request)
        XCTAssertEqual(request.value(forHTTPHeaderField: "Authorization"), "Bearer \(token)")
        XCTAssertEqual(request.value(forHTTPHeaderField: "Content-Type"), "application/json")
        XCTAssertFalse(request.url!.absoluteString.contains(token))
        StubProtocol.handler = { _, _ in (401, Data("{\"error\":\"\(self.token)\"}".utf8)) }
        do {
            _ = try await makeClient().check(["a"], facesModel: "m")
            XCTFail("expected an error")
        } catch {
            XCTAssertFalse("\(error)".contains(token))
            XCTAssertFalse(error.localizedDescription.contains(token))
        }
    }

    func test401ThrowsUnauthorizedAndStops() async {
        StubProtocol.handler = { _, _ in (401, Data()) }
        do {
            _ = try await makeClient().check((0..<250).map { "h\($0)" }, facesModel: "m")
            XCTFail("expected unauthorized")
        } catch let error as IngestError {
            XCTAssertEqual(error, .unauthorized)
        } catch {
            XCTFail("wrong error \(error)")
        }
        XCTAssertEqual(StubProtocol.seen.count, 1)
    }

    func testMissingTokenThrowsUnauthorizedWithoutARequest() async {
        Keychain.clear()
        do {
            try await makeClient().photo(try! JSONDecoder().decode(PhotoPayload.self, from: fixture("photo-payload")))
            XCTFail("expected unauthorized")
        } catch let error as IngestError {
            XCTAssertEqual(error, .unauthorized)
        } catch {
            XCTFail("wrong error \(error)")
        }
        XCTAssertTrue(StubProtocol.seen.isEmpty)
    }

    func testThumbnailOver2MBIsRefusedBeforeSending() async {
        let big = Data(count: 2_097_152 + 1)
        do {
            try await makeClient().thumbnail(hash: "abcdefghijklmnop", jpeg: big)
            XCTFail("expected payloadTooLarge")
        } catch let error as IngestError {
            XCTAssertEqual(error, .payloadTooLarge)
        } catch {
            XCTFail("wrong error \(error)")
        }
        XCTAssertTrue(StubProtocol.seen.isEmpty)
    }

    func testThumbnailSendsJpegWithPut() async throws {
        let jpeg = Data(repeating: 0xFF, count: 2_097_152)
        StubProtocol.handler = { _, _ in (201, Data("created".utf8)) }
        try await makeClient().thumbnail(hash: "abcdefghijklmnop", jpeg: jpeg)
        let seen = try XCTUnwrap(StubProtocol.seen.first)
        XCTAssertEqual(seen.request.httpMethod, "PUT")
        XCTAssertEqual(seen.request.url?.path, "/ingest/thumbnail/abcdefghijklmnop")
        XCTAssertEqual(seen.request.value(forHTTPHeaderField: "Content-Type"), "image/jpeg")
        XCTAssertEqual(seen.body.count, jpeg.count)
    }

    func testFacesAreLimitedTo10PerPhoto() async throws {
        let face = FacePayload(bbox: .init(x: 0.1, y: 0.1, w: 0.2, h: 0.2), detScore: 0.9, embedding: "AAEC", known: nil)
        let many = (0..<15).map { i in
            FacePayload(bbox: face.bbox, detScore: Double(i) / 20, embedding: face.embedding, known: nil)
        }
        try await makeClient().faces(contentHash: "abcdefghijklmnop", model: "m", many)
        let sent = try json(try XCTUnwrap(StubProtocol.seen.first?.body))
        let faces = try XCTUnwrap(sent["faces"] as? [[String: Any]])
        XCTAssertEqual(faces.count, 10)
        XCTAssertEqual(faces[9]["detScore"] as? Double, 9.0 / 20)
        XCTAssertEqual(StubProtocol.seen.first?.request.url?.path, "/ingest/faces")
    }

    func testBodyMatchesTheZodFieldsGoldenJSON() async throws {
        let payload = try JSONDecoder().decode(PhotoPayload.self, from: fixture("photo-payload"))
        try await makeClient().photo(payload)
        let seen = try XCTUnwrap(StubProtocol.seen.first)
        XCTAssertEqual(seen.request.url?.path, "/ingest/photo")
        XCTAssertEqual(try json(seen.body), try json(fixture("photo-payload")))

        let faces = try JSONDecoder().decode(FacesRequest.self, from: fixture("faces-payload"))
        try await makeClient().faces(contentHash: faces.contentHash, model: faces.model, faces.faces)
        XCTAssertEqual(try json(StubProtocol.seen[1].body), try json(fixture("faces-payload")))
    }

    func testOtherServerErrorsThrowServer() async {
        StubProtocol.handler = { _, _ in (500, Data()) }
        do {
            try await makeClient().places([.init(contentHash: "h", place: "Mysuru, IN")])
            XCTFail("expected server error")
        } catch let error as IngestError {
            XCTAssertEqual(error, .server(500))
        } catch {
            XCTFail("wrong error \(error)")
        }
    }

    func testSpeciesAndPlacesBodies() async throws {
        let client = makeClient()
        try await client.species(model: "sm", [.init(contentHash: "h1", species: [])])
        try await client.places([.init(contentHash: "h1", place: "Mysuru, IN")])
        let paths = StubProtocol.seen.map { $0.request.url!.path }
        XCTAssertEqual(paths, ["/ingest/species", "/ingest/places"])
        let s = try json(StubProtocol.seen[0].body)
        XCTAssertEqual(s["model"] as? String, "sm")
        XCTAssertEqual((s["photos"] as? [[String: Any]])?.first?["contentHash"] as? String, "h1")
    }

    func testCheckSendsTheFacesModelAndReadsPendingFaces() async throws {
        StubProtocol.handler = { _, _ in (200, Data("{\"known\":[\"a\",\"b\"],\"facesPending\":[\"b\"]}".utf8)) }
        let reply = try await makeClient().check(["a", "b", "c"], facesModel: "buffalo_l")
        XCTAssertEqual(reply, HashCheck(known: ["a", "b"], facesPending: ["b"]))
        let sent = try json(try XCTUnwrap(StubProtocol.seen.first?.body))
        XCTAssertEqual(sent["facesModel"] as? String, "buffalo_l")
        // An older Worker leaves facesPending out: nothing is pending.
        StubProtocol.handler = { _, _ in (200, Data("{\"known\":[\"a\"]}".utf8)) }
        let old = try await makeClient().check(["a"], facesModel: "buffalo_l")
        XCTAssertEqual(old, HashCheck(known: ["a"], facesPending: []))
    }
}
