import Foundation

/// The review and vocabulary routes (src/components/review/api.ts).
@MainActor
enum ReviewAPI {
    /// GET /api/review/status?language=de
    static func status(language: String) async throws -> ReviewStatusResponse {
        try await APIClient.shared.get("/api/review/status", query: ["language": language])
    }

    /// POST /api/review/session { language, mode } — "due" (topped up when thin) or "new" (the learner asked for new words).
    static func startSession(language: String, mode: String = "due") async throws -> ReviewStartResponse {
        struct Body: Encodable { let language: String; let mode: String }
        return try await APIClient.shared.post("/api/review/session", body: Body(language: language, mode: mode))
    }

    /// POST /api/review/grade { sessionId, itemId, grade }
    static func grade(sessionId: String, itemId: String, grade: ReviewGrade) async throws -> ReviewGradeResponse {
        struct Body: Encodable { let sessionId: String; let itemId: String; let grade: String }
        return try await APIClient.shared.post(
            "/api/review/grade",
            body: Body(sessionId: sessionId, itemId: itemId, grade: grade.rawValue)
        )
    }

    /// POST /api/review/grade { sessionId, itemId, optionId } — a quick check, graded by the server.
    static func check(sessionId: String, itemId: String, optionId: String) async throws -> ReviewGradeResponse {
        struct Body: Encodable { let sessionId: String; let itemId: String; let optionId: String }
        return try await APIClient.shared.post(
            "/api/review/grade",
            body: Body(sessionId: sessionId, itemId: itemId, optionId: optionId)
        )
    }

    /// POST /api/review/complete { sessionId, localDate } — idempotent; awards the session's XP once.
    static func complete(sessionId: String) async throws -> ReviewCompleteResponse {
        struct Body: Encodable { let sessionId: String; let localDate: String }
        return try await APIClient.shared.post(
            "/api/review/complete",
            body: Body(sessionId: sessionId, localDate: LocalDate.today())
        )
    }

    /// GET /api/vocabulary?language=&q=&status=&focus=&offset= ("My words").
    static func vocabulary(language: String, query: String, status: WordKnowledgeStatus?, starredOnly: Bool, offset: Int = 0) async throws -> VocabularyListResponse {
        try await APIClient.shared.get(
            "/api/vocabulary",
            query: [
                "language": language,
                "q": query.isEmpty ? nil : query,
                "status": status?.rawValue,
                "focus": starredOnly ? "1" : nil,
                "offset": offset > 0 ? String(offset) : nil,
            ]
        )
    }

    /// POST /api/vocabulary { language, word, translation, romanization?, exampleSentence? }
    static func addWord(language: String, word: String, translation: String, romanization: String?) async throws -> AddVocabularyResponse {
        struct Body: Encodable {
            let language: String
            let word: String
            let translation: String
            let romanization: String?
            let exampleSentence: String?
        }
        return try await APIClient.shared.post(
            "/api/vocabulary",
            body: Body(language: language, word: word, translation: translation, romanization: romanization, exampleSentence: nil)
        )
    }

    /// GET /api/vocabulary/:id
    static func word(id: String) async throws -> WordDetailResponse {
        try await APIClient.shared.get("/api/vocabulary/\(id)")
    }

    /// PATCH /api/vocabulary/:id { focused } — stars a word to focus on, or takes the star off.
    static func setStarred(id: String, _ starred: Bool) async throws {
        struct Body: Encodable { let focused: Bool }
        let _: WordFocusResponse = try await APIClient.shared.patch("/api/vocabulary/\(id)", body: Body(focused: starred))
    }

    /// DELETE /api/vocabulary/:id
    static func deleteWord(id: String) async throws {
        let encoded = id.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed) ?? id
        let _: DeleteVocabularyResponse = try await APIClient.shared.delete("/api/vocabulary/\(encoded)")
    }

    /// Runs a request, retrying network blips and 5xx once (client errors are final), like the web's withRetry.
    static func withRetry<T>(_ run: () async throws -> T) async throws -> T {
        do {
            return try await run()
        } catch let error as APIError where (error.status >= 400 && error.status < 500) || error.code == "decode_failed" {
            // Client errors are final; so is a reply we couldn't read (the request did go through).
            throw error
        } catch is CancellationError {
            throw CancellationError()
        } catch {
            try? await Task.sleep(for: .milliseconds(600))
            return try await run()
        }
    }
}
