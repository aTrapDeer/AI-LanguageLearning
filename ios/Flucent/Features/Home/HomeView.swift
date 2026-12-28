import SwiftUI

struct HomeView: View {
    @Environment(AuthStore.self) private var auth
    @Environment(AppState.self) private var appState
    @State private var notifications = NotificationManager.shared

    var body: some View {
        NavigationStack {
            ZStack {
                Theme.paper.ignoresSafeArea()
                content
            }
            .navigationTitle("")
            .toolbar {
                ToolbarItem(placement: .topBarLeading) { LanguageMenu() }
                ToolbarItem(placement: .topBarTrailing) { streakBadge }
            }
            .refreshable { await appState.reloadSummary(language: auth.activeLanguage) }
            .task { await notifications.refreshAuthorization() }
        }
    }

    @ViewBuilder
    private var content: some View {
        if let summary = appState.summary, summary.language == auth.activeLanguage.code {
            ScrollView {
                VStack(alignment: .leading, spacing: 16) {
                    greeting(summary)
                    todayCard(summary)
                    continueCard(summary)
                    if notifications.shouldOfferReminders {
                        reminderPrompt
                            .transition(.opacity.combined(with: .move(edge: .top)))
                    }
                    reviewCard(summary)
                    practiceLinks
                    levelCard(summary)
                }
                .padding(16)
            }
        } else if let error = appState.summaryError {
            ErrorStateView(message: error) {
                Task { await appState.reloadSummary(language: auth.activeLanguage) }
            }
        } else {
            LoadingView()
        }
    }

    private var streakBadge: some View {
        let streak = appState.summary?.streak
        return HStack(spacing: 4) {
            Image(systemName: "flame.fill").foregroundStyle(streak?.todayDone == true ? Theme.ember500 : Theme.ink300)
            Text("\(streak?.current ?? 0)").font(.headline.monospacedDigit()).foregroundStyle(Theme.ink950)
        }
        .padding(.horizontal, 10)
        .padding(.vertical, 6)
        .background(Color.white, in: Capsule())
    }

    private func greeting(_ summary: LearnerSummary) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(greetingText).font(.subheadline.weight(.medium)).foregroundStyle(Theme.ink600)
            Text(summary.streak.atRisk ? "Keep your streak going" : "Ready for today's \(summary.languageName)?")
                .font(Theme.display(28))
                .foregroundStyle(Theme.ink950)
        }
        .padding(.top, 4)
    }

    private var greetingText: String {
        let hour = Calendar.current.component(.hour, from: Date())
        let part = hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening"
        return "\(part), \(auth.user?.firstName ?? "there")"
    }

    private func todayCard(_ summary: LearnerSummary) -> some View {
        HStack(spacing: 18) {
            ZStack {
                Circle().stroke(Theme.ink100, lineWidth: 10)
                Circle()
                    .trim(from: 0, to: summary.today.xp > 0 ? max(0.02, min(1, summary.today.ratio)) : 0)
                    .stroke(summary.today.goalReached ? Theme.success : Theme.ember400, style: StrokeStyle(lineWidth: 10, lineCap: .round))
                    .rotationEffect(.degrees(-90))
                VStack(spacing: 0) {
                    Text("\(summary.today.xp)").font(.title2.weight(.heavy).monospacedDigit()).foregroundStyle(Theme.ink950)
                    Text("XP").font(.caption2.weight(.bold)).foregroundStyle(Theme.ink500)
                }
            }
            .frame(width: 84, height: 84)

            VStack(alignment: .leading, spacing: 6) {
                Text(summary.today.goalReached ? "Daily goal reached 🎉" : "Today's goal: \(summary.today.goal) XP")
                    .font(.headline).foregroundStyle(Theme.ink950)
                Text("\(summary.streak.current)-day streak · best \(summary.streak.longest)")
                    .font(.subheadline).foregroundStyle(Theme.ink600)
                Text("\(summary.knowledge.known) words known · \(summary.totalXp) XP total")
                    .font(.subheadline).foregroundStyle(Theme.ink600)
            }
            Spacer(minLength: 0)
        }
        .card()
    }

    @ViewBuilder
    private func continueCard(_ summary: LearnerSummary) -> some View {
        if let unit = summary.nextUnit {
            VStack(alignment: .leading, spacing: 12) {
                Text("UP NEXT · LEVEL \(summary.level) · \(summary.cefr)")
                    .font(.caption.weight(.bold)).tracking(0.8).foregroundStyle(Theme.ember300)
                HStack(alignment: .top, spacing: 12) {
                    Text(unit.emoji).font(.system(size: 40))
                    VStack(alignment: .leading, spacing: 4) {
                        Text(unit.title).font(Theme.display(24)).foregroundStyle(.white)
                        Text(unit.goal).font(.subheadline).foregroundStyle(Theme.ink200)
                    }
                }
                Button {
                    appState.openLesson(unitId: unit.id)
                } label: {
                    Label("Continue", systemImage: "play.fill")
                }
                .buttonStyle(PrimaryButtonStyle(tint: Theme.ember400, foreground: Theme.ink950))
            }
            .padding(18)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(
                LinearGradient(colors: [Theme.ink900, Theme.ink700], startPoint: .topLeading, endPoint: .bottomTrailing),
                in: RoundedRectangle(cornerRadius: 24, style: .continuous)
            )
        } else {
            VStack(alignment: .leading, spacing: 8) {
                Text("Level \(summary.level) complete 🎉").font(.headline)
                Text("Take the level test to move up, or keep reviewing.").font(.subheadline).foregroundStyle(Theme.ink600)
                NavigationLink("Take the level test") {
                    WebScreen(title: "Level test", path: "/level-test?lang=\(summary.language)")
                }
                .buttonStyle(PrimaryButtonStyle())
            }
            .card()
        }
    }

    /// Offers daily reminders to learners who haven't turned them on (e.g. signed in to an existing account).
    private var reminderPrompt: some View {
        VStack(alignment: .leading, spacing: 14) {
            HStack(alignment: .top, spacing: 14) {
                Image(systemName: "bell.badge.fill")
                    .font(.title2).foregroundStyle(Theme.ember500)
                    .frame(width: 44, height: 44)
                    .background(Theme.ember100, in: RoundedRectangle(cornerRadius: 12))
                VStack(alignment: .leading, spacing: 4) {
                    Text("Get a daily practice reminder").font(.headline).foregroundStyle(Theme.ink950)
                    Text("A nudge at \(reminderTimeText) on days you haven't practised yet, plus a heads-up before your streak ends.")
                        .font(.subheadline).foregroundStyle(Theme.ink600)
                        .fixedSize(horizontal: false, vertical: true)
                }
            }
            HStack(spacing: 10) {
                Button("Turn on") { Task { await enableReminders() } }
                    .buttonStyle(PrimaryButtonStyle())
                Button("Not now") {
                    withAnimation { notifications.reminderPromptDismissed = true }
                }
                .buttonStyle(SecondaryButtonStyle())
            }
        }
        .card()
    }

    private var reminderTimeText: String {
        let time = notifications.reminderTime
        let date = Calendar.current.date(bySettingHour: time.hour ?? 19, minute: time.minute ?? 0, second: 0, of: Date()) ?? Date()
        return date.formatted(date: .omitted, time: .shortened)
    }

    private func enableReminders() async {
        let granted = await notifications.requestPermission()
        guard granted else {
            withAnimation { notifications.reminderPromptDismissed = true }
            return
        }
        await appState.reloadSummary(language: auth.activeLanguage)
    }

    private func reviewCard(_ summary: LearnerSummary) -> some View {
        Button {
            appState.tab = .review
        } label: {
            HStack(spacing: 14) {
                Image(systemName: "rectangle.stack.fill")
                    .font(.title2).foregroundStyle(Theme.ink500)
                    .frame(width: 44, height: 44)
                    .background(Theme.ink50, in: RoundedRectangle(cornerRadius: 12))
                VStack(alignment: .leading, spacing: 2) {
                    Text(summary.review.dueCount > 0 ? "\(summary.review.dueCount) \(summary.review.dueCount == 1 ? "word" : "words") to review" : "Reviews done for now")
                        .font(.headline).foregroundStyle(Theme.ink950)
                    Text("\(summary.vocabulary.total) \(summary.vocabulary.total == 1 ? "word" : "words") in your deck").font(.subheadline).foregroundStyle(Theme.ink600)
                }
                Spacer()
                Image(systemName: "chevron.right").foregroundStyle(Theme.ink300)
            }
            .card()
        }
        .buttonStyle(.plain)
    }

    private var practiceLinks: some View {
        let lang = auth.activeLanguage.code
        return VStack(alignment: .leading, spacing: 10) {
            Text("More practice").font(.headline).foregroundStyle(Theme.ink950).padding(.leading, 4)
            VStack(spacing: 0) {
                sessionRow("Word workout", "Starred words first, then your weakest", "dumbbell.fill", request: .words(auth.activeLanguage))
                Divider().padding(.leading, 56)
                sessionRow("Smart practice", "Shaky words, inside sentences", "sparkles", request: .smart(auth.activeLanguage))
                Divider().padding(.leading, 56)
                practiceRow("Missions", "Role-play real situations", "flag.checkered", path: "/mission?lang=\(lang)")
                Divider().padding(.leading, 56)
                practiceRow("Voice conversation", "Talk out loud with your tutor", "waveform", path: "/learn/conversation?lang=\(lang)")
                Divider().padding(.leading, 56)
                practiceRow("Level test", "Test out of your level", "checkmark.seal", path: "/level-test?lang=\(lang)")
                Divider().padding(.leading, 56)
                practiceRow("Travel mode", "Live translation on the go", "airplane", path: "/travel")
            }
            .background(Color.white, in: RoundedRectangle(cornerRadius: 20, style: .continuous))
            .overlay(RoundedRectangle(cornerRadius: 20, style: .continuous).stroke(Theme.ink100, lineWidth: 1))
        }
    }

    private func practiceRow(_ title: String, _ subtitle: String, _ icon: String, path: String) -> some View {
        NavigationLink {
            WebScreen(title: title, path: path)
        } label: {
            practiceLabel(title, subtitle, icon)
        }
        .buttonStyle(.plain)
    }

    /// A practice session the app plays itself.
    private func sessionRow(_ title: String, _ subtitle: String, _ icon: String, request: PracticeRequest) -> some View {
        Button {
            appState.startPractice(request, language: auth.activeLanguage)
        } label: {
            practiceLabel(title, subtitle, icon)
        }
        .buttonStyle(.plain)
    }

    private func practiceLabel(_ title: String, _ subtitle: String, _ icon: String) -> some View {
        HStack(spacing: 14) {
            Image(systemName: icon).font(.body.weight(.semibold)).foregroundStyle(Theme.ink500).frame(width: 28)
                .accessibilityHidden(true)
            VStack(alignment: .leading, spacing: 1) {
                Text(title).font(.body.weight(.semibold)).foregroundStyle(Theme.ink950)
                Text(subtitle).font(.footnote).foregroundStyle(Theme.ink600)
            }
            Spacer()
            Image(systemName: "chevron.right").font(.footnote).foregroundStyle(Theme.ink300)
        }
        .padding(.horizontal, 14)
        .padding(.vertical, 12)
        .contentShape(Rectangle())
    }

    private func levelCard(_ summary: LearnerSummary) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack {
                Text("Level \(summary.level) · \(summary.levelLabel)").font(.headline).foregroundStyle(Theme.ink950)
                Spacer()
                Text("\(summary.levelProgress.completed)/\(summary.levelProgress.total) units")
                    .font(.subheadline.monospacedDigit()).foregroundStyle(Theme.ink600)
            }
            ProgressView(value: summary.levelProgress.ratio).tint(Theme.ink500)
            ForEach(summary.units) { unit in
                Button {
                    if unit.unlocked { appState.openLesson(unitId: unit.id) }
                } label: {
                    HStack(spacing: 12) {
                        Text(unit.emoji).font(.title2).opacity(unit.unlocked ? 1 : 0.4)
                        VStack(alignment: .leading, spacing: 1) {
                            Text(unit.title).font(.subheadline.weight(.semibold)).foregroundStyle(Theme.ink950)
                            Text(unit.goal).font(.caption).foregroundStyle(Theme.ink600).lineLimit(1)
                        }
                        Spacer()
                        if unit.completed {
                            HStack(spacing: 1) {
                                ForEach(0..<3, id: \.self) { index in
                                    Image(systemName: index < unit.stars ? "star.fill" : "star")
                                        .font(.caption2).foregroundStyle(Theme.ember400)
                                }
                            }
                        } else if !unit.unlocked {
                            Image(systemName: "lock.fill").font(.caption).foregroundStyle(Theme.ink500)
                        }
                    }
                    .padding(.vertical, 4)
                }
                .buttonStyle(.plain)
                .disabled(!unit.unlocked)
            }
        }
        .card()
    }
}

/// Toolbar menu to switch the language being studied.
struct LanguageMenu: View {
    @Environment(AuthStore.self) private var auth

    var body: some View {
        Menu {
            ForEach(auth.user?.learningLanguages ?? [], id: \.self) { code in
                if let language = Language.find(code) {
                    Button {
                        Task { try? await auth.setActiveLanguage(code) }
                    } label: {
                        if code == auth.activeLanguage.code {
                            Label("\(language.flag) \(language.name)", systemImage: "checkmark")
                        } else {
                            Text("\(language.flag) \(language.name)")
                        }
                    }
                }
            }
        } label: {
            HStack(spacing: 6) {
                Text(auth.activeLanguage.flag).font(.title3)
                Text(auth.activeLanguage.name).font(.headline).foregroundStyle(Theme.ink950)
                Image(systemName: "chevron.down").font(.caption.weight(.bold)).foregroundStyle(Theme.ink400)
            }
        }
    }
}
