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

final class AuthFakeStore: SessionStore, @unchecked Sendable {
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

    func testOnlyDecodableTokenWithoutExpGets24Hours() throws {
        XCTAssertNil(SessionCookie.make(token: "not-a-jwt", host: "photos.example.test", now: now))
        let noExp = try XCTUnwrap(SessionCookie.make(token: fakeJWT(exp: nil), host: "photos.example.test", now: now))
        XCTAssertEqual(noExp.expiresDate, now.addingTimeInterval(24 * 3600))
    }

    func testExpiredTokenIsRefused() {
        XCTAssertNil(SessionCookie.make(token: fakeJWT(exp: Int(now.timeIntervalSince1970) - 10),
                                        host: "photos.example.test", now: now))
    }

    func makeAuth(_ store: AuthFakeStore, run: @escaping (URL) async throws -> URL) -> AuthSession {
        AuthSession(siteURL: { self.site }, store: store, run: run, makeState: { "abcdEFGH1234_-xyz0123456789" })
    }
    let state = "abcdEFGH1234_-xyz0123456789"

    func testSignInSendsStateAndSetsCookieFromCallback() async throws {
        let store = AuthFakeStore()
        let jwt = fakeJWT(exp: Int(Date().timeIntervalSince1970) + 3600)
        var opened: URL?
        let auth = makeAuth(store) { url in
            opened = url
            return URL(string: "pixdex://auth?token=\(jwt)&state=\(self.state)")!
        }
        let result = try await auth.signIn()
        XCTAssertEqual(result, .signedIn)
        XCTAssertEqual(opened, URL(string: "https://photos.example.test/app/auth?state=\(state)"))
        XCTAssertEqual(store.cookies.first?.value, jwt)
        let signedIn = await auth.hasSession()
        XCTAssertTrue(signedIn)
    }

    func testWrongOrMissingStateIsRefused() async {
        let jwt = fakeJWT(exp: Int(Date().timeIntervalSince1970) + 3600)
        for callback in ["pixdex://auth?token=\(jwt)&state=otherotherother1234", "pixdex://auth?token=\(jwt)"] {
            let store = AuthFakeStore()
            let auth = makeAuth(store) { _ in URL(string: callback)! }
            do {
                _ = try await auth.signIn()
                XCTFail("expected a throw")
            } catch {
                XCTAssertEqual(error as? AuthError, .badCallback)
            }
            XCTAssertTrue(store.cookies.isEmpty)
        }
    }

    func testCancelIsQuiet() async throws {
        let store = AuthFakeStore()
        let auth = makeAuth(store) { _ in throw ASWebAuthenticationSessionError(.canceledLogin) }
        let result = try await auth.signIn()
        XCTAssertEqual(result, .cancelled)
        XCTAssertTrue(store.cookies.isEmpty)
    }

    func testWrongCallbackThrowsAndSetsNothing() async {
        let store = AuthFakeStore()
        let auth = makeAuth(store) { _ in URL(string: "pixdex://photo/abc")! }
        do {
            _ = try await auth.signIn()
            XCTFail("expected a throw")
        } catch {
            XCTAssertEqual(error as? AuthError, .badCallback)
        }
        XCTAssertTrue(store.cookies.isEmpty)
    }

    func testUndecodableAndExpiredTokensAreRefused() async {
        for token in ["x", fakeJWT(exp: 1)] {
            let store = AuthFakeStore()
            let auth = makeAuth(store) { _ in URL(string: "pixdex://auth?token=\(token)&state=\(self.state)")! }
            do {
                _ = try await auth.signIn()
                XCTFail("expected a throw")
            } catch {
                XCTAssertEqual(error as? AuthError, .badToken)
            }
            XCTAssertTrue(store.cookies.isEmpty)
        }
    }

    func testGeneratedStateMatchesTheRoutePattern() {
        let value = AuthSession.randomState()
        XCTAssertNotNil(value.range(of: "^[A-Za-z0-9_-]{16,64}$", options: .regularExpression))
        XCTAssertNotEqual(value, AuthSession.randomState())
    }

    func testExpiredCookieIsNoSession() async {
        let store = AuthFakeStore()
        let old = HTTPCookie(properties: [.name: "CF_Authorization", .value: "v", .domain: "photos.example.test", .path: "/",
                                          .expires: now.addingTimeInterval(-60)])!
        store.cookies = [old]
        let auth = AuthSession(siteURL: { self.site }, store: store, run: { _ in throw AuthError.badCallback }, now: { self.now })
        let signedIn = await auth.hasSession()
        XCTAssertFalse(signedIn)
    }

    func testHostMatchIsOnDotBoundary() {
        XCTAssertTrue(HostMatch.applies(domain: "photos.example.test", to: "photos.example.test"))
        XCTAssertTrue(HostMatch.applies(domain: ".photos.example.test", to: "photos.example.test"))
        XCTAssertTrue(HostMatch.applies(domain: "example.test", to: "photos.example.test"))
        XCTAssertFalse(HostMatch.applies(domain: "xphotos.example.test", to: "photos.example.test"))
        XCTAssertFalse(HostMatch.applies(domain: "hotos.example.test", to: "photos.example.test"))
        XCTAssertFalse(HostMatch.applies(domain: "other.test", to: "photos.example.test"))
    }

    func testSignOutClearsHost() async {
        let store = AuthFakeStore()
        let auth = makeAuth(store) { _ in throw AuthError.badCallback }
        await auth.signOut()
        XCTAssertEqual(store.clearedHost, "photos.example.test")
    }
}
