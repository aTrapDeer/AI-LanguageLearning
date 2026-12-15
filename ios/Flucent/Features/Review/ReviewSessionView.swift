import SwiftUI

/// A running review session, shown full screen over the Review tab.
struct ReviewSessionView: View {
    @Bindable var model: ReviewSessionModel
    let language: Language
    /// Closes the session (to the lobby).
    let onClose: () -> Void
    /// Starts another due session from the summary.
    let onReviewMore: () -> Void
    /// "Continue your path" from the summary.
    let onContinuePath: () -> Void

    @Environment(AppState.self) private var appState
    @State private var confirmExit = false
    @State private var startingMore = false

    var body: some View {
        ZStack {
            ReviewPalette.sessionBackground.ignoresSafeArea()
            if let outcome = model.outcome {
                ReviewSummaryView(
                    outcome: outcome,
                    language: language,
                    startingMore: startingMore,
                    onReviewMore: {
                        startingMore = true
                        onReviewMore()
                    },
                    onContinuePath: onContinuePath,
                    onDone: onClose
                )
                .transition(.opacity.combined(with: .move(edge: .bottom)))
            } else {
                session
            }
        }
        .animation(.easeInOut(duration: 0.3), value: model.outcome != nil)
        .onChange(of: model.outcome != nil) { _, finished in
            guard finished else { return }
            SpeechPlayer.shared.stop()
            if let result = model.outcome?.result, result.reviewed > 0 {
                result.goalJustReached ? ReviewHaptics.success() : ReviewHaptics.tap()
            }
            Task { await appState.reloadSummary(language: language) }
        }
        .confirmationDialog("Finish this session?", isPresented: $confirmExit, titleVisibility: .visible) {
            Button("Finish session") { _ = model.exit() }
            Button("Keep reviewing", role: .cancel) {}
        } message: {
            Text("The cards you've graded are saved and earn XP.")
        }
    }

    // MARK: Session

    private var session: some View {
        VStack(spacing: 16) {
            topBar
            if model.failedSaves > 0 {
                Text(model.failedSaves == 1 ? "One grade couldn't be saved. Check your connection." : "\(model.failedSaves) grades couldn't be saved. Check your connection.")
                    .font(.footnote)
                    .foregroundStyle(Color(hex: 0xFFE4E6))
                    .padding(.horizontal, 12)
                    .padding(.vertical, 8)
                    .frame(maxWidth: .infinity)
                    .background(ReviewPalette.rose.opacity(0.25), in: RoundedRectangle(cornerRadius: 12))
            }
            content
                .frame(maxHeight: .infinity)
            footer
        }
        .padding(.horizontal, 18)
        .padding(.bottom, 8)
    }

    private var topBar: some View {
        HStack(spacing: 14) {
            Button {
                if model.finishing { return }
                if model.gradedAny {
                    confirmExit = true
                } else {
                    SpeechPlayer.shared.stop()
                    onClose()
                }
            } label: {
                Image(systemName: "xmark")
                    .font(.system(size: 17, weight: .bold))
                    .foregroundStyle(.white.opacity(0.85))
                    .frame(width: 40, height: 40)
                    .background(Color.white.opacity(0.1), in: Circle())
            }
            .accessibilityLabel(model.gradedAny ? "Finish session" : "Leave review")

            GeometryReader { proxy in
                ZStack(alignment: .leading) {
                    Capsule().fill(Color.white.opacity(0.15))
                    Capsule()
                        .fill(LinearGradient(colors: [Theme.ember300, Theme.ember500], startPoint: .leading, endPoint: .trailing))
                        .frame(width: max(12, proxy.size.width * model.queue.progress))
                }
            }
            .frame(height: 12)
            .animation(.spring(response: 0.4, dampingFraction: 0.85), value: model.queue.progress)
            .accessibilityElement()
            .accessibilityLabel("Review progress")
            .accessibilityValue("\(Int(model.queue.progress * 100)) percent")

            Text("\(model.queue.remaining) left")
                .font(.subheadline.weight(.semibold).monospacedDigit())
                .foregroundStyle(.white)
                .padding(.horizontal, 12)
                .padding(.vertical, 6)
                .background(Color.white.opacity(0.1), in: Capsule())
                .accessibilityLabel("\(model.queue.remaining) cards left")
        }
        .padding(.top, 8)
    }

    @ViewBuilder
    private var content: some View {
        if model.finishing {
            VStack(spacing: 14) {
                ProgressView().controlSize(.large).tint(.white)
                Text("Saving your progress…").font(.headline).foregroundStyle(.white.opacity(0.9))
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity)
        } else if let card = model.currentCard, let check = card.check {
            ScrollView(showsIndicators: false) {
                ReviewCheckView(card: card, check: check, language: language, selection: $model.checkSelection, result: model.checkResult)
                    .padding(.top, 8)
            }
            .id(model.currentKey)
            .transition(.asymmetric(insertion: .move(edge: .trailing).combined(with: .opacity), removal: .move(edge: .leading).combined(with: .opacity)))
        } else if let card = model.currentCard {
            ReviewCardView(
                card: card,
                language: language,
                revealed: model.revealed,
                onReveal: { model.reveal() },
                onSwipe: { grade($0) }
            )
            .id(model.currentKey)
            .padding(.vertical, 6)
            .transition(.asymmetric(
                insertion: .offset(y: 30).combined(with: .opacity).combined(with: .scale(scale: 0.97)),
                removal: .opacity.combined(with: .offset(x: -40))
            ))
        }
    }

    @ViewBuilder
    private var footer: some View {
        if model.finishing {
            EmptyView()
        } else if let card = model.currentCard, let check = card.check {
            if let result = model.checkResult {
                ReviewCheckFeedback(card: card, check: check, result: result, language: language) {
                    withAnimation(.easeInOut(duration: 0.3)) { model.continueAfterCheck() }
                }
                .transition(.move(edge: .bottom).combined(with: .opacity))
            } else {
                Button("Check") {
                    model.submitCheck()
                    if let result = model.checkResult {
                        result.correct ? ReviewHaptics.success() : ReviewHaptics.error()
                    }
                }
                .buttonStyle(PrimaryButtonStyle(tint: model.checkSelection == nil ? Color.white.opacity(0.15) : ReviewPalette.emerald))
                .disabled(model.checkSelection == nil)
            }
        } else if model.revealed, let card = model.currentCard {
            VStack(spacing: 8) {
                ReviewGradeButtons(srs: card.srs) { grade($0) }
                Text("Tip: swipe the card left for Again, right for Good")
                    .font(.caption)
                    .foregroundStyle(.white.opacity(0.6))
            }
            .transition(.move(edge: .bottom).combined(with: .opacity))
        } else {
            Button {
                ReviewHaptics.flip()
                model.reveal()
            } label: {
                Text("Show answer")
            }
            .buttonStyle(PrimaryButtonStyle(tint: .white, foreground: Theme.ink800))
            .disabled(model.currentCard == nil)
        }
    }

    private func grade(_ value: ReviewGrade) {
        value == .again ? ReviewHaptics.warning() : ReviewHaptics.tap()
        SpeechPlayer.shared.stop()
        withAnimation(.spring(response: 0.42, dampingFraction: 0.86)) {
            model.grade(value)
        }
    }
}

/// Again / Hard / Good / Easy, each showing when the card would come back (grade-buttons.tsx).
struct ReviewGradeButtons: View {
    let srs: ReviewSrsState
    let onGrade: (ReviewGrade) -> Void

    var body: some View {
        let preview = ReviewScheduler.preview(srs)
        HStack(spacing: 8) {
            ForEach(ReviewGrade.allCases) { grade in
                Button {
                    onGrade(grade)
                } label: {
                    VStack(spacing: 2) {
                        Text(grade.label).font(.system(size: 16, weight: .heavy))
                        Text(preview[grade] ?? "").font(.caption.weight(.semibold).monospacedDigit()).opacity(0.85)
                    }
                    .foregroundStyle(.white)
                    .frame(maxWidth: .infinity, minHeight: 60)
                    .background(ReviewPalette.grade(grade), in: RoundedRectangle(cornerRadius: 16, style: .continuous))
                }
                .buttonStyle(ReviewPressStyle())
                .accessibilityLabel("\(grade.label), next review in \(preview[grade] ?? "")")
            }
        }
    }
}

/// Shrinks a little while pressed.
struct ReviewPressStyle: ButtonStyle {
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .scaleEffect(configuration.isPressed ? 0.95 : 1)
            .brightness(configuration.isPressed ? 0.06 : 0)
            .animation(.easeOut(duration: 0.12), value: configuration.isPressed)
    }
}
