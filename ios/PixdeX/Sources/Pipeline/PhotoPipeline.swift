import CoreGraphics
import Foundation
import Photos

/// The ingest calls that the pipeline makes. `IngestClient` is the real one. Tests use a fake.
protocol IngestSending: Sendable {
    func known(_ hashes: [String]) async throws -> Set<String>
    func photo(_ p: PhotoPayload) async throws
    func thumbnail(hash: String, jpeg: Data) async throws
    func faces(contentHash: String, model: String, _ f: [FacePayload]) async throws
    func rating(contentHash: String, score: Double?, shortCaption: String?) async throws
}

extension IngestClient: IngestSending {}

/// How one photo ended. `.unauthorized` is its own case so that the sync engine stops and asks for a new sign-in.
enum PhotoOutcome: Equatable {
    case sent(id: String)
    /// The Worker already holds the hash. `id` is the id that this app gives to the asset (see `photoId`). A photo
    /// that another source indexed with the same bytes has another id on the Worker.
    case skippedKnown(id: String?)
    case skippedCloudOnly
    case failed(String)
    case unauthorized
}

/// The provisional album name rule: "iPhone YYYY-MM" from the photo date in local time. Change only this function.
func albumName(for date: Date?, calendar: Calendar = .current) -> String {
    guard let date else { return "iPhone unknown" }
    let parts = calendar.dateComponents([.year, .month], from: date)
    return String(format: "iPhone %04d-%02d", parts.year ?? 0, parts.month ?? 0)
}

/// Reads one asset, hashes the original, and sends the photo, thumbnail, faces and rating. One photo costs about 5
/// requests (check-hashes, thumbnail, photo, faces, rating). Species go inside the photo request, as the agent does.
///
/// Order: read the original (never from iCloud), hash, check-hashes (a known hash stops here), decode (with the
/// `rendered` fallback), thumbnail, faces, species, description, then send. Before all of this, `availability()`
/// must be empty: a missing or unloadable model, or an unavailable description, fails the photo before any send, so
/// a later sync retries it (a stored photo is never fixed). One call that throws on one photo is logged and the
/// photo goes on. A failed read, hash, decode, thumbnail or photo send fails the photo.
/// The thumbnail goes before the photo row, as in the agent: a known hash is never retried.
struct PhotoPipeline: Sendable {
    static let faceModel = "buffalo_l"
    static let faceSide = 1280
    static let pictureSide = 1600

    let source: PhotoSource
    let models: PhotoModels
    let describer: PhotoDescriber
    let ingest: IngestSending
    let ownerEmail: String
    let speciesOn: Bool
    /// Gets a short reason for each failed step. Never put a path, token or photo content in it.
    let log: @Sendable (String) -> Void

    init(source: PhotoSource, models: PhotoModels, describer: PhotoDescriber, ingest: IngestSending,
         ownerEmail: String, speciesOn: Bool, log: @escaping @Sendable (String) -> Void = { print($0) }) {
        (self.source, self.models, self.describer, self.ingest) = (source, models, describer, ingest)
        (self.ownerEmail, self.speciesOn, self.log) = (ownerEmail, speciesOn, log)
    }

    func process(_ asset: PHAsset) async -> PhotoOutcome {
        await process(AssetInfo(asset))
    }

    /// Problems that stop every photo: empty when ready. Check once at sync start and show the reasons.
    /// A photo that is stored without faces, species or description is never fixed (no phone backfill exists), so
    /// `process` fails such a photo before any send, and a later sync tries it again.
    func availability() async -> [String] {
        var problems = await models.availability(species: speciesOn)
        if let reason = describer.unavailableReason() { problems.append(reason) }
        return problems
    }

    func process(_ info: AssetInfo) async -> PhotoOutcome {
        let problems = await availability()
        if !problems.isEmpty { return .failed(problems.joined(separator: ", ")) }
        let id = photoId(forLocalIdentifier: info.localIdentifier)
        let folder = FileManager.default.temporaryDirectory.appendingPathComponent("pixdex-\(UUID().uuidString)")
        do { try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true) } catch {
            return .failed("temp folder")
        }
        defer { try? FileManager.default.removeItem(at: folder) }

        let original: OriginalFile
        do {
            original = try await source.writeOriginal(of: info, into: folder)
        } catch PhotoSourceError.cloudOnly {
            return .skippedCloudOnly
        } catch {
            return .failed("read original: \(error)")
        }

        let hash: String
        do { hash = try sha256Hex(of: original.url) } catch { return .failed("hash") }

        do {
            if try await ingest.known([hash]).contains(hash) { return .skippedKnown(id: id) }
        } catch IngestError.unauthorized {
            return .unauthorized
        } catch {
            return .failed("check-hashes: \(error)")
        }

        // Decode the original. Some originals (very large TIFF or RAW) do not decode: use the picture Photos shows.
        var rendered: Data?
        var picture = ImageDecode.upright(url: original.url, maxSide: Self.pictureSide)
        if picture == nil, let shown = await source.rendered(info, maxSide: Self.pictureSide) {
            rendered = shown
            picture = ImageDecode.upright(data: shown, maxSide: Self.pictureSide)
        }
        guard let picture else { return .failed("cannot decode") }
        let thumbnail = makeThumbnail(picture)
        guard !thumbnail.isEmpty else { return .failed("thumbnail") }

        var metadata = FileMetadata(url: original.url)
        if rendered != nil { metadata = FileMetadata() }
        let size = (try? FileManager.default.attributesOfItem(atPath: original.url.path)[.size] as? Int) ?? nil

        // Faces, on a 1280 px upright picture.
        var faceList: [FacePayload]?
        do {
            let faceImage = rendered.flatMap { ImageDecode.upright(data: $0, maxSide: Self.faceSide) }
                ?? ImageDecode.upright(url: original.url, maxSide: Self.faceSide) ?? picture
            let found = try await models.faces(in: faceImage)
            faceList = Self.payloads(found, width: faceImage.width, height: faceImage.height)
        } catch let error as ModelError {
            return .failed(error.localizedDescription)
        } catch {
            log("faces failed: \(error.localizedDescription)")
        }

        var detection: SpeciesDetection?
        if speciesOn {
            do {
                let region = speciesRegion(latitude: info.latitude, longitude: info.longitude)
                detection = try await models.species(in: picture, region: region)
            } catch let error as ModelError {
                return .failed(error.localizedDescription)
            } catch {
                log("species failed: \(error.localizedDescription)")
            }
        }

        var described: PhotoDescription?
        do { described = try await describer.describe(picture) } catch {
            log("description failed: \(error.localizedDescription)")
        }

        var payload = PhotoPayload(id: id, ownerEmail: ownerEmail, contentHash: hash, path: "ph://\(info.localIdentifier)",
                                   filename: original.filename, modelProvider: described == nil ? "none" : "apple",
                                   modelName: described == nil ? "none" : "foundation-models")
        payload.dateTime = metadata.dateTime
        payload.width = metadata.width ?? info.pixelWidth
        payload.height = metadata.height ?? info.pixelHeight
        payload.format = metadata.format
        payload.fileSize = size
        payload.album = albumName(for: info.creationDate)
        (payload.cameraMake, payload.cameraModel, payload.lensModel) = (metadata.cameraMake, metadata.cameraModel, metadata.lensModel)
        (payload.focalLength, payload.fNumber, payload.exposureTime, payload.iso) =
            (metadata.focalLength, metadata.fNumber, metadata.exposureTime, metadata.iso)
        (payload.latitude, payload.longitude) = (metadata.latitude ?? info.latitude, metadata.longitude ?? info.longitude)
        var score: Double?
        var caption: String?
        if let d = described {
            payload.subjects = d.subjects
            payload.colors = d.colors
            payload.patterns = d.patterns
            payload.tags = d.tags
            payload.season = d.season.isEmpty ? nil : d.season
            payload.environment = d.environment.isEmpty ? nil : d.environment
            payload.description = d.description
            payload.hasWatermark = d.watermark
            score = Double(min(max(d.score, 1), 10))
            let title = String(d.caption.trimmingCharacters(in: .whitespacesAndNewlines).prefix(80))
            caption = title.isEmpty ? nil : title
            payload.aestheticScore = score
            payload.shortCaption = caption
        }
        if let detection {
            // Without a description there are no subjects: the guard is then strict (0.9 for a whole-frame answer).
            let subjects = described.map { $0.subjects + $0.tags } ?? []
            let kept = guardSpecies(detection, subjects: subjects)
            payload.species = kept.map { decideSpecies($0, subjects: nil) } ?? []
            payload.speciesModel = detection.model
        }

        do {
            try await ingest.thumbnail(hash: hash, jpeg: thumbnail)
            try await ingest.photo(payload)
        } catch IngestError.unauthorized {
            return .unauthorized
        } catch {
            return .failed("send photo: \(error)")
        }

        // The photo row exists now. These sends are optional, but a 401 must reach the sync engine.
        do {
            if let faceList { try await ingest.faces(contentHash: hash, model: Self.faceModel, faceList) }
            if score != nil || caption != nil { try await ingest.rating(contentHash: hash, score: score, shortCaption: caption) }
        } catch IngestError.unauthorized {
            return .unauthorized
        } catch {
            log("send faces or rating failed: \(error)")
        }
        return .sent(id: id)
    }

    /// Box values are fractions of the upright picture. The largest 10 faces go first, as in the agent.
    static func payloads(_ faces: [Face], width: Int, height: Int) -> [FacePayload] {
        func clamp(_ v: Float, _ side: Int) -> Double { min(max(Double(v) / Double(side), 0), 1) }
        return faces.map { face -> FacePayload in
            let x1 = clamp(face.bbox[0], width), y1 = clamp(face.bbox[1], height)
            let x2 = clamp(face.bbox[2], width), y2 = clamp(face.bbox[3], height)
            let bytes = face.embedding.withUnsafeBufferPointer { Data(buffer: $0) }
            return FacePayload(bbox: .init(x: x1, y: y1, w: x2 - x1, h: y2 - y1), detScore: Double(face.detScore),
                               embedding: bytes.base64EncodedString(), known: nil)
        }
        .sorted { $0.bbox.w * $0.bbox.h > $1.bbox.w * $1.bbox.h }
        .prefix(IngestClient.maxFacesPerPhoto)
        .map { $0 }
    }
}
