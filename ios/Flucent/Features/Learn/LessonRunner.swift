import Foundation
import Observation

/// What the loading screen shows about the unit before its lesson arrives.
struct LessonUnitPreview: Hashable {
    let emoji: String
    let title: String
    var goal: String?
    var vocabularyDomain: String?
    var grammarFocus: String?

    init(emoji: String, title: String, goal: String? = nil, vocabularyDomain: String? = nil, grammarFocus: String? = nil) {
        self.emoji = emoji
        self.title = title
        self.goal = goal
        self.vocabularyDomain = vocabularyDomain
        self.grammarFocus = grammarFocus
    }

    init(_ unit: LessonPathUnit) {
        self.init(emoji: unit.emoji, title: unit.title, goal: unit.goal, vocabularyDomain: unit.vocabularyDomain, grammarFocus: unit.grammarFocus)
    }

    init(_ unit: CurriculumUnit) {
        self.init(emoji: unit.emoji, title: unit.title, goal: unit.goal, vocabularyDomain: unit.vocabularyDomain, grammarFocus: unit.grammarFocus)
    }

    init(_ unit: LearnerSummaryUnit) {
        self.init(emoji: unit.emoji, title: unit.title, goal: unit.goal, vocabularyDomain: unit.vocabularyDomain, grammarFocus: unit.grammarFocus)
    }
}

struct LessonLoadError: Equatable {
    let code: LessonErrorCode?
    let message: String
    let isOffline: Bool

    init(_ error: Error) {
        if let api = error as? APIError {
            code = api.code.flatMap(LessonErrorCode.init(rawValue:)) ?? (api.isQuotaExceeded ? .aiQuotaExceeded : nil)
            message = api.message
            isOffline = api.status == 0
        } else {
            code = nil
            message = error.localizedDescription
            isOffline = false
        }
    }
}

/// What a runner plays: a unit's lesson, or a practice session (Smart practice, word workout, checkpoint).
enum LessonSource: Hashable {
    case unit(String)
    case practice(PracticeRequest)
}

/// Loads (or resumes) a lesson or practice session, grades each answer on the spot, re-queues misses, saves
/// resume state after every step and completes it on the server at the end. Mirrors the web's
/// useLessonRunner + LessonPlayer state and practice-player.tsx.
@MainActor
@Observable
final class LessonRunner {
    enum Phase: Equatable {
        case loading, failed, playing, completing, done
        /// Practice only: there are no words to practise yet (`emptyMessage` says why).
        case empty
    }

    let language: Language
    private(set) var source: LessonSource
    private(set) var preview: LessonUnitPreview?

    private(set) var phase: Phase = .loading
    private(set) var loadError: LessonLoadError?
    private(set) var completeError: String?
    private(set) var emptyMessage: String?
    private(set) var plan: LessonPlan?
    /// Set while playing a unit's lesson.
    private(set) var lesson: LessonStartResponse?
    /// Set while playing a practice session.
    private(set) var practice: PracticeSession?
    private(set) var progress = LessonProgress(queue: [], done: 0, results: [:], retries: [:], combo: 0, bestCombo: 0)
    private(set) var result: LessonCompleteResponse?
    private(set) var practiceResult: PracticeCompleteResponse?
    private(set) var loadStartedAt = Date()

    /// The answer as it stands (nil while incomplete): enables "Check".
    var draft: LessonAnswer?
    private(set) var answer: LessonAnswer?
    private(set) var grade: LessonGradeResult?
    private(set) var comboShown: Int?
    private(set) var shakes: CGFloat = 0
    private(set) var showResumedNotice = false
    private(set) var showRomanization: Bool

    /// Where this attempt is saved; "/complete" finishes it.
    @ObservationIgnored private var attemptPath: String?
    @ObservationIgnored private var stepsById: [String: LessonStep] = [:]
    @ObservationIgnored private var hasStarted = false
    @ObservationIgnored private var generation = 0
    @ObservationIgnored private var saveTask: Task<Void, Never>?
    @ObservationIgnored private var comboTask: Task<Void, Never>?
    @ObservationIgnored private var noticeTask: Task<Void, Never>?

    init(language: Language, source: LessonSource, preview: LessonUnitPreview? = nil) {
        self.language = language
        self.source = source
        self.preview = preview
        showRomanization = UserDefaults.standard.object(forKey: Self.romanizationKey(language.code)) as? Bool ?? true
    }

    // MARK: - Current step

    var currentStepId: String? { progress.queue.first }
    var currentStep: LessonStep? { currentStepId.flatMap { stepsById[$0] } }
    var currentRetry: Int { currentStepId.flatMap { progress.retries[$0] } ?? 0 }
    /// Changes whenever a new step (or a retry of one) comes up: exercise views reset on it.
    var stepKey: String { "\(currentStepId ?? "-"):\(currentRetry)" }
    var isRetry: Bool { currentStepId.map { LessonSession.isRetry(progress, stepId: $0) } ?? false }
    var ratio: Double { phase == .completing || phase == .done ? 1 : LessonSession.ratio(progress) }

    /// The miss will come back later in the lesson.
    var willRepeat: Bool {
        guard let grade, !grade.correct, let step = currentStep, !step.isMatch else { return false }
        return currentRetry < min(LessonSession.maxRetries, plan?.maxRetries ?? LessonSession.maxRetries)
    }

    var unitTitle: String? { lesson.map { "\($0.unit.emoji) \($0.unit.title)" } ?? preview.map { "\($0.emoji) \($0.title)" } }

    // MARK: - Lifecycle

    func startIfNeeded() {
        guard !hasStarted else { return }
        hasStarted = true
        start()
    }

    /// Loads it again (retry after an error, replay), or something else to play next.
    func restart(_ source: LessonSource? = nil, preview: LessonUnitPreview? = nil) {
        if let source, source != self.source {
            self.source = source
            self.preview = preview
        }
        hasStarted = true
        start()
    }

    private func start() {
        generation += 1
        let token = generation
        phase = .loading
        loadError = nil
        completeError = nil
        emptyMessage = nil
        result = nil
        practiceResult = nil
        plan = nil
        lesson = nil
        practice = nil
        attemptPath = nil
        stepsById = [:]
        resetStepState()
        loadStartedAt = Date()
        let source = source

        Task {
            do {
                switch source {
                case .unit(let unitId):
                    let body = LessonStartRequest(language: language.code, unitId: unitId)
                    let response: LessonStartResponse = try await APIClient.shared.post("/api/lessons/start", body: body)
                    guard token == generation else { return }
                    lesson = response
                    preview = LessonUnitPreview(response.unit)
                    attemptPath = "/api/lessons/attempts/\(response.attemptId)"
                    begin(response.plan, progress: response.progress, resumed: response.resumed)
                case .practice(let request):
                    let response: PracticeStartResponse = try await APIClient.shared.post("/api/practice/session", body: request)
                    guard token == generation else { return }
                    switch response {
                    case .empty(let message):
                        emptyMessage = message
                        phase = .empty
                    case .ready(let session):
                        practice = session
                        attemptPath = "/api/practice/sessions/\(session.sessionId)"
                        begin(session.plan, progress: session.progress, resumed: session.resumed)
                    }
                }
            } catch is CancellationError {
                return
            } catch {
                guard token == generation else { return }
                loadError = LessonLoadError(error)
                phase = .failed
            }
        }
    }

    private func begin(_ plan: LessonPlan, progress saved: LessonProgress?, resumed: Bool) {
        self.plan = plan
        stepsById = Dictionary(plan.steps.map { ($0.id, $0) }, uniquingKeysWith: { first, _ in first })
        progress = saved ?? LessonSession.initialProgress(for: plan)
        prefetchPictures(plan)

        if resumed && progress.done > 0 {
            showResumedNotice = true
            noticeTask?.cancel()
            noticeTask = Task {
                try? await Task.sleep(nanoseconds: 2_800_000_000)
                guard !Task.isCancelled else { return }
                showResumedNotice = false
            }
        }

        if LessonSession.isFinished(progress) {
            complete()
        } else {
            phase = .playing
            settleCurrentStep()
        }
    }

    // MARK: - Answering

    /// Grades an answer to the current step and reveals the result.
    func submit(_ submitted: LessonAnswer) {
        guard phase == .playing, grade == nil, let step = currentStep, step.isGraded else { return }
        let graded = LessonGrader.grade(step, answer: submitted, language: language.code)
        answer = submitted
        grade = graded

        if graded.correct || step.isMatch {
            LessonHaptics.success()
        } else {
            LessonHaptics.error()
            shakes += 1
        }

        if graded.correct, !isRetry {
            let nextCombo = progress.combo + 1
            if LessonSession.isComboMilestone(nextCombo) {
                comboShown = nextCombo
                comboTask?.cancel()
                comboTask = Task {
                    try? await Task.sleep(nanoseconds: 1_600_000_000)
                    guard !Task.isCancelled else { return }
                    comboShown = nil
                }
            }
        }
    }

    /// Moves past the current step (after its result, or an intro/tip card).
    func proceed() {
        guard phase == .playing, let id = currentStepId, let step = currentStep else { return }
        if !step.isGraded {
            advance(LessonSession.Outcome(stepId: id, graded: false))
        } else if let grade, let answer {
            // Matching is finished once every pair is connected; it never comes back.
            advance(LessonSession.Outcome(stepId: id, graded: true, correct: grade.correct, answer: answer, note: grade.note, requeue: !step.isMatch))
        }
    }

    /// Return key / main button: check the draft, or continue.
    func primaryAction() {
        guard let step = currentStep else { return }
        if !step.isGraded || grade != nil {
            proceed()
        } else if let draft {
            submit(draft)
        }
    }

    func toggleRomanization() {
        showRomanization.toggle()
        UserDefaults.standard.set(showRomanization, forKey: Self.romanizationKey(language.code))
    }

    private func advance(_ outcome: LessonSession.Outcome) {
        guard let next = LessonSession.apply(progress, outcome, maxRetries: plan?.maxRetries) else { return }
        persist(next)
        resetStepState()
        progress = next
        if LessonSession.isFinished(next) {
            complete()
        } else {
            settleCurrentStep()
        }
    }

    private func resetStepState() {
        draft = nil
        answer = nil
        grade = nil
    }

    /// Skips steps this app can't show (an unknown kind, or an id missing from the plan), then gets the
    /// next few steps' audio ready. A skipped graded step counts as missed so the lesson can still finish.
    private func settleCurrentStep() {
        var guardCount = 0
        while phase == .playing, let id = currentStepId, guardCount < 500 {
            guardCount += 1
            let step = stepsById[id]
            let outcome: LessonSession.Outcome
            switch step {
            case .none:
                outcome = LessonSession.Outcome(stepId: id, graded: false)
            case .unsupported(_, _, let graded)?:
                outcome = graded
                    ? LessonSession.Outcome(stepId: id, graded: true, correct: false, answer: .choice(optionId: "", variant: nil), requeue: false)
                    : LessonSession.Outcome(stepId: id, graded: false)
            default:
                prefetchUpcomingAudio()
                return
            }
            guard let next = LessonSession.apply(progress, outcome, maxRetries: plan?.maxRetries) else { return }
            progress = next
            persist(next)
            if LessonSession.isFinished(next) {
                complete()
                return
            }
        }
    }

    // MARK: - Saving and completing

    /// Saves resume state, one request after another.
    private func persist(_ progress: LessonProgress) {
        guard let attemptPath else { return }
        let previous = saveTask
        let body = LessonSaveProgressRequest(progress: progress)
        saveTask = Task {
            await previous?.value
            do {
                let _: EmptyResponse = try await APIClient.shared.patch(attemptPath, body: body)
            } catch {
                // Resume state only; the next save or the completion carries the answers anyway.
            }
        }
    }

    /// Waits (briefly) for pending saves, before leaving the lesson.
    func flush() async {
        guard let task = saveTask else { return }
        await withTaskGroup(of: Void.self) { group in
            group.addTask { await task.value }
            group.addTask { try? await Task.sleep(nanoseconds: 1_500_000_000) }
            await group.next()
            group.cancelAll()
        }
    }

    private func complete() {
        guard let plan, let attemptPath else { return }
        phase = .completing
        completeError = nil
        let order = Dictionary(plan.steps.enumerated().map { ($1.id, $0) }, uniquingKeysWith: { first, _ in first })
        let results = progress.results
            .sorted { (order[$0.key] ?? .max) < (order[$1.key] ?? .max) }
            .map { LessonCompleteRequest.Result(stepId: $0.key, answer: $0.value.answer) }
        let body = LessonCompleteRequest(results: results, localDate: LocalDate.today())
        let pending = saveTask
        let token = generation
        let isPractice = practice != nil

        Task {
            await pending?.value
            do {
                let wentWell: Bool
                if isPractice {
                    let response: PracticeCompleteResponse = try await APIClient.shared.post("\(attemptPath)/complete", body: body)
                    guard token == generation else { return }
                    practiceResult = response
                    wentWell = response.checkpoint?.passed ?? true
                } else {
                    let response: LessonCompleteResponse = try await APIClient.shared.post("\(attemptPath)/complete", body: body)
                    guard token == generation else { return }
                    result = response
                    wentWell = response.stars >= 1
                }
                phase = .done
                if wentWell { LessonHaptics.success() } else { LessonHaptics.warning() }
            } catch is CancellationError {
                return
            } catch {
                guard token == generation else { return }
                completeError = (error as? APIError)?.message ?? "Couldn't save your \(isPractice ? "practice" : "lesson")."
            }
        }
    }

    func retryComplete() {
        guard phase == .completing else { return }
        complete()
    }

    // MARK: - Prefetching

    private func prefetchUpcomingAudio() {
        for id in progress.queue.prefix(3) {
            guard let step = stepsById[id] else { continue }
            for clip in Self.clips(for: step) {
                LessonAudio.prefetch(clip.text, language: language.code, romanization: clip.romanization)
            }
        }
    }

    private func prefetchPictures(_ plan: LessonPlan) {
        for step in plan.steps {
            switch step {
            case .intro(let intro): LessonImageCache.shared.prefetch(intro.word.picture?.url)
            case .choice(let choice) where !choice.toEnglish: LessonImageCache.shared.prefetch(choice.picture?.url)
            case .listen(let listen) where !listen.fallback.toEnglish: LessonImageCache.shared.prefetch(listen.fallback.picture?.url)
            default: break
            }
        }
    }

    /// The clips a step plays (its speakers and the answer read out in the feedback).
    static func clips(for step: LessonStep) -> [(text: String, romanization: String?)] {
        switch step {
        case .intro(let intro):
            var clips: [(text: String, romanization: String?)] = [(intro.word.word, intro.word.romanization)]
            if let example = intro.word.example, !example.isEmpty { clips.append((example, intro.word.exampleRomanization)) }
            return clips
        case .choice(let choice):
            if choice.toEnglish { return [(choice.prompt.text, choice.prompt.romanization)] }
            return choice.options.filter { $0.id == choice.answerId }.map { ($0.text, $0.romanization) }
        case .listen(let listen):
            return [(listen.audio.text, listen.audio.romanization)]
        case .match(let match):
            return match.pairs.map { ($0.target.text, $0.target.romanization) }
        case .fill(let fill):
            return [(fill.sentence.text, fill.sentence.romanization)]
        case .build(let build):
            return [(build.sentence.text, build.sentence.romanization)]
        case .type(let type):
            return [(type.answer, nil)]
        case .tip, .unsupported:
            return []
        }
    }

    private static func romanizationKey(_ language: String) -> String { "flucent.lessonRomanization.\(language)" }
}
