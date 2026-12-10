import CoreGraphics
import Foundation
import Photos

/// The ingest calls that the pipeline makes. `IngestClient` is the real one. Tests use a fake.
protocol IngestSending: Sendable {
    func check(_ hashes: [String], facesModel: String) async throws -> HashCheck
    func photo(_ p: PhotoPayload) async throws
    func thumbnail(hash: String, jpeg: Data) async throws
    func faces(contentHash: String, model: String, _ f: [FacePayload]) async throws -> [String?]
    func faceCrop(faceId: String, jpeg: Data) async throws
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

/// The album name rule: "iPhone YYYY" from the photo date in local time. Change only this function.
func albumName(for date: Date?, calendar: Calendar = .current) -> String {
    guard let date else { return "iPhone unknown" }
    return String(format: "iPhone %04d", calendar.component(.year, from: date))
}

/// Reads one asset, hashes the original, and sends the thumbnail, photo and faces. One new photo costs 4 requests
/// (check-hashes, thumbnail, photo, faces). Species, score and short caption go inside the photo request.
///
/// Order: read the original (never from iCloud), hash, check-hashes, decode (with the `rendered` fallback),
/// thumbnail, faces, species, description, then send. Before all of this, `availability()` must be empty: a missing
/// or unloadable model, or an unavailable description, fails the photo before any send, so a later sync retries it.
/// A species or description call that throws on one photo is logged and the photo goes on. A failed read, hash,
/// decode, thumbnail, photo send, face scan or faces send fails the photo, so it is not done.
/// A known hash stops at check-hashes, unless the Worker says that its faces are pending (a past run stored the photo
/// but not its faces): then only the faces are scanned and sent. The thumbnail goes before the photo row.
struct PhotoPipeline: Sendable {
    static let faceModel = "buffalo_l"
    static let faceSide = 1280
    /// The longest side of the picture that face crops are cut from. Larger than `faceSide`: a small face needs pixels.
    static let cropSide = 4096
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
    /// A photo that is stored without species or description is never fixed (only faces have a repair), so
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

        let check: HashCheck
        do {
            check = try await ingest.check([hash], facesModel: Self.faceModel)
        } catch IngestError.unauthorized {
            return .unauthorized
        } catch {
            return .failed("check-hashes: \(error)")
        }

        if check.known.contains(hash) && !check.facesPending.contains(hash) { return .skippedKnown(id: id) }

        // Decode the original. Some originals (very large TIFF or RAW) do not decode: use the picture Photos shows.
        var rendered: Data?
        var picture = ImageDecode.upright(url: original.url, maxSide: Self.pictureSide)
        if picture == nil, let shown = await source.rendered(info, maxSide: Self.pictureSide) {
            rendered = shown
            picture = ImageDecode.upright(data: shown, maxSide: Self.pictureSide)
        }
        guard let picture else { return .failed("cannot decode") }
        if check.known.contains(hash) {
            // Repair: the photo row exists, its faces do not.
            let faceList: [FacePayload]
            do { faceList = try await scanFaces(original: original.url, rendered: rendered, picture: picture) } catch {
                return .failed("faces: \(error.localizedDescription)")
            }
            return await sendFaces(faceList, hash: hash, id: id, original: original.url, rendered: rendered)
        }
        let thumbnail = makeThumbnail(picture)
        guard !thumbnail.isEmpty else { return .failed("thumbnail") }

        var metadata = FileMetadata(url: original.url)
        if rendered != nil { metadata = FileMetadata() }
        let size = (try? FileManager.default.attributesOfItem(atPath: original.url.path)[.size] as? Int) ?? nil

        // Faces, on a 1280 px upright picture. A throw on one photo still sends the photo, but the photo is not
        // done: the next run finds its faces pending.
        var faceList: [FacePayload]?
        var faceFailure: String?
        do {
            faceList = try await scanFaces(original: original.url, rendered: rendered, picture: picture)
        } catch let error as ModelError {
            return .failed(error.localizedDescription)
        } catch {
            faceFailure = "faces: \(error.localizedDescription)"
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
        payload.palette = Palette.payload(thumbnailJpeg: thumbnail)
        (payload.cameraMake, payload.cameraModel, payload.lensModel) = (metadata.cameraMake, metadata.cameraModel, metadata.lensModel)
        (payload.focalLength, payload.fNumber, payload.exposureTime, payload.iso) =
            (metadata.focalLength, metadata.fNumber, metadata.exposureTime, metadata.iso)
        (payload.latitude, payload.longitude) = (metadata.latitude ?? info.latitude, metadata.longitude ?? info.longitude)
        if let d = described {
            payload.subjects = d.subjects
            payload.colors = d.colors
            payload.patterns = d.patterns
            payload.tags = d.tags
            payload.season = d.season.isEmpty ? nil : d.season
            payload.environment = d.environment.isEmpty ? nil : d.environment
            payload.description = d.description
            payload.hasWatermark = d.watermark
            payload.aestheticScore = Double(min(max(d.score, 1), 10))
            let title = String(d.caption.trimmingCharacters(in: .whitespacesAndNewlines).prefix(80))
            payload.shortCaption = title.isEmpty ? nil : title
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

        // The photo row exists now. The photo is done only when its faces are stored too.
        guard let faceList else { return .failed(faceFailure ?? "faces") }
        return await sendFaces(faceList, hash: hash, id: id, original: original.url, rendered: rendered)
    }

    /// Faces on a 1280 px upright picture, as payloads.
    private func scanFaces(original: URL, rendered: Data?, picture: CGImage) async throws -> [FacePayload] {
        let faceImage = rendered.flatMap { ImageDecode.upright(data: $0, maxSide: Self.faceSide) }
            ?? ImageDecode.upright(url: original, maxSide: Self.faceSide) ?? picture
        let found = try await models.faces(in: faceImage)
        return Self.payloads(found, width: faceImage.width, height: faceImage.height)
    }

    /// Sends the faces (an empty list records "scanned, no faces"), then one sharp crop for each stored face, cut from
    /// the upright original (up to `cropSide` px), not from the 400 px thumbnail. A 401 must reach the sync engine. Any
    /// other faces error fails the photo, and the next run sends the faces again. A crop error is only logged: the
    /// site then cuts that face from the thumbnail.
    private func sendFaces(_ faceList: [FacePayload], hash: String, id: String, original: URL, rendered: Data?) async -> PhotoOutcome {
        let ids: [String?]
        do {
            ids = try await ingest.faces(contentHash: hash, model: Self.faceModel, faceList)
        } catch IngestError.unauthorized {
            return .unauthorized
        } catch {
            return .failed("send faces: \(error)")
        }
        let pairs = zip(faceList, ids).compactMap { face, faceId in faceId.map { (face.bbox, $0) } }
        guard !pairs.isEmpty else { return .sent(id: id) }
        let big = rendered.flatMap { ImageDecode.upright(data: $0, maxSide: Self.cropSide) }
            ?? ImageDecode.upright(url: original, maxSide: Self.cropSide)
        guard let big else { log("face crops skipped: cannot decode"); return .sent(id: id) }
        for (box, faceId) in pairs {
            let jpeg = makeFaceCrop(big, x: box.x, y: box.y, w: box.w, h: box.h)
            guard !jpeg.isEmpty else { continue }
            do { try await ingest.faceCrop(faceId: faceId, jpeg: jpeg) } catch IngestError.unauthorized {
                return .unauthorized
            } catch {
                log("face crop failed: \(error)")
            }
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
