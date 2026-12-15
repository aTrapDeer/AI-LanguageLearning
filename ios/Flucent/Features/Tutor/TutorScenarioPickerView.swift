import SwiftUI

/// How a conversation starts (scenario-picker.tsx): unit practice, free chat, missions, or a role-play
/// the tutor opens in character.
struct TutorScenarioPickerView: View {
    let model: TutorChatModel
    let onStarted: () -> Void
    let onOpenWeb: (TutorWebLink) -> Void

    private var language: Language { model.language }
    private var busy: Bool { model.starting != nil }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 20) {
                VStack(alignment: .leading, spacing: 6) {
                    Text("Chat with your \(language.name) tutor")
                        .font(Theme.display(26))
                        .foregroundStyle(Theme.ink950)
                    if !model.levelLabel.isEmpty {
                        Text("Pitched at \(Text(model.levelLabel).bold()). Pick how to start.")
                            .font(.subheadline)
                            .foregroundStyle(Theme.ink600)
                    }
                }

                if let error = model.startError {
                    NoticeBanner(message: error)
                }
                if model.slowStart {
                    HStack(spacing: 8) {
                        ProgressView()
                        Text("Your tutor is getting ready — the first message takes a few seconds.")
                            .font(.footnote)
                            .foregroundStyle(Theme.ink600)
                    }
                    .transition(.opacity)
                }

                VStack(spacing: 12) {
                    if let unit = model.currentUnit {
                        card(
                            scenario: TutorScenario.find("unit"),
                            emoji: unit.emoji,
                            title: "Practise “\(unit.title)”",
                            description: unit.goal,
                            featured: true
                        )
                    }
                    let free = TutorScenario.find("free")
                    card(scenario: free, emoji: free.emoji, title: free.title, description: free.description)
                }

                missionsRow

                VStack(alignment: .leading, spacing: 10) {
                    Text("Role-plays")
                        .font(.caption.weight(.bold))
                        .textCase(.uppercase)
                        .tracking(0.8)
                        .foregroundStyle(Theme.ink400)
                    ForEach(TutorScenario.rolePlays) { scenario in
                        card(scenario: scenario, emoji: scenario.emoji, title: scenario.title, description: scenario.description)
                    }
                }
            }
            .padding(16)
            .animation(.easeInOut(duration: 0.2), value: model.slowStart)
        }
        .background(Theme.paper)
    }

    private func card(scenario: TutorScenario, emoji: String, title: String, description: String, featured: Bool = false) -> some View {
        let isBusy = model.starting == scenario.id
        return Button {
            Task {
                if await model.start(scenario) { onStarted() }
            }
        } label: {
            HStack(alignment: .top, spacing: 12) {
                ZStack {
                    RoundedRectangle(cornerRadius: 12, style: .continuous)
                        .fill(featured ? Color.white.opacity(0.4) : Theme.ink50)
                    if isBusy {
                        ProgressView().tint(Theme.ink700)
                    } else {
                        Text(emoji).font(.system(size: 24))
                    }
                }
                .frame(width: 46, height: 46)
                VStack(alignment: .leading, spacing: 3) {
                    Text(title).font(.body.weight(.bold)).foregroundStyle(Theme.ink950).multilineTextAlignment(.leading)
                    Text(description)
                        .font(.subheadline)
                        .foregroundStyle(featured ? Theme.ink800 : Theme.ink600)
                        .multilineTextAlignment(.leading)
                }
                Spacer(minLength: 0)
            }
            .padding(14)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background {
                if featured {
                    RoundedRectangle(cornerRadius: 18, style: .continuous)
                        .fill(LinearGradient(colors: [Theme.ember300, Theme.ember400], startPoint: .topLeading, endPoint: .bottomTrailing))
                } else {
                    RoundedRectangle(cornerRadius: 18, style: .continuous).fill(Color.white)
                }
            }
            .overlay(RoundedRectangle(cornerRadius: 18, style: .continuous).stroke(featured ? .clear : Theme.ink100, lineWidth: 1))
            .opacity(busy && !isBusy ? 0.55 : 1)
        }
        .buttonStyle(ReviewPressStyle())
        .disabled(busy)
        .accessibilityHint(isBusy ? "Starting" : "Starts a new conversation")
    }

    /// Missions are graded role-plays; they live on the web for now.
    private var missionsRow: some View {
        Button {
            onOpenWeb(TutorWebLink(title: "Missions", path: "/mission?lang=\(language.code)"))
        } label: {
            HStack(spacing: 12) {
                Image(systemName: "flag.checkered")
                    .font(.title3.weight(.semibold))
                    .foregroundStyle(Color(hex: 0x065F46))
                    .frame(width: 46, height: 46)
                    .background(Color(hex: 0xA7F3D0), in: RoundedRectangle(cornerRadius: 12, style: .continuous))
                VStack(alignment: .leading, spacing: 3) {
                    Text("Missions · graded").font(.body.weight(.bold)).foregroundStyle(Theme.ink950)
                    Text("Role-play with a goal: get to the end in the language to pass.")
                        .font(.subheadline)
                        .foregroundStyle(Theme.ink600)
                        .multilineTextAlignment(.leading)
                }
                Spacer(minLength: 0)
                Image(systemName: "chevron.right").font(.footnote).foregroundStyle(Theme.ink300)
            }
            .padding(14)
            .background(Color.white, in: RoundedRectangle(cornerRadius: 18, style: .continuous))
            .overlay(RoundedRectangle(cornerRadius: 18, style: .continuous).stroke(Theme.ink100, lineWidth: 1))
        }
        .buttonStyle(.plain)
        .disabled(busy)
    }
}

/// A web page opened from the tutor (missions, voice conversation).
struct TutorWebLink: Hashable, Identifiable {
    let title: String
    let path: String
    var id: String { path }
}

/// Friendly state when no AI provider is configured or it is down (tutor-unavailable.tsx).
struct TutorUnavailableView: View {
    var compact = false
    @Environment(AppState.self) private var appState

    var body: some View {
        VStack(spacing: compact ? 8 : 12) {
            if !compact {
                Image(systemName: "moon.stars.fill").font(.system(size: 40)).foregroundStyle(Theme.ember300)
            }
            Text("Your tutor is taking a break")
                .font(compact ? .headline : Theme.display(22))
                .foregroundStyle(Theme.ink950)
            Text(compact
                ? "You can read this conversation, but new messages can't be answered right now."
                : "Conversation practice isn't available right now. Your lessons and review deck still work, so keep your streak going there.")
                .font(.subheadline)
                .foregroundStyle(Theme.ink600)
                .multilineTextAlignment(.center)
            HStack(spacing: 10) {
                Button {
                    appState.tab = .learn
                } label: {
                    Label("Lessons", systemImage: "book.fill")
                }
                .buttonStyle(PrimaryButtonStyle())
                Button {
                    appState.tab = .review
                } label: {
                    Label("Review", systemImage: "rectangle.stack.fill")
                }
                .buttonStyle(SecondaryButtonStyle())
            }
            .padding(.top, 4)
        }
        .padding(compact ? 14 : 24)
        .frame(maxWidth: .infinity)
        .background(Color.white, in: RoundedRectangle(cornerRadius: 20, style: .continuous))
        .overlay(RoundedRectangle(cornerRadius: 20, style: .continuous).stroke(Theme.ink100, lineWidth: 1))
    }
}
