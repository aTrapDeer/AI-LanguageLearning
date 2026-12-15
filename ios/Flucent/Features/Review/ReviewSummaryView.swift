import SwiftUI

/// End of a review session (src/components/review/review-summary.tsx).
struct ReviewSummaryView: View {
    let outcome: ReviewSessionOutcome
    let language: Language
    let startingMore: Bool
    let onReviewMore: () -> Void
    let onContinuePath: () -> Void
    let onDone: () -> Void

    @State private var appeared = false

    private var result: ReviewCompleteResponse? { outcome.result }
    private var reviewed: Int { result?.reviewed ?? outcome.stats.reviewed }
    private var accuracy: Double {
        if let result { return result.accuracy }
        return reviewed > 0 ? Double(outcome.stats.correct) / Double(reviewed) : 0
    }
    private var streak: Int? { result?.streak?.current }
    private var dueCount: Int { result?.dueCount ?? 0 }

    private var title: String {
        if reviewed == 0 { return "Session closed" }
        if accuracy >= 0.9 { return "Sharp memory!" }
        if accuracy >= 0.6 { return "Review complete!" }
        return "Good work — that's how it sticks"
    }

    private var subtitle: String {
        if reviewed == 0 { return "No cards were graded, so nothing changed." }
        let cards = "\(reviewed) \(reviewed == 1 ? "card" : "cards") reviewed."
        return cards + (outcome.stats.struggled.isEmpty ? " Each one is now scheduled further out." : " The ones you missed come back sooner.")
    }

    var body: some View {
        ScrollView(showsIndicators: false) {
            VStack(spacing: 18) {
                Image(systemName: reviewed == 0 ? "rectangle.stack" : accuracy >= 0.9 ? "sparkles" : "checkmark.seal.fill")
                    .font(.system(size: 54, weight: .bold))
                    .foregroundStyle(Theme.ember300)
                    .symbolEffect(.bounce, value: appeared)
                    .padding(.top, 36)

                VStack(spacing: 8) {
                    Text(title)
                        .font(Theme.display(30))
                        .foregroundStyle(.white)
                        .multilineTextAlignment(.center)
                    Text(subtitle)
                        .font(.body)
                        .foregroundStyle(Theme.ink200)
                        .multilineTextAlignment(.center)
                }

                stats

                if hasDetails {
                    VStack(spacing: 12) {
                        banners
                        struggledList
                    }
                    .padding(18)
                    .frame(maxWidth: .infinity)
                    .background(Color.white, in: RoundedRectangle(cornerRadius: 24, style: .continuous))
                }

                actions
                    .padding(.top, 4)
            }
            .padding(.horizontal, 20)
            .padding(.bottom, 24)
        }
        .onAppear { appeared = true }
    }

    private var hasDetails: Bool {
        milestone != nil || streakLine != nil || result?.goalJustReached == true || outcome.error != nil || outcome.failedSaves > 0
            || nextDueLine != nil || !struggled.isEmpty
    }

    // MARK: Stats

    private var stats: some View {
        HStack(spacing: 10) {
            statTile(value: "+\(result?.xpGained ?? 0)", label: "XP", icon: "bolt.fill", tint: Theme.ember300)
            if reviewed > 0 {
                statTile(value: "\(Int((accuracy * 100).rounded()))%", label: "Accuracy", icon: "target", tint: ReviewPalette.emerald)
            }
            statTile(value: "\(reviewed)", label: "Reviewed", icon: "rectangle.stack.fill", tint: ReviewPalette.sky)
            if let streak {
                statTile(value: "\(streak)", label: "Streak", icon: "flame.fill", tint: Theme.ember500)
            }
        }
    }

    private func statTile(value: String, label: String, icon: String, tint: Color) -> some View {
        VStack(spacing: 4) {
            Image(systemName: icon).font(.subheadline.weight(.bold)).foregroundStyle(tint)
            Text(value).font(.title3.weight(.heavy).monospacedDigit()).foregroundStyle(.white)
            Text(label).font(.caption2.weight(.bold)).textCase(.uppercase).foregroundStyle(Theme.ink200)
        }
        .frame(maxWidth: .infinity)
        .padding(.vertical, 12)
        .background(Color.white.opacity(0.1), in: RoundedRectangle(cornerRadius: 16, style: .continuous))
    }

    // MARK: Details

    private var milestone: Int? {
        guard result?.streakExtended == true, let streak else { return nil }
        return ReviewStreaks.milestone(streak)
    }

    private var streakLine: String? {
        guard milestone == nil, result?.streakExtended == true, let streak, let upcoming = ReviewStreaks.next(after: streak) else { return nil }
        let start = streak == 1 ? "Day one of a new streak" : "Streak extended to \(streak) days"
        let left = upcoming - streak
        return "\(start) — \(left) more \(left == 1 ? "day" : "days") to reach \(upcoming)."
    }

    private var nextDueLine: String? {
        guard let nextDue = ReviewFormat.dueIn(result?.nextDueAt) else { return nil }
        return dueCount > 0 ? "\(dueCount) more \(dueCount == 1 ? "card is" : "cards are") due now" : "Next cards due \(nextDue)"
    }

    private var struggled: [ReviewCardData] {
        Array(outcome.stats.struggled.compactMap { outcome.cards[$0] }.prefix(5))
    }

    @ViewBuilder
    private var banners: some View {
        if let milestone {
            HStack(spacing: 12) {
                Image(systemName: "flame.fill").font(.title)
                Text("\(milestone)-day streak! You've shown up \(milestone) days in a row.").font(.headline)
            }
            .foregroundStyle(.white)
            .padding(14)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(LinearGradient(colors: [Color(hex: 0xF97316), Color(hex: 0xFBBF24)], startPoint: .leading, endPoint: .trailing), in: RoundedRectangle(cornerRadius: 16))
        }
        if let streakLine {
            Text(streakLine).font(.subheadline).foregroundStyle(Theme.ink600).multilineTextAlignment(.center)
        }
        if result?.goalJustReached == true {
            Label(goalText, systemImage: "target")
                .font(.subheadline.weight(.semibold))
                .foregroundStyle(Theme.success)
        }
        if outcome.error != nil || outcome.failedSaves > 0 {
            NoticeBanner(message: outcome.error != nil
                ? "We couldn't save this session's XP. Your reviews were saved; try again later."
                : "\(outcome.failedSaves) \(outcome.failedSaves == 1 ? "grade wasn't" : "grades weren't") saved because of a connection problem.")
        }
        if let nextDueLine {
            Label(nextDueLine, systemImage: "calendar.badge.clock")
                .font(.subheadline.weight(.medium))
                .foregroundStyle(Theme.ink600)
        }
    }

    private var goalText: String {
        if let daily = result?.dailyXp, let goal = result?.dailyGoal {
            return "Daily goal reached — \(daily)/\(goal) XP"
        }
        return "Daily goal reached!"
    }

    @ViewBuilder
    private var struggledList: some View {
        if !struggled.isEmpty {
            VStack(alignment: .leading, spacing: 8) {
                Text("Coming back soon")
                    .font(.caption.weight(.bold))
                    .textCase(.uppercase)
                    .foregroundStyle(Theme.ink400)
                ForEach(struggled) { card in
                    HStack(alignment: .firstTextBaseline) {
                        Text(card.word)
                            .font(.body.weight(.semibold))
                            .foregroundStyle(Theme.ink950)
                            .environment(\.layoutDirection, language.reviewLayoutDirection)
                        Spacer(minLength: 12)
                        Text(card.translation).font(.subheadline).foregroundStyle(Theme.ink600).lineLimit(1)
                    }
                }
            }
            .padding(14)
            .frame(maxWidth: .infinity, alignment: .leading)
            .overlay(RoundedRectangle(cornerRadius: 16).stroke(Theme.ink100, lineWidth: 1.5))
        }
    }

    // MARK: Actions

    private var actions: some View {
        VStack(spacing: 10) {
            if dueCount > 0 {
                Button(action: onReviewMore) {
                    HStack(spacing: 8) {
                        if startingMore { ProgressView().tint(Theme.ink950) }
                        Text(startingMore ? "Shuffling your cards…" : "Review \(dueCount) more")
                    }
                }
                .buttonStyle(PrimaryButtonStyle(tint: Theme.ember400, foreground: Theme.ink950))
                .disabled(startingMore)
            } else {
                Button("Continue your path", action: onContinuePath)
                    .buttonStyle(PrimaryButtonStyle(tint: Theme.ember400, foreground: Theme.ink950))
            }
            Button("Done", action: onDone)
                .buttonStyle(PrimaryButtonStyle(tint: Color.white.opacity(0.12)))
                .disabled(startingMore)
        }
    }
}
