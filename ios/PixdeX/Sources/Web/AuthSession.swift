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

/// Does a cookie or website-data domain apply to a host? Equal, or a parent on a dot boundary. Never a plain suffix.
enum HostMatch {
    static func applies(domain: String, to host: String) -> Bool {
        let domain = domain.hasPrefix(".") ? String(domain.dropFirst()) : domain
        let host = host.lowercased(), domain2 = domain.lowercased()
        return !domain2.isEmpty && (host == domain2 || host.hasSuffix("." + domain2))
    }
}

/// The Access cookie of the web view. Built from the token that `/app/auth` returns.
enum SessionCookie {
    static let name = "CF_Authorization"
    static let fallbackLifetime: TimeInterval = 24 * 3600

    static func make(token: String, host: String, now: Date = Date()) -> HTTPCookie? {
        guard let expiry = expiryDate(of: token, now: now), expiry > now else { return nil }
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

    /// The `exp` claim of the JWT. A payload that decodes but has no `exp` gets 24 hours from now. A token that does
    /// not decode gives nil: it is refused.
    static func expiryDate(of token: String, now: Date) -> Date? {
        let parts = token.split(separator: ".", omittingEmptySubsequences: false)
        guard parts.count == 3 else { return nil }
        var base64 = parts[1].replacingOccurrences(of: "-", with: "+").replacingOccurrences(of: "_", with: "/")
        base64 += String(repeating: "=", count: (4 - base64.count % 4) % 4)
        guard let data = Data(base64Encoded: base64),
              let object = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else { return nil }
        guard let exp = (object["exp"] as? NSNumber)?.doubleValue else { return now.addingTimeInterval(fallbackLifetime) }
        return Date(timeIntervalSince1970: exp)
    }
}

struct WebViewSessionStore: SessionStore {
    @MainActor private var store: WKHTTPCookieStore { WKWebsiteDataStore.default().httpCookieStore }

    func set(_ cookie: HTTPCookie) async { await store.setCookie(cookie) }

    func allCookies() async -> [HTTPCookie] { await store.allCookies() }

    func removeSession(host: String) async {
        let data = WKWebsiteDataStore.default()
        let cookies = data.httpCookieStore
        for cookie in await cookies.allCookies() where HostMatch.applies(domain: cookie.domain, to: host) {
            await cookies.deleteCookie(cookie)
        }
        // A record name is the registrable domain, for example example.test for photos.example.test.
        let types = WKWebsiteDataStore.allWebsiteDataTypes()
        let records = await data.dataRecords(ofTypes: types).filter { HostMatch.applies(domain: $0.displayName, to: host) }
        await data.removeData(ofTypes: types, for: records)
    }
}

/// Signs in through the system browser (Google blocks sign-in in a web view). `/app/auth` redirects to
/// `pixdex://auth?token=<jwt>&state=<state>` and the token becomes the `CF_Authorization` cookie of the web view.
/// The app sends a random state and compares the echo: a mismatch throws. The token goes only into that cookie: no
/// file, no defaults, no log.
@MainActor
final class AuthSession: Authenticating {
    private let siteURL: () -> URL
    private let store: SessionStore
    private let run: (URL) async throws -> URL
    private let now: () -> Date
    private let makeState: () -> String

    init(siteURL: @escaping () -> URL, store: SessionStore = WebViewSessionStore(),
         run: @escaping (URL) async throws -> URL = AuthSession.runWebAuthentication,
         now: @escaping () -> Date = { Date() }, makeState: @escaping () -> String = AuthSession.randomState) {
        (self.siteURL, self.store, self.run, self.now, self.makeState) = (siteURL, store, run, now, makeState)
    }

    /// 32 random bytes as base64url (43 characters).
    nonisolated static func randomState() -> String {
        var bytes = [UInt8](repeating: 0, count: 32)
        precondition(SecRandomCopyBytes(kSecRandomDefault, bytes.count, &bytes) == errSecSuccess)
        return Data(bytes).base64EncodedString().replacingOccurrences(of: "+", with: "-")
            .replacingOccurrences(of: "/", with: "_").replacingOccurrences(of: "=", with: "")
    }

    func signIn() async throws -> SignInResult {
        let site = siteURL()
        guard site.host != nil,
              var parts = URLComponents(url: site.appendingPathComponent("app/auth"), resolvingAgainstBaseURL: false)
        else { throw AuthError.noSiteHost }
        let state = makeState()
        parts.queryItems = [URLQueryItem(name: "state", value: state)]
        guard let start = parts.url else { throw AuthError.noSiteHost }
        let callback: URL
        do {
            callback = try await run(start)
        } catch let error as ASWebAuthenticationSessionError where error.code == .canceledLogin {
            return .cancelled
        }
        // The token comes only from this sheet and only with the state that this call made. A link from outside
        // (`onOpenURL`) never sets a cookie.
        guard case .auth(let token, let echoed)? = DeepLink.parse(callback), echoed == state else { throw AuthError.badCallback }
        try await setCookie(token: token)
        return .signedIn
    }

    private func setCookie(token: String) async throws {
        guard let host = siteURL().host else { throw AuthError.noSiteHost }
        guard let cookie = SessionCookie.make(token: token, host: host, now: now()) else { throw AuthError.badToken }
        await store.set(cookie)
    }

    func hasSession() async -> Bool {
        guard let host = siteURL().host else { return false }
        let current = now()
        return await store.allCookies().contains {
            $0.name == SessionCookie.name && HostMatch.applies(domain: $0.domain, to: host) && ($0.expiresDate.map { $0 > current } ?? true)
        }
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
