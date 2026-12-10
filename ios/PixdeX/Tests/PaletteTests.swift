import CoreGraphics
import ImageIO
import UniformTypeIdentifiers
import XCTest
@testable import PixdeX

/// The Swift copy must give the same palette as shared/colors.ts for each golden case.
final class PaletteTests: XCTestCase {
    private struct Golden: Decodable {
        struct Expected: Decodable { var name: String; var share: Int; var hex: String }
        struct Case: Decodable { var name: String; var width: Int; var height: Int; var rgb: [UInt8]; var expected: [Expected] }
        var cases: [Case]
    }

    private func golden() throws -> Golden {
        let url = try XCTUnwrap(Bundle(for: Self.self).url(forResource: "colors.golden", withExtension: "json"))
        return try JSONDecoder().decode(Golden.self, from: Data(contentsOf: url))
    }

    func testGoldenCases() throws {
        let cases = try golden().cases
        XCTAssertFalse(cases.isEmpty)
        for c in cases {
            let got = Palette.fromRgb(c.rgb, width: c.width, height: c.height)
            let want = c.expected.map { Palette.Color(name: $0.name, hex: $0.hex, share: $0.share) }
            XCTAssertEqual(got, want, c.name)
        }
    }

    func testEmptyImage() {
        XCTAssertEqual(Palette.fromRgb([], width: 0, height: 0), [])
    }

    func testThumbnailPayloadUsesLowercaseNames() throws {
        let space = CGColorSpace(name: CGColorSpace.sRGB)!
        let context = try XCTUnwrap(CGContext(data: nil, width: 40, height: 40, bitsPerComponent: 8, bytesPerRow: 0,
                                              space: space, bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue))
        context.setFillColor(CGColor(srgbRed: 0.86, green: 0.12, blue: 0.12, alpha: 1))
        context.fill(CGRect(x: 0, y: 0, width: 40, height: 40))
        let jpeg = makeThumbnail(try XCTUnwrap(context.makeImage()))
        let payload = try XCTUnwrap(Palette.payload(thumbnailJpeg: jpeg))
        XCTAssertEqual(payload.version, 1)
        XCTAssertEqual(payload.colors.map(\.name), ["red"])
        XCTAssertEqual(payload.colors.first?.share, 100)
    }

    func testBadJpegGivesNil() {
        XCTAssertNil(Palette.payload(thumbnailJpeg: Data([1, 2, 3])))
    }
}
