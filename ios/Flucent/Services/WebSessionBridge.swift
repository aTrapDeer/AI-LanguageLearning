import SwiftUI
import WebKit

/// Signs embedded web pages in with the app's token: the token is a NextAuth session JWT, so it is
/// set as the site's session cookie before a page loads.
///
/// Main actor only: WebKit traps when its data store is first touched on another thread, and a plain
/// `async` function would run on a background one.
@MainActor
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
    @Environment(AppState.self) private var appState
    @Environment(\.dismiss) private var dismiss
    @State private var isLoading = true
    @State private var ready = false
    @State private var failure: String?
    /// Changes to load the page again from scratch.
    @State private var attempt = 0

    var body: some View {
        ZStack {
            Theme.paper.ignoresSafeArea()
            if ready, failure == nil {
                WebView(url: APIClient.shared.url(path), isLoading: $isLoading, failure: $failure, onLeave: leave)
                    .id(attempt)
                    // Only the home indicator's area: with the keyboard up the page must shrink, or its buttons end up behind it.
                    .ignoresSafeArea(.container, edges: .bottom)
            }
            if let failure {
                ErrorStateView(message: failure) {
                    self.failure = nil
                    isLoading = true
                    attempt += 1
                }
            } else if isLoading {
                LoadingView()
            }
        }
        .navigationTitle(title)
        .navigationBarTitleDisplayMode(.inline)
        // The pages keep their main button at the bottom, where the tab bar would cover it.
        .toolbar(.hidden, for: .tabBar)
        .task {
            if let token = auth.token {
                await WebSessionBridge.installSessionCookie(token: token, for: APIClient.shared.baseURL)
            }
            ready = true
        }
        // Practice on these pages earns XP and can change the level.
        .onDisappear {
            guard auth.user?.accountSetup == true else { return }
            Task { await appState.reloadSummary(language: auth.activeLanguage) }
        }
    }

    /// The page moved on to somewhere the app has its own screen for ("Back to your path"): go there.
    private func leave(to tab: AppTab?) {
        dismiss()
        if let tab { appState.tab = tab }
    }
}

private struct WebView: UIViewRepresentable {
    let url: URL
    @Binding var isLoading: Bool
    @Binding var failure: String?
    let onLeave: (AppTab?) -> Void

    func makeCoordinator() -> Coordinator {
        Coordinator(startPath: url.path, isLoading: $isLoading, failure: $failure, onLeave: onLeave)
    }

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
        context.coordinator.watch(webView)
        webView.load(URLRequest(url: url))
        return webView
    }

    func updateUIView(_ webView: WKWebView, context: Context) {}

    static func dismantleUIView(_ webView: WKWebView, coordinator: Coordinator) {
        coordinator.stopWatching()
        // Stops audio and the microphone when the screen closes.
        webView.stopLoading()
        webView.loadHTMLString("", baseURL: nil)
    }

    final class Coordinator: NSObject, WKNavigationDelegate, WKUIDelegate {
        @Binding var isLoading: Bool
        @Binding var failure: String?
        private let startPath: String
        private let onLeave: (AppTab?) -> Void
        private var urlObservation: NSKeyValueObservation?
        private var reloadedAfterCrash = false

        init(startPath: String, isLoading: Binding<Bool>, failure: Binding<String?>, onLeave: @escaping (AppTab?) -> Void) {
            self.startPath = startPath
            _isLoading = isLoading
            _failure = failure
            self.onLeave = onLeave
        }

        /// The site changes pages without a navigation (pushState), so the address is watched instead.
        func watch(_ webView: WKWebView) {
            urlObservation = webView.observe(\.url, options: [.new]) { [weak self] webView, _ in
                Task { @MainActor in self?.addressChanged(webView.url) }
            }
        }

        func stopWatching() {
            urlObservation?.invalidate()
            urlObservation = nil
        }

        private func addressChanged(_ url: URL?) {
            guard urlObservation != nil, let path = url?.path, path != startPath else { return }
            let tab: AppTab
            switch path {
            case "/", "/dashboard": tab = .home
            case "/learn", "/learn/journey": tab = .learn
            case "/flashcards", "/review", "/learn/flashcards": tab = .review
            default: return
            }
            stopWatching()
            onLeave(tab)
        }

        func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) { isLoading = false }

        func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) { fail(error) }

        func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) { fail(error) }

        private func fail(_ error: Error) {
            isLoading = false
            // A page that was replaced by another one reports "cancelled"; that isn't a failure.
            guard (error as NSError).code != NSURLErrorCancelled, urlObservation != nil else { return }
            failure = "This page couldn't load. Check your connection and try again."
        }

        // iOS can stop a page's process to save memory, which leaves a blank screen.
        func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
            if reloadedAfterCrash {
                isLoading = false
                failure = "This page stopped unexpectedly. Try opening it again."
            } else {
                reloadedAfterCrash = true
                isLoading = true
                webView.reload()
            }
        }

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
