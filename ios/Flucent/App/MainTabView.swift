import SwiftUI

struct MainTabView: View {
    @Environment(AuthStore.self) private var auth
    @Environment(AppState.self) private var appState

    var body: some View {
        @Bindable var appState = appState
        TabView(selection: $appState.tab) {
            HomeView()
                .tabItem { Label("Home", systemImage: "house.fill") }
                .tag(AppTab.home)
            LearnTabView()
                .tabItem { Label("Learn", systemImage: "map.fill") }
                .tag(AppTab.learn)
            ReviewTabView()
                .tabItem { Label("Review", systemImage: "rectangle.stack.fill") }
                .badge(appState.summary?.review.dueCount ?? 0)
                .tag(AppTab.review)
            TutorTabView()
                .tabItem { Label("Tutor", systemImage: "bubble.left.and.bubble.right.fill") }
                .tag(AppTab.tutor)
            SettingsView()
                .tabItem { Label("Me", systemImage: "person.crop.circle.fill") }
                .tag(AppTab.me)
        }
        .fullScreenCover(item: $appState.practice, onDismiss: appState.practiceClosed) { launch in
            PracticePlayerView(launch: launch) { tab in
                appState.practice = nil
                if let tab { appState.tab = tab }
            }
            .environment(auth)
            .environment(appState)
        }
        .task(id: auth.activeLanguage.code) {
            await appState.reloadSummary(language: auth.activeLanguage)
        }
    }
}
