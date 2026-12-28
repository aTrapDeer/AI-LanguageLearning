import Foundation
import Observation

/// Tabs of the main screen.
enum AppTab: Hashable {
    case home, learn, review, tutor, me
}

/// App-wide navigation and the learner's dashboard summary. Injected into the environment.
@MainActor
@Observable
final class AppState {
    var tab: AppTab = .home

    /// Set to a unit id to have the Learn tab open that unit's lesson (e.g. from Home's "Continue").
    var pendingLessonUnitId: String?

    /// Set to play a practice session (word workout, Smart practice, checkpoint) over the tabs.
    var practice: PracticeLaunch?
    /// Goes up when a practice session closes, so open screens reload what it changed.
    private(set) var practiceRounds = 0

    private(set) var summary: LearnerSummary?
    private(set) var summaryError: String?
    private(set) var isLoadingSummary = false

    func openLesson(unitId: String) {
        pendingLessonUnitId = unitId
        tab = .learn
    }

    func startPractice(_ request: PracticeRequest, language: Language) {
        SpeechPlayer.shared.stop()
        practice = PracticeLaunch(language: language, request: request)
    }

    func practiceClosed() { practiceRounds += 1 }

    /// Reloads the dashboard summary for a language and re-plans practice reminders.
    /// Call after anything that earns XP (a finished lesson, review session, tutor chat…).
    func reloadSummary(language: Language) async {
        isLoadingSummary = true
        defer { isLoadingSummary = false }
        do {
            let summary: LearnerSummary = try await APIClient.shared.get(
                "/api/learn/summary",
                query: ["language": language.code, "localDate": LocalDate.today()]
            )
            self.summary = summary
            summaryError = nil
            await NotificationManager.shared.reschedule(
                practisedToday: summary.streak.todayDone,
                streak: summary.streak.current,
                dueReviews: summary.review.dueCount,
                languageName: language.name
            )
        } catch is CancellationError {
            return
        } catch {
            summaryError = error.localizedDescription
        }
    }

    func reset() {
        summary = nil
        summaryError = nil
        pendingLessonUnitId = nil
        practice = nil
        tab = .home
    }
}
