import SwiftUI
import WebKit

/// Where the site opens a photo. The web app has the route `/photos/:id` (src/App.tsx).
enum SiteRoutes {
    static func photoURL(id: String, siteURL: URL) -> URL {
        siteURL.appendingPathComponent("photos").appendingPathComponent(id)
    }
}

enum NavigationDecision: Equatable {
    case allow
    /// Open in the system browser (the user tapped a link to another host).
    case external
    /// A main-frame move to another host with no tap, while a session exists: Access ended the session.
    case sessionEnded
    case cancel
}

/// The web view stays on the site host. The main frame loads only the site host (https) and `pixdex-original`.
/// A subframe loads only the site host or `about:blank`.
enum NavigationPolicy {
    /// A site-owned redirect between the apex host and its `www.` twin stays on the site.
    private static func stripWww(_ host: String?) -> String? {
        guard let host else { return nil }
        return host.hasPrefix("www.") ? String(host.dropFirst(4)) : host
    }

    static func decide(url: URL, siteURL: URL, isMainFrame: Bool, userInitiated: Bool, hasSession: Bool) -> NavigationDecision {
        let scheme = url.scheme?.lowercased()
        let host = url.host?.lowercased()
        let onSite = host != nil && stripWww(host) == stripWww(siteURL.host?.lowercased())
        if scheme == "about" { return !isMainFrame && url.absoluteString == "about:blank" ? .allow : .cancel }
        if scheme == OriginalSchemeHandler.scheme { return isMainFrame ? .allow : .cancel }
        guard scheme == "https" || scheme == "http" else { return .cancel }
        if onSite { return scheme == "https" ? .allow : .cancel }
        guard isMainFrame else { return .cancel }
        if userInitiated { return .external }
        return hasSession ? .sessionEnded : .cancel
    }
}

/// The site in a `WKWebView`. The page needs no JavaScript bridge.
struct SiteWebView: UIViewRepresentable {
    static let userAgentName = "PixdeXApp/1"

    let siteURL: URL
    /// The page to show. Each new `loadID` loads `url` again, even when the URL is the same.
    let url: URL
    let loadID: Int
    let handler: OriginalSchemeHandler
    let hasSession: Bool
    let onSessionEnded: () -> Void

    static func makeConfiguration(handler: OriginalSchemeHandler) -> WKWebViewConfiguration {
        let configuration = WKWebViewConfiguration()
        configuration.websiteDataStore = .default()
        // The final user agent ends with "PixdeXApp/1". The page checks this to show "Open original".
        configuration.applicationNameForUserAgent = userAgentName
        configuration.setURLSchemeHandler(handler, forURLScheme: OriginalSchemeHandler.scheme)
        return configuration
    }

    func makeCoordinator() -> Coordinator { Coordinator(siteURL: siteURL, hasSession: hasSession, onSessionEnded: onSessionEnded) }

    func makeUIView(context: Context) -> WKWebView {
        let webView = WKWebView(frame: .zero, configuration: Self.makeConfiguration(handler: handler))
        webView.allowsBackForwardNavigationGestures = true
        webView.navigationDelegate = context.coordinator
        webView.uiDelegate = context.coordinator
        #if DEBUG
        webView.isInspectable = true
        #else
        webView.isInspectable = false
        #endif
        let refresh = UIRefreshControl()
        refresh.addTarget(context.coordinator, action: #selector(Coordinator.refresh(_:)), for: .valueChanged)
        webView.scrollView.refreshControl = refresh
        context.coordinator.webView = webView
        return webView
    }

    func updateUIView(_ webView: WKWebView, context: Context) {
        context.coordinator.siteURL = siteURL
        context.coordinator.hasSession = hasSession
        context.coordinator.onSessionEnded = onSessionEnded
        if context.coordinator.loadedID != loadID {
            context.coordinator.loadedID = loadID
            webView.load(URLRequest(url: url))
        }
    }

    final class Coordinator: NSObject, WKNavigationDelegate, WKUIDelegate {
        var siteURL: URL
        var loadedID: Int?
        var hasSession: Bool
        var onSessionEnded: () -> Void
        weak var webView: WKWebView?

        init(siteURL: URL, hasSession: Bool, onSessionEnded: @escaping () -> Void) {
            (self.siteURL, self.hasSession, self.onSessionEnded) = (siteURL, hasSession, onSessionEnded)
        }

        @objc func refresh(_ control: UIRefreshControl) {
            if webView?.url == nil { webView?.load(URLRequest(url: siteURL)) } else { webView?.reload() }
        }

        func webView(_ webView: WKWebView, decidePolicyFor navigationAction: WKNavigationAction,
                     decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
            guard let url = navigationAction.request.url else { return decisionHandler(.cancel) }
            let isMain = navigationAction.targetFrame?.isMainFrame ?? true
            let tap = navigationAction.navigationType == .linkActivated
            switch NavigationPolicy.decide(url: url, siteURL: siteURL, isMainFrame: isMain, userInitiated: tap, hasSession: hasSession) {
            case .allow: decisionHandler(.allow)
            case .cancel: decisionHandler(.cancel)
            case .external:
                decisionHandler(.cancel)
                UIApplication.shared.open(url)
            case .sessionEnded:
                decisionHandler(.cancel)
                onSessionEnded()
            }
        }

        /// `target=_blank` and `window.open` ask for a new web view. A web view drops a custom scheme there, so the
        /// simple answer is to load the URL in this same web view. Back returns to the page.
        func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration,
                     for navigationAction: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
            // A new window opens only on a tap. A script with no tap gets nothing.
            guard navigationAction.navigationType == .linkActivated, let url = navigationAction.request.url else { return nil }
            switch NavigationPolicy.decide(url: url, siteURL: siteURL, isMainFrame: true, userInitiated: true, hasSession: hasSession) {
            case .allow: webView.load(URLRequest(url: url))
            case .external: UIApplication.shared.open(url)
            case .cancel, .sessionEnded: break
            }
            return nil
        }

        func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) { webView.scrollView.refreshControl?.endRefreshing() }
        func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) { webView.scrollView.refreshControl?.endRefreshing() }
        func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
            webView.scrollView.refreshControl?.endRefreshing()
        }
    }
}
