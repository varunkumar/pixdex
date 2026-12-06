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
    /// Open in the system browser.
    case external
    case cancel
}

/// The web view stays on the site host. `pixdex-original` loads in the web view (the handler checks the id).
enum NavigationPolicy {
    static func decide(url: URL, siteURL: URL, isMainFrame: Bool) -> NavigationDecision {
        switch url.scheme?.lowercased() {
        case OriginalSchemeHandler.scheme, "about", "blob", "data":
            return .allow
        case "https", "http":
            if !isMainFrame { return .allow }
            return url.host?.lowercased() == siteURL.host?.lowercased() ? .allow : .external
        default:
            return .cancel
        }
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

    static func makeConfiguration(handler: OriginalSchemeHandler) -> WKWebViewConfiguration {
        let configuration = WKWebViewConfiguration()
        configuration.websiteDataStore = .default()
        // The final user agent ends with "PixdeXApp/1". The page checks this to show "Open original".
        configuration.applicationNameForUserAgent = userAgentName
        configuration.setURLSchemeHandler(handler, forURLScheme: OriginalSchemeHandler.scheme)
        return configuration
    }

    func makeCoordinator() -> Coordinator { Coordinator(siteURL: siteURL) }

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
        if context.coordinator.loadedID != loadID {
            context.coordinator.loadedID = loadID
            webView.load(URLRequest(url: url))
        }
    }

    final class Coordinator: NSObject, WKNavigationDelegate, WKUIDelegate {
        var siteURL: URL
        var loadedID: Int?
        weak var webView: WKWebView?

        init(siteURL: URL) { self.siteURL = siteURL }

        @objc func refresh(_ control: UIRefreshControl) {
            if webView?.url == nil { webView?.load(URLRequest(url: siteURL)) } else { webView?.reload() }
        }

        func webView(_ webView: WKWebView, decidePolicyFor navigationAction: WKNavigationAction,
                     decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
            guard let url = navigationAction.request.url else { return decisionHandler(.cancel) }
            let isMain = navigationAction.targetFrame?.isMainFrame ?? true
            switch NavigationPolicy.decide(url: url, siteURL: siteURL, isMainFrame: isMain) {
            case .allow: decisionHandler(.allow)
            case .cancel: decisionHandler(.cancel)
            case .external:
                decisionHandler(.cancel)
                UIApplication.shared.open(url)
            }
        }

        /// `target=_blank` and `window.open` ask for a new web view. A web view drops a custom scheme there, so the
        /// simple answer is to load the URL in this same web view. Back returns to the page.
        func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration,
                     for navigationAction: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
            guard let url = navigationAction.request.url else { return nil }
            switch NavigationPolicy.decide(url: url, siteURL: siteURL, isMainFrame: true) {
            case .allow: webView.load(URLRequest(url: url))
            case .external: UIApplication.shared.open(url)
            case .cancel: break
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
