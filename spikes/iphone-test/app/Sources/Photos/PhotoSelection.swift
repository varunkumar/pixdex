import ImageIO
import Photos

/// Which photos the app takes: one source, then two optional filters.
struct PhotoFilters {
    /// "favourites", "all", or the local identifier of a user album.
    var source = PhotoFilters.favourites
    var fromYear: Int?
    var iPhoneOnly = false

    static let favourites = "favourites"
    static let all = "all"
}

struct PhotoSelection {
    var assets: [PHAsset] = []
    /// Photos that pass the source and year filters, before the camera filter.
    var candidates = 0
    /// Photos whose file could not be read, so the camera is not known.
    var unreadable = 0
}

struct UserAlbum: Identifiable, Hashable {
    let id: String
    let title: String
}

enum PhotoLibrary {
    static let albumName = "PixdeX"

    static func userAlbums() -> [UserAlbum] {
        let result = PHAssetCollection.fetchAssetCollections(with: .album, subtype: .albumRegular, options: nil)
        return (0..<result.count)
            .map { result.object(at: $0) }
            .map { UserAlbum(id: $0.localIdentifier, title: $0.localizedTitle ?? "Album") }
            .sorted { $0.title.localizedStandardCompare($1.title) == .orderedAscending }
    }

    static func createAlbum() async throws {
        try await PHPhotoLibrary.shared().performChanges {
            _ = PHAssetCollectionChangeRequest.creationRequestForAssetCollection(withTitle: albumName)
        }
    }

    static func select(_ filters: PhotoFilters, progress: @escaping (Int, Int) async -> Void) async -> PhotoSelection {
        var clauses = [NSPredicate(format: "mediaType == %d", PHAssetMediaType.image.rawValue)]
        if filters.source == PhotoFilters.favourites { clauses.append(NSPredicate(format: "favorite == YES")) }
        if let year = filters.fromYear,
           let start = Calendar.current.date(from: DateComponents(year: year, month: 1, day: 1)) {
            clauses.append(NSPredicate(format: "creationDate >= %@", start as NSDate))
        }
        let options = PHFetchOptions()
        options.predicate = NSCompoundPredicate(andPredicateWithSubpredicates: clauses)
        options.sortDescriptors = [NSSortDescriptor(key: "creationDate", ascending: false)]

        let result: PHFetchResult<PHAsset>
        if filters.source == PhotoFilters.favourites || filters.source == PhotoFilters.all {
            result = PHAsset.fetchAssets(with: options)
        } else if let album = PHAssetCollection.fetchAssetCollections(
            withLocalIdentifiers: [filters.source], options: nil).firstObject {
            result = PHAsset.fetchAssets(in: album, options: options)
        } else {
            return PhotoSelection()
        }
        let found = (0..<result.count).map { result.object(at: $0) }

        var selection = PhotoSelection(candidates: found.count)
        guard filters.iPhoneOnly else {
            selection.assets = found
            return selection
        }
        for (index, asset) in found.enumerated() {
            if let data = await originalData(asset) {
                if cameraModel(data)?.hasPrefix("iPhone") == true { selection.assets.append(asset) }
            } else {
                selection.unreadable += 1
            }
            await progress(index + 1, found.count)
        }
        return selection
    }

    /// The original file bytes. Downloads from iCloud when the phone holds only a small copy.
    static func originalData(_ asset: PHAsset) async -> Data? {
        await original(asset).data
    }

    /// The bytes and their type, or the reason why Photos gave no bytes.
    static func original(_ asset: PHAsset) async -> (data: Data?, type: String?, reason: String?) {
        let options = PHImageRequestOptions()
        options.isNetworkAccessAllowed = true
        options.version = .original
        return await withCheckedContinuation { continuation in
            PHImageManager.default().requestImageDataAndOrientation(for: asset, options: options) { data, type, _, info in
                var reason: String?
                if data == nil {
                    let error = info?[PHImageErrorKey] as? NSError
                    let inCloud = info?[PHImageResultIsInCloudKey] as? Bool ?? false
                    reason = "no file from Photos: \(error?.domain ?? "no error") \(error?.code ?? 0), in iCloud: \(inCloud)"
                }
                continuation.resume(returning: (data, type, reason))
            }
        }
    }

    /// The picture as Photos shows it, as JPEG bytes. Used when the original file cannot be decoded.
    static func rendered(_ asset: PHAsset, maxSide: Int) async -> Data? {
        let options = PHImageRequestOptions()
        options.isNetworkAccessAllowed = true
        options.deliveryMode = .highQualityFormat
        options.resizeMode = .exact
        let side = CGFloat(maxSide)
        return await withCheckedContinuation { continuation in
            PHImageManager.default().requestImage(for: asset, targetSize: CGSize(width: side, height: side),
                                                  contentMode: .aspectFit, options: options) { image, _ in
                continuation.resume(returning: image?.jpegData(compressionQuality: 0.95))
            }
        }
    }

    static func cameraModel(_ data: Data) -> String? {
        guard let source = CGImageSourceCreateWithData(data as CFData, nil),
              let properties = CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [CFString: Any],
              let tiff = properties[kCGImagePropertyTIFFDictionary] as? [CFString: Any]
        else { return nil }
        return tiff[kCGImagePropertyTIFFModel] as? String
    }
}
