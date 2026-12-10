import CoreGraphics
import XCTest
@testable import PixdeX

private final class FakeSource: PhotoSource, @unchecked Sendable {
    var cloudOnly = false
    var decodeFails = false
    var failWith: String?
    private(set) var originalCalls = 0
    private(set) var renderedCalls = 0
    private(set) var written: [URL] = []

    func writeOriginal(of asset: AssetInfo, into folder: URL) async throws -> OriginalFile {
        originalCalls += 1
        if cloudOnly { throw PhotoSourceError.cloudOnly }
        if let failWith { throw PhotoSourceError.failed(failWith) }
        let url = folder.appendingPathComponent("original.jpg")
        let bytes = decodeFails ? Data(repeating: 7, count: 5000) : TestImages.jpeg(width: 640, height: 480)
        try bytes.write(to: url)
        written.append(url)
        return OriginalFile(url: url, filename: "IMG_0001.JPG")
    }

    func rendered(_ asset: AssetInfo, maxSide: Int) async -> Data? {
        renderedCalls += 1
        return TestImages.jpeg(width: 320, height: 240)
    }
}

private final class FakeModels: PhotoModels, @unchecked Sendable {
    var problems: [String] = []
    func availability(species: Bool) async -> [String] { species ? problems : problems.filter { !$0.hasPrefix("species") } }
    var faceError: Error?
    var speciesError: Error?
    var faceList: [Face] = []
    var speciesResult = SpeciesDetection(whole: [Candidate(common: "Gray Langur", scientific: "Semnopithecus entellus",
                                                           kind: "Mammalia", score: 0.97)], boxes: [])
    private(set) var faceCalls = 0
    private(set) var speciesCalls = 0
    private(set) var faceSize: (Int, Int)?

    func faces(in image: CGImage) async throws -> [Face] {
        faceCalls += 1
        faceSize = (image.width, image.height)
        if let faceError { throw faceError }
        return faceList
    }

    func species(in image: CGImage, region: String) async throws -> SpeciesDetection {
        speciesCalls += 1
        if let speciesError { throw speciesError }
        return speciesResult
    }
}

/// Models whose availability is a counted load behind a `LoadGate`, like `CoreMLModels`.
private final class GatedModels: PhotoModels, @unchecked Sendable {
    let gate = LoadGate()
    var loadError: Error?
    private(set) var loads = 0
    func availability(species: Bool) async -> [String] {
        let fail = loadError
        let answer = await gate.problem("faces") { [self] in
            loads += 1
            if let fail { throw fail }
        }
        return answer.map { [$0] } ?? []
    }
    func faces(in image: CGImage) async throws -> [Face] { [] }
    func species(in image: CGImage, region: String) async throws -> SpeciesDetection { SpeciesDetection(whole: [], boxes: []) }
}

private struct Boom: Error, LocalizedError { var errorDescription: String? { "boom" } }

private final class FakeDescriber: PhotoDescriber, @unchecked Sendable {
    var error: Error?
    var unavailable: String?
    func unavailableReason() -> String? { unavailable }
    private(set) var calls = 0
    func describe(_ image: CGImage) async throws -> PhotoDescription {
        calls += 1
        if let error { throw error }
        return PhotoDescription(subjects: ["langur", "monkey"], colors: ["green"], patterns: [], tags: ["wildlife"],
                                season: "winter", environment: "forest", description: "A langur sits.",
                                watermark: false, score: 7, caption: "Langur at rest")
    }
}

private final class FakeIngest: IngestSending, @unchecked Sendable {
    var knownHashes: Set<String> = []
    var facesPending: Set<String> = []
    var knownError: Error?
    var photoError: Error?
    var thumbnailError: Error?
    var facesError: Error?
    private(set) var calls: [String] = []
    private(set) var photos: [PhotoPayload] = []
    private(set) var faceBodies: [(String, String, [FacePayload])] = []
    private(set) var thumbnailBytes: [Data] = []

    private(set) var facesModels: [String] = []
    func check(_ hashes: [String], facesModel: String) async throws -> HashCheck {
        calls.append("known")
        facesModels.append(facesModel)
        if let knownError { throw knownError }
        let known = Set(hashes).intersection(knownHashes)
        return HashCheck(known: known, facesPending: known.intersection(facesPending))
    }
    func photo(_ p: PhotoPayload) async throws {
        calls.append("photo")
        if let photoError { throw photoError }
        photos.append(p)
    }
    func thumbnail(hash: String, jpeg: Data) async throws {
        calls.append("thumbnail")
        if let thumbnailError { throw thumbnailError }
        thumbnailBytes.append(jpeg)
    }
    private(set) var cropIds: [String] = []
    var cropError: Error?
    func faces(contentHash: String, model: String, _ f: [FacePayload]) async throws -> [String?] {
        calls.append("faces")
        if let facesError { throw facesError }
        faceBodies.append((contentHash, model, f))
        return f.indices.map { "face-\($0)" }
    }
    func faceCrop(faceId: String, jpeg: Data) async throws {
        calls.append("crop")
        if let cropError { throw cropError }
        cropIds.append(faceId)
    }
}

final class PhotoPipelineTests: XCTestCase {
    private let asset = AssetInfo(localIdentifier: "ABCD-1234/L0/001", creationDate: Date(timeIntervalSince1970: 1_767_000_000),
                                  latitude: nil, longitude: nil, pixelWidth: 640, pixelHeight: 480)
    private let source = FakeSource()
    private let models = FakeModels()
    private let describer = FakeDescriber()
    private let ingest = FakeIngest()
    private var logs: [String] = []

    private func pipeline(species: Bool = false) -> PhotoPipeline {
        PhotoPipeline(source: source, models: models, describer: describer, ingest: ingest,
                      ownerEmail: "owner@example.com", speciesOn: species, log: { _ in })
    }

    func testASentPhotoRunsEveryStepInOrder() async throws {
        models.faceList = [Face(bbox: [64, 48, 192, 144], detScore: 0.9, embedding: [Float](repeating: 0.5, count: 512))]
        let outcome = await pipeline(species: true).process(asset)
        guard case .sent(let id) = outcome else { return XCTFail("\(outcome)") }
        // No rating call: the photo request carries the score and the short caption.
        XCTAssertEqual(ingest.calls, ["known", "thumbnail", "photo", "faces", "crop"])
        XCTAssertEqual(ingest.facesModels, ["buffalo_l"])
        let p = try XCTUnwrap(ingest.photos.first)
        XCTAssertEqual(p.id, id)
        XCTAssertEqual(p.id, photoId(forLocalIdentifier: asset.localIdentifier))
        XCTAssertEqual(p.path, "ph://ABCD-1234/L0/001")
        XCTAssertEqual(p.source, "iphone")
        XCTAssertEqual(p.filename, "IMG_0001.JPG")
        XCTAssertEqual(p.ownerEmail, "owner@example.com")
        XCTAssertEqual(p.width, 640)
        XCTAssertEqual(p.subjects, ["langur", "monkey"])
        XCTAssertEqual(p.species?.first?.scientific, "Semnopithecus entellus")
        XCTAssertEqual(p.speciesModel, "bioclip-2.5")
        XCTAssertEqual(p.aestheticScore, 7)
        XCTAssertEqual(p.album, albumName(for: asset.creationDate))
        XCTAssertEqual(p.palette?.version, Palette.version)
        XCTAssertEqual(ingest.faceBodies.first?.1, "buffalo_l")
        let face = try XCTUnwrap(ingest.faceBodies.first?.2.first)
        XCTAssertEqual(face.bbox.x, 0.1, accuracy: 0.001)
        XCTAssertEqual(Data(base64Encoded: face.embedding)?.count, 512 * 4)
        XCTAssertEqual(p.shortCaption, "Langur at rest")
        // The temporary original is removed.
        XCTAssertFalse(FileManager.default.fileExists(atPath: source.written[0].path))
    }

    func testPhotoIdIsStableAndAUuid() {
        XCTAssertEqual(photoId(forLocalIdentifier: "A"), photoId(forLocalIdentifier: "A"))
        XCTAssertNotEqual(photoId(forLocalIdentifier: "A"), photoId(forLocalIdentifier: "B"))
        XCTAssertNotNil(UUID(uuidString: photoId(forLocalIdentifier: "A")))
        XCTAssertEqual(Array(photoId(forLocalIdentifier: "A"))[14], "5")
    }

    func testAlbumNameUsesTheLocalMonth() {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = TimeZone(identifier: "Asia/Kolkata")!
        let date = ISO8601DateFormatter().date(from: "2026-03-31T20:00:00Z")! // 1 April, 01:30 in India
        XCTAssertEqual(albumName(for: date, calendar: calendar), "iPhone 2026")
        XCTAssertEqual(albumName(for: nil), "iPhone unknown")
    }

    func testASpeciesOrDescriptionFailureDoesNotFailThePhoto() async {
        models.speciesError = Boom()
        describer.error = Boom()
        let outcome = await pipeline(species: true).process(asset)
        guard case .sent = outcome else { return XCTFail("\(outcome)") }
        // The photo still has the fields that it can have.
        XCTAssertEqual(ingest.calls, ["known", "thumbnail", "photo", "faces"])
        XCTAssertNil(ingest.photos.first?.species)
        XCTAssertNil(ingest.photos.first?.aestheticScore)
    }

    func testMissingFacesModelFailsThePhotoBeforeAnySend() async {
        models.problems = ["faces model missing"]
        let outcome = await pipeline().process(asset)
        XCTAssertEqual(outcome, .failed("faces model missing"))
        XCTAssertEqual(ingest.calls, [])
        XCTAssertEqual(models.faceCalls, 0)
    }

    func testSpeciesOnWithMissingSpeciesModelsFailsWithNoSend() async {
        models.problems = ["species models missing"]
        let outcome = await pipeline(species: true).process(asset)
        XCTAssertEqual(outcome, .failed("species models missing"))
        XCTAssertEqual(ingest.calls, [])
        // With species off the same problem does not matter.
        let off = await pipeline(species: false).process(asset)
        guard case .sent = off else { return XCTFail("\(off)") }
    }

    func testUnavailableDescriberFailsWithNoSend() async {
        describer.unavailable = "description unavailable"
        let outcome = await pipeline().process(asset)
        XCTAssertEqual(outcome, .failed("description unavailable"))
        XCTAssertEqual(ingest.calls, [])
        XCTAssertEqual(describer.calls, 0)
    }

    func testAModelErrorDuringAPhotoFailsItBeforeAnySend() async {
        models.faceError = ModelError.missing("FaceDetector")
        let outcome = await pipeline().process(asset)
        guard case .failed = outcome else { return XCTFail("\(outcome)") }
        XCTAssertEqual(ingest.calls, ["known"])
    }

    func testAvailabilityListsTheProblems() async {
        models.problems = ["faces model missing", "species models missing"]
        describer.unavailable = "description unavailable"
        let on = await pipeline(species: true).availability()
        XCTAssertEqual(on, ["faces model missing", "species models missing", "description unavailable"])
        let off = await pipeline(species: false).availability()
        XCTAssertEqual(off, ["faces model missing", "description unavailable"])
        models.problems = []
        describer.unavailable = nil
        let none = await pipeline(species: true).availability()
        XCTAssertEqual(none, [])
    }

    func testALoadErrorFailsThePhotoWithNoIngestCall() async {
        let gated = GatedModels()
        gated.loadError = Boom()
        let p = PhotoPipeline(source: source, models: gated, describer: describer, ingest: ingest,
                              ownerEmail: "o@example.com", speciesOn: false, log: { _ in })
        for _ in 0..<2 {
            let outcome = await p.process(asset)
            XCTAssertEqual(outcome, .failed("faces model failed to load: boom"))
        }
        XCTAssertEqual(ingest.calls, [])
        XCTAssertEqual(gated.loads, 1)
    }

    func testAGoodLoadHappensOnceAcrossManyPhotos() async {
        let gated = GatedModels()
        let p = PhotoPipeline(source: source, models: gated, describer: describer, ingest: ingest,
                              ownerEmail: "o@example.com", speciesOn: false, log: { _ in })
        for _ in 0..<3 { _ = await p.process(asset) }
        XCTAssertEqual(gated.loads, 1)
        XCTAssertEqual(ingest.photos.count, 3)
    }

    func testAPerPhotoFacesThrowSendsThePhotoButDoesNotFinishIt() async {
        models.faceError = Boom()
        let outcome = await pipeline().process(asset)
        // Not done: a later run finds the faces pending and sends them.
        guard case .failed = outcome else { return XCTFail("\(outcome)") }
        XCTAssertEqual(ingest.calls, ["known", "thumbnail", "photo"])
    }

    func testUnauthorizedOnThumbnail() async {
        ingest.thumbnailError = IngestError.unauthorized
        let outcome = await pipeline().process(asset)
        XCTAssertEqual(outcome, .unauthorized)
        XCTAssertFalse(ingest.calls.contains("photo"))
    }

    func testAFailedFacesSendFailsThePhoto() async {
        ingest.facesError = IngestError.server(500)
        let outcome = await pipeline().process(asset)
        guard case .failed(let reason) = outcome else { return XCTFail("\(outcome)") }
        XCTAssertTrue(reason.hasPrefix("send faces"))
        XCTAssertTrue(ingest.calls.contains("photo"))
    }

    func testAKnownHashWithPendingFacesSendsOnlyTheFaces() async throws {
        let hash = sha256Hex(of: TestImages.jpeg(width: 640, height: 480))
        ingest.knownHashes = [hash]
        ingest.facesPending = [hash]
        models.faceList = [Face(bbox: [64, 48, 192, 144], detScore: 0.9, embedding: [Float](repeating: 0.5, count: 512))]
        let outcome = await pipeline(species: true).process(asset)
        XCTAssertEqual(outcome, .sent(id: photoId(forLocalIdentifier: asset.localIdentifier)))
        XCTAssertEqual(ingest.calls, ["known", "faces", "crop"])
        XCTAssertEqual(ingest.faceBodies.first?.0, hash)
        XCTAssertEqual(ingest.faceBodies.first?.2.count, 1)
        XCTAssertEqual(models.faceCalls, 1)
        XCTAssertEqual(models.speciesCalls, 0)
        XCTAssertEqual(describer.calls, 0)
    }

    func testAFailedFacesRepairFailsThePhoto() async {
        let hash = sha256Hex(of: TestImages.jpeg(width: 640, height: 480))
        ingest.knownHashes = [hash]
        ingest.facesPending = [hash]
        ingest.facesError = IngestError.network("URLError -1001")
        var outcome = await pipeline().process(asset)
        guard case .failed = outcome else { return XCTFail("\(outcome)") }
        ingest.facesError = IngestError.unauthorized
        outcome = await pipeline().process(asset)
        XCTAssertEqual(outcome, .unauthorized)
        ingest.facesError = nil
        models.faceError = Boom()
        outcome = await pipeline().process(asset)
        guard case .failed = outcome else { return XCTFail("\(outcome)") }
    }

    func testSpeciesOffMakesNoSpeciesCall() async {
        _ = await pipeline(species: false).process(asset)
        XCTAssertEqual(models.speciesCalls, 0)
        XCTAssertNil(ingest.photos.first?.species)
    }

    func testCloudOnlyAssetGivesSkippedCloudOnlyWithNoDownload() async {
        source.cloudOnly = true
        let outcome = await pipeline().process(asset)
        XCTAssertEqual(outcome, .skippedCloudOnly)
        XCTAssertEqual(source.renderedCalls, 0)
        XCTAssertEqual(ingest.calls, [])
        XCTAssertEqual(models.faceCalls, 0)
    }

    func testRenderedFallbackIsUsedWhenDecodeFails() async {
        source.decodeFails = true
        let outcome = await pipeline().process(asset)
        guard case .sent = outcome else { return XCTFail("\(outcome)") }
        XCTAssertEqual(source.renderedCalls, 1)
        XCTAssertEqual(models.faceCalls, 1)
        XCTAssertEqual(ingest.thumbnailBytes.count, 1)
        // The hash is still the hash of the original bytes.
        XCTAssertEqual(ingest.photos.first?.contentHash,
                       sha256Hex(of: Data(repeating: 7, count: 5000)))
    }

    func testDecodeFailureWithoutARenderedPictureFailsThePhoto() async {
        source.decodeFails = true
        let noRender = NoRenderSource(base: source)
        let p = PhotoPipeline(source: noRender, models: models, describer: describer, ingest: ingest,
                              ownerEmail: "o@example.com", speciesOn: false, log: { _ in })
        let outcome = await p.process(asset)
        guard case .failed = outcome else { return XCTFail("\(outcome)") }
        XCTAssertFalse(ingest.calls.contains("photo"))
    }

    func testAKnownHashMakesNoModelNoThumbnailAndNoSendCall() async {
        ingest.knownHashes = [sha256Hex(of: TestImages.jpeg(width: 640, height: 480))]
        let outcome = await pipeline(species: true).process(asset)
        XCTAssertEqual(outcome, .skippedKnown(id: photoId(forLocalIdentifier: asset.localIdentifier)))
        XCTAssertEqual(ingest.calls, ["known"])
        XCTAssertEqual(models.faceCalls, 0)
        XCTAssertEqual(models.speciesCalls, 0)
        XCTAssertEqual(describer.calls, 0)
    }

    func testUnauthorizedReachesTheCaller() async {
        ingest.knownError = IngestError.unauthorized
        var outcome = await pipeline().process(asset)
        XCTAssertEqual(outcome, .unauthorized)
        ingest.knownError = nil
        ingest.photoError = IngestError.unauthorized
        outcome = await pipeline().process(asset)
        XCTAssertEqual(outcome, .unauthorized)
        ingest.photoError = nil
        ingest.facesError = IngestError.unauthorized
        outcome = await pipeline().process(asset)
        XCTAssertEqual(outcome, .unauthorized)
    }

    func testAFailedPhotoSendFailsThePhoto() async {
        ingest.photoError = IngestError.server(500)
        let outcome = await pipeline().process(asset)
        guard case .failed = outcome else { return XCTFail("\(outcome)") }
    }

    func testAFailedThumbnailSendFailsThePhotoBeforeTheRowExists() async {
        ingest.thumbnailError = IngestError.network("URLError -1009")
        let outcome = await pipeline().process(asset)
        guard case .failed = outcome else { return XCTFail("\(outcome)") }
        XCTAssertFalse(ingest.calls.contains("photo"))
    }
}

private struct NoRenderSource: PhotoSource {
    let base: FakeSource
    func writeOriginal(of asset: AssetInfo, into folder: URL) async throws -> OriginalFile {
        try await base.writeOriginal(of: asset, into: folder)
    }
    func rendered(_ asset: AssetInfo, maxSide: Int) async -> Data? { nil }
}
