import AuthenticationServices
import XCTest
@testable import PixdeX

private func fakeJWT(exp: Int?) -> String {
    func b64(_ object: [String: Any]) -> String {
        let data = try! JSONSerialization.data(withJSONObject: object)
        return data.base64EncodedString().replacingOccurrences(of: "+", with: "-")
            .replacingOccurrences(of: "/", with: "_").replacingOccurrences(of: "=", with: "")
    }
    var claims: [String: Any] = ["email": "a@example.com"]
    if let exp { claims["exp"] = exp }
    return "\(b64(["alg": "none"])).\(b64(claims)).sig"
}

private final class FakeStore: SessionStore, @unchecked Sendable {
    var cookies: [HTTPCookie] = []
    var clearedHost: String?
    func set(_ cookie: HTTPCookie) async { cookies.append(cookie) }
    func allCookies() async -> [HTTPCookie] { cookies }
    func removeSession(host: String) async { cookies.removeAll(); clearedHost = host }
}

@MainActor
final class AuthSessionTests: XCTestCase {
    let site = URL(string: "https://photos.example.test")!
    let now = Date(timeIntervalSince1970: 1_800_000_000)

    func testCookieFlagsAndExpiryFromJWT() throws {
        let exp = Int(now.timeIntervalSince1970) + 3600
        let cookie = try XCTUnwrap(SessionCookie.make(token: fakeJWT(exp: exp), host: "photos.example.test", now: now))
        XCTAssertEqual(cookie.name, "CF_Authorization")
        XCTAssertEqual(cookie.domain, "photos.example.test")
        XCTAssertEqual(cookie.path, "/")
        XCTAssertTrue(cookie.isSecure)
        XCTAssertTrue(cookie.isHTTPOnly)
        XCTAssertEqual(cookie.expiresDate, Date(timeIntervalSince1970: TimeInterval(exp)))
    }

    func testUndecodableTokenGets24Hours() throws {
        let cookie = try XCTUnwrap(SessionCookie.make(token: "not-a-jwt", host: "photos.example.test", now: now))
        XCTAssertEqual(cookie.expiresDate, now.addingTimeInterval(24 * 3600))
        let noExp = try XCTUnwrap(SessionCookie.make(token: fakeJWT(exp: nil), host: "photos.example.test", now: now))
        XCTAssertEqual(noExp.expiresDate, now.addingTimeInterval(24 * 3600))
    }

    func testExpiredTokenIsRefused() {
        XCTAssertNil(SessionCookie.make(token: fakeJWT(exp: Int(now.timeIntervalSince1970) - 10),
                                        host: "photos.example.test", now: now))
    }

    func testSignInSetsCookieFromCallback() async throws {
        let store = FakeStore()
        let jwt = fakeJWT(exp: Int(Date().timeIntervalSince1970) + 3600)
        var opened: URL?
        let auth = AuthSession(siteURL: { self.site }, store: store, run: { url in
            opened = url
            return URL(string: "pixdex://auth?token=\(jwt)")!
        })
        let result = try await auth.signIn()
        XCTAssertEqual(result, .signedIn)
        XCTAssertEqual(opened, URL(string: "https://photos.example.test/app/auth"))
        XCTAssertEqual(store.cookies.first?.value, jwt)
        let signedIn = await auth.hasSession()
        XCTAssertTrue(signedIn)
    }

    func testCancelIsQuiet() async throws {
        let store = FakeStore()
        let auth = AuthSession(siteURL: { self.site }, store: store, run: { _ in
            throw ASWebAuthenticationSessionError(.canceledLogin)
        })
        let result = try await auth.signIn()
        XCTAssertEqual(result, .cancelled)
        XCTAssertTrue(store.cookies.isEmpty)
    }

    func testWrongCallbackThrowsAndSetsNothing() async {
        let store = FakeStore()
        let auth = AuthSession(siteURL: { self.site }, store: store, run: { _ in URL(string: "pixdex://photo/abc")! })
        do {
            _ = try await auth.signIn()
            XCTFail("expected a throw")
        } catch {
            XCTAssertEqual(error as? AuthError, .badCallback)
        }
        XCTAssertTrue(store.cookies.isEmpty)
    }

    func testColdLinkTokenIsValidatedThenSet() async throws {
        let store = FakeStore()
        let auth = AuthSession(siteURL: { self.site }, store: store, run: { _ in throw AuthError.badCallback })
        try await auth.complete(token: fakeJWT(exp: Int(Date().timeIntervalSince1970) + 3600))
        XCTAssertEqual(store.cookies.count, 1)
        do {
            try await auth.complete(token: fakeJWT(exp: 1))
            XCTFail("expected a throw")
        } catch {
            XCTAssertEqual(error as? AuthError, .badToken)
        }
    }

    func testSignOutClearsHost() async {
        let store = FakeStore()
        let auth = AuthSession(siteURL: { self.site }, store: store, run: { _ in throw AuthError.badCallback })
        await auth.signOut()
        XCTAssertEqual(store.clearedHost, "photos.example.test")
    }
}
