import SwiftUI

/// The Review tab's start screen (src/components/review/review-lobby.tsx): due count and start button,
/// "all caught up", or an empty deck with the ways words get in.
struct ReviewLobbyView: View {
    let language: Language
    let status: ReviewStatusResponse?
    let error: String?
    /// "due" or "new" while a session is being started.
    let starting: String?
    /// Message from the last start attempt.
    let notice: String?
    let onStart: (String) -> Void
    let onAddWords: () -> Void
    let onRetry: () -> Void

    @Environment(AppState.self) private var appState

    /// src/lib/review/plan.ts SESSION_MAX_CARDS
    private static let sessionMaxCards = 20

    var body: some View {
        VStack(alignment: .leading, spacing: 16) {
            if let error, status == nil {
                VStack(alignment: .leading, spacing: 10) {
                    Text("We couldn't load your review deck.").font(.headline).foregroundStyle(Theme.ink950)
                    Text(error).font(.subheadline).foregroundStyle(Theme.ink600)
                    Button("Try again", action: onRetry).buttonStyle(SecondaryButtonStyle())
                }
                .card(padding: 20)
            } else if let status {
                if let notice {
                    NoticeBanner(message: notice, isError: false)
                }
                if status.deckSize == 0 {
                    emptyDeck(status)
                } else if status.dueCount == 0 {
                    caughtUp(status)
                    practiceLinks
                } else {
                    ready(status)
                    practiceLinks
                }
            } else {
                skeleton
            }
        }
    }

    // MARK: States

    private var skeleton: some View {
        VStack(alignment: .leading, spacing: 14) {
            RoundedRectangle(cornerRadius: 6).fill(Theme.ink100).frame(width: 160, height: 22)
            RoundedRectangle(cornerRadius: 16).fill(Theme.ink50).frame(height: 54)
        }
        .card(padding: 20)
        .redacted(reason: .placeholder)
        .accessibilityLabel("Loading your deck")
    }

    private func ready(_ status: ReviewStatusResponse) -> some View {
        let sessionSize = min(status.dueCount, Self.sessionMaxCards)
        let minutes = max(1, Int((Double(sessionSize) * 8 / 60).rounded()))
        let more = status.dueCount > Self.sessionMaxCards ? "This session covers the \(sessionSize) most overdue. " : ""

        return VStack(alignment: .leading, spacing: 10) {
            Text("READY TO REVIEW")
                .font(.caption.weight(.bold)).tracking(0.8)
                .foregroundStyle(Theme.ink500)
            Text("\(status.dueCount) \(status.dueCount == 1 ? "card" : "cards") due")
                .font(Theme.display(34))
                .foregroundStyle(Theme.ink950)
                .contentTransition(.numericText())
            Text("\(more)About \(minutes) \(minutes == 1 ? "minute" : "minutes"). Grade honestly: missed words come back sooner, easy ones later.")
                .font(.subheadline)
                .foregroundStyle(Theme.ink600)
            startButton(mode: "due", idle: "Start review", busy: "Shuffling your cards…", icon: "play.fill")
                .padding(.top, 8)
        }
        .card(padding: 20)
    }

    private func caughtUp(_ status: ReviewStatusResponse) -> some View {
        let nextDue = ReviewFormat.dueIn(status.nextDueAt)
        return VStack(spacing: 12) {
            Image(systemName: "party.popper.fill")
                .font(.system(size: 44))
                .foregroundStyle(Theme.ember400)
            Text("All caught up!")
                .font(Theme.display(26))
                .foregroundStyle(Theme.ink950)
            Text("\(nextDue.map { "Your next cards are due \($0)." } ?? "Nothing is due right now.") Spaced review works best on schedule, so this is a great moment to learn something new.")
                .font(.subheadline)
                .foregroundStyle(Theme.ink600)
                .multilineTextAlignment(.center)
            VStack(spacing: 10) {
                Button {
                    appState.tab = .learn
                } label: {
                    Label("Continue your path", systemImage: "map.fill")
                }
                .buttonStyle(PrimaryButtonStyle())
                if status.canAddNewWords {
                    startButton(mode: "new", idle: "Learn 10 new words", busy: "Writing new words…", icon: "sparkles", secondary: true)
                }
            }
            .padding(.top, 6)
        }
        .frame(maxWidth: .infinity)
        .card(padding: 20)
    }

    private func emptyDeck(_ status: ReviewStatusResponse) -> some View {
        VStack(alignment: .leading, spacing: 12) {
            Text("Your \(language.name) deck is empty — for now")
                .font(Theme.display(24))
                .foregroundStyle(Theme.ink950)
            Text("Review brings back each word right before you'd forget it. Here's how words get into your deck:")
                .font(.subheadline)
                .foregroundStyle(Theme.ink600)
            VStack(spacing: 8) {
                wayRow("Finish a lesson", "New words from every lesson land here automatically.", icon: "book.fill", tint: Theme.ink500) {
                    appState.tab = .learn
                }
                wayRow("Save words from the tutor", "Chat with your tutor and keep the words you want to remember.", icon: "bubble.left.and.bubble.right.fill", tint: Color(hex: 0xA855F7)) {
                    appState.tab = .tutor
                }
                wayRow("Add your own", "Type in any word with its meaning.", icon: "plus.circle.fill", tint: ReviewPalette.emerald, action: onAddWords)
            }
            if status.canAddNewWords {
                startButton(mode: "new", idle: "Get 10 starter words", busy: "Writing your starter words…", icon: "sparkles")
                    .padding(.top, 4)
            }
        }
        .card(padding: 20)
    }

    // MARK: Pieces

    private func startButton(mode: String, idle: String, busy: String, icon: String, secondary: Bool = false) -> some View {
        let isBusy = starting == mode
        let label = HStack(spacing: 8) {
            if isBusy {
                ProgressView().tint(secondary ? Theme.ink700 : .white)
            } else {
                Image(systemName: icon)
            }
            Text(isBusy ? busy : idle)
        }
        return Group {
            if secondary {
                Button { onStart(mode) } label: { label }.buttonStyle(SecondaryButtonStyle())
            } else {
                Button { onStart(mode) } label: { label }.buttonStyle(PrimaryButtonStyle())
            }
        }
        .disabled(starting != nil)
    }

    private func wayRow(_ title: String, _ detail: String, icon: String, tint: Color, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            HStack(spacing: 12) {
                Image(systemName: icon).font(.title3).foregroundStyle(tint).frame(width: 28)
                VStack(alignment: .leading, spacing: 2) {
                    Text(title).font(.subheadline.weight(.bold)).foregroundStyle(Theme.ink950)
                    Text(detail).font(.footnote).foregroundStyle(Theme.ink600).multilineTextAlignment(.leading)
                }
                Spacer(minLength: 0)
                Image(systemName: "chevron.right").font(.footnote).foregroundStyle(Theme.ink300)
            }
            .padding(12)
            .background(Theme.paper, in: RoundedRectangle(cornerRadius: 14, style: .continuous))
        }
        .buttonStyle(.plain)
    }

    /// The ways into practice besides reviewing cards.
    private var practiceLinks: some View {
        VStack(spacing: 10) {
            practiceButton(
                "Word workout",
                "Your starred and weakest words, a few times each, until you can type them.",
                icon: "dumbbell.fill",
                tint: ReviewPalette.emerald,
                request: .words(language)
            )
            practiceButton(
                "Smart practice",
                "Quick checks and fresh sentences for the words you've only met in context or keep missing.",
                icon: "scope",
                tint: Theme.ink500,
                request: .smart(language)
            )
        }
    }

    private func practiceButton(_ title: String, _ detail: String, icon: String, tint: Color, request: PracticeRequest) -> some View {
        Button {
            appState.startPractice(request, language: language)
        } label: {
            HStack(spacing: 12) {
                Image(systemName: icon).font(.title3).foregroundStyle(tint).frame(width: 28)
                VStack(alignment: .leading, spacing: 2) {
                    Text(title).font(.subheadline.weight(.bold)).foregroundStyle(Theme.ink950)
                    Text(detail)
                        .font(.footnote)
                        .foregroundStyle(Theme.ink600)
                        .multilineTextAlignment(.leading)
                }
                Spacer(minLength: 0)
                Image(systemName: "chevron.right").font(.footnote).foregroundStyle(Theme.ink300)
            }
            .card(padding: 14)
        }
        .buttonStyle(.plain)
    }
}
