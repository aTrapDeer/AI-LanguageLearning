import SwiftUI

/// A web page opened from the lesson screens (the unit story, account setup…).
struct LessonWebLink: Identifiable, Hashable {
    let title: String
    let path: String
    var id: String { path }
}

/// Plays one unit's lesson full-screen: loading or resuming, one exercise at a time with instant
/// feedback, re-queued misses, then the finish screen. Mirrors src/components/lesson/player/lesson-player.tsx.
struct LessonPlayerView: View {
    @Environment(AuthStore.self) private var auth
    @Environment(AppState.self) private var appState

    @State private var runner: LessonRunner
    @State private var confirmingExit = false
    @State private var exiting = false
    @State private var webLink: LessonWebLink?
    @State private var practice: PracticeLaunch?

    let onClose: () -> Void

    init(language: Language, unitId: String, preview: LessonUnitPreview?, onClose: @escaping () -> Void) {
        _runner = State(initialValue: LessonRunner(language: language, source: .unit(unitId), preview: preview))
        self.onClose = onClose
    }

    var body: some View {
        ZStack {
            LessonBackground()
            VStack(spacing: 0) {
                LessonTopBar(
                    runner: runner,
                    title: runner.unitTitle ?? "Lesson",
                    progressLabel: "Lesson progress",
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
            Task { await appState.reloadSummary(language: runner.language) }
        }
        .alert("Leave this lesson?", isPresented: $confirmingExit) {
            Button("Keep learning", role: .cancel) {}
            Button("Save and exit", role: .destructive) { exit() }
        } message: {
            Text("Your progress is saved, so you can pick up right where you left off.")
        }
        .sheet(item: $webLink) { link in
            NavigationStack {
                WebScreen(title: link.title, path: link.path)
                    .toolbar {
                        ToolbarItem(placement: .topBarTrailing) {
                            Button("Done") { webLink = nil }
                        }
                    }
            }
            .environment(auth)
            .environment(appState)
            .preferredColorScheme(.light)
        }
        .fullScreenCover(item: $practice) { launch in
            PracticePlayerView(launch: launch) { tab in
                practice = nil
                guard let tab else { return }
                appState.tab = tab
                onClose()
            }
            .environment(auth)
            .environment(appState)
        }
    }

    // MARK: Content

    @ViewBuilder
    private var content: some View {
        switch runner.phase {
        case .loading:
            LessonLoadingView(preview: runner.preview, startedAt: runner.loadStartedAt)
        case .failed:
            LessonErrorView(
                error: runner.loadError,
                onRetry: { runner.restart() },
                onAddLanguage: {
                    let code = runner.language.code
                    webLink = LessonWebLink(title: "Add \(runner.language.name)", path: "/account-setup?mode=add-language&lang=\(code)&redirect=/learn/journey?lang=\(code)")
                },
                onTutor: {
                    appState.tab = .tutor
                    onClose()
                },
                onClose: onClose
            )
        case .completing:
            LessonCompletingView(error: runner.completeError, onRetry: runner.retryComplete)
        case .done:
            if let lesson = runner.lesson, let result = runner.result {
                LessonCompleteView(
                    language: runner.language,
                    lesson: lesson,
                    result: result,
                    bestCombo: runner.progress.bestCombo,
                    showRomanization: runner.showRomanization,
                    onContinue: onClose,
                    onNext: { next in
                        runner.restart(.unit(next.id), preview: LessonUnitPreview(emoji: next.emoji, title: next.title))
                    },
                    onReplay: { runner.restart() },
                    onReview: {
                        appState.tab = .review
                        onClose()
                    },
                    onPractice: { practice = PracticeLaunch(language: runner.language, request: .smart(runner.language)) },
                    onOpenWeb: { webLink = $0 }
                )
            }
        case .playing:
            LessonPlayingView(runner: runner)
        case .empty:
            // Lessons always have something to play; only practice can come back empty.
            EmptyView()
        }
    }

    // MARK: Leaving

    private func requestClose() {
        if runner.phase == .playing, runner.progress.done > 0 {
            confirmingExit = true
        } else {
            exit()
        }
    }

    private func exit() {
        exiting = true
        SpeechPlayer.shared.stop()
        Task {
            await runner.flush()
            onClose()
        }
    }
}

// MARK: - Top bar

/// Close button, progress and combo above a lesson or practice session.
struct LessonTopBar: View {
    let runner: LessonRunner
    /// Shown instead of the progress bar on the finish and error screens.
    let title: String
    let progressLabel: String
    let closeDisabled: Bool
    let onClose: () -> Void

    var body: some View {
        HStack(spacing: 10) {
            Button(action: onClose) {
                Image(systemName: "xmark")
                    .font(.system(size: 18, weight: .bold))
                    .foregroundStyle(.white.opacity(0.85))
                    .frame(width: 44, height: 44)
                    .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .disabled(closeDisabled)
            .accessibilityLabel(runner.phase == .playing ? "Save and exit" : "Close")

            switch runner.phase {
            case .loading, .playing, .completing:
                LessonProgressBar(value: runner.ratio, label: progressLabel)
            case .failed, .empty, .done:
                Text(title)
                    .font(.headline)
                    .foregroundStyle(.white)
                    .lineLimit(1)
                    .frame(maxWidth: .infinity)
            }

            if runner.phase == .playing, runner.progress.combo >= 2 {
                Text("🔥 \(runner.progress.combo)")
                    .font(.subheadline.weight(.bold).monospacedDigit())
                    .foregroundStyle(Theme.ember100)
                    .padding(.horizontal, 10)
                    .padding(.vertical, 5)
                    .background(LessonColors.orange500.opacity(0.28), in: Capsule())
                    .transition(.scale.combined(with: .opacity))
                    .accessibilityLabel("\(runner.progress.combo) correct in a row")
            }

            if runner.language.needsRomanization, runner.phase == .playing || runner.phase == .done {
                Button {
                    LessonHaptics.tap()
                    runner.toggleRomanization()
                } label: {
                    Text(runner.language.code == "zh" ? "Pinyin" : "Aa")
                        .font(.caption.weight(.bold))
                        .strikethrough(!runner.showRomanization)
                        .foregroundStyle(runner.showRomanization ? Color.white : Color.white.opacity(0.55))
                        .padding(.horizontal, 10)
                        .padding(.vertical, 6)
                        .background(Color.white.opacity(runner.showRomanization ? 0.2 : 0.06), in: Capsule())
                }
                .buttonStyle(.plain)
                .accessibilityLabel("\(runner.showRomanization ? "Hide" : "Show") \(runner.language.romanizationName ?? "reading aid")")
            } else if runner.phase == .failed || runner.phase == .empty || runner.phase == .done {
                Color.clear.frame(width: 44, height: 44)
            }
        }
        .padding(.horizontal, 10)
        .padding(.top, 4)
        .padding(.bottom, 6)
        .animation(.easeOut(duration: 0.2), value: runner.progress.combo >= 2)
    }
}

// MARK: - Progress bar

struct LessonProgressBar: View {
    let value: Double
    var label = "Lesson progress"

    var body: some View {
        GeometryReader { proxy in
            ZStack(alignment: .leading) {
                Capsule().fill(Color.white.opacity(0.15))
                Capsule()
                    .fill(LinearGradient(colors: [LessonColors.indigo400, Color(hex: 0xA78BFA), Color(hex: 0xE879F9)], startPoint: .leading, endPoint: .trailing))
                    .frame(width: max(14, proxy.size.width * min(1, max(0, value))))
                    .overlay(alignment: .top) {
                        Capsule().fill(Color.white.opacity(0.3)).frame(height: 3).padding(.horizontal, 6).padding(.top, 3)
                    }
            }
        }
        .frame(height: 16)
        .frame(maxWidth: .infinity)
        .animation(.spring(response: 0.45, dampingFraction: 0.8), value: value)
        .accessibilityElement()
        .accessibilityLabel(label)
        .accessibilityValue("\(Int((value * 100).rounded())) percent")
    }
}

// MARK: - Playing

struct LessonPlayingView: View {
    let runner: LessonRunner

    var body: some View {
        VStack(spacing: 0) {
            GeometryReader { proxy in
                ZStack {
                    if let step = runner.currentStep {
                        ScrollView {
                            VStack(alignment: .leading, spacing: 12) {
                                if runner.isRetry, runner.grade == nil {
                                    Label("Let's try that again", systemImage: "arrow.uturn.backward")
                                        .font(.caption.weight(.bold))
                                        .textCase(.uppercase)
                                        .foregroundStyle(LessonColors.amber200)
                                        .padding(.horizontal, 12)
                                        .padding(.vertical, 5)
                                        .background(LessonColors.amber300.opacity(0.18), in: Capsule())
                                }
                                LessonStepView(step: step, context: context)
                                    .frame(maxHeight: .infinity)
                            }
                            .padding(.horizontal, 20)
                            .padding(.top, 8)
                            .padding(.bottom, 20)
                            .frame(minHeight: proxy.size.height, alignment: .top)
                            .modifier(LessonShakeEffect(shakes: runner.shakes))
                            .animation(.linear(duration: 0.4), value: runner.shakes)
                        }
                        .scrollBounceBehavior(.basedOnSize)
                        .scrollDismissesKeyboard(.interactively)
                        .id(runner.stepKey)
                        .transition(.asymmetric(
                            insertion: .move(edge: .trailing).combined(with: .opacity),
                            removal: .opacity
                        ))
                    }
                }
            }
            .animation(.easeOut(duration: 0.25), value: runner.stepKey)
            .overlay(alignment: .top) {
                if runner.showResumedNotice {
                    Label("Welcome back — picking up where you left off", systemImage: "arrow.clockwise")
                        .font(.footnote.weight(.semibold))
                        .foregroundStyle(.white)
                        .padding(.horizontal, 14)
                        .padding(.vertical, 8)
                        .background(Color.white.opacity(0.16), in: Capsule())
                        .padding(.top, 6)
                        .transition(.move(edge: .top).combined(with: .opacity))
                }
            }
            .overlay(alignment: .bottom) {
                if let combo = runner.comboShown {
                    LessonComboBurst(combo: combo)
                        .padding(.bottom, 10)
                        .transition(.scale(scale: 0.6).combined(with: .opacity))
                }
            }
            .animation(.spring(response: 0.4, dampingFraction: 0.6), value: runner.comboShown)
            .animation(.easeOut(duration: 0.3), value: runner.showResumedNotice)

            LessonBottomBar(runner: runner)
        }
    }

    private var context: LessonExerciseContext {
        LessonExerciseContext(
            language: runner.language,
            showRomanization: runner.showRomanization,
            revealed: runner.grade,
            retry: runner.currentRetry,
            onDraft: { runner.draft = $0 },
            onSubmit: { runner.submit($0) },
            onReturn: { runner.primaryAction() }
        )
    }
}

/// A little celebration when correct answers string together.
struct LessonComboBurst: View {
    let combo: Int

    private var line: String {
        switch combo {
        case 3: return "3 in a row!"
        case 5: return "5 in a row — on fire!"
        default: return "\(combo) in a row — unstoppable!"
        }
    }

    var body: some View {
        Text("🔥 \(line)")
            .font(.subheadline.weight(.heavy))
            .foregroundStyle(.white)
            .padding(.horizontal, 16)
            .padding(.vertical, 8)
            .background(LinearGradient(colors: [Theme.ember400, LessonColors.orange500], startPoint: .leading, endPoint: .trailing), in: Capsule())
            .overlay(Capsule().stroke(Color.white.opacity(0.3), lineWidth: 1))
            .accessibilityAddTraits(.updatesFrequently)
    }
}

// MARK: - Bottom bar

/// "Check" until there is an answer, then the green/red result with the right answer and "Continue".
struct LessonBottomBar: View {
    let runner: LessonRunner

    var body: some View {
        Group {
            if let step = runner.currentStep {
                if !step.isGraded {
                    bigButton(isIntro(step) ? "Got it" : "Continue", background: .white, foreground: LessonColors.indigo600) {
                        LessonHaptics.tap()
                        runner.proceed()
                    }
                } else if let grade = runner.grade {
                    LessonFeedbackPanel(step: step, grade: grade, runner: runner)
                        .transition(.move(edge: .bottom).combined(with: .opacity))
                } else if step.isMatch {
                    Text("Tap a word, then its meaning")
                        .font(.footnote.weight(.semibold))
                        .foregroundStyle(.white.opacity(0.55))
                        .frame(maxWidth: .infinity, minHeight: 54)
                        .padding(.bottom, 8)
                } else {
                    let enabled = runner.draft != nil
                    bigButton("Check", background: enabled ? Theme.success : Color.white.opacity(0.15), foreground: enabled ? .white : .white.opacity(0.5)) {
                        runner.primaryAction()
                    }
                    .disabled(!enabled)
                }
            }
        }
        .animation(.spring(response: 0.35, dampingFraction: 0.86), value: runner.grade)
    }

    private func isIntro(_ step: LessonStep) -> Bool {
        if case .intro = step { return true }
        return false
    }

    private func bigButton(_ title: String, background: Color, foreground: Color, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Text(title.uppercased())
                .font(.system(size: 18, weight: .heavy))
                .tracking(0.6)
                .foregroundStyle(foreground)
                .frame(maxWidth: .infinity, minHeight: 56)
                .background(background, in: RoundedRectangle(cornerRadius: 18, style: .continuous))
                .contentShape(RoundedRectangle(cornerRadius: 18, style: .continuous))
        }
        .buttonStyle(LessonPressStyle())
        .padding(.horizontal, 20)
        .padding(.top, 8)
        .padding(.bottom, 10)
    }
}

/// The result of a checked answer (src/components/lesson/player/step-feedback.tsx).
struct LessonFeedbackPanel: View {
    let step: LessonStep
    let grade: LessonGradeResult
    let runner: LessonRunner

    private static let praise = ["Nice!", "Correct!", "You got it!", "Great job!", "Spot on!", "Excellent!"]

    private struct Display {
        let text: String
        let isTarget: Bool
        var romanization: String?
        var speak: (text: String, romanization: String?)?
    }

    private func answerRomanization(_ options: [LessonChoiceOption], _ answerId: String) -> String? {
        options.first { $0.id == answerId }?.romanization
    }

    /// What to show and read aloud as the correct answer for each exercise type.
    private var display: Display? {
        let fallback = runner.answer?.isFallbackVariant ?? false
        switch step {
        case .choice(let choice):
            return choice.toEnglish
                ? Display(text: grade.expected, isTarget: false, speak: (choice.prompt.text, choice.prompt.romanization))
                : Display(text: grade.expected, isTarget: true, romanization: answerRomanization(choice.options, choice.answerId), speak: (grade.expected, answerRomanization(choice.options, choice.answerId)))
        case .listen(let listen):
            return fallback
                ? Display(text: grade.expected, isTarget: true, romanization: answerRomanization(listen.fallback.options, listen.fallback.answerId), speak: (grade.expected, answerRomanization(listen.fallback.options, listen.fallback.answerId)))
                : Display(text: grade.expected, isTarget: false, speak: (listen.audio.text, listen.audio.romanization))
        case .fill(let fill):
            return Display(text: fill.sentence.text, isTarget: true, romanization: fill.sentence.romanization, speak: (fill.sentence.text, fill.sentence.romanization))
        case .build(let build):
            return Display(text: build.sentence.text, isTarget: true, romanization: build.sentence.romanization, speak: (build.sentence.text, build.sentence.romanization))
        case .type(let type):
            return Display(text: type.answer, isTarget: true, speak: (type.answer, nil))
        default:
            return nil
        }
    }

    private var praiseLine: String {
        Self.praise[Int(LessonRandom.seed(from: step.id) % UInt32(Self.praise.count))]
    }

    private var positive: Bool { grade.correct || step.isMatch }

    private var title: String {
        if step.isMatch { return grade.correct ? praiseLine : "All matched!" }
        if grade.correct {
            switch grade.note {
            case .accent: return "Almost — watch the accent!"
            case .typo: return "Almost — check the spelling!"
            default: return runner.isRetry ? "Got it this time!" : praiseLine
            }
        }
        return "Not quite"
    }

    private var tone: Color { positive ? Color(hex: 0x065F46) : Color(hex: 0x9F1239) }

    var body: some View {
        let display = self.display
        VStack(alignment: .leading, spacing: 14) {
            HStack(alignment: .top, spacing: 12) {
                Image(systemName: positive ? "checkmark.circle.fill" : "xmark.circle.fill")
                    .font(.system(size: 30, weight: .bold))
                    .foregroundStyle(positive ? Theme.success : Theme.danger)
                    .symbolEffect(.bounce, value: grade)
                VStack(alignment: .leading, spacing: 6) {
                    Text(title).font(.title3.weight(.heavy)).foregroundStyle(tone)
                    details(display)
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                if let speak = display?.speak, !speak.text.isEmpty {
                    LessonSpeakButton(text: speak.text, romanization: speak.romanization, language: runner.language, size: 40, surface: .light, label: "Listen to the answer")
                }
            }
            Button {
                LessonHaptics.tap()
                runner.proceed()
            } label: {
                Text("CONTINUE")
                    .font(.system(size: 18, weight: .heavy))
                    .tracking(0.6)
                    .foregroundStyle(.white)
                    .frame(maxWidth: .infinity, minHeight: 56)
                    .background(positive ? Theme.success : Theme.danger, in: RoundedRectangle(cornerRadius: 18, style: .continuous))
                    .contentShape(RoundedRectangle(cornerRadius: 18, style: .continuous))
            }
            .buttonStyle(LessonPressStyle())
        }
        .padding(.horizontal, 20)
        .padding(.top, 18)
        .padding(.bottom, 10)
        .frame(maxWidth: .infinity)
        .background(positive ? LessonColors.emerald50 : LessonColors.rose50)
        .overlay(alignment: .top) {
            Rectangle().fill(positive ? LessonColors.emerald300 : LessonColors.rose300).frame(height: 2)
        }
        .environment(\.colorScheme, .light)
        .accessibilityElement(children: .contain)
    }

    @ViewBuilder
    private func details(_ display: Display?) -> some View {
        if step.isMatch {
            if !grade.correct {
                Text("The ones you mixed up will come back in your reviews.")
                    .font(.subheadline)
                    .foregroundStyle(tone.opacity(0.9))
            }
        } else if grade.correct {
            if grade.note != nil, let display {
                VStack(alignment: .leading, spacing: 2) {
                    Text("Correct spelling:").font(.subheadline).foregroundStyle(tone.opacity(0.9))
                    answer(display)
                }
            } else if let display, isSentence {
                answer(display)
            }
        } else {
            if let display, !display.text.isEmpty {
                VStack(alignment: .leading, spacing: 2) {
                    Text("Correct answer:").font(.subheadline.weight(.semibold)).foregroundStyle(tone)
                    answer(display)
                }
            }
            let why = [grade.note == .article ? "Don't forget the article — it's part of the word." : nil, step.explanation]
                .compactMap { $0 }
                .filter { !$0.isEmpty }
                .joined(separator: " ")
            if !why.isEmpty {
                Text(why).font(.subheadline).foregroundStyle(tone.opacity(0.9)).fixedSize(horizontal: false, vertical: true)
            }
            if runner.willRepeat {
                Text("You'll get another go at this one in a moment.")
                    .font(.subheadline.weight(.semibold))
                    .foregroundStyle(tone)
            }
        }
    }

    private var isSentence: Bool {
        switch step {
        case .fill, .build: return true
        default: return false
        }
    }

    @ViewBuilder
    private func answer(_ display: Display) -> some View {
        if display.isTarget {
            LessonTargetTextView(
                text: display.text,
                romanization: display.romanization,
                language: runner.language,
                showRomanization: runner.showRomanization,
                font: .headline,
                romanizationFont: .footnote,
                alignment: .leading,
                color: tone,
                romanizationColor: tone.opacity(0.75)
            )
        } else {
            Text(display.text).font(.headline).foregroundStyle(tone).fixedSize(horizontal: false, vertical: true)
        }
    }
}

// MARK: - Loading, errors, completing

/// Shown while a lesson is fetched or written (the first one for a unit takes several seconds).
struct LessonLoadingView: View {
    let preview: LessonUnitPreview?
    let startedAt: Date

    @State private var bob = false
    @State private var sweep = false

    private var lines: [String] {
        guard let preview else { return [] }
        let words = (preview.vocabularyDomain ?? "")
            .components(separatedBy: ",")
            .map { $0.trimmingCharacters(in: .whitespaces) }
            .filter { !$0.isEmpty }
        var result: [String] = []
        if !words.isEmpty {
            result.append("Words: \(words.prefix(4).joined(separator: ", "))\(words.count > 4 ? "…" : "")")
        }
        if let grammar = preview.grammarFocus?.components(separatedBy: ";").first?.trimmingCharacters(in: .whitespaces), !grammar.isEmpty {
            result.append("Grammar: \(grammar)")
        }
        result.append("Listen, match and build sentences")
        return result
    }

    private func waitingMessage(_ seconds: Int) -> String {
        if seconds < 3 { return "Getting your lesson ready…" }
        if seconds < 15 { return "Writing a fresh lesson for this unit. The first one takes a few seconds." }
        return "Still putting it together. Thanks for waiting."
    }

    var body: some View {
        TimelineView(.periodic(from: startedAt, by: 0.5)) { timeline in
            let seconds = max(0, Int(timeline.date.timeIntervalSince(startedAt)))
            let lines = self.lines
            VStack(spacing: 24) {
                Spacer(minLength: 0)
                Text(preview?.emoji ?? "📘")
                    .font(.system(size: 80))
                    .offset(y: bob ? -12 : 0)
                    .accessibilityHidden(true)
                VStack(spacing: 8) {
                    Text(preview?.title ?? "Your lesson")
                        .font(Theme.display(28))
                        .foregroundStyle(.white)
                        .multilineTextAlignment(.center)
                    if let goal = preview?.goal, !goal.isEmpty {
                        Text(goal)
                            .font(.body)
                            .foregroundStyle(.white.opacity(0.85))
                            .multilineTextAlignment(.center)
                    }
                }
                if !lines.isEmpty {
                    let line = lines[(seconds / 3) % lines.count]
                    VStack(spacing: 4) {
                        Text("WHAT YOU'LL LEARN")
                            .font(.caption.weight(.bold))
                            .tracking(0.8)
                            .foregroundStyle(.white.opacity(0.6))
                        Text(line)
                            .font(.callout.weight(.semibold))
                            .foregroundStyle(.white)
                            .multilineTextAlignment(.center)
                            .frame(minHeight: 44)
                            .id(line)
                            .transition(.opacity.combined(with: .offset(y: 6)))
                    }
                    .padding(.horizontal, 16)
                    .padding(.vertical, 12)
                    .frame(maxWidth: .infinity)
                    .background(Color.white.opacity(0.1), in: RoundedRectangle(cornerRadius: 18, style: .continuous))
                    .animation(.easeOut(duration: 0.3), value: line)
                    .accessibilityHidden(true)
                }
                VStack(spacing: 12) {
                    GeometryReader { proxy in
                        ZStack(alignment: .leading) {
                            Capsule().fill(Color.white.opacity(0.15))
                            Capsule()
                                .fill(LinearGradient(colors: [LessonColors.sky300, LessonColors.indigo300], startPoint: .leading, endPoint: .trailing))
                                .frame(width: proxy.size.width / 3)
                                .offset(x: sweep ? proxy.size.width : -proxy.size.width / 3)
                        }
                        .clipShape(Capsule())
                    }
                    .frame(height: 8)
                    Text(waitingMessage(seconds))
                        .font(.subheadline)
                        .foregroundStyle(.white.opacity(0.75))
                        .multilineTextAlignment(.center)
                        .frame(minHeight: 40, alignment: .top)
                }
                Spacer(minLength: 0)
            }
            .padding(.horizontal, 28)
        }
        .onAppear {
            withAnimation(.easeInOut(duration: 0.6).repeatForever(autoreverses: true)) { bob = true }
            withAnimation(.easeInOut(duration: 1.4).repeatForever(autoreverses: false)) { sweep = true }
        }
        .accessibilityElement(children: .combine)
        .accessibilityLabel("Getting your lesson ready")
    }
}

/// Why the lesson couldn't load, and what to do about it (src/components/lesson/player/lesson-status.tsx).
struct LessonErrorView: View {
    let error: LessonLoadError?
    let onRetry: () -> Void
    let onAddLanguage: () -> Void
    let onTutor: () -> Void
    let onClose: () -> Void

    private struct Copy {
        let emoji: String
        let title: String
        let body: String?
    }

    private var copy: Copy {
        switch error?.code {
        case .generationUnavailable?:
            return Copy(emoji: "🛠️", title: "This lesson isn't ready yet", body: "We can't prepare new material for this unit right now. Try again in a little while — or practise the topic with your tutor in the meantime.")
        case .generationFailed?:
            return Copy(emoji: "🧩", title: "That didn't come together", body: "Something went wrong while preparing this lesson. Give it another try.")
        case .aiQuotaExceeded?:
            return Copy(emoji: "⏳", title: "That's all for today", body: nil)
        case .unitLocked?:
            return Copy(emoji: "🔒", title: "This unit is locked", body: nil)
        case .unitNotFound?:
            return Copy(emoji: "🧭", title: "Unit not found", body: "That unit doesn't exist. Head back to your path to pick one.")
        case .languageNotSetup?:
            return Copy(emoji: "🌍", title: "Add this language first", body: "Set up this language on your account to start its lessons.")
        default:
            return error?.isOffline == true
                ? Copy(emoji: "📡", title: "You're offline", body: nil)
                : Copy(emoji: "😕", title: "Something went wrong", body: nil)
        }
    }

    private var canRetry: Bool {
        switch error?.code {
        case .unitLocked?, .unitNotFound?, .languageNotSetup?: return false
        default: return true
        }
    }

    private var offersTutor: Bool {
        switch error?.code {
        case .generationUnavailable?, .generationFailed?, .aiQuotaExceeded?: return true
        default: return false
        }
    }

    var body: some View {
        let copy = self.copy
        ScrollView {
            VStack(spacing: 14) {
                Text(copy.emoji).font(.system(size: 52)).accessibilityHidden(true)
                Text(copy.title)
                    .font(Theme.display(24))
                    .foregroundStyle(Theme.ink950)
                    .multilineTextAlignment(.center)
                if let body = copy.body {
                    Text(body)
                        .font(.body)
                        .foregroundStyle(Theme.ink600)
                        .multilineTextAlignment(.center)
                } else if let message = error?.message {
                    NoticeBanner(message: message, isError: error?.code != .aiQuotaExceeded)
                }
                VStack(spacing: 10) {
                    if error?.code == .languageNotSetup {
                        Button("Add language", action: onAddLanguage).buttonStyle(PrimaryButtonStyle())
                    } else if canRetry {
                        Button("Try again", action: onRetry).buttonStyle(PrimaryButtonStyle())
                    }
                    if offersTutor {
                        Button("Practise with the tutor", action: onTutor).buttonStyle(SecondaryButtonStyle())
                    }
                    Button("Back to your path", action: onClose)
                        .font(.body.weight(.semibold))
                        .foregroundStyle(Theme.ink500)
                        .frame(maxWidth: .infinity, minHeight: 44)
                }
                .padding(.top, 8)
            }
            .padding(24)
            .background(Color.white, in: RoundedRectangle(cornerRadius: 28, style: .continuous))
            .padding(20)
            .frame(maxWidth: .infinity)
        }
        .scrollBounceBehavior(.basedOnSize)
        .environment(\.colorScheme, .light)
        .safeAreaPadding(.vertical, 40)
    }
}

/// While the result is being saved, or why it couldn't be.
struct LessonCompletingView: View {
    let error: String?
    let onRetry: () -> Void

    @State private var bounce = false

    var body: some View {
        VStack(spacing: 16) {
            if let error {
                Text("We couldn't save your result yet.")
                    .font(.title3.weight(.bold))
                    .foregroundStyle(.white)
                    .multilineTextAlignment(.center)
                Text(error)
                    .foregroundStyle(.white.opacity(0.75))
                    .multilineTextAlignment(.center)
                Button("Try again", action: onRetry)
                    .buttonStyle(PrimaryButtonStyle(tint: .white, foreground: LessonColors.indigo600))
                    .frame(maxWidth: 240)
            } else {
                Text("🏁")
                    .font(.system(size: 64))
                    .offset(y: bounce ? -14 : 0)
                    .accessibilityHidden(true)
                Text("Adding up your score…")
                    .font(.title3.weight(.bold))
                    .foregroundStyle(.white)
            }
        }
        .padding(32)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .onAppear {
            withAnimation(.easeInOut(duration: 0.5).repeatForever(autoreverses: true)) { bounce = true }
        }
    }
}
