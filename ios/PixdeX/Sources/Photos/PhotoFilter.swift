import Foundation
import Photos

extension SourceFilter {
    /// The fetch options: images only, no hidden assets, newest first. A year keeps one calendar year.
    func fetchOptions(since: Date? = nil, calendar: Calendar = .current) -> PHFetchOptions {
        var clauses = [NSPredicate(format: "mediaType == %d", PHAssetMediaType.image.rawValue)]
        switch self {
        case .favourites:
            clauses.append(NSPredicate(format: "favorite == YES"))
        case .year(let year):
            if let start = calendar.date(from: DateComponents(year: year, month: 1, day: 1)),
               let end = calendar.date(from: DateComponents(year: year + 1, month: 1, day: 1)) {
                clauses.append(NSPredicate(format: "creationDate >= %@ AND creationDate < %@", start as NSDate, end as NSDate))
            }
        case .album, .all:
            break
        }
        // The modification date changes when a photo is added, edited or favourited. The creation date does not.
        if let since { clauses.append(NSPredicate(format: "modificationDate >= %@", since as NSDate)) }
        let options = PHFetchOptions()
        options.predicate = NSCompoundPredicate(andPredicateWithSubpredicates: clauses)
        options.sortDescriptors = [NSSortDescriptor(key: "creationDate", ascending: false)]
        options.includeHiddenAssets = false
        return options
    }

    /// The assets for this filter. `since` keeps only photos that changed on or after that date. An album that no longer exists gives an empty result.
    func fetch(since: Date? = nil) -> PHFetchResult<PHAsset> {
        let options = fetchOptions(since: since)
        if case .album(let id) = self {
            guard let album = PHAssetCollection.fetchAssetCollections(withLocalIdentifiers: [id], options: nil).firstObject else {
                return PHAsset.fetchAssets(withLocalIdentifiers: [], options: nil)
            }
            return PHAsset.fetchAssets(in: album, options: options)
        }
        return PHAsset.fetchAssets(with: options)
    }
}
