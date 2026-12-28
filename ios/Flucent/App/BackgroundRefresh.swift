import BackgroundTasks
import Foundation

/// Lets iOS wake the app every few hours to re-check the learner's progress, so practice reminders
/// are skipped on days they practised on the website, and streak reminders stay accurate even when
/// the app hasn't been opened. iOS decides the exact timing.
enum BackgroundRefresh {
    /// Must match BGTaskSchedulerPermittedIdentifiers in Info.plist.
    static let identifier = "app.flucent.ios.refresh"

    static func schedule() {
        let request = BGAppRefreshTaskRequest(identifier: identifier)
        request.earliestBeginDate = Date(timeIntervalSinceNow: 3 * 60 * 60)
        try? BGTaskScheduler.shared.submit(request)
    }

    @MainActor
    static func run(auth: AuthStore, appState: AppState) async {
        schedule()
        if case .loading = auth.state {
            await auth.bootstrap()
        }
        guard auth.user?.accountSetup == true else { return }
        await appState.reloadSummary(language: auth.activeLanguage)
    }
}
