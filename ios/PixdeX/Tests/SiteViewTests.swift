import WebKit
import XCTest
@testable import PixdeX

@MainActor
final class SiteViewTests: XCTestCase {
    func testUserAgentEndsWithAppToken() async throws {
        let handler = OriginalSchemeHandler(lookup: FakeLookup([:]), provider: FakeProvider())
        let webView = WKWebView(frame: .zero, configuration: SiteWebView.makeConfiguration(handler: handler))
        webView.loadHTMLString("<html></html>", baseURL: nil)
        try await Task.sleep(nanoseconds: 300_000_000)
        let agent = try await webView.evaluateJavaScript("navigator.userAgent") as? String
        XCTAssertTrue(try XCTUnwrap(agent).hasSuffix("PixdeXApp/1"), agent ?? "")
    }

    func testNavigationPolicy() {
        let site = URL(string: "https://photos.example.test")!
        func decide(_ text: String, main: Bool = true) -> NavigationDecision {
            NavigationPolicy.decide(url: URL(string: text)!, siteURL: site, isMainFrame: main)
        }
        XCTAssertEqual(decide("https://photos.example.test/albums"), .allow)
        XCTAssertEqual(decide("pixdex-original://abc"), .allow)
        XCTAssertEqual(decide("https://other.example/x"), .external)
        XCTAssertEqual(decide("https://other.example/x", main: false), .allow)
        XCTAssertEqual(decide("http://photos.example.test.evil.test/"), .external)
        XCTAssertEqual(decide("javascript:alert(1)"), .cancel)
        XCTAssertEqual(decide("file:///etc/passwd"), .cancel)
    }

    func testPhotoLinkUsesSitePhotoRoute() {
        let site = URL(string: "https://photos.example.test")!
        XCTAssertEqual(SiteRoutes.photoURL(id: "abc-1", siteURL: site).absoluteString, "https://photos.example.test/photos/abc-1")
    }
}
