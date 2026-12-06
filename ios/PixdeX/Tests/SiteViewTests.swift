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

    func testApexAndWwwAreTheSameSite() {
        func decide(_ text: String, site: String) -> NavigationDecision {
            NavigationPolicy.decide(url: URL(string: text)!, siteURL: URL(string: site)!, isMainFrame: true,
                                    userInitiated: false, hasSession: true)
        }
        XCTAssertEqual(decide("https://www.photos.example.test/a", site: "https://photos.example.test"), .allow)
        XCTAssertEqual(decide("https://photos.example.test/a", site: "https://www.photos.example.test"), .allow)
        XCTAssertEqual(decide("https://wwwx.photos.example.test/a", site: "https://photos.example.test"), .sessionEnded)
        XCTAssertEqual(decide("https://other.example/a", site: "https://www.photos.example.test"), .sessionEnded)
    }

    func testNavigationPolicy() {
        let site = URL(string: "https://photos.example.test")!
        func decide(_ text: String, main: Bool = true, tap: Bool = false, session: Bool = true) -> NavigationDecision {
            NavigationPolicy.decide(url: URL(string: text)!, siteURL: site, isMainFrame: main, userInitiated: tap, hasSession: session)
        }
        XCTAssertEqual(decide("https://photos.example.test/albums"), .allow)
        XCTAssertEqual(decide("pixdex-original://abc"), .allow)
        XCTAssertEqual(decide("http://photos.example.test/albums"), .cancel)
        // A tap on another host opens the system browser.
        XCTAssertEqual(decide("https://other.example/x", tap: true), .external)
        XCTAssertEqual(decide("http://photos.example.test.evil.test/", tap: true), .external)
        // No tap, other host, with a session: the Access login page. The session ended.
        XCTAssertEqual(decide("https://team.cloudflareaccess.com/login"), .sessionEnded)
        XCTAssertEqual(decide("https://team.cloudflareaccess.com/login", session: false), .cancel)
        // Subframes only to the site host.
        XCTAssertEqual(decide("https://photos.example.test/x", main: false), .allow)
        XCTAssertEqual(decide("https://other.example/x", main: false), .cancel)
        XCTAssertEqual(decide("about:blank", main: false), .allow)
        for text in ["about:blank", "about:srcdoc", "data:text/html,hi", "blob:https://photos.example.test/1",
                     "file:///etc/passwd", "javascript:alert(1)"] {
            XCTAssertEqual(decide(text), .cancel, text)
        }
        XCTAssertEqual(decide("data:text/html,hi", main: false), .cancel)
    }

    func testPhotoLinkUsesSitePhotoRoute() {
        let site = URL(string: "https://photos.example.test")!
        XCTAssertEqual(SiteRoutes.photoURL(id: "abc-1", siteURL: site).absoluteString, "https://photos.example.test/photos/abc-1")
    }
}
