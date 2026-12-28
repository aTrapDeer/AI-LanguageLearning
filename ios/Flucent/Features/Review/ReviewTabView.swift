import SwiftUI

/// The Review tab: spaced-repetition flashcards and "My words" (src/app/flashcards, src/components/review).
struct ReviewTabView: View {
    @Environment(AuthStore.self) private var auth

    var body: some View {
        NavigationStack {
            ReviewHomeView(language: auth.activeLanguage)
                .id(auth.activeLanguage.code)
        }
    }
}

private enum ReviewSection: Hashable {
    case review, words
}

/// Lobby / My words for one language, and the full-screen session (review-experience.tsx).
private struct ReviewHomeView: View {
    let language: Language

    @Environment(AppState.self) private var appState
    @State private var section: ReviewSection = .review
    @State private var status: ReviewStatusResponse?
    @State private var statusError: String?
    @State private var starting: String?
    @State private var notice: String?
    @State private var addingFromEmpty = false
    @State private var session: ReviewSessionModel?
    @State private var showingSession = false

    var body: some View {
        VStack(spacing: 0) {
            Picker("Section", selection: $section) {
                Text(status.map { $0.dueCount > 0 ? "Review · \($0.dueCount)" : "Review" } ?? "Review").tag(ReviewSection.review)
                Text("My words").tag(ReviewSection.words)
            }
            .pickerStyle(.segmented)
            .padding(.horizontal, 16)
            .padding(.top, 4)
            .padding(.bottom, 8)

            switch section {
            case .review:
                ScrollView {
                    VStack(alignment: .leading, spacing: 16) {
                        header
                        ReviewLobbyView(
                            language: language,
                            status: status,
                            error: statusError,
                            starting: starting,
                            notice: notice,
                            onStart: { mode in Task { await start(mode) } },
                            onAddWords: {
                                addingFromEmpty = true
                                section = .words
                            },
                            onRetry: { Task { await loadStatus() } }
                        )
                    }
                    .padding(16)
                }
                .refreshable { await loadStatus() }
            case .words:
                MyWordsView(language: language, startAdding: $addingFromEmpty) {
                    Task {
                        await loadStatus()
                        await appState.reloadSummary(language: language)
                    }
                }
            }
        }
        .background(Theme.paper.ignoresSafeArea())
        .navigationTitle("Review")
        .navigationBarTitleDisplayMode(.inline)
        .task { await loadStatus() }
        .onChange(of: appState.tab) { _, tab in
            if tab == .review && !showingSession { Task { await loadStatus() } }
        }
        .onChange(of: appState.summary?.review.dueCount) { _, due in
            // Lessons and the tutor change the deck too; refresh when the dashboard's count moves.
            if let due, due != status?.dueCount, !showingSession { Task { await loadStatus() } }
        }
        .onChange(of: appState.practiceRounds) {
            Task { await loadStatus() }
        }
        .fullScreenCover(isPresented: $showingSession, onDismiss: {
            session = nil
            Task { await loadStatus() }
        }) {
            if let session {
                ReviewSessionView(
                    model: session,
                    language: language,
                    onClose: { showingSession = false },
                    onReviewMore: { Task { await start("due") } },
                    onContinuePath: {
                        showingSession = false
                        appState.tab = .learn
                    }
                )
                .id(ObjectIdentifier(session))
                .environment(appState)
            }
        }
    }

    private var header: some View {
        HStack(spacing: 12) {
            Text(language.flag).font(.system(size: 34))
            VStack(alignment: .leading, spacing: 2) {
                Text("\(language.name) review").font(Theme.display(24)).foregroundStyle(Theme.ink950)
                Text("Spaced repetition: each word returns right before you'd forget it.")
                    .font(.footnote)
                    .foregroundStyle(Theme.ink600)
            }
        }
    }

    private func loadStatus() async {
        do {
            let next = try await ReviewAPI.status(language: language.code)
            withAnimation(.easeInOut(duration: 0.2)) { status = next }
            statusError = nil
            // Cards fall due as time passes; keep the tab's badge in step with what this screen says.
            if let summary = appState.summary, summary.language == language.code, summary.review.dueCount != next.dueCount {
                await appState.reloadSummary(language: language)
            }
        } catch is CancellationError {
            return
        } catch {
            statusError = error.localizedDescription
        }
    }

    private func start(_ mode: String) async {
        guard starting == nil else { return }
        starting = mode
        notice = nil
        defer { starting = nil }
        do {
            switch try await ReviewAPI.startSession(language: language.code, mode: mode) {
            case .ready(let data):
                SpeechPlayer.shared.stop()
                session = ReviewSessionModel(session: data)
                showingSession = true
                if data.newWordsAdded > 0 {
                    Task { await appState.reloadSummary(language: language) }
                }
            case .caughtUp:
                notice = "Nothing is due right now. Nice work!"
                showingSession = false
                await loadStatus()
            case .empty(_, let message):
                notice = message ?? "There are no words to review yet."
                showingSession = false
                await loadStatus()
            }
        } catch is CancellationError {
            return
        } catch {
            notice = error.localizedDescription
            showingSession = false
        }
    }
}
