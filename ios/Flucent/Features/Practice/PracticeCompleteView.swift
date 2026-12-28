import SwiftUI

/// The result of a practice session: score, how each word did, and what to do next.
struct PracticeCompleteView: View {
    let language: Language
    let request: PracticeRequest
    let result: PracticeCompleteResponse
    let bestCombo: Int
    let onPlay: (PracticeRequest) -> Void
    let onClose: (AppTab?) -> Void

    @State private var appeared = false
    @State private var xpShown = 0

    private struct Action {
        let label: String
        let run: () -> Void
    }

    private struct Copy {
        let emoji: String
        let headline: String
        let detail: String
        let primary: Action
        let secondary: Action?
    }

    private var words: [PracticeWordScore] { result.words ?? [] }
    private var missed: [PracticeWordScore] { words.filter(\.missed) }
    /// Checkpoints only list what went wrong; a workout shows every word it trained.
    private var shownWords: [PracticeWordScore] { result.checkpoint == nil ? words : missed }

    private var copy: Copy {
        let toPath = Action(label: "Continue your path", run: { onClose(.learn) })
        let done = Action(label: "Done", run: { onClose(nil) })
        if let checkpoint = result.checkpoint {
            let ids = missed.prefix(PracticeRequest.maxWords).map(\.id)
            let train = Action(
                label: "Train the \(ids.count == 1 ? "word" : "\(ids.count) words") you missed",
                run: { onPlay(.words(language, ids: ids)) }
            )
            let retake = Action(label: "Take it again", run: { onPlay(request) })
            let passedBefore = !checkpoint.passed && checkpoint.bestPercent >= checkpoint.passPercent
            let best = checkpoint.bestPercent > checkpoint.percent ? " Your best is \(checkpoint.bestPercent)%." : ""
            let detail = passedBefore
                ? "You already passed with \(checkpoint.bestPercent)%, and that still counts."
                : checkpoint.passed ? "The words from these units are sticking.\(best)" : "You need \(checkpoint.passPercent)% to pass.\(best)"
            return Copy(
                emoji: checkpoint.passed ? "🏁" : "💪",
                headline: checkpoint.firstPass ? "Checkpoint passed!" : checkpoint.passed ? "Passed again" : passedBefore ? "Some words slipped" : "Not quite there yet",
                detail: detail,
                primary: !missed.isEmpty ? train : checkpoint.passed ? toPath : retake,
                secondary: checkpoint.passed ? (missed.isEmpty ? nil : toPath) : (missed.isEmpty ? toPath : retake)
            )
        }
        let score = "\(result.correctCount) of \(result.totalCount) right first time."
        if request.mode == .words {
            return Copy(
                emoji: "💪",
                headline: result.accuracy >= 0.8 ? "Strong workout!" : "Good workout",
                detail: "\(score) A word becomes known once you recall it on two different days.",
                primary: Action(label: request.wordIds == nil ? "Next workout" : words.count == 1 ? "Train it again" : "Train these again", run: { onPlay(request) }),
                secondary: done
            )
        }
        let remaining = result.remaining ?? 0
        return Copy(
            emoji: result.accuracy >= 0.8 ? "🎉" : "💪",
            headline: result.accuracy >= 0.8 ? "Words locked in!" : "Good practice",
            detail: remaining > 0 ? "\(score) \(remaining) \(remaining == 1 ? "word still needs" : "words still need") work." : "\(score) Every word is on track.",
            primary: remaining > 0 ? Action(label: "Practise more", run: { onPlay(request) }) : toPath,
            secondary: done
        )
    }

    var body: some View {
        let copy = self.copy
        VStack(spacing: 0) {
            ScrollView {
                VStack(spacing: 18) {
                    VStack(spacing: 6) {
                        Text(copy.emoji)
                            .font(.system(size: 52))
                            .scaleEffect(appeared ? 1 : 0.4)
                            .animation(.spring(response: 0.5, dampingFraction: 0.5).delay(0.15), value: appeared)
                            .accessibilityHidden(true)
                        Text(copy.headline)
                            .font(Theme.display(28))
                            .foregroundStyle(Theme.ink950)
                        Text(copy.detail)
                            .font(.subheadline)
                            .foregroundStyle(Theme.ink600)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                    .multilineTextAlignment(.center)

                    LessonScoreTiles(
                        xpAwarded: result.xpAwarded,
                        xpShown: xpShown,
                        accuracy: result.checkpoint.map { Double($0.percent) / 100 } ?? result.accuracy,
                        activity: result.activity,
                        bestCombo: bestCombo
                    )
                    LessonCelebrations(activity: result.activity)

                    if !shownWords.isEmpty {
                        PracticeWordScoresView(words: shownWords, language: language)
                    } else if request.mode == .smart, let knowledge = result.knowledge, !knowledge.isEmpty {
                        LessonKnowledgeSummaryView(summary: knowledge, language: language)
                    }
                }
                .padding(22)
                .frame(maxWidth: .infinity)
                .background(Color.white, in: RoundedRectangle(cornerRadius: 28, style: .continuous))
                .environment(\.colorScheme, .light)
                .offset(y: appeared ? 0 : 20)
                .opacity(appeared ? 1 : 0)
                .padding(.horizontal, 20)
                .padding(.top, 8)
                .padding(.bottom, 16)
            }
            .scrollBounceBehavior(.basedOnSize)

            VStack(spacing: 10) {
                Button(copy.primary.label, action: copy.primary.run)
                    .buttonStyle(PrimaryButtonStyle(tint: .white, foreground: LessonColors.indigo600))
                if let secondary = copy.secondary {
                    Button(secondary.label, action: secondary.run)
                        .font(.body.weight(.semibold))
                        .foregroundStyle(.white)
                        .frame(maxWidth: .infinity, minHeight: 44)
                }
            }
            .padding(.horizontal, 20)
            .padding(.top, 10)
            .padding(.bottom, 8)
        }
        .onAppear {
            withAnimation(.easeOut(duration: 0.4)) { appeared = true }
        }
        .task {
            try? await Task.sleep(nanoseconds: 350_000_000)
            withAnimation(.easeOut(duration: 0.8)) { xpShown = max(0, result.xpAwarded) }
        }
    }
}

/// How each word did, weakest first, with its strength before and after.
struct PracticeWordScoresView: View {
    let words: [PracticeWordScore]
    let language: Language

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            Text("Word by word").font(.subheadline.weight(.bold)).foregroundStyle(Theme.ink700)
            ForEach(words) { word in
                HStack(spacing: 10) {
                    VStack(alignment: .leading, spacing: 1) {
                        HStack(alignment: .firstTextBaseline, spacing: 6) {
                            Text(word.word).font(.body.weight(.bold)).foregroundStyle(Theme.ink950)
                                .environment(\.layoutDirection, language.reviewLayoutDirection)
                            Text(word.translation).font(.subheadline).foregroundStyle(Theme.ink600)
                        }
                        .lineLimit(1)
                        Text("\(word.correct) of \(word.total) right")
                            .font(.caption.monospacedDigit())
                            .foregroundStyle(Theme.ink600)
                    }
                    Spacer(minLength: 4)
                    if word.strengthBefore != word.strengthAfter {
                        WordStrengthMeter(strength: word.strengthBefore, showsLabel: false)
                        Image(systemName: "arrow.right").font(.system(size: 9, weight: .bold)).foregroundStyle(Theme.ink400)
                            .accessibilityLabel("now")
                    }
                    WordStrengthMeter(strength: word.strengthAfter)
                }
                .padding(.vertical, 7)
                .accessibilityElement(children: .combine)
                if word.id != words.last?.id { Divider() }
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}

/// Five bars and a name for how firmly a word is held ("Shaky", "Recalled", …).
struct WordStrengthMeter: View {
    let strength: Int
    var showsLabel = true

    private var tint: Color {
        switch strength {
        case 1: return ReviewPalette.rose
        case 2: return ReviewPalette.amber
        case 3: return ReviewPalette.sky
        case 4, 5: return ReviewPalette.emerald
        default: return Theme.ink300
        }
    }

    private var labelColor: Color {
        switch strength {
        case 1: return Color(hex: 0xBE123C)
        case 2: return Color(hex: 0x92400E)
        case 3: return Color(hex: 0x075985)
        case 4, 5: return Color(hex: 0x065F46)
        default: return Theme.ink600
        }
    }

    var body: some View {
        HStack(spacing: 5) {
            HStack(alignment: .bottom, spacing: 2) {
                ForEach(0..<WordStrength.max, id: \.self) { index in
                    Capsule()
                        .fill(index < strength ? tint : Theme.ink100)
                        .frame(width: 4, height: CGFloat(6 + index * 2))
                }
            }
            if showsLabel {
                Text(WordStrength.label(strength))
                    .font(.caption2.weight(.bold))
                    .foregroundStyle(labelColor)
            }
        }
        .fixedSize()
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("Strength: \(WordStrength.label(strength)), \(strength) of \(WordStrength.max)")
    }
}
