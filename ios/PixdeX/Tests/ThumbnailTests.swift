import ImageIO
import XCTest
@testable import PixdeX

final class ThumbnailTests: XCTestCase {
    func testThumbnailIs400PxJpegAndUpright() throws {
        // Stored as 800 x 400 with EXIF orientation 6 (quarter turn): shown as 400 x 800.
        let source = try XCTUnwrap(ImageDecode.upright(data: TestImages.jpeg(width: 800, height: 400, orientation: 6), maxSide: 1600))
        XCTAssertEqual(source.width, 400)
        XCTAssertEqual(source.height, 800)
        let jpeg = makeThumbnail(source)
        XCTAssertEqual(Array(jpeg.prefix(3)), [0xFF, 0xD8, 0xFF])
        let image = try XCTUnwrap(CGImageSourceCreateWithData(jpeg as CFData, nil))
        let properties = try XCTUnwrap(CGImageSourceCopyPropertiesAtIndex(image, 0, nil) as? [CFString: Any])
        // Long edge 400 (like sharp fit inside); the short edge keeps the ratio.
        XCTAssertEqual(properties[kCGImagePropertyPixelHeight] as? Int, 400)
        XCTAssertEqual(properties[kCGImagePropertyPixelWidth] as? Int, 200)
        // The pixels are already turned, so no orientation tag is left.
        XCTAssertTrue((properties[kCGImagePropertyOrientation] as? Int ?? 1) == 1)
    }

    func testSmallPictureIsNotEnlarged() throws {
        let jpeg = makeThumbnail(TestImages.cgImage(width: 120, height: 80))
        let image = try XCTUnwrap(CGImageSourceCreateWithData(jpeg as CFData, nil))
        let properties = try XCTUnwrap(CGImageSourceCopyPropertiesAtIndex(image, 0, nil) as? [CFString: Any])
        XCTAssertEqual(properties[kCGImagePropertyPixelWidth] as? Int, 120)
    }
}
