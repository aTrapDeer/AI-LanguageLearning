import Foundation

/// The tutor routes (src/components/chat/tutor-api.ts) and speech-to-text (use-recorder.ts).
@MainActor
enum TutorAPI {
    /// The server's code when no AI provider is configured (src/lib/tutor/route-helpers.ts).
    static let unavailableCode = "tutor_unavailable"

    /// GET /api/chat/session?language=&localDate=
    static func state(language: String) async throws -> TutorStateResponse {
        try await APIClient.shared.get("/api/chat/session", query: ["language": language, "localDate": LocalDate.today()])
    }

    /// POST /api/chat/session { language, scenarioId, unitId } — the tutor writes the opening message.
    static func start(language: String, scenarioId: String, unitId: String?) async throws -> TutorStartResponse {
        struct Body: Encodable { let language: String; let scenarioId: String; let unitId: String? }
        return try await APIClient.shared.post(
            "/api/chat/session",
            body: Body(language: language, scenarioId: scenarioId, unitId: unitId)
        )
    }

    /// POST /api/chat { sessionId, message, localDate } — one learner turn; XP is awarded here.
    static func send(sessionId: String, message: String) async throws -> TutorTurnResponse {
        struct Body: Encodable { let sessionId: String; let message: String; let localDate: String }
        return try await APIClient.shared.post(
            "/api/chat",
            body: Body(sessionId: sessionId, message: message, localDate: LocalDate.today())
        )
    }

    /// POST /api/chat/vocabulary — saves a word the tutor used to the review deck. Idempotent.
    static func saveWord(
        language: String,
        word: TutorVocabulary,
        exampleSentence: String?,
        exampleTranslation: String?,
        unitId: String?
    ) async throws -> TutorSaveWordResponse {
        struct Body: Encodable {
            let language: String
            let word: String
            let translation: String
            let romanization: String?
            let exampleSentence: String?
            let exampleTranslation: String?
            let unitId: String?
        }
        return try await APIClient.shared.post(
            "/api/chat/vocabulary",
            body: Body(
                language: language,
                word: word.word,
                translation: word.translation,
                romanization: word.romanization,
                exampleSentence: exampleSentence.map { String($0.prefix(600)) },
                exampleTranslation: exampleTranslation.map { String($0.prefix(600)) },
                unitId: unitId
            )
        )
    }

    /// POST /api/transcribe (multipart: `audio` file + `language` code) → the recognised text.
    static func transcribe(_ recording: Recording, language: String) async throws -> String {
        let response: TranscriptionResponse = try await APIClient.shared.upload(
            "/api/transcribe",
            fileField: "audio",
            fileName: recording.fileName,
            mimeType: recording.mimeType,
            fileData: recording.data,
            fields: ["language": language]
        )
        return (response.text ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
    }
}
