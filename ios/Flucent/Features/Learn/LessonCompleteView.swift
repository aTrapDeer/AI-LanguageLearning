import SwiftUI

/// End-of-lesson screen: stars, XP, streak, celebrations, the words added to the deck, what the lesson
/// proved, the unit story and what's next (src/components/lesson/player/lesson-complete.tsx).
struct LessonCompleteView: View {
    let language: Language
    let lesson: LessonStartResponse
    let result: LessonCompleteResponse
    let bestCombo: Int
    let showRomanization: Bool
    let onContinue: () -> Void
    let onNext: (LessonNextUnit) -> Void
    let onReplay: () -> Void
    let onReview: () -> Void
    let onPractice: () -> Void
    let onOpenWeb: (LessonWebLink) -> Void

    @State private var appeared = false
    @State private var xpShown = 0

    private var passed: Bool { result.stars >= 1 }
    private var missedCount: Int { result.words.filter(\.missed).count }
    private var newCount: Int { result.words.filter(\.isNew).count }
    private var nextUnit: LessonNextUnit? {
        guard passed, let next = result.nextUnit, next.id != lesson.unit.id else { return nil }
        return next
    }

    private var title: String {
        !passed ? "Good effort!" : result.stars == 3 ? "Perfect lesson!" : "Lesson complete!"
    }

    private var subtitle: String {
        if !passed {
            return "\(result.correctCount) of \(result.totalCount) right first time — get half right to pass this unit."
        }
        if result.alreadyCompleted { return "You already finished this lesson." }
        return "\(lesson.unit.emoji) \(lesson.unit.title) · \(result.correctCount)/\(result.totalCount) right first time"
    }

    private var headlineEmoji: String {
        if result.activity?.leveledUp == true { return "🏆" }
        if result.stars == 3 { return "🌟" }
        return passed ? "🎉" : "💪"
    }

    var body: some View {
        VStack(spacing: 0) {
            ScrollView {
                VStack(spacing: 16) {
                    summaryCard
                        .offset(y: appeared ? 0 : 20)
                        .opacity(appeared ? 1 : 0)
                    if passed, result.storyAvailable != false {
                        storyLink
                    }
                    if let culture = lesson.plan.culture, !culture.isEmpty {
                        VStack(alignment: .leading, spacing: 6) {
                            Text("DID YOU KNOW?")
                                .font(.caption.weight(.bold))
                                .tracking(0.8)
                                .foregroundStyle(LessonColors.amber200)
                            Text(culture)
                                .font(.subheadline)
                                .foregroundStyle(.white.opacity(0.9))
                                .lineSpacing(2)
                                .fixedSize(horizontal: false, vertical: true)
                        }
                        .padding(16)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .background(Color.white.opacity(0.1), in: RoundedRectangle(cornerRadius: 22, style: .continuous))
                    }
                    moreLinks
                }
                .padding(.horizontal, 20)
                .padding(.top, 8)
                .padding(.bottom, 16)
            }
            .scrollBounceBehavior(.basedOnSize)

            actions
        }
        .onAppear {
            withAnimation(.easeOut(duration: 0.4)) { appeared = true }
        }
        .task {
            try? await Task.sleep(nanoseconds: 350_000_000)
            withAnimation(.easeOut(duration: 0.8)) { xpShown = max(0, result.xpAwarded) }
        }
    }

    // MARK: Summary card

    private var summaryCard: some View {
        VStack(spacing: 18) {
            VStack(spacing: 6) {
                Text(headlineEmoji)
                    .font(.system(size: 52))
                    .scaleEffect(appeared ? 1 : 0.4)
                    .rotationEffect(.degrees(appeared ? 0 : -20))
                    .animation(.spring(response: 0.5, dampingFraction: 0.5).delay(0.15), value: appeared)
                    .accessibilityHidden(true)
                Text(title)
                    .font(Theme.display(28))
                    .foregroundStyle(Theme.ink950)
                Text(subtitle)
                    .font(.subheadline)
                    .foregroundStyle(Theme.ink600)
                    .multilineTextAlignment(.center)
                LessonStarsView(stars: result.stars, size: 34, onDark: false, animated: true)
                    .padding(.top, 6)
            }

            LessonScoreTiles(xpAwarded: result.xpAwarded, xpShown: xpShown, accuracy: result.accuracy, activity: result.activity, bestCombo: bestCombo)
            LessonCelebrations(activity: result.activity)

            if !result.words.isEmpty {
                wordsSection
            }
            if let knowledge = result.knowledge, !knowledge.isEmpty {
                LessonKnowledgeSummaryView(summary: knowledge, language: language)
                    .padding(.top, result.words.isEmpty ? 0 : 4)
            }
        }
        .padding(22)
        .frame(maxWidth: .infinity)
        .background(Color.white, in: RoundedRectangle(cornerRadius: 28, style: .continuous))
        .environment(\.colorScheme, .light)
    }

    private var wordsHeading: String {
        let total = result.words.count
        if newCount == total { return "\(total) word\(total == 1 ? "" : "s") added to your review deck" }
        if newCount == 0 { return "\(total) words practised — all already in your review deck" }
        return "\(total) words practised · \(newCount) new in your review deck"
    }

    private var wordsSection: some View {
        VStack(alignment: .leading, spacing: 10) {
            Text(wordsHeading)
                .font(.subheadline.weight(.bold))
                .foregroundStyle(Theme.ink700)
            LessonFlowLayout(spacing: 6, lineSpacing: 6) {
                ForEach(Array(result.words.enumerated()), id: \.offset) { _, word in
                    HStack(spacing: 6) {
                        Text(word.word).font(.subheadline.weight(.bold)).foregroundStyle(Theme.ink950)
                        if showRomanization, let romanization = word.romanization, !romanization.isEmpty {
                            Text(romanization).font(.caption).foregroundStyle(Theme.ink400)
                        }
                        Text(word.translation).font(.subheadline).foregroundStyle(Theme.ink600)
                    }
                    .padding(.horizontal, 10)
                    .padding(.vertical, 5)
                    .background(word.missed ? LessonColors.amber50 : Theme.paper, in: Capsule())
                    .overlay(Capsule().stroke(word.missed ? LessonColors.amber300 : Theme.ink100, lineWidth: 1))
                    .accessibilityElement(children: .combine)
                    .accessibilityHint(word.missed ? "Due for review now" : "")
                }
            }
            if missedCount > 0 {
                Text("Highlighted words come up for review first.")
                    .font(.caption)
                    .foregroundStyle(LessonColors.amber700)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    // MARK: Links and actions

    private var storyLink: some View {
        Button {
            onOpenWeb(LessonWebLink(title: "Story", path: "/learn/story?lang=\(language.code)&unit=\(lesson.unit.id)"))
        } label: {
            HStack(spacing: 12) {
                Image(systemName: "headphones")
                    .font(.title3.weight(.semibold))
                    .frame(width: 46, height: 46)
                    .background(LessonColors.amber900.opacity(0.12), in: Circle())
                VStack(alignment: .leading, spacing: 2) {
                    Text("Listen to the unit story").font(.headline)
                    Text("A short conversation that uses these words")
                        .font(.subheadline)
                        .foregroundStyle(LessonColors.amber900.opacity(0.85))
                }
                Spacer(minLength: 0)
                Image(systemName: "chevron.right").font(.footnote.weight(.bold))
            }
            .foregroundStyle(LessonColors.amber900)
            .padding(16)
            .background(LessonColors.amber300, in: RoundedRectangle(cornerRadius: 22, style: .continuous))
            .contentShape(RoundedRectangle(cornerRadius: 22, style: .continuous))
        }
        .buttonStyle(LessonPressStyle())
    }

    private var moreLinks: some View {
        let knowledge = result.knowledge
        let showPractice = (knowledge?.needsWork.count ?? 0) + (knowledge?.seenInContext ?? 0) > 0
        return HStack(spacing: 18) {
            Button(action: onReview) {
                Label(missedCount > 0 ? "Review \(missedCount) tricky word\(missedCount == 1 ? "" : "s")" : "Review words", systemImage: "rectangle.stack")
            }
            if showPractice {
                Button(action: onPractice) {
                    Label("Smart practice", systemImage: "scope")
                }
            }
            if passed {
                Button(action: onReplay) {
                    Label("Replay", systemImage: "arrow.counterclockwise")
                }
            }
        }
        .font(.subheadline.weight(.semibold))
        .foregroundStyle(.white.opacity(0.9))
        .buttonStyle(.plain)
        .frame(maxWidth: .infinity)
        .padding(.top, 4)
    }

    private var actions: some View {
        VStack(spacing: 10) {
            if passed {
                Button(action: onContinue) { Text("Continue") }
                    .buttonStyle(PrimaryButtonStyle(tint: .white, foreground: LessonColors.indigo600))
                if let next = nextUnit {
                    Button { onNext(next) } label: {
                        Text("Next: \(next.emoji) \(next.title)").lineLimit(1)
                    }
                    .font(.body.weight(.semibold))
                    .foregroundStyle(.white)
                    .frame(maxWidth: .infinity, minHeight: 44)
                }
            } else {
                Button(action: onReplay) { Text("Try again") }
                    .buttonStyle(PrimaryButtonStyle(tint: .white, foreground: LessonColors.indigo600))
                Button("Back to your path", action: onContinue)
                    .font(.body.weight(.semibold))
                    .foregroundStyle(.white)
                    .frame(maxWidth: .infinity, minHeight: 44)
            }
        }
        .padding(.horizontal, 20)
        .padding(.top, 10)
        .padding(.bottom, 8)
    }
}

/// What a session proved: words verified, strengthened, and still needing work (knowledge-summary.tsx).
struct LessonKnowledgeSummaryView: View {
    let summary: LessonKnowledgeSummary
    let language: Language

    private let maxShown = 8

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            Divider()
            group(icon: "checkmark.seal.fill", tint: Theme.success, title: "Verified", hint: "Proved on their own — not just inside a sentence.", words: summary.verified)
            group(icon: "sparkles", tint: LessonColors.indigo600, title: "Strengthened", hint: nil, words: summary.strengthened)
            group(icon: "exclamationmark.triangle.fill", tint: LessonColors.amber700, title: "Needs work", hint: "These come back in reviews and Smart practice.", words: summary.needsWork)
            if summary.seenInContext > 0 {
                let count = summary.seenInContext
                Text("+\(count) new \(count == 1 ? "word" : "words") met inside sentences — we'll check \(count == 1 ? "it" : "them") on \(count == 1 ? "its" : "their") own soon.")
                    .font(.caption)
                    .foregroundStyle(Theme.ink600)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    @ViewBuilder
    private func group(icon: String, tint: Color, title: String, hint: String?, words: [LessonWordChange]) -> some View {
        if !words.isEmpty {
            VStack(alignment: .leading, spacing: 6) {
                HStack(spacing: 6) {
                    Image(systemName: icon).foregroundStyle(tint)
                    Text(title).foregroundStyle(Theme.ink700)
                    Text("\(words.count)").foregroundStyle(Theme.ink300)
                }
                .font(.subheadline.weight(.bold))
                if let hint {
                    Text(hint).font(.caption).foregroundStyle(Theme.ink600)
                }
                LessonFlowLayout(spacing: 6, lineSpacing: 6) {
                    ForEach(words.prefix(maxShown)) { word in
                        HStack(spacing: 5) {
                            Text(word.word).font(.subheadline.weight(.bold)).foregroundStyle(Theme.ink950)
                            Text(word.translation).font(.subheadline).foregroundStyle(Theme.ink600)
                            if word.after == "known" && word.before != "known" {
                                Text("KNOWN").font(.system(size: 10, weight: .bold)).foregroundStyle(Theme.success)
                            }
                        }
                        .padding(.horizontal, 10)
                        .padding(.vertical, 4)
                        .background(tint.opacity(0.08), in: Capsule())
                        .overlay(Capsule().stroke(tint.opacity(0.25), lineWidth: 1))
                    }
                    if words.count > maxShown {
                        Text("+\(words.count - maxShown) more").font(.caption).foregroundStyle(Theme.ink600)
                    }
                }
            }
        }
    }
}

/// XP, accuracy, streak and best combo at the end of a session.
struct LessonScoreTiles: View {
    let xpAwarded: Int
    /// Counts up to `xpAwarded`.
    let xpShown: Int
    let accuracy: Double
    let activity: LessonActivityResult?
    let bestCombo: Int

    var body: some View {
        LazyVGrid(columns: [GridItem(.flexible(), spacing: 10), GridItem(.flexible(), spacing: 10)], spacing: 10) {
            tile(icon: "bolt.fill", label: "XP", tint: Theme.ember500) {
                Text("+\(xpShown)")
                    .contentTransition(.numericText(value: Double(xpShown)))
            }
            .accessibilityLabel("\(xpAwarded) XP gained")
            tile(icon: "scope", label: "Accuracy", tint: Theme.success) {
                Text("\(Int((min(1, max(0, accuracy)) * 100).rounded()))%")
            }
            if let streak = activity?.streak.current {
                tile(icon: "flame.fill", label: "Streak", tint: LessonColors.orange500) {
                    Text("\(streak) \(streak == 1 ? "day" : "days")")
                }
            }
            if bestCombo >= 3 {
                tile(icon: "sparkles", label: "Best combo", tint: LessonColors.indigo600) {
                    Text("🔥 \(bestCombo)")
                }
            }
        }
    }

    private func tile<Value: View>(icon: String, label: String, tint: Color, @ViewBuilder value: () -> Value) -> some View {
        VStack(spacing: 4) {
            Label(label.uppercased(), systemImage: icon)
                .font(.caption2.weight(.bold))
                .tracking(0.5)
                .foregroundStyle(tint)
            value()
                .font(.title3.weight(.heavy).monospacedDigit())
                .foregroundStyle(Theme.ink950)
        }
        .frame(maxWidth: .infinity, minHeight: 66)
        .background(tint.opacity(0.08), in: RoundedRectangle(cornerRadius: 16, style: .continuous))
        .overlay(RoundedRectangle(cornerRadius: 16, style: .continuous).stroke(tint.opacity(0.25), lineWidth: 1.5))
        .accessibilityElement(children: .combine)
    }
}

/// "Level up!" and "Daily goal reached" at the end of a session.
struct LessonCelebrations: View {
    let activity: LessonActivityResult?

    var body: some View {
        if let activity, activity.leveledUp || activity.goalJustReached {
            VStack(spacing: 8) {
                if activity.leveledUp {
                    banner("🏆", "Level up! You're now Level \(activity.level) · \(LearnLevels.cefr(activity.level)) \(LearnLevels.label(activity.level)).", tint: Theme.ember500)
                }
                if activity.goalJustReached {
                    banner("🎯", "Daily goal reached — \(activity.dailyXp)/\(activity.dailyGoal) XP today.", tint: Theme.success)
                }
            }
        }
    }

    private func banner(_ emoji: String, _ text: String, tint: Color) -> some View {
        HStack(spacing: 10) {
            Text(emoji).font(.title3)
            Text(text)
                .font(.subheadline.weight(.semibold))
                .foregroundStyle(Theme.ink900)
                .frame(maxWidth: .infinity, alignment: .leading)
        }
        .padding(12)
        .background(tint.opacity(0.1), in: RoundedRectangle(cornerRadius: 14, style: .continuous))
    }
}
