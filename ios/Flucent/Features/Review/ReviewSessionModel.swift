import Foundation
import Observation

/// What a finished session hands to the summary screen.
struct ReviewSessionOutcome {
    let result: ReviewCompleteResponse?
    let error: String?
    let stats: ReviewQueue.Stats
    let cards: [String: ReviewCardData]
    let failedSaves: Int
    let language: String
}

/// The result of a quick check, graded locally for instant feedback (the server grades it too).
struct ReviewCheckResult: Equatable {
    let correct: Bool
    let expected: String
    let given: String
    let selectedId: String
}

/// One review session (src/components/review/review-session.tsx): the card queue, reveal state,
/// quick checks, and grades saved to the server in order.
@MainActor
@Observable
final class ReviewSessionModel {
    let session: ReviewSessionData
    private(set) var queue: ReviewQueue
    private(set) var cards: [String: ReviewCardData]
    var revealed = false
    var checkSelection: String?
    private(set) var checkResult: ReviewCheckResult?
    private(set) var failedSaves = 0
    private(set) var finishing = false
    private(set) var gradedAny = false
    private(set) var outcome: ReviewSessionOutcome?

    @ObservationIgnored private var chain: Task<Void, Never>?
    @ObservationIgnored private var completed = false

    init(session: ReviewSessionData) {
        self.session = session
        queue = ReviewQueue(cardIds: session.cards.map(\.id))
        cards = Dictionary(session.cards.map { ($0.id, $0) }, uniquingKeysWith: { first, _ in first })
        prefetchAudio()
    }

    var language: String { session.language }
    var currentCard: ReviewCardData? { queue.currentId.flatMap { cards[$0] } }
    var currentCheck: ReviewCheck? { currentCard?.check }
    /// Changes each time the same card comes back, so it animates in as a new card.
    var currentKey: String {
        guard let id = queue.currentId else { return "done" }
        return "\(id)-\(queue.attempts(for: id))"
    }

    func reveal() {
        guard !revealed, currentCard != nil, currentCheck == nil else { return }
        revealed = true
    }

    func grade(_ grade: ReviewGrade) {
        guard revealed, !finishing, let id = queue.currentId, let card = cards[id] else { return }
        let local = ReviewScheduler.schedule(card.srs, grade: grade)
        cards[id]?.srs = local.state
        queue.gradeCurrent(grade)
        revealed = false
        gradedAny = true
        prefetchAudio()

        let sessionId = session.sessionId
        enqueue { [weak self] in
            do {
                let saved = try await ReviewAPI.withRetry { try await ReviewAPI.grade(sessionId: sessionId, itemId: id, grade: grade) }
                guard let self else { return }
                if let srs = saved.srs { self.cards[id]?.srs = srs }
                if grade == .again && !saved.requeue { self.queue.drop(id) }
            } catch {
                guard let self else { return }
                self.failedSaves += 1
                self.queue.drop(id)
            }
            self?.finishIfDone()
        }
        finishIfDone()
    }

    /// Quick checks are graded by the server from the option chosen; they never come back in the session.
    func submitCheck() {
        guard let check = currentCheck, let optionId = checkSelection, checkResult == nil, let id = queue.currentId else { return }
        let expected = check.options.first { $0.id == check.answerId }?.text ?? ""
        let given = check.options.first { $0.id == optionId }?.text ?? ""
        let correct = optionId == check.answerId
        checkResult = ReviewCheckResult(correct: correct, expected: expected, given: given, selectedId: optionId)
        gradedAny = true

        let sessionId = session.sessionId
        enqueue { [weak self] in
            do {
                _ = try await ReviewAPI.withRetry { try await ReviewAPI.check(sessionId: sessionId, itemId: id, optionId: optionId) }
            } catch {
                self?.failedSaves += 1
            }
        }
    }

    func continueAfterCheck() {
        guard let result = checkResult else { return }
        queue.gradeCurrent(result.correct ? .good : .again, requeue: false)
        checkSelection = nil
        checkResult = nil
        prefetchAudio()
        finishIfDone()
    }

    /// Leaving early: saves the XP earned so far, or reports that nothing was graded.
    /// Returns false when nothing was graded (the caller just closes the session).
    func exit() -> Bool {
        guard gradedAny else { return false }
        Task { await finish() }
        return true
    }

    func finish() async {
        guard !completed else { return }
        completed = true
        finishing = true
        await chain?.value

        let stats = queue.stats
        var result: ReviewCompleteResponse?
        var message: String?
        do {
            let sessionId = session.sessionId
            result = try await ReviewAPI.withRetry { try await ReviewAPI.complete(sessionId: sessionId) }
        } catch {
            message = error.localizedDescription
        }
        outcome = ReviewSessionOutcome(
            result: result,
            error: message,
            stats: stats,
            cards: cards,
            failedSaves: failedSaves,
            language: language
        )
    }

    // MARK: - Private

    private func finishIfDone() {
        guard queue.isFinished, !completed else { return }
        Task { await finish() }
    }

    /// Runs saves one after another, in grading order.
    private func enqueue(_ work: @escaping @MainActor () async -> Void) {
        let previous = chain
        chain = Task { @MainActor in
            await previous?.value
            await work()
        }
    }

    /// Fetches the audio for the current and next card so it plays straight away.
    private func prefetchAudio() {
        for id in queue.order.prefix(2) {
            guard let card = cards[id], card.check == nil else { continue }
            SpeechPlayer.shared.prefetch(card.word, language: language, romanization: card.romanization)
        }
    }
}
