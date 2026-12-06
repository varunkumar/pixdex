import CoreGraphics
import ImageIO
import XCTest
@testable import PixdeX

final class FaceCropTests: XCTestCase {
    private func image(_ w: Int, _ h: Int) -> CGImage {
        let ctx = CGContext(data: nil, width: w, height: h, bitsPerComponent: 8, bytesPerRow: 0,
                            space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)!
        ctx.setFillColor(CGColor(red: 0.5, green: 0.5, blue: 0.5, alpha: 1))
        ctx.fill(CGRect(x: 0, y: 0, width: w, height: h))
        return ctx.makeImage()!
    }

    private func size(_ data: Data) -> (Int, Int)? {
        guard let src = CGImageSourceCreateWithData(data as CFData, nil),
              let img = CGImageSourceCreateImageAtIndex(src, 0, nil) else { return nil }
        return (img.width, img.height)
    }

    func testACropIsSquareAndAtMost192Pixels() throws {
        let data = makeFaceCrop(image(4000, 3000), x: 0.4, y: 0.3, w: 0.2, h: 0.2)
        let (w, h) = try XCTUnwrap(size(data))
        XCTAssertEqual(w, h)
        XCTAssertLessThanOrEqual(w, 192)
    }

    func testACropAtTheEdgeStaysInsideTheImage() throws {
        let data = makeFaceCrop(image(1000, 800), x: 0.95, y: 0.95, w: 0.1, h: 0.1)
        XCTAssertNotNil(size(data))
    }
}
