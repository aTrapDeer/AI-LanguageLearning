import SwiftUI

/// A lesson to play full-screen.
struct LessonLaunch: Identifiable {
    let id = UUID()
    let language: Language
    let unitId: String
    let preview: LessonUnitPreview?
}

/// Asks the server once per unit per app session to get a lesson ready before it is tapped.
@MainActor
enum LessonPreparer {
    private static var asked = Set<String>()

    static func prepare(language: String, unitId: String) {
        let key = "\(language)|\(unitId)"
        guard asked.insert(key).inserted else { return }
        struct Body: Encodable { let language: String; let unitId: String }
        Task {
            do {
                let _: EmptyResponse = try await APIClient.shared.post("/api/lessons/prepare", body: Body(language: language, unitId: unitId))
            } catch {
                asked.remove(key)
            }
        }
    }
}

/// The Learn tab: the current level's units as a path (src/app/learn/journey + src/components/lesson/path).
/// Tapping an unlocked unit plays its lesson full-screen. Home's "Continue" lands here through
/// `AppState.pendingLessonUnitId`.
struct LearnTabView: View {
    @Environment(AuthStore.self) private var auth
    @Environment(AppState.self) private var appState
    @Environment(\.scenePhase) private var scenePhase

    @State private var path: LessonPathResponse?
    @State private var pathError: String?
    @State private var viewLevel: Int?
    /// Follow the learner's own level (so a level-up moves the path along).
    @State private var followsLearnerLevel = true
    @State private var levelTest: LessonLevelTestStatus?
    @State private var launch: LessonLaunch?
    @State private var webLink: LessonWebLink?
    @State private var lockedShakes: [String: CGFloat] = [:]
    @State private var loadToken = 0

    private var language: Language { auth.activeLanguage }

    var body: some View {
        NavigationStack {
            ZStack {
                LessonBackground()
                content
            }
            .navigationTitle("Learn")
            .navigationBarTitleDisplayMode(.inline)
            .toolbarBackground(LessonColors.nightTop, for: .navigationBar)
            .toolbarBackground(.visible, for: .navigationBar)
            .toolbarColorScheme(.dark, for: .navigationBar)
            .navigationDestination(item: $webLink) { link in
                WebScreen(title: link.title, path: link.path)
            }
        }
        .fullScreenCover(item: $launch, onDismiss: { Task { await reload() } }) { launch in
            LessonPlayerView(language: launch.language, unitId: launch.unitId, preview: launch.preview) {
                self.launch = nil
            }
            .environment(auth)
            .environment(appState)
        }
        .task(id: language.code) {
            // Runs again whenever the tab reappears: only a language change starts the path over.
            if path?.language == language.code {
                await reload()
                return
            }
            path = nil
            pathError = nil
            levelTest = nil
            viewLevel = nil
            followsLearnerLevel = true
            await loadPath(level: nil)
        }
        .onChange(of: appState.pendingLessonUnitId, initial: true) { _, unitId in
            guard let unitId else { return }
            appState.pendingLessonUnitId = nil
            openLesson(unitId: unitId)
        }
        .onChange(of: scenePhase) { _, phase in
            guard phase == .active, launch == nil, path != nil else { return }
            Task { await reload() }
        }
        // A level test, story or mission just left, or a checkpoint just taken, can change the path.
        .onChange(of: webLink) { _, link in
            guard link == nil, path != nil else { return }
            Task { await reload() }
        }
        .onChange(of: appState.practiceRounds) {
            guard path != nil else { return }
            Task { await reload() }
        }
    }

    // MARK: Content

    @ViewBuilder
    private var content: some View {
        if let path, path.language == language.code {
            ScrollView {
                VStack(spacing: 18) {
                    if path.hasProgress {
                        header(path)
                        units(path)
                    } else {
                        startCard
                    }
                }
                .padding(.horizontal, 16)
                .padding(.top, 12)
                .padding(.bottom, 28)
            }
            .refreshable {
                await reload()
                await appState.reloadSummary(language: language)
            }
        } else if let pathError {
            ErrorStateView(message: pathError) {
                Task { await loadPath(level: viewLevel) }
            }
            .frame(height: 320)
            .background(Color.white, in: RoundedRectangle(cornerRadius: 28, style: .continuous))
            .padding(20)
        } else {
            skeleton
        }
    }

    private var skeleton: some View {
        let offsets: [CGFloat] = [0, 40, 60, 40, 0, -40]
        return ScrollView {
            VStack(spacing: 22) {
                RoundedRectangle(cornerRadius: 26, style: .continuous)
                    .fill(Color.white.opacity(0.1))
                    .frame(height: 170)
                ForEach(offsets.indices, id: \.self) { index in
                    Circle()
                        .fill(Color.white.opacity(0.1))
                        .frame(width: 68, height: 68)
                        .offset(x: offsets[index])
                }
            }
            .padding(16)
        }
        .scrollDisabled(true)
        .accessibilityLabel("Loading your path")
    }

    private var startCard: some View {
        VStack(spacing: 12) {
            Text("🌍").font(.system(size: 52))
            Text("Start learning \(language.name)")
                .font(Theme.display(26))
                .foregroundStyle(Theme.ink950)
                .multilineTextAlignment(.center)
            Text("Add \(language.name) to your account and we'll set up your path at the right level.")
                .font(.body)
                .foregroundStyle(Theme.ink600)
                .multilineTextAlignment(.center)
            Button("Add \(language.name)") {
                webLink = LessonWebLink(
                    title: "Add \(language.name)",
                    path: "/account-setup?mode=add-language&lang=\(language.code)&redirect=/learn/journey?lang=\(language.code)"
                )
            }
            .buttonStyle(PrimaryButtonStyle())
            .padding(.top, 6)
        }
        .padding(24)
        .background(Color.white, in: RoundedRectangle(cornerRadius: 28, style: .continuous))
        .padding(.top, 30)
    }

    // MARK: Header

    private func header(_ path: LessonPathResponse) -> some View {
        let level = path.level
        let completed = path.units.filter(\.completed).count
        let total = path.units.count
        let summary = appState.summary?.language == language.code ? appState.summary : nil

        return VStack(alignment: .leading, spacing: 14) {
            HStack(spacing: 10) {
                Text(language.flag).font(.system(size: 34))
                VStack(alignment: .leading, spacing: 1) {
                    Text(language.name).font(.headline.weight(.heavy)).foregroundStyle(.white).lineLimit(1)
                    Text("Your learning path").font(.caption).foregroundStyle(.white.opacity(0.7))
                }
                Spacer(minLength: 6)
                if let summary {
                    HStack(spacing: 6) {
                        statPill(icon: "flame.fill", value: "\(summary.streak.current)", tint: summary.streak.todayDone ? Theme.ember400 : .white.opacity(0.5))
                            .accessibilityLabel("\(summary.streak.current)-day streak")
                        statPill(icon: "bolt.fill", value: "\(summary.totalXp)", tint: LessonColors.amber300)
                            .accessibilityLabel("\(summary.totalXp) XP")
                        goalRing(summary.today)
                    }
                }
            }

            HStack(spacing: 8) {
                levelButton("chevron.left", label: "Previous level", enabled: level > LearnLevels.minLevel) { changeLevel(to: level - 1, path: path) }
                VStack(spacing: 2) {
                    Text(level == path.learnerLevel ? "YOUR LEVEL" : level < path.learnerLevel ? "EARLIER LEVEL" : "COMING UP")
                        .font(.caption2.weight(.bold))
                        .tracking(0.8)
                        .foregroundStyle(.white.opacity(0.6))
                    Text("Level \(level) · \(Text(LearnLevels.cefr(level)).foregroundStyle(LessonColors.amber300)) \(LearnLevels.label(level))")
                        .font(.headline.weight(.heavy))
                        .foregroundStyle(.white)
                        .lineLimit(1)
                        .minimumScaleFactor(0.8)
                }
                .frame(maxWidth: .infinity)
                levelButton("chevron.right", label: "Next level", enabled: level < LearnLevels.maxLevel) { changeLevel(to: level + 1, path: path) }
            }

            HStack(spacing: 10) {
                GeometryReader { proxy in
                    ZStack(alignment: .leading) {
                        Capsule().fill(Color.white.opacity(0.15))
                        Capsule()
                            .fill(LinearGradient(colors: [LessonColors.emerald400, Color(hex: 0xA3E635)], startPoint: .leading, endPoint: .trailing))
                            .frame(width: total > 0 ? proxy.size.width * CGFloat(completed) / CGFloat(total) : 0)
                    }
                }
                .frame(height: 8)
                Text("\(completed)/\(total) units")
                    .font(.caption.weight(.semibold).monospacedDigit())
                    .foregroundStyle(.white.opacity(0.8))
            }
            .accessibilityElement(children: .combine)
            .accessibilityLabel("Level \(level) progress: \(completed) of \(total) units")

            if level > path.learnerLevel {
                Text("Just peeking — finish level \(path.learnerLevel) or pass its level test to unlock these units.")
                    .font(.caption)
                    .foregroundStyle(.white.opacity(0.7))
                    .frame(maxWidth: .infinity)
                    .multilineTextAlignment(.center)
            }

            if level == path.learnerLevel, let levelTest {
                levelTestEntry(levelTest)
            }
        }
        .padding(16)
        .background(Color.white.opacity(0.1), in: RoundedRectangle(cornerRadius: 26, style: .continuous))
        .overlay(RoundedRectangle(cornerRadius: 26, style: .continuous).stroke(Color.white.opacity(0.15), lineWidth: 1))
    }

    private func statPill(icon: String, value: String, tint: Color) -> some View {
        HStack(spacing: 3) {
            Image(systemName: icon).foregroundStyle(tint)
            Text(value).foregroundStyle(.white)
        }
        .font(.caption.weight(.bold).monospacedDigit())
        // Without this the row squeezes the pill until only the icon is left.
        .fixedSize()
        .padding(.horizontal, 8)
        .padding(.vertical, 5)
        .background(Color.white.opacity(0.12), in: Capsule())
    }

    private func goalRing(_ today: LearnerSummary.Today) -> some View {
        ZStack {
            Circle().stroke(Color.white.opacity(0.18), lineWidth: 4)
            Circle()
                .trim(from: 0, to: today.xp > 0 ? max(0.02, min(1, today.ratio)) : 0)
                .stroke(today.goalReached ? LessonColors.emerald400 : Theme.ember400, style: StrokeStyle(lineWidth: 4, lineCap: .round))
                .rotationEffect(.degrees(-90))
            Image(systemName: today.goalReached ? "checkmark" : "target")
                .font(.system(size: 11, weight: .bold))
                .foregroundStyle(.white)
        }
        .frame(width: 30, height: 30)
        .accessibilityElement()
        .accessibilityLabel("Today: \(today.xp) of \(today.goal) XP")
    }

    private func levelButton(_ icon: String, label: String, enabled: Bool, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Image(systemName: icon)
                .font(.system(size: 16, weight: .bold))
                .foregroundStyle(.white)
                .frame(width: 40, height: 40)
                .background(Color.white.opacity(0.12), in: Circle())
        }
        .buttonStyle(.plain)
        .disabled(!enabled)
        .opacity(enabled ? 1 : 0.3)
        .accessibilityLabel(label)
    }

    @ViewBuilder
    private func levelTestEntry(_ status: LessonLevelTestStatus) -> some View {
        switch status.state {
        case "available", "in_progress":
            let running = status.state == "in_progress"
            Button {
                webLink = LessonWebLink(title: "Level test", path: "/level-test?lang=\(language.code)")
            } label: {
                HStack(spacing: 12) {
                    Image(systemName: running ? "play.circle.fill" : "graduationcap.fill")
                        .font(.system(size: 18, weight: .semibold))
                        .foregroundStyle(LessonColors.amber900)
                        .frame(width: 36, height: 36)
                        .background(LessonColors.amber300, in: RoundedRectangle(cornerRadius: 10, style: .continuous))
                    VStack(alignment: .leading, spacing: 2) {
                        Text(running ? "Continue your level test" : "Test out of Level \(status.learnerLevel) · \(LearnLevels.cefr(status.learnerLevel))")
                            .font(.subheadline.weight(.heavy))
                            .foregroundStyle(.white)
                        Text(running ? "Pick up where you left off" : levelTestDetail(status))
                            .font(.caption)
                            .foregroundStyle(.white.opacity(0.7))
                    }
                    Spacer(minLength: 0)
                    Image(systemName: "arrow.right").font(.footnote.weight(.bold)).foregroundStyle(.white)
                }
                .padding(10)
                .background(LessonColors.amber300.opacity(0.15), in: RoundedRectangle(cornerRadius: 16, style: .continuous))
                .overlay(RoundedRectangle(cornerRadius: 16, style: .continuous).stroke(LessonColors.amber200.opacity(0.4), lineWidth: 1))
                .contentShape(RoundedRectangle(cornerRadius: 16, style: .continuous))
            }
            .buttonStyle(LessonPressStyle())
        case "cooldown":
            Label("Next level test: \(formattedDate(status.nextAvailableAt))", systemImage: "calendar.badge.clock")
                .font(.subheadline)
                .foregroundStyle(.white.opacity(0.75))
        default:
            EmptyView()
        }
    }

    private func levelTestDetail(_ status: LessonLevelTestStatus) -> String {
        var parts: [String] = []
        if let passMark = status.passMark { parts.append("\(Int((passMark * 100).rounded()))% to pass") }
        parts.append("once a week")
        if let minutes = status.minutesPerStage { parts.append("about \(minutes) min") }
        return parts.joined(separator: " · ")
    }

    private func formattedDate(_ iso: String?) -> String {
        guard let iso else { return "" }
        let parser = ISO8601DateFormatter()
        parser.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        let date = parser.date(from: iso) ?? ISO8601DateFormatter().date(from: iso)
        return date?.formatted(.dateTime.weekday(.abbreviated).month(.abbreviated).day()) ?? ""
    }

    // MARK: Units

    /// The current unit: an unfinished one, else the first unlocked unit not yet passed.
    private func currentUnit(_ units: [LessonPathUnit]) -> LessonPathUnit? {
        units.first { $0.unlocked && $0.inProgress != nil } ?? units.first { $0.unlocked && !$0.completed }
    }

    private func units(_ path: LessonPathResponse) -> some View {
        let current = currentUnit(path.units)
        return VStack(spacing: 0) {
            ForEach(Array(path.units.enumerated()), id: \.element.id) { index, unit in
                let previous = index > 0 ? path.units[index - 1] : nil
                LessonPathRow(
                    unit: unit,
                    isCurrent: current?.id == unit.id,
                    isFirst: index == 0,
                    isLast: index == path.units.count - 1,
                    lockReason: lockReason(unit, previous: previous, learnerLevel: path.learnerLevel),
                    shakes: lockedShakes[unit.id] ?? 0,
                    onOpen: { tap(unit) },
                    onStory: unit.story?.available == true ? {
                        webLink = LessonWebLink(title: "Story", path: "/learn/story?lang=\(language.code)&unit=\(unit.id)")
                    } : nil,
                    onMission: unit.mission.flatMap { mission in
                        mission.unlocked ? { webLink = LessonWebLink(title: mission.title, path: mission.href) } : nil
                    }
                )
                if let checkpoint = path.checkpoints?.first(where: { $0.afterUnitId == unit.id }) {
                    LessonCheckpointCard(checkpoint: checkpoint) {
                        LessonHaptics.tap()
                        appState.startPractice(.checkpoint(language, id: checkpoint.id), language: language)
                    }
                    .padding(.top, 2)
                    .padding(.bottom, index == path.units.count - 1 ? 0 : 16)
                }
            }
        }
    }

    private func lockReason(_ unit: LessonPathUnit, previous: LessonPathUnit?, learnerLevel: Int) -> String {
        if unit.level > learnerLevel { return "Reach level \(unit.level) to unlock" }
        if let previous { return "Finish “\(previous.title)” to unlock" }
        return "Locked"
    }

    private func tap(_ unit: LessonPathUnit) {
        guard unit.unlocked else {
            LessonHaptics.warning()
            withAnimation(.linear(duration: 0.35)) { lockedShakes[unit.id, default: 0] += 1 }
            return
        }
        LessonHaptics.tap()
        launch = LessonLaunch(language: language, unitId: unit.id, preview: LessonUnitPreview(unit))
    }

    private func openLesson(unitId: String) {
        guard launch == nil else { return }
        let preview: LessonUnitPreview?
        if let unit = path?.units.first(where: { $0.id == unitId }) {
            preview = LessonUnitPreview(unit)
        } else if let unit = appState.summary?.units.first(where: { $0.id == unitId }) {
            preview = LessonUnitPreview(unit)
        } else if let unit = appState.summary?.nextUnit, unit.id == unitId {
            preview = LessonUnitPreview(unit)
        } else {
            preview = nil
        }
        launch = LessonLaunch(language: language, unitId: unitId, preview: preview)
    }

    // MARK: Loading

    private func changeLevel(to level: Int, path: LessonPathResponse) {
        let clamped = LearnLevels.clamp(level)
        guard clamped != viewLevel else { return }
        LessonHaptics.tap()
        viewLevel = clamped
        followsLearnerLevel = clamped == path.learnerLevel
        Task { await loadPath(level: clamped) }
    }

    private func reload() async {
        await loadPath(level: followsLearnerLevel ? nil : viewLevel)
    }

    private func loadPath(level: Int?) async {
        loadToken += 1
        let token = loadToken
        let code = language.code
        do {
            let response: LessonPathResponse = try await APIClient.shared.get(
                "/api/lessons/path",
                query: ["language": code, "level": level.map(String.init)]
            )
            guard token == loadToken, response.language == language.code else { return }
            path = response
            pathError = nil
            viewLevel = response.level
            if response.hasProgress, let current = currentUnit(response.units), !current.completed {
                // Have the "Start"/"Continue" stop's lesson ready before it is tapped.
                LessonPreparer.prepare(language: code, unitId: current.id)
            }
            if response.hasProgress, response.level == response.learnerLevel {
                await loadLevelTest(language: code)
            }
        } catch is CancellationError {
            return
        } catch {
            guard token == loadToken else { return }
            if path == nil { pathError = error.localizedDescription }
        }
    }

    private func loadLevelTest(language code: String) async {
        do {
            let status: LessonLevelTestStatus = try await APIClient.shared.get("/api/level-test", query: ["language": code])
            if status.language == language.code { levelTest = status }
        } catch {
            // The level test entry is an extra; the path works without it.
        }
    }
}

// MARK: - Checkpoint

/// A scored quiz on the units above it. Optional, so it never blocks the next unit
/// (src/components/lesson/path/checkpoint-card.tsx).
struct LessonCheckpointCard: View {
    let checkpoint: LessonPathCheckpoint
    let onOpen: () -> Void

    private var icon: String { !checkpoint.unlocked ? "lock.fill" : checkpoint.passed ? "trophy.fill" : "flag.fill" }

    private var detail: String {
        if !checkpoint.unlocked { return "Pass \(checkpoint.unitsLeft) more \(checkpoint.unitsLeft == 1 ? "unit" : "units") to unlock" }
        guard let best = checkpoint.bestPercent else { return "See which words stuck from these units" }
        return checkpoint.passed ? "Passed with \(best)%" : "Best so far \(best)%. \(checkpoint.passPercent)% to pass"
    }

    var body: some View {
        Button(action: onOpen) {
            HStack(spacing: 12) {
                Image(systemName: icon)
                    .font(.system(size: 18, weight: .bold))
                    .foregroundStyle(checkpoint.passed ? LessonColors.amber900 : checkpoint.unlocked ? LessonColors.indigo600 : .white.opacity(0.6))
                    .frame(width: 44, height: 44)
                    .background(checkpoint.passed ? LessonColors.amber300 : checkpoint.unlocked ? .white : .white.opacity(0.1), in: RoundedRectangle(cornerRadius: 12, style: .continuous))
                VStack(alignment: .leading, spacing: 2) {
                    Text(checkpoint.title).font(.headline.weight(.heavy)).foregroundStyle(.white.opacity(checkpoint.unlocked ? 1 : 0.7))
                    Text(detail).font(.subheadline).foregroundStyle(.white.opacity(checkpoint.unlocked ? 0.8 : 0.6))
                }
                .multilineTextAlignment(.leading)
                Spacer(minLength: 0)
                if checkpoint.unlocked {
                    Image(systemName: "arrow.right").font(.footnote.weight(.bold)).foregroundStyle(.white.opacity(0.8))
                }
            }
            .padding(12)
            .background(.white.opacity(checkpoint.unlocked ? 0.15 : 0.05), in: RoundedRectangle(cornerRadius: 18, style: .continuous))
            .overlay(RoundedRectangle(cornerRadius: 18, style: .continuous).stroke(.white.opacity(checkpoint.unlocked ? 0.4 : 0.15), lineWidth: 1))
            .contentShape(RoundedRectangle(cornerRadius: 18, style: .continuous))
        }
        .buttonStyle(LessonPressStyle())
        .disabled(!checkpoint.unlocked)
        .accessibilityElement(children: .combine)
    }
}

// MARK: - Path row

/// One stop on the path: medallion on a connecting line, title, goal and state.
struct LessonPathRow: View {
    let unit: LessonPathUnit
    let isCurrent: Bool
    let isFirst: Bool
    let isLast: Bool
    let lockReason: String
    let shakes: CGFloat
    let onOpen: () -> Void
    let onStory: (() -> Void)?
    let onMission: (() -> Void)?

    @State private var pulse = false

    private var locked: Bool { !unit.unlocked }

    private var lineColor: Color { unit.completed ? LessonColors.amber300.opacity(0.7) : Color.white.opacity(0.18) }

    private var status: String {
        if locked { return "locked" }
        if unit.completed { return "completed, \(unit.stars) of 3 stars" }
        if unit.inProgress != nil { return "in progress" }
        if unit.testedOut { return "tested out" }
        return "not started"
    }

    var body: some View {
        HStack(alignment: .top, spacing: 14) {
            VStack(spacing: 0) {
                Rectangle()
                    .fill(isFirst ? Color.clear : Color.white.opacity(0.18))
                    .frame(width: 4, height: 14)
                Button(action: onOpen) { medallion }
                    .buttonStyle(LessonPressStyle())
                    .accessibilityHidden(true)
                Rectangle()
                    .fill(isLast ? Color.clear : lineColor)
                    .frame(width: 4)
                    .frame(maxHeight: .infinity)
            }
            .frame(width: 76)

            VStack(alignment: .leading, spacing: 10) {
                Button(action: onOpen) { details }
                    .buttonStyle(LessonPressStyle())
                    .accessibilityLabel("\(unit.title): \(status). \(unit.goal)")
                    .accessibilityHint(locked ? lockReason : isCurrent ? "Opens the lesson" : "")
                if unit.completed, onStory != nil || onMission != nil {
                    HStack(spacing: 8) {
                        if let onStory {
                            chip(icon: "headphones", text: storyLabel, tint: LessonColors.amber300, action: onStory)
                        }
                        if let onMission, let mission = unit.mission {
                            chip(icon: "target", text: "\(mission.emoji) \(mission.title)", tint: LessonColors.indigo300, action: onMission)
                        }
                    }
                }
            }
            .padding(.top, 14)
            .padding(.bottom, 18)
            .modifier(LessonShakeEffect(shakes: shakes, travel: 6))
        }
        .fixedSize(horizontal: false, vertical: true)
        .onAppear {
            guard isCurrent else { return }
            withAnimation(.easeInOut(duration: 1.2).repeatForever(autoreverses: true)) { pulse = true }
        }
    }

    private var storyLabel: String {
        guard let story = unit.story else { return "Story" }
        if story.completed, let correct = story.bestCorrect, let total = story.bestTotal { return "Story · \(correct)/\(total)" }
        return story.completed ? "Story again" : "Story"
    }

    private var medallion: some View {
        ZStack(alignment: .bottomTrailing) {
            ZStack {
                if unit.completed {
                    Circle().fill(LessonColors.orange700).offset(y: 4)
                    Circle().fill(LinearGradient(colors: [LessonColors.amber300, LessonColors.orange500], startPoint: .topLeading, endPoint: .bottomTrailing))
                } else if locked {
                    Circle().fill(Color.black.opacity(0.25)).offset(y: 4)
                    Circle().fill(Color(hex: 0x2A2160))
                } else if isCurrent {
                    Circle()
                        .stroke(Color.white.opacity(pulse ? 0 : 0.55), lineWidth: 4)
                        .scaleEffect(pulse ? 1.35 : 1)
                    Circle().fill(LessonColors.indigo300).offset(y: 4)
                    Circle().fill(Color.white)
                } else {
                    Circle().fill(Color(hex: 0x312E81).opacity(0.8)).offset(y: 4)
                    Circle().fill(LessonColors.indigo400.opacity(0.55))
                }
                Text(unit.emoji)
                    .font(.system(size: 32))
                    .opacity(locked ? 0.4 : 1)
                    .grayscale(locked ? 1 : 0)
            }
            .frame(width: 68, height: 68)

            if locked {
                Image(systemName: "lock.fill")
                    .font(.system(size: 11, weight: .bold))
                    .foregroundStyle(.white)
                    .frame(width: 24, height: 24)
                    .background(Color(hex: 0x334155), in: Circle())
                    .offset(x: 2, y: 2)
            } else if let inProgress = unit.inProgress, !unit.completed {
                Text("\(Int((inProgress * 100).rounded()))%")
                    .font(.system(size: 10, weight: .heavy))
                    .foregroundStyle(.white)
                    .padding(.horizontal, 5)
                    .padding(.vertical, 2)
                    .background(LessonColors.sky400, in: Capsule())
                    .offset(x: 4, y: 2)
            }
        }
    }

    private var details: some View {
        VStack(alignment: .leading, spacing: 5) {
            if isCurrent {
                Text(unit.inProgress != nil ? "CONTINUE" : unit.completed ? "REPLAY" : "START")
                    .font(.caption.weight(.heavy))
                    .tracking(0.6)
                    .foregroundStyle(LessonColors.indigo600)
                    .padding(.horizontal, 10)
                    .padding(.vertical, 3)
                    .background(Color.white, in: Capsule())
            }
            Text(unit.title)
                .font(.headline.weight(.bold))
                .foregroundStyle(locked ? Color.white.opacity(0.5) : .white)
                .multilineTextAlignment(.leading)
            Text(unit.goal)
                .font(.subheadline)
                .foregroundStyle(.white.opacity(locked ? 0.4 : 0.72))
                .multilineTextAlignment(.leading)
                .fixedSize(horizontal: false, vertical: true)
            if unit.completed {
                LessonStarsView(stars: unit.stars, size: 14)
            } else if locked {
                Label(lockReason, systemImage: "lock.fill")
                    .font(.caption.weight(.semibold))
                    .foregroundStyle(.white.opacity(0.55))
            } else if unit.testedOut {
                LessonPill(text: "TESTED OUT", foreground: LessonColors.amber200)
            } else if let inProgress = unit.inProgress {
                Text("Lesson \(Int((inProgress * 100).rounded()))% done — pick up where you left off")
                    .font(.caption.weight(.semibold))
                    .foregroundStyle(LessonColors.sky300)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(isCurrent ? 14 : 0)
        .background {
            if isCurrent {
                RoundedRectangle(cornerRadius: 20, style: .continuous)
                    .fill(Color.white.opacity(0.12))
                    .overlay(RoundedRectangle(cornerRadius: 20, style: .continuous).stroke(Color.white.opacity(0.25), lineWidth: 1))
            }
        }
        .contentShape(Rectangle())
    }

    private func chip(icon: String, text: String, tint: Color, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Label(text, systemImage: icon)
                .font(.caption.weight(.bold))
                .lineLimit(1)
                .foregroundStyle(tint)
                .padding(.horizontal, 10)
                .padding(.vertical, 6)
                .background(tint.opacity(0.14), in: Capsule())
                .overlay(Capsule().stroke(tint.opacity(0.35), lineWidth: 1))
        }
        .buttonStyle(LessonPressStyle())
    }
}
