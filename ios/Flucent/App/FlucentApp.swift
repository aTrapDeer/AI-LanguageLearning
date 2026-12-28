import SwiftUI

@main
struct FlucentApp: App {
    @State private var auth = AuthStore()
    @State private var appState = AppState()
    @Environment(\.scenePhase) private var scenePhase

    var body: some Scene {
        WindowGroup {
            RootView()
                .environment(auth)
                .environment(appState)
                .tint(Theme.ink500)
                .task { await auth.bootstrap() }
                .onChange(of: scenePhase) { _, phase in
                    if phase == .background { BackgroundRefresh.schedule() }
                    guard phase == .active, auth.user?.accountSetup == true else { return }
                    Task { await appState.reloadSummary(language: auth.activeLanguage) }
                }
        }
        .backgroundTask(.appRefresh(BackgroundRefresh.identifier)) {
            await BackgroundRefresh.run(auth: auth, appState: appState)
        }
    }
}

/// Chooses between sign-in, onboarding and the main tabs.
struct RootView: View {
    @Environment(AuthStore.self) private var auth
    @Environment(AppState.self) private var appState

    var body: some View {
        Group {
            switch auth.state {
            case .loading:
                SplashView()
            case .signedOut:
                SignInView()
            case .signedIn(let user):
                if user.accountSetup && !user.learningLanguages.isEmpty {
                    MainTabView()
                } else {
                    OnboardingView()
                }
            }
        }
        .animation(.easeInOut(duration: 0.25), value: auth.state)
        .onChange(of: auth.state) { _, state in
            if state == .signedOut { appState.reset() }
        }
    }
}

struct SplashView: View {
    var body: some View {
        ZStack {
            Theme.paper.ignoresSafeArea()
            VStack(spacing: 16) {
                Image("Logo").resizable().scaledToFit().frame(width: 96, height: 96)
                Text("Flucent").font(Theme.display(34)).foregroundStyle(Theme.ink950)
                ProgressView().tint(Theme.ink500)
            }
        }
    }
}
