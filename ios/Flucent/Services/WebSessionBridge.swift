import SwiftUI
import WebKit

/// Signs embedded web pages in with the app's token: the token is a NextAuth session JWT, so it is
/// set as the site's session cookie before a page loads.
enum WebSessionBridge {
    static let dataStore = WKWebsiteDataStore.default()

    /// NextAuth uses the `__Secure-` cookie on https and the plain name on http (local dev).
    static func cookieName(for url: URL) -> String {
        url.scheme == "https" ? "__Secure-next-auth.session-token" : "next-auth.session-token"
    }

    static func installSessionCookie(token: String, for baseURL: URL) async {
        guard let host = baseURL.host else { return }
        var properties: [HTTPCookiePropertyKey: Any] = [
            .name: cookieName(for: baseURL),
            .value: token,
            .domain: host,
            .path: "/",
            .expires: Date().addingTimeInterval(60 * 60 * 24 * 30),
        ]
        if baseURL.scheme == "https" { properties[.secure] = "TRUE" }
        guard let cookie = HTTPCookie(properties: properties) else { return }
        await dataStore.httpCookieStore.setCookie(cookie)
    }

    static func clearCookies() {
        dataStore.removeData(ofTypes: [WKWebsiteDataTypeCookies], modifiedSince: .distantPast) {}
    }
}

/// A screen of the Flucent website shown inside the app (for features that aren't native yet).
/// The site's own header is hidden; the app's navigation bar replaces it.
struct WebScreen: View {
    let title: String
    let path: String

    @Environment(AuthStore.self) private var auth
    @State private var isLoading = true
    @State private var ready = false

    var body: some View {
        ZStack {
            Theme.paper.ignoresSafeArea()
            if ready {
                WebView(url: APIClient.shared.url(path), isLoading: $isLoading)
                    .ignoresSafeArea(edges: .bottom)
            }
            if isLoading {
                LoadingView()
            }
        }
        .navigationTitle(title)
        .navigationBarTitleDisplayMode(.inline)
        .task {
            if let token = auth.token {
                await WebSessionBridge.installSessionCookie(token: token, for: APIClient.shared.baseURL)
            }
            ready = true
        }
    }
}

private struct WebView: UIViewRepresentable {
    let url: URL
    @Binding var isLoading: Bool

    func makeCoordinator() -> Coordinator { Coordinator(isLoading: $isLoading) }

    func makeUIView(context: Context) -> WKWebView {
        let configuration = WKWebViewConfiguration()
        configuration.websiteDataStore = WebSessionBridge.dataStore
        configuration.allowsInlineMediaPlayback = true
        configuration.mediaTypesRequiringUserActionForPlayback = []
        configuration.applicationNameForUserAgent = "FlucentApp"
        let hideSiteChrome = """
        (function() {
          var style = document.createElement('style');
          style.textContent = 'body > header, body > footer, footer.site-footer { display: none !important; }';
          document.documentElement.appendChild(style);
        })();
        """
        configuration.userContentController.addUserScript(
            WKUserScript(source: hideSiteChrome, injectionTime: .atDocumentEnd, forMainFrameOnly: true)
        )
        let webView = WKWebView(frame: .zero, configuration: configuration)
        webView.navigationDelegate = context.coordinator
        webView.uiDelegate = context.coordinator
        webView.allowsBackForwardNavigationGestures = true
        webView.backgroundColor = UIColor(Theme.paper)
        webView.isOpaque = false
        #if DEBUG
        if #available(iOS 16.4, *) { webView.isInspectable = true }
        #endif
        webView.load(URLRequest(url: url))
        return webView
    }

    func updateUIView(_ webView: WKWebView, context: Context) {}

    final class Coordinator: NSObject, WKNavigationDelegate, WKUIDelegate {
        @Binding var isLoading: Bool

        init(isLoading: Binding<Bool>) { _isLoading = isLoading }

        func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) { isLoading = false }
        func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) { isLoading = false }
        func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) { isLoading = false }

        // Links that open a new window load in place.
        func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration, for navigationAction: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
            if navigationAction.targetFrame == nil { webView.load(navigationAction.request) }
            return nil
        }

        // Microphone for voice features inside web pages: the app already holds the permission.
        func webView(_ webView: WKWebView, requestMediaCapturePermissionFor origin: WKSecurityOrigin, initiatedByFrame frame: WKFrameInfo, type: WKMediaCaptureType, decisionHandler: @escaping (WKPermissionDecision) -> Void) {
            decisionHandler(.grant)
        }
    }
}
