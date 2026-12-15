import Foundation
import Observation

/// Saving a tutor word to the review deck (vocab-chip.tsx SaveState).
enum TutorSaveState: Equatable {
    case idle, saving, saved, error
}

/// A problem to show above the composer.
struct TutorIssue: Equatable {
    let message: String
    /// Sending can be retried with the same text.
    var canRetry = false
    /// The microphone permission is off: offer a way to Settings.
    var needsSettings = false
}

/// Display and audio preferences (use-local-preference.ts keys, kept in UserDefaults).
enum TutorPreferences {
    static let showTranslation = "flucent.tutor.showTranslation"
    static let showRomanization = "flucent.tutor.showRomanization"
    static let slowAudio = "flucent.tutor.slowAudio"
    static let autoPlay = "flucent.tutor.autoPlay"
}

/// The tutor conversation for one language (src/components/chat/tutor-chat.tsx): resume the latest
/// chat or start one from a scenario, send turns, save words, and speak instead of typing.
@MainActor
@Observable
final class TutorChatModel {
    enum LoadState: Equatable {
        case loading
        case failed(String)
        case loaded
    }

    let language: Language
    let recorder = Recorder()

    private(set) var loadState: LoadState = .loading
    private(set) var levelLabel = ""
    private(set) var currentUnit: TutorUnit?
    private(set) var session: TutorSession?
    private(set) var messages: [TutorMessage] = []
    private(set) var unavailable = false
    private(set) var saveStates: [String: TutorSaveState] = [:]

    var draft = ""
    private(set) var sending = false
    /// The reply is taking longer than usual.
    private(set) var slowReply = false
    private(set) var issue: TutorIssue?

    private(set) var starting: String?
    private(set) var slowStart = false
    private(set) var startError: String?

    private(set) var transcribing = false
    private(set) var toast: String?
    /// Bumped whenever XP or the deck changed, so the dashboard summary can reload.
    private(set) var summaryChanges = 0

    static let pendingId = "pending-user-message"

    @ObservationIgnored private var capNotified = false
    @ObservationIgnored private var toastTask: Task<Void, Never>?

    init(language: Language) {
        self.language = language
        recorder.onAutoStop = { [weak self] clip in
            guard let self else { return }
            if let clip {
                Task { await self.transcribe(clip) }
            }
        }
    }

    /// The suggestions of the latest tutor message (hidden while a reply is on its way).
    var suggestions: [TutorSuggestion] {
        guard !sending else { return [] }
        return messages.last(where: { !$0.isLearner })?.payload?.suggestions ?? []
    }

    var canSend: Bool {
        !draft.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty && !sending && !recorder.isRecording && !transcribing && session != nil
    }

    // MARK: Loading

    func load() async {
        if case .loaded = loadState {} else { loadState = .loading }
        do {
            let state = try await TutorAPI.state(language: language.code)
            levelLabel = state.levelLabel
            currentUnit = state.currentUnit
            session = state.session
            messages = state.messages
            unavailable = !state.available
            saveStates = Dictionary(state.savedWords.map { ($0, TutorSaveState.saved) }, uniquingKeysWith: { first, _ in first })
            if let xp = state.xp { capNotified = xp.rewardedTurnsToday >= xp.dailyTurnCap }
            loadState = .loaded
        } catch is CancellationError {
            return
        } catch {
            if case .loaded = loadState { return }
            loadState = .failed(error.localizedDescription)
        }
    }

    // MARK: Conversations

    /// Starts a new conversation; returns true when it began.
    @discardableResult
    func start(_ scenario: TutorScenario) async -> Bool {
        guard starting == nil else { return false }
        starting = scenario.id
        startError = nil
        slowStart = false
        SpeechPlayer.shared.stop()
        let slowTimer = Task { [weak self] in
            try? await Task.sleep(for: .seconds(6))
            if !Task.isCancelled { self?.slowStart = true }
        }
        defer {
            slowTimer.cancel()
            starting = nil
            slowStart = false
        }
        do {
            let unitId = scenario.id == "unit" ? currentUnit?.id : nil
            let result = try await TutorAPI.start(language: language.code, scenarioId: scenario.id, unitId: unitId)
            session = result.session
            messages = result.messages
            draft = ""
            issue = nil
            if let opening = result.messages.last(where: { !$0.isLearner }) { autoPlay(opening) }
            return true
        } catch is CancellationError {
            return false
        } catch let error as APIError where error.code == TutorAPI.unavailableCode {
            unavailable = true
            return false
        } catch {
            startError = error.localizedDescription
            return false
        }
    }

    func send() async {
        let text = draft.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !text.isEmpty, let session, !sending else { return }

        sending = true
        slowReply = false
        issue = nil
        draft = ""
        SpeechPlayer.shared.stop()
        messages.append(TutorMessage(id: Self.pendingId, role: "user", content: text))
        let slowTimer = Task { [weak self] in
            try? await Task.sleep(for: .seconds(8))
            if !Task.isCancelled { self?.slowReply = true }
        }
        defer {
            slowTimer.cancel()
            sending = false
            slowReply = false
        }

        do {
            let result = try await TutorAPI.send(sessionId: session.id, message: String(text.prefix(TutorText.maxMessageLength)))
            messages.removeAll { $0.id == Self.pendingId }
            messages.append(result.userMessage)
            messages.append(result.assistantMessage)
            handle(result.activity)
            autoPlay(result.assistantMessage)
        } catch {
            messages.removeAll { $0.id == Self.pendingId }
            if draft.isEmpty { draft = text }
            if let apiError = error as? APIError, apiError.code == TutorAPI.unavailableCode {
                unavailable = true
            } else if let apiError = error as? APIError, apiError.isQuotaExceeded {
                issue = TutorIssue(message: apiError.message)
            } else if !(error is CancellationError) {
                issue = TutorIssue(message: error.localizedDescription, canRetry: true)
            }
        }
    }

    func clearIssue() { issue = nil }

    // MARK: Words

    func saveState(for item: TutorVocabulary) -> TutorSaveState {
        saveStates[TutorText.vocabularyKey(item.word)] ?? .idle
    }

    func save(_ item: TutorVocabulary, from message: TutorMessage) async {
        let key = TutorText.vocabularyKey(item.word)
        guard saveStates[key] != .saved, saveStates[key] != .saving else { return }
        saveStates[key] = .saving
        // Only unit practice tags saved words with the unit; role-play words aren't that unit's vocabulary.
        let unitId = session?.scenarioId == "unit" ? session?.unitId : nil
        do {
            _ = try await TutorAPI.saveWord(
                language: language.code,
                word: item,
                exampleSentence: message.payload?.reply ?? message.content,
                exampleTranslation: message.payload?.translation,
                unitId: unitId
            )
            saveStates[key] = .saved
            summaryChanges += 1
        } catch {
            saveStates[key] = .error
        }
    }

    // MARK: Voice

    func startRecording() async {
        guard !sending, !transcribing, !recorder.isRecording else { return }
        issue = nil
        do {
            try await recorder.start()
        } catch let error as RecorderError {
            issue = TutorIssue(message: error.localizedDescription, needsSettings: error == .permissionDenied)
        } catch {
            issue = TutorIssue(message: "Couldn't start the microphone.")
        }
    }

    func stopRecording() {
        guard recorder.isRecording else { return }
        if let clip = recorder.stop() {
            Task { await transcribe(clip) }
        } else {
            issue = TutorIssue(message: "That was too short to hear. Tap the mic, speak, then tap again — or hold it while you talk.")
        }
    }

    func cancelRecording() {
        recorder.cancel()
    }

    private func transcribe(_ clip: Recording) async {
        transcribing = true
        defer { transcribing = false }
        do {
            let text = try await TutorAPI.transcribe(clip, language: language.code)
            if text.isEmpty {
                issue = TutorIssue(message: "I didn't catch that. Try again a little closer to the mic.")
            } else {
                let current = draft.trimmingCharacters(in: .whitespacesAndNewlines)
                draft = String((current.isEmpty ? text : "\(current) \(text)").prefix(TutorText.maxMessageLength))
            }
        } catch is CancellationError {
            return
        } catch {
            issue = TutorIssue(message: error.localizedDescription)
        }
    }

    // MARK: Feedback

    private func handle(_ activity: TutorActivity?) {
        guard let activity else { return }
        if activity.xpGained > 0 || activity.goalJustReached { summaryChanges += 1 }
        if activity.goalJustReached {
            showToast("🎯 Daily goal reached! +\(activity.xpGained) XP")
        } else if activity.xpGained > 0 {
            showToast("+\(activity.xpGained) XP")
        } else if activity.capReached && !capNotified {
            showToast("You've earned today's chat XP. Keep chatting for practice!")
        }
        if activity.capReached { capNotified = true }
    }

    private func showToast(_ text: String) {
        toastTask?.cancel()
        toast = text
        toastTask = Task { [weak self] in
            try? await Task.sleep(for: .seconds(2.4))
            guard !Task.isCancelled else { return }
            self?.toast = nil
        }
    }

    /// Reads a new tutor message aloud when the learner turned that on.
    private func autoPlay(_ message: TutorMessage) {
        guard UserDefaults.standard.bool(forKey: TutorPreferences.autoPlay), !message.isLearner else { return }
        SpeechPlayer.shared.play(
            message.content,
            language: language.code,
            romanization: message.payload?.romanization,
            slow: UserDefaults.standard.bool(forKey: TutorPreferences.slowAudio)
        )
    }
}
