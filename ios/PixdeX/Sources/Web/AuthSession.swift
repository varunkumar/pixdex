import AuthenticationServices
import UIKit
import WebKit

enum SignInResult: Equatable {
    case signedIn
    /// The user closed the sign-in sheet. Not an error: show nothing.
    case cancelled
}

enum AuthError: Error, Equatable {
    case badCallback
    case badToken
    case noSiteHost
}

/// What the views use. Tests replace it.
@MainActor
protocol Authenticating: AnyObject {
    func signIn() async throws -> SignInResult
    /// A token that came from a `pixdex://auth` link outside the sign-in sheet.
    func complete(token: String) async throws
    func hasSession() async -> Bool
    func signOut() async
}

/// Where the session cookie lives. The real one is the web view cookie store.
protocol SessionStore: Sendable {
    func set(_ cookie: HTTPCookie) async
    func allCookies() async -> [HTTPCookie]
    /// Removes the cookie and the web data of this host.
    func removeSession(host: String) async
}

/// The Access cookie of the web view. Built from the token that `/app/auth` returns.
enum SessionCookie {
    static let name = "CF_Authorization"
    static let fallbackLifetime: TimeInterval = 24 * 3600

    static func make(token: String, host: String, now: Date = Date()) -> HTTPCookie? {
        let expiry = expiryDate(of: token, now: now)
        guard expiry > now else { return nil }
        return HTTPCookie(properties: [
            .name: name,
            .value: token,
            .domain: host,
            .path: "/",
            .secure: "TRUE",
            .expires: expiry,
            HTTPCookiePropertyKey("HttpOnly"): "TRUE",
        ])
    }

    /// The `exp` claim of the JWT, or 24 hours from now when the payload cannot be read.
    static func expiryDate(of token: String, now: Date) -> Date {
        let parts = token.split(separator: ".", omittingEmptySubsequences: false)
        guard parts.count == 3 else { return now.addingTimeInterval(fallbackLifetime) }
        var base64 = parts[1].replacingOccurrences(of: "-", with: "+").replacingOccurrences(of: "_", with: "/")
        base64 += String(repeating: "=", count: (4 - base64.count % 4) % 4)
        guard let data = Data(base64Encoded: base64),
              let object = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              let exp = (object["exp"] as? NSNumber)?.doubleValue else { return now.addingTimeInterval(fallbackLifetime) }
        return Date(timeIntervalSince1970: exp)
    }
}

struct WebViewSessionStore: SessionStore {
    @MainActor private var store: WKHTTPCookieStore { WKWebsiteDataStore.default().httpCookieStore }

    func set(_ cookie: HTTPCookie) async { await store.setCookie(cookie) }

    func allCookies() async -> [HTTPCookie] { await store.allCookies() }

    func removeSession(host: String) async {
        let data = WKWebsiteDataStore.default()
        for cookie in await data.httpCookieStore.allCookies() where cookie.domain.hasSuffix(host) {
            await data.httpCookieStore.deleteCookie(cookie)
        }
        let records = await data.dataRecords(ofTypes: WKWebsiteDataStore.allWebsiteDataTypes())
        await data.removeData(ofTypes: WKWebsiteDataStore.allWebsiteDataTypes(), for: records.filter { $0.displayName.hasSuffix(host) })
    }
}

/// Signs in through the system browser (Google blocks sign-in in a web view). `/app/auth` redirects to
/// `pixdex://auth?token=<jwt>` and the token becomes the `CF_Authorization` cookie of the web view. The route sets
/// no state value, so there is none to check. The token goes only into that cookie: no file, no defaults, no log.
@MainActor
final class AuthSession: Authenticating {
    private let siteURL: () -> URL
    private let store: SessionStore
    private let run: (URL) async throws -> URL
    private let now: () -> Date

    init(siteURL: @escaping () -> URL, store: SessionStore = WebViewSessionStore(),
         run: @escaping (URL) async throws -> URL = AuthSession.runWebAuthentication,
         now: @escaping () -> Date = { Date() }) {
        (self.siteURL, self.store, self.run, self.now) = (siteURL, store, run, now)
    }

    func signIn() async throws -> SignInResult {
        let site = siteURL()
        guard site.host != nil else { throw AuthError.noSiteHost }
        let callback: URL
        do {
            callback = try await run(site.appendingPathComponent("app/auth"))
        } catch let error as ASWebAuthenticationSessionError where error.code == .canceledLogin {
            return .cancelled
        }
        guard case .auth(let token)? = DeepLink.parse(callback) else { throw AuthError.badCallback }
        try await complete(token: token)
        return .signedIn
    }

    func complete(token: String) async throws {
        guard let host = siteURL().host else { throw AuthError.noSiteHost }
        guard let cookie = SessionCookie.make(token: token, host: host, now: now()) else { throw AuthError.badToken }
        await store.set(cookie)
    }

    func hasSession() async -> Bool {
        guard let host = siteURL().host else { return false }
        return await store.allCookies().contains { $0.name == SessionCookie.name && $0.domain.hasSuffix(host) }
    }

    func signOut() async {
        guard let host = siteURL().host else { return }
        await store.removeSession(host: host)
    }

    /// Opens the page in `ASWebAuthenticationSession`. Not ephemeral, so Google can reuse the Safari session.
    static func runWebAuthentication(_ url: URL) async throws -> URL {
        let anchor = PresentationAnchor()
        var running: ASWebAuthenticationSession? // the sheet ends if nothing holds the session
        defer { withExtendedLifetime((running, anchor)) {}; running = nil }
        return try await withCheckedThrowingContinuation { continuation in
            let session = ASWebAuthenticationSession(url: url, callbackURLScheme: DeepLink.scheme) { callback, error in
                if let callback { continuation.resume(returning: callback) }
                else { continuation.resume(throwing: error ?? AuthError.badCallback) }
            }
            session.prefersEphemeralWebBrowserSession = false
            session.presentationContextProvider = anchor
            running = session
            if !session.start() { continuation.resume(throwing: AuthError.badCallback) }
        }
    }
}

@MainActor
private final class PresentationAnchor: NSObject, ASWebAuthenticationPresentationContextProviding {
    func presentationAnchor(for session: ASWebAuthenticationSession) -> ASPresentationAnchor {
        let scenes = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
        return scenes.flatMap(\.windows).first(where: \.isKeyWindow) ?? ASPresentationAnchor()
    }
}
