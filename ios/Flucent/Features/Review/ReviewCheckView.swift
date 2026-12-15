import SwiftUI

/// A quick check mixed into a review session (src/components/review/review-check.tsx): the lesson's
/// multiple-choice question, graded by the server.
struct ReviewCheckView: View {
    let card: ReviewCardData
    let check: ReviewCheck
    let language: Language
    @Binding var selection: String?
    let result: ReviewCheckResult?

    var body: some View {
        VStack(spacing: 20) {
            HStack(spacing: 8) {
                ReviewPill(text: "Quick check", background: Theme.ember300, foreground: Theme.ink950)
                Text(check.toEnglish ? "What does this mean?" : "How do you say this?")
                    .font(.headline)
                    .foregroundStyle(.white)
                Spacer()
            }

            prompt
                .frame(maxWidth: .infinity, minHeight: 120)

            VStack(spacing: 10) {
                ForEach(check.options) { option in
                    optionButton(option)
                }
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .top)
        .onAppear {
            if check.toEnglish {
                SpeechPlayer.shared.prefetch(check.prompt.text, language: language.code, romanization: check.prompt.romanization)
            }
        }
    }

    @ViewBuilder
    private var prompt: some View {
        if check.toEnglish {
            VStack(spacing: 10) {
                Text(check.prompt.text)
                    .font(Theme.display(40))
                    .foregroundStyle(.white)
                    .multilineTextAlignment(.center)
                    .minimumScaleFactor(0.4)
                    .environment(\.layoutDirection, language.reviewLayoutDirection)
                if let reading = check.prompt.romanization, !reading.isEmpty {
                    Text(reading).font(.body).foregroundStyle(.white.opacity(0.8))
                }
                ReviewSpeakerButton(
                    text: check.prompt.text,
                    language: language.code,
                    romanization: check.prompt.romanization,
                    onDark: true
                )
            }
        } else {
            Text("“\(check.prompt.text)”")
                .font(Theme.display(32))
                .foregroundStyle(.white)
                .multilineTextAlignment(.center)
                .minimumScaleFactor(0.5)
        }
    }

    private func optionButton(_ option: ReviewChoiceOption) -> some View {
        let selected = selection == option.id
        let isAnswer = option.id == check.answerId
        let state: OptionState = {
            guard let result else { return selected ? .selected : .idle }
            if isAnswer { return .correct }
            if option.id == result.selectedId { return .wrong }
            return .dimmed
        }()

        return Button {
            guard result == nil else { return }
            ReviewHaptics.tap()
            selection = selected ? nil : option.id
        } label: {
            HStack(spacing: 10) {
                VStack(alignment: option.isTarget && language.rtl ? .trailing : .leading, spacing: 2) {
                    Text(option.text)
                        .font(.system(size: 18, weight: .semibold))
                        .environment(\.layoutDirection, option.isTarget ? language.reviewLayoutDirection : .leftToRight)
                    if option.isTarget, let reading = option.romanization, !reading.isEmpty {
                        Text(reading).font(.footnote).opacity(0.7)
                    }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                switch state {
                case .correct: Image(systemName: "checkmark.circle.fill")
                case .wrong: Image(systemName: "xmark.circle.fill")
                default: EmptyView()
                }
            }
            .foregroundStyle(state.foreground)
            .padding(.horizontal, 16)
            .padding(.vertical, 14)
            .frame(maxWidth: .infinity, minHeight: 56)
            .background(state.background, in: RoundedRectangle(cornerRadius: 16, style: .continuous))
            .overlay(RoundedRectangle(cornerRadius: 16, style: .continuous).stroke(state.border, lineWidth: 2))
            .opacity(state == .dimmed ? 0.55 : 1)
        }
        .buttonStyle(.plain)
        .disabled(result != nil)
        .accessibilityAddTraits(selected ? .isSelected : [])
    }

    private enum OptionState: Equatable {
        case idle, selected, correct, wrong, dimmed

        var background: Color {
            switch self {
            case .idle, .dimmed: return Color.white.opacity(0.1)
            case .selected: return Color.white
            case .correct: return ReviewPalette.emerald
            case .wrong: return ReviewPalette.rose
            }
        }

        var foreground: Color { self == .selected ? Theme.ink900 : .white }

        var border: Color {
            switch self {
            case .idle, .dimmed: return Color.white.opacity(0.2)
            case .selected: return Theme.ember300
            case .correct, .wrong: return .clear
            }
        }
    }
}

/// The banner after a quick check: right, or the answer with a short explanation.
struct ReviewCheckFeedback: View {
    let card: ReviewCardData
    let check: ReviewCheck
    let result: ReviewCheckResult
    let language: Language
    let onContinue: () -> Void

    private var explanation: String {
        let reading = card.romanization.map { " (\($0))" } ?? ""
        return "\(card.word)\(reading) means “\(card.translation)”. It joins your reviews so it comes back soon."
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack(spacing: 10) {
                Image(systemName: result.correct ? "checkmark.circle.fill" : "xmark.circle.fill")
                    .font(.title2)
                Text(result.correct ? "Right — checked on its own" : "Not quite")
                    .font(.headline.weight(.heavy))
            }
            .foregroundStyle(result.correct ? ReviewPalette.emerald : ReviewPalette.rose)

            if !result.correct {
                VStack(alignment: .leading, spacing: 4) {
                    Text("Correct answer").font(.caption.weight(.bold)).textCase(.uppercase).foregroundStyle(Theme.ink400)
                    Text(result.expected)
                        .font(.title3.weight(.bold))
                        .foregroundStyle(Theme.ink950)
                        .environment(\.layoutDirection, check.toEnglish ? .leftToRight : language.reviewLayoutDirection)
                    Text(explanation).font(.subheadline).foregroundStyle(Theme.ink600)
                }
            }

            Button("Continue", action: onContinue)
                .buttonStyle(PrimaryButtonStyle(tint: result.correct ? ReviewPalette.emerald : ReviewPalette.rose))
        }
        .padding(18)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(Color.white, in: RoundedRectangle(cornerRadius: 24, style: .continuous))
    }
}
