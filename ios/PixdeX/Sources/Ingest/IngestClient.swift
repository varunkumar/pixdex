import Foundation

enum IngestError: Error, Equatable {
    case unauthorized
    case server(Int)
    case payloadTooLarge
    /// Transport failure. Holds only the URLError code, never a URL, token or body.
    case network(String)
}

/// One animal in a photo. `box` is [x0, y0, x1, y1] as fractions of the image.
struct SpeciesEntry: Codable, Equatable {
    var common: String
    var scientific: String
    var score: Double
    var box: [Double]?
}

/// One dominant color, as `paletteColorSchema` in worker/src/db/colors.ts: a lowercase name, `#RRGGBB`, a whole percent.
struct PaletteEntry: Codable, Equatable {
    var name: String
    var hex: String
    var share: Int
}

struct PalettePayload: Codable, Equatable {
    var version: Int
    var colors: [PaletteEntry]
}

/// Body of `POST /ingest/photo`. Names match `ingestPhotoSchema` in `worker/src/db/photos.ts`.
struct PhotoPayload: Codable, Equatable {
    var id: String
    var ownerEmail: String
    var contentHash: String
    var source: String = "iphone"
    var path: String?
    var filename: String
    var dateTime: String?
    var width: Int?
    var height: Int?
    var format: String?
    var fileSize: Int?
    var subjects: [String] = []
    var colors: [String] = []
    var patterns: [String] = []
    var tags: [String] = []
    var season: String?
    var environment: String?
    var album: String?
    var description: String = ""
    var suggestedCaption: String = ""
    var suggestedHashtags: [String] = []
    var modelProvider: String
    var modelName: String
    var hasWatermark: Bool?
    var aestheticScore: Double?
    var shortCaption: String?
    var species: [SpeciesEntry]?
    var speciesModel: String?
    var place: String?
    var cameraMake: String?
    var cameraModel: String?
    var lensModel: String?
    var focalLength: Double?
    var fNumber: Double?
    var exposureTime: Double?
    var iso: Int?
    var latitude: Double?
    var longitude: Double?
    var palette: PalettePayload?
}

/// One face. `embedding` is base64. Values 0...1 as in the Worker's `faceSchema`.
struct FacePayload: Codable, Equatable {
    struct Box: Codable, Equatable { var x, y, w, h: Double }
    struct Known: Codable, Equatable { var id: String; var score: Double }
    var bbox: Box
    var detScore: Double
    var embedding: String
    var known: Known?
}

/// Body of `POST /ingest/faces`.
struct FacesRequest: Codable, Equatable {
    var contentHash: String
    var model: String
    var faces: [FacePayload]
}

struct SpeciesItem: Codable, Equatable {
    var contentHash: String
    var species: [SpeciesEntry]
}

/// Reply of `check-hashes` with `facesModel`.
struct HashCheck: Equatable {
    var known: Set<String> = []
    var facesPending: Set<String> = []
}

struct PlaceItem: Codable, Equatable {
    var contentHash: String
    var place: String
}

/// Calls the six ingest routes that the phone token may use. Sends the token from the Keychain on each call.
/// No retries: the sync engine decides what to do with an error.
actor IngestClient {
    static let hashesPerRequest = 100
    static let batchPerRequest = 100
    static let maxThumbnailBytes = 2 * 1024 * 1024
    static let maxFacesPerPhoto = 10

    private let base: URL
    private let session: URLSession

    init(base: URL, session: URLSession) {
        self.base = base
        self.session = session
    }

    /// Hashes that the Worker already holds, and the known iPhone photos that still need faces with `facesModel` (a
    /// past run stored the photo but not its faces). One request for each 100 hashes.
    func check(_ hashes: [String], facesModel: String) async throws -> HashCheck {
        struct Reply: Decodable { var known: [String]; var facesPending: [String]? }
        var out = HashCheck()
        for start in stride(from: 0, to: hashes.count, by: Self.hashesPerRequest) {
            let chunk = Array(hashes[start..<min(start + Self.hashesPerRequest, hashes.count)])
            let data = try await send("POST", "/ingest/check-hashes", json: ["hashes": chunk, "facesModel": facesModel])
            guard let reply = try? JSONDecoder().decode(Reply.self, from: data) else { throw IngestError.server(200) }
            out.known.formUnion(reply.known)
            out.facesPending.formUnion(reply.facesPending ?? [])
        }
        return out
    }

    func photo(_ p: PhotoPayload) async throws {
        _ = try await send("POST", "/ingest/photo", body: JSONEncoder().encode(p))
    }

    func thumbnail(hash: String, jpeg: Data) async throws {
        guard jpeg.count <= Self.maxThumbnailBytes else { throw IngestError.payloadTooLarge }
        guard let safe = hash.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed) else {
            throw IngestError.server(400)
        }
        _ = try await send("PUT", "/ingest/thumbnail/\(safe)", body: jpeg, contentType: "image/jpeg")
    }

    /// Sends at most 10 faces: the first 10 in the order given.
    /// Returns the Worker's id of each sent face (null for a duplicate), in the order sent, so crops can follow.
    @discardableResult
    func faces(contentHash: String, model: String, _ f: [FacePayload]) async throws -> [String?] {
        struct Reply: Decodable { var faceIds: [String?]? }
        let body = FacesRequest(contentHash: contentHash, model: model, faces: Array(f.prefix(Self.maxFacesPerPhoto)))
        let data = try await send("POST", "/ingest/faces", body: JSONEncoder().encode(body))
        return (try? JSONDecoder().decode(Reply.self, from: data))?.faceIds ?? []
    }

    /// The sharp square crop of one face (a JPEG of at most 192 px). One request for each face.
    func faceCrop(faceId: String, jpeg: Data) async throws {
        guard jpeg.count <= Self.maxThumbnailBytes else { throw IngestError.payloadTooLarge }
        guard let safe = faceId.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed) else {
            throw IngestError.server(400)
        }
        _ = try await send("PUT", "/ingest/faces/\(safe)/crop", body: jpeg, contentType: "image/jpeg")
    }

    /// An empty species list records "scanned, nothing found". Sent in requests of at most 100 photos.
    func species(model: String, _ items: [SpeciesItem]) async throws {
        struct Body: Encodable { var model: String; var photos: [SpeciesItem] }
        for chunk in chunks(items) {
            _ = try await send("POST", "/ingest/species", body: JSONEncoder().encode(Body(model: model, photos: chunk)))
        }
    }

    /// Sets "Town, CC" on indexed photos. Sent in requests of at most 100 photos.
    func places(_ items: [PlaceItem]) async throws {
        struct Body: Encodable { var photos: [PlaceItem] }
        for chunk in chunks(items) {
            _ = try await send("POST", "/ingest/places", body: JSONEncoder().encode(Body(photos: chunk)))
        }
    }

    private func chunks<T>(_ items: [T]) -> [[T]] {
        stride(from: 0, to: items.count, by: Self.batchPerRequest).map {
            Array(items[$0..<min($0 + Self.batchPerRequest, items.count)])
        }
    }

    private func send(_ method: String, _ path: String, json: [String: Any]) async throws -> Data {
        let body = try JSONSerialization.data(withJSONObject: json)
        return try await send(method, path, body: body)
    }

    private func send(_ method: String, _ path: String, body: Data, contentType: String = "application/json") async throws -> Data {
        // The token is read here for this one request and is never stored.
        guard let token = Keychain.token(), !token.isEmpty else { throw IngestError.unauthorized }
        var request = URLRequest(url: base.appendingPathComponent(path))
        request.httpMethod = method
        request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        request.setValue(contentType, forHTTPHeaderField: "Content-Type")
        request.httpBody = body
        let data: Data
        let response: URLResponse
        do {
            (data, response) = try await session.data(for: request)
        } catch let error as URLError {
            throw IngestError.network("URLError \(error.code.rawValue)")
        }
        guard let http = response as? HTTPURLResponse else { throw IngestError.server(0) }
        switch http.statusCode {
        case 200..<300: return data
        case 401: throw IngestError.unauthorized
        case 413: throw IngestError.payloadTooLarge
        default: throw IngestError.server(http.statusCode)
        }
    }
}
