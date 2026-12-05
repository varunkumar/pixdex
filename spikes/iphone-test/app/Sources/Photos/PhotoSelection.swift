import ImageIO
import Photos

/// The three filters from the design: favourites, capture year, taken on an iPhone.
struct PhotoFilters {
    var favouritesOnly = true
    var fromYear: Int? = 2025
    var iPhoneOnly = true
}

struct PhotoSelection {
    var assets: [PHAsset] = []
    /// Photos that pass the favourite and year filters, before the camera filter.
    var candidates = 0
    /// Photos whose file could not be read, so the camera is not known.
    var unreadable = 0
}

enum PhotoLibrary {
    static func select(_ filters: PhotoFilters, progress: @escaping (Int, Int) async -> Void) async -> PhotoSelection {
        var clauses = [NSPredicate(format: "mediaType == %d", PHAssetMediaType.image.rawValue)]
        if filters.favouritesOnly { clauses.append(NSPredicate(format: "favorite == YES")) }
        if let year = filters.fromYear,
           let start = Calendar.current.date(from: DateComponents(year: year, month: 1, day: 1)) {
            clauses.append(NSPredicate(format: "creationDate >= %@", start as NSDate))
        }
        let options = PHFetchOptions()
        options.predicate = NSCompoundPredicate(andPredicateWithSubpredicates: clauses)
        options.sortDescriptors = [NSSortDescriptor(key: "creationDate", ascending: false)]
        let result = PHAsset.fetchAssets(with: options)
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
        let options = PHImageRequestOptions()
        options.isNetworkAccessAllowed = true
        options.version = .original
        return await withCheckedContinuation { continuation in
            PHImageManager.default().requestImageDataAndOrientation(for: asset, options: options) { data, _, _, _ in
                continuation.resume(returning: data)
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
