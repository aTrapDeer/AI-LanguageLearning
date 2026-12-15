import Foundation

// JSON shapes of the tutor API. Mirrors src/lib/tutor/types.ts and src/lib/tutor/schema.ts.

struct TutorCorrection: Decodable, Hashable {
    /// The learner's wrong words, quoted from their message.
    let original: String
    let corrected: String
    /// One short sentence in English explaining why.
    let explanation: String
    /// grammar | vocabulary | spelling | word_order | pronunciation | other
    let kind: String?
}

struct TutorSuggestion: Decodable, Hashable {
    let text: String
    let translation: String
    let romanization: String?
}

struct TutorVocabulary: Decodable, Hashable {
    let word: String
    let translation: String
    let romanization: String?
}

/// The structured tutor turn stored with each tutor message (TutorReply).
struct TutorReply: Decodable, Hashable {
    let reply: String?
    let romanization: String?
    let translation: String?
    let tip: String?
    let praise: String?
    let corrections: [TutorCorrection]
    let suggestions: [TutorSuggestion]
    let vocabulary: [TutorVocabulary]

    private enum CodingKeys: String, CodingKey {
        case reply, romanization, translation, tip, praise, corrections, suggestions, vocabulary
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        reply = try? c.decodeIfPresent(String.self, forKey: .reply)
        romanization = (try? c.decodeIfPresent(String.self, forKey: .romanization))?.tutorNilIfBlank
        translation = (try? c.decodeIfPresent(String.self, forKey: .translation))?.tutorNilIfBlank
        tip = (try? c.decodeIfPresent(String.self, forKey: .tip))?.tutorNilIfBlank
        praise = (try? c.decodeIfPresent(String.self, forKey: .praise))?.tutorNilIfBlank
        corrections = (try? c.decodeIfPresent([TutorCorrection].self, forKey: .corrections)) ?? []
        suggestions = (try? c.decodeIfPresent([TutorSuggestion].self, forKey: .suggestions)) ?? []
        vocabulary = (try? c.decodeIfPresent([TutorVocabulary].self, forKey: .vocabulary)) ?? []
    }
}

struct TutorMessage: Decodable, Identifiable, Hashable {
    let id: String
    /// "user" or "assistant"
    let role: String
    let content: String
    /// Present on tutor messages.
    let payload: TutorReply?
    let createdAt: String?

    var isLearner: Bool { role == "user" }

    init(id: String, role: String, content: String, payload: TutorReply? = nil, createdAt: String? = nil) {
        self.id = id
        self.role = role
        self.content = content
        self.payload = payload
        self.createdAt = createdAt
    }

    private enum CodingKeys: String, CodingKey { case id, role, content, payload, createdAt }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        id = try c.decode(String.self, forKey: .id)
        role = (try? c.decodeIfPresent(String.self, forKey: .role)) ?? "assistant"
        content = (try? c.decodeIfPresent(String.self, forKey: .content)) ?? ""
        payload = try? c.decodeIfPresent(TutorReply.self, forKey: .payload)
        createdAt = try? c.decodeIfPresent(String.self, forKey: .createdAt)
    }
}

struct TutorSession: Decodable, Hashable {
    let id: String
    let scenarioId: String
    let unitId: String?
    let title: String
    let createdAt: String?

    private enum CodingKeys: String, CodingKey { case id, scenarioId, unitId, title, createdAt }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        id = try c.decode(String.self, forKey: .id)
        scenarioId = (try? c.decodeIfPresent(String.self, forKey: .scenarioId)) ?? "free"
        unitId = try? c.decodeIfPresent(String.self, forKey: .unitId)
        title = (try? c.decodeIfPresent(String.self, forKey: .title)) ?? TutorScenario.find(scenarioId).title
        createdAt = try? c.decodeIfPresent(String.self, forKey: .createdAt)
    }
}

struct TutorUnit: Decodable, Hashable {
    let id: String
    let title: String
    let emoji: String
    let goal: String
}

/// GET /api/chat/session?language=&localDate= — the latest conversation (to resume) plus what the picker needs.
struct TutorStateResponse: Decodable {
    struct XP: Decodable {
        let rewardedTurnsToday: Int
        let dailyTurnCap: Int
    }

    /// False when no AI provider is configured: show the "tutor unavailable" state.
    let available: Bool
    let language: String
    let levelLabel: String
    let currentUnit: TutorUnit?
    let session: TutorSession?
    let messages: [TutorMessage]
    /// Normalised forms of words from these messages that are already in the review deck.
    let savedWords: [String]
    let xp: XP?

    private enum CodingKeys: String, CodingKey { case available, language, levelLabel, currentUnit, session, messages, savedWords, xp }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        available = (try? c.decodeIfPresent(Bool.self, forKey: .available)) ?? true
        language = (try? c.decodeIfPresent(String.self, forKey: .language)) ?? ""
        levelLabel = (try? c.decodeIfPresent(String.self, forKey: .levelLabel)) ?? ""
        currentUnit = try? c.decodeIfPresent(TutorUnit.self, forKey: .currentUnit)
        session = try? c.decodeIfPresent(TutorSession.self, forKey: .session)
        messages = (try? c.decodeIfPresent([TutorMessage].self, forKey: .messages)) ?? []
        savedWords = (try? c.decodeIfPresent([String].self, forKey: .savedWords)) ?? []
        xp = try? c.decodeIfPresent(XP.self, forKey: .xp)
    }
}

/// POST /api/chat/session response (201).
struct TutorStartResponse: Decodable {
    let session: TutorSession
    let messages: [TutorMessage]
}

struct TutorActivity: Decodable {
    let xpGained: Int
    let dailyXp: Int?
    let dailyGoal: Int?
    let goalJustReached: Bool
    let streak: Int?
    /// Today's rewarded chat turns are used up.
    let capReached: Bool
}

/// POST /api/chat response.
struct TutorTurnResponse: Decodable {
    let userMessage: TutorMessage
    let assistantMessage: TutorMessage
    let activity: TutorActivity?
}

/// POST /api/chat/vocabulary response.
struct TutorSaveWordResponse: Decodable {
    let saved: Bool?
    let alreadySaved: Bool?
    let word: String?
    let normalizedWord: String?
}

/// POST /api/transcribe response.
struct TranscriptionResponse: Decodable {
    let text: String?
}

/// Conversation starters (src/lib/tutor/scenarios.ts). Ids are stored server-side; never rename one.
struct TutorScenario: Identifiable, Hashable {
    let id: String
    let title: String
    let emoji: String
    let description: String
    /// Role-plays have a character; free chat and unit practice don't.
    let isRolePlay: Bool

    static let all: [TutorScenario] = [
        TutorScenario(id: "free", title: "Free chat", emoji: "💬", description: "Talk about anything. Your tutor keeps it at your level.", isRolePlay: false),
        TutorScenario(id: "unit", title: "Practice my unit", emoji: "🎯", description: "Use the words and grammar from your current lesson.", isRolePlay: false),
        TutorScenario(id: "cafe", title: "At the café", emoji: "☕", description: "Order a drink and a snack from a friendly barista.", isRolePlay: true),
        TutorScenario(id: "directions", title: "Asking for directions", emoji: "🧭", description: "You're lost in town. Ask a local the way.", isRolePlay: true),
        TutorScenario(id: "hotel", title: "Hotel check-in", emoji: "🏨", description: "Check in, ask about breakfast and sort out your room.", isRolePlay: true),
        TutorScenario(id: "meeting", title: "Meeting someone new", emoji: "🙋", description: "Small talk with a new friend at a party.", isRolePlay: true),
        TutorScenario(id: "shopping", title: "Shopping", emoji: "🛍️", description: "Find the right size and colour in a clothes shop.", isRolePlay: true),
        TutorScenario(id: "restaurant", title: "At the restaurant", emoji: "🍽️", description: "Order a meal and ask for the bill.", isRolePlay: true),
    ]

    static var rolePlays: [TutorScenario] { all.filter(\.isRolePlay) }

    static func find(_ id: String) -> TutorScenario {
        all.first { $0.id == id } ?? all[0]
    }
}

enum TutorText {
    /// src/lib/tutor/prompt.ts MAX_LEARNER_MESSAGE_LENGTH
    static let maxMessageLength = 600

    /// The key the server uses to match saved words (src/lib/exercise-text.ts normalizeVocabularyKey):
    /// NFKC, whitespace collapsed, surrounding punctuation and symbols removed, lower-cased.
    static func vocabularyKey(_ word: String) -> String {
        let nfkc = word.precomposedStringWithCompatibilityMapping
        let collapsed = nfkc.split(whereSeparator: \.isWhitespace).joined(separator: " ")
        let edges = CharacterSet.punctuationCharacters.union(.symbols).union(.whitespacesAndNewlines)
        return collapsed.trimmingCharacters(in: edges).lowercased()
    }
}

extension String {
    /// nil for an empty or whitespace-only string.
    fileprivate var tutorNilIfBlank: String? {
        let trimmed = trimmingCharacters(in: .whitespacesAndNewlines)
        return trimmed.isEmpty ? nil : trimmed
    }
}
