import XCTest
@testable import PixdeX

final class PhotoFilterTests: XCTestCase {
    func testOldStoredValuesStillDecode() throws {
        let old = Data(#"{"favourites":{}}"#.utf8)
        XCTAssertEqual(try JSONDecoder().decode(SourceFilter.self, from: old), .favourites)
        let album = try JSONEncoder().encode(SourceFilter.album("abc"))
        XCTAssertEqual(try JSONDecoder().decode(SourceFilter.self, from: album), .album("abc"))
    }

    func testNewCasesRoundTrip() throws {
        for filter in [SourceFilter.year(2024), .all] {
            let data = try JSONEncoder().encode(filter)
            XCTAssertEqual(try JSONDecoder().decode(SourceFilter.self, from: data), filter)
        }
    }

    func testFetchOptionsSortNewestFirstImagesOnlyNoHidden() {
        for filter in [SourceFilter.favourites, .album("x"), .year(2024), .all] {
            let options = filter.fetchOptions()
            XCTAssertEqual(options.sortDescriptors?.first?.key, "creationDate")
            XCTAssertEqual(options.sortDescriptors?.first?.ascending, false)
            XCTAssertFalse(options.includeHiddenAssets)
            XCTAssertTrue(options.predicate?.predicateFormat.contains("mediaType") ?? false)
        }
        XCTAssertTrue(SourceFilter.favourites.fetchOptions().predicate?.predicateFormat.contains("favorite") ?? false)
        XCTAssertTrue(SourceFilter.year(2024).fetchOptions().predicate?.predicateFormat.contains("creationDate") ?? false)
    }

    func testSinceAddsAModificationDateClause() {
        let date = Date(timeIntervalSince1970: 1_800_000_000)
        let text = SourceFilter.favourites.fetchOptions(since: date).predicate?.predicateFormat ?? ""
        XCTAssertTrue(text.contains("modificationDate"))
        XCTAssertFalse((SourceFilter.favourites.fetchOptions().predicate?.predicateFormat ?? "").contains("modificationDate"))
    }
}
