import SwiftUI

/// Plays a practice session full-screen with the lesson player (src/components/practice/practice-player.tsx):
/// Smart practice, a word workout, or a checkpoint (scored, no second tries).
struct PracticePlayerView: View {
    @Environment(AppState.self) private var appState

    @State private var runner: LessonRunner
    /// Changes when a result screen leads into other words ("Train the 3 words you missed").
    @State private var request: PracticeRequest
    @State private var confirmingExit = false
    @State private var exiting = false

    private let language: Language
    /// Closes the player, optionally opening a tab.
    private let onClose: (AppTab?) -> Void

    init(launch: PracticeLaunch, onClose: @escaping (AppTab?) -> Void) {
        language = launch.language
        _request = State(initialValue: launch.request)
        _runner = State(initialValue: LessonRunner(language: launch.language, source: .practice(launch.request)))
        self.onClose = onClose
    }

    private var title: String { runner.practice?.title ?? request.mode.title }

    var body: some View {
        ZStack {
            LessonBackground()
            VStack(spacing: 0) {
                LessonTopBar(
                    runner: runner,
                    title: title,
                    progressLabel: "\(request.mode.title) progress",
                    closeDisabled: exiting,
                    onClose: requestClose
                )
                content
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
            }
        }
        .preferredColorScheme(.dark)
        .onAppear { runner.startIfNeeded() }
        .onDisappear { SpeechPlayer.shared.stop() }
        .onChange(of: runner.phase) { _, phase in
            guard phase == .done else { return }
            Task { await appState.reloadSummary(language: language) }
        }
        .alert(request.mode == .checkpoint ? "Leave this checkpoint?" : "Leave this practice?", isPresented: $confirmingExit) {
            Button("Keep going", role: .cancel) {}
            Button("Save and exit", role: .destructive) { exit(to: nil) }
        } message: {
            Text("Your answers are saved, so you can pick up right where you left off.")
        }
    }

    @ViewBuilder
    private var content: some View {
        switch runner.phase {
        case .loading:
            loading
        case .failed:
            message(
                icon: request.mode == .checkpoint ? "flag.fill" : "scope",
                title: "We couldn't start this",
                body: runner.loadError?.message ?? "Something went wrong. Please try again.",
                canRetry: true
            )
        case .empty:
            message(
                icon: "party.popper.fill",
                title: request.mode == .smart ? "Nothing to practise right now" : "Not enough words yet",
                body: runner.emptyMessage ?? "Finish a lesson first, then come back.",
                canRetry: false
            )
        case .playing:
            VStack(spacing: 0) {
                if let notice = runner.practice?.notice, runner.progress.done == 0 {
                    Text(notice)
                        .font(.footnote)
                        .foregroundStyle(.white.opacity(0.9))
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .padding(12)
                        .background(Color.white.opacity(0.1), in: RoundedRectangle(cornerRadius: 12, style: .continuous))
                        .padding(.horizontal, 20)
                        .padding(.vertical, 6)
                }
                LessonPlayingView(runner: runner)
            }
        case .completing:
            LessonCompletingView(error: runner.completeError, onRetry: runner.retryComplete)
        case .done:
            if let result = runner.practiceResult {
                PracticeCompleteView(
                    language: language,
                    request: request,
                    result: result,
                    bestCombo: runner.progress.bestCombo,
                    onPlay: play,
                    onClose: onClose
                )
            }
        }
    }

    private var loading: some View {
        let copy: (String, String) = switch request.mode {
        case .smart: ("Picking the words you need most…", "Finding sentences that use them together.")
        case .words: ("Setting up your words…", "Each one comes back a few times, a little harder each time.")
        case .checkpoint: ("Setting up your checkpoint…", "One question at a time, no second tries.")
        }
        return VStack(spacing: 14) {
            ProgressView().controlSize(.large).tint(.white)
            Text(copy.0).font(.title3.weight(.bold)).foregroundStyle(.white)
            Text(copy.1).font(.subheadline).foregroundStyle(.white.opacity(0.75))
        }
        .multilineTextAlignment(.center)
        .padding(32)
        .accessibilityElement(children: .combine)
    }

    private func message(icon: String, title: String, body: String, canRetry: Bool) -> some View {
        VStack(spacing: 14) {
            Image(systemName: icon).font(.system(size: 44)).foregroundStyle(LessonColors.amber300).accessibilityHidden(true)
            Text(title).font(Theme.display(24)).foregroundStyle(.white)
            Text(body).font(.body).foregroundStyle(.white.opacity(0.8))
            VStack(spacing: 10) {
                if canRetry {
                    Button("Try again") { runner.restart() }
                        .buttonStyle(PrimaryButtonStyle(tint: .white, foreground: LessonColors.indigo600))
                }
                Button("Continue your path") { onClose(.learn) }
                    .font(.body.weight(.semibold))
                    .foregroundStyle(.white)
                    .frame(maxWidth: .infinity, minHeight: 44)
            }
            .padding(.top, 8)
        }
        .multilineTextAlignment(.center)
        .padding(32)
    }

    /// Plays this request next; the same one again starts a fresh session.
    private func play(_ next: PracticeRequest) {
        request = next
        runner.restart(.practice(next))
    }

    private func requestClose() {
        if runner.phase == .playing, runner.progress.done > 0 {
            confirmingExit = true
        } else {
            exit(to: nil)
        }
    }

    private func exit(to tab: AppTab?) {
        exiting = true
        SpeechPlayer.shared.stop()
        Task {
            await runner.flush()
            onClose(tab)
        }
    }
}
