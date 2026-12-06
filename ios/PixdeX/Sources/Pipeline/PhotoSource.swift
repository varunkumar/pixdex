import Foundation
import Photos

/// What the pipeline needs to know about one asset. `PHAsset` cannot be made in tests, so the pipeline works on this.
struct AssetInfo: Equatable {
    var localIdentifier: String
    var creationDate: Date?
    var latitude: Double?
    var longitude: Double?
    var pixelWidth: Int
    var pixelHeight: Int

    init(localIdentifier: String, creationDate: Date?, latitude: Double?, longitude: Double?, pixelWidth: Int, pixelHeight: Int) {
        (self.localIdentifier, self.creationDate, self.latitude, self.longitude) = (localIdentifier, creationDate, latitude, longitude)
        (self.pixelWidth, self.pixelHeight) = (pixelWidth, pixelHeight)
    }

    init(_ asset: PHAsset) {
        self.init(localIdentifier: asset.localIdentifier, creationDate: asset.creationDate,
                  latitude: asset.location?.coordinate.latitude, longitude: asset.location?.coordinate.longitude,
                  pixelWidth: asset.pixelWidth, pixelHeight: asset.pixelHeight)
    }
}

/// An original written to a temporary file. The pipeline deletes the folder after the photo.
struct OriginalFile: Equatable {
    var url: URL
    var filename: String
}

enum PhotoSourceError: Error, Equatable {
    /// The original is not on the phone (iCloud only). No download was started.
    case cloudOnly
    case failed(String)
}

/// The PhotoKit calls. Every request has `isNetworkAccessAllowed = false`: the app never downloads from iCloud.
protocol PhotoSource: Sendable {
    func writeOriginal(of asset: AssetInfo, into folder: URL) async throws -> OriginalFile
    /// The picture as Photos shows it, as JPEG, with the long edge at most `maxSide`. Nil if not on the phone.
    func rendered(_ asset: AssetInfo, maxSide: Int) async -> Data?
}

struct PhotoKitSource: PhotoSource {
    func writeOriginal(of info: AssetInfo, into folder: URL) async throws -> OriginalFile {
        guard let asset = PHAsset.fetchAssets(withLocalIdentifiers: [info.localIdentifier], options: nil).firstObject else {
            throw PhotoSourceError.failed("asset not found")
        }
        let resources = PHAssetResource.assetResources(for: asset)
        guard let resource = resources.first(where: { $0.type == .photo }) ?? resources.first(where: { $0.type == .alternatePhoto }) else {
            throw PhotoSourceError.failed("no photo resource")
        }
        let options = PHAssetResourceRequestOptions()
        options.isNetworkAccessAllowed = false
        let url = folder.appendingPathComponent("original")
        do {
            try await withCheckedThrowingContinuation { (done: CheckedContinuation<Void, Error>) in
                PHAssetResourceManager.default().writeData(for: resource, toFile: url, options: options) { error in
                    if let error { done.resume(throwing: error) } else { done.resume() }
                }
            }
        } catch {
            throw PhotoSourceError.from(error)
        }
        return OriginalFile(url: url, filename: resource.originalFilename)
    }

    func rendered(_ info: AssetInfo, maxSide: Int) async -> Data? {
        guard let asset = PHAsset.fetchAssets(withLocalIdentifiers: [info.localIdentifier], options: nil).firstObject else { return nil }
        let options = PHImageRequestOptions()
        options.isNetworkAccessAllowed = false
        options.deliveryMode = .highQualityFormat // one callback, no degraded copy first
        options.resizeMode = .exact
        let side = CGFloat(maxSide)
        return await withCheckedContinuation { continuation in
            PHImageManager.default().requestImage(for: asset, targetSize: CGSize(width: side, height: side),
                                                  contentMode: .aspectFit, options: options) { image, _ in
                continuation.resume(returning: image?.jpegData(compressionQuality: 0.95))
            }
        }
    }
}

extension PhotoSourceError {
    /// Maps a PhotoKit error to the pipeline's two cases.
    static func from(_ error: Error) -> PhotoSourceError {
        if let known = error as? PhotoSourceError { return known }
        let ns = error as NSError
        if ns.domain == PHPhotosErrorDomain,
           [PHPhotosError.networkAccessRequired.rawValue, PHPhotosError.networkError.rawValue].contains(ns.code) {
            return .cloudOnly
        }
        return .failed("\(ns.domain) \(ns.code)")
    }
}
