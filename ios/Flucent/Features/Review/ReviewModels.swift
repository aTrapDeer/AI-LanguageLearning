import Foundation

// JSON shapes of the review API. Mirrors src/lib/review/types.ts (ReviewCardData, ReviewStartResponse,
// GradeResponse, CompleteResponse, ReviewStatusResponse, VocabularyListItem, VocabularyListResponse).

/// SM-2 state of a card (src/lib/srs.ts ReviewSrsState).
struct ReviewSrsState: Codable, Hashable {
    var intervalDays: Double
    var ease: Double
    var repetitions: Int
    var lapses: Int

    static let initial = ReviewSrsState(intervalDays: 0, ease: ReviewScheduler.defaultEase, repetitions: 0, lapses: 0)

    init(intervalDays: Double, ease: Double, repetitions: Int, lapses: Int) {
        self.intervalDays = intervalDays
        self.ease = ease
        self.repetitions = repetitions
        self.lapses = lapses
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        intervalDays = (try? c.decodeIfPresent(Double.self, forKey: .intervalDays)) ?? 0
        ease = (try? c.decodeIfPresent(Double.self, forKey: .ease)) ?? ReviewScheduler.defaultEase
        repetitions = Int((try? c.decodeIfPresent(Double.self, forKey: .repetitions)) ?? 0)
        lapses = Int((try? c.decodeIfPresent(Double.self, forKey: .lapses)) ?? 0)
    }
}

enum ReviewGrade: String, Codable, CaseIterable, Identifiable {
    case again, hard, good, easy
    var id: String { rawValue }

    var label: String {
        switch self {
        case .again: return "Again"
        case .hard: return "Hard"
        case .good: return "Good"
        case .easy: return "Easy"
        }
    }
}

/// Target-language text with its optional reading (src/lib/lesson/types.ts TargetText).
struct ReviewTargetText: Codable, Hashable {
    let text: String
    let romanization: String?
}

/// One answer of a quick check (src/lib/lesson/types.ts ChoiceOption).
struct ReviewChoiceOption: Codable, Hashable, Identifiable {
    let id: String
    let text: String
    let romanization: String?
    /// True when the text is in the target language.
    let isTarget: Bool

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        id = try c.decode(String.self, forKey: .id)
        text = try c.decode(String.self, forKey: .text)
        romanization = try c.decodeIfPresent(String.self, forKey: .romanization)
        isTarget = (try? c.decodeIfPresent(Bool.self, forKey: .isTarget)) ?? false
    }
}

/// A multiple-choice question graded by the server instead of a self-graded card.
struct ReviewCheck: Codable, Hashable {
    /// "toEnglish": pick the meaning of the word. "toTarget": pick the word for the meaning.
    let direction: String
    let prompt: ReviewTargetText
    let options: [ReviewChoiceOption]
    let answerId: String

    var toEnglish: Bool { direction != "toTarget" }
}

struct ReviewCardData: Codable, Hashable, Identifiable {
    let id: String
    let word: String
    let translation: String
    let romanization: String?
    let exampleSentence: String?
    let exampleTranslation: String?
    /// "/api/images/<id>", shown with the answer.
    let imageUrl: String?
    /// new | learning | young | mature
    let maturity: String
    /// recognize: show the word, recall the meaning. produce: show the meaning, recall the word.
    let direction: String
    var srs: ReviewSrsState
    let check: ReviewCheck?

    var recognize: Bool { direction != "produce" }
    var isNew: Bool { maturity == "new" }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        id = try c.decode(String.self, forKey: .id)
        word = try c.decode(String.self, forKey: .word)
        translation = (try? c.decodeIfPresent(String.self, forKey: .translation)) ?? ""
        romanization = try? c.decodeIfPresent(String.self, forKey: .romanization)
        exampleSentence = try? c.decodeIfPresent(String.self, forKey: .exampleSentence)
        exampleTranslation = try? c.decodeIfPresent(String.self, forKey: .exampleTranslation)
        imageUrl = try? c.decodeIfPresent(String.self, forKey: .imageUrl)
        maturity = (try? c.decodeIfPresent(String.self, forKey: .maturity)) ?? "learning"
        direction = (try? c.decodeIfPresent(String.self, forKey: .direction)) ?? "recognize"
        srs = (try? c.decodeIfPresent(ReviewSrsState.self, forKey: .srs)) ?? .initial
        check = try? c.decodeIfPresent(ReviewCheck.self, forKey: .check)
    }
}

struct ReviewSessionData: Codable, Hashable {
    let sessionId: String
    let language: String
    let cards: [ReviewCardData]
    let newWordsAdded: Int

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        sessionId = try c.decode(String.self, forKey: .sessionId)
        language = try c.decode(String.self, forKey: .language)
        cards = try c.decode([ReviewCardData].self, forKey: .cards)
        newWordsAdded = (try? c.decodeIfPresent(Int.self, forKey: .newWordsAdded)) ?? 0
    }
}

/// POST /api/review/session → `{ status: "ready" | "caught_up" | "empty", … }`.
enum ReviewStartResponse: Decodable {
    case ready(ReviewSessionData)
    /// The deck has words but none are due.
    case caughtUp(nextDueAt: String?, deckSize: Int, canAddNewWords: Bool)
    /// No words in the deck and none could be generated.
    case empty(canAddNewWords: Bool, message: String?)

    private enum CodingKeys: String, CodingKey {
        case status, session, nextDueAt, deckSize, canAddNewWords, message
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        let status = try c.decode(String.self, forKey: .status)
        let canAdd = (try? c.decodeIfPresent(Bool.self, forKey: .canAddNewWords)) ?? false
        switch status {
        case "ready":
            self = .ready(try c.decode(ReviewSessionData.self, forKey: .session))
        case "caught_up":
            self = .caughtUp(
                nextDueAt: try? c.decodeIfPresent(String.self, forKey: .nextDueAt),
                deckSize: (try? c.decodeIfPresent(Int.self, forKey: .deckSize)) ?? 0,
                canAddNewWords: canAdd
            )
        default:
            self = .empty(canAddNewWords: canAdd, message: try? c.decodeIfPresent(String.self, forKey: .message))
        }
    }
}

/// POST /api/review/grade response.
struct ReviewGradeResponse: Decodable {
    let itemId: String?
    let grade: String?
    /// Quick checks only.
    let correct: Bool?
    /// The server keeps the card in this session (graded "again" with tries left).
    let requeue: Bool
    let srs: ReviewSrsState?
    let maturity: String?
    let nextReview: String?

    private enum CodingKeys: String, CodingKey { case itemId, grade, correct, requeue, srs, maturity, nextReview }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        itemId = try? c.decodeIfPresent(String.self, forKey: .itemId)
        grade = try? c.decodeIfPresent(String.self, forKey: .grade)
        correct = try? c.decodeIfPresent(Bool.self, forKey: .correct)
        requeue = (try? c.decodeIfPresent(Bool.self, forKey: .requeue)) ?? false
        srs = try? c.decodeIfPresent(ReviewSrsState.self, forKey: .srs)
        maturity = try? c.decodeIfPresent(String.self, forKey: .maturity)
        nextReview = try? c.decodeIfPresent(String.self, forKey: .nextReview)
    }
}

/// POST /api/review/complete response.
struct ReviewCompleteResponse: Decodable {
    struct Streak: Decodable {
        let current: Int
        let longest: Int
        let todayDone: Bool
    }

    let reviewed: Int
    let correct: Int
    /// 0...1
    let accuracy: Double
    let xpGained: Int
    let totalXp: Int?
    let streak: Streak?
    let streakExtended: Bool
    let dailyXp: Int?
    let dailyGoal: Int?
    let goalJustReached: Bool
    /// Cards due right now after this session.
    let dueCount: Int
    let nextDueAt: String?

    private enum CodingKeys: String, CodingKey {
        case reviewed, correct, accuracy, xpGained, totalXp, streak, streakExtended, dailyXp, dailyGoal, goalJustReached, dueCount, nextDueAt
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        reviewed = (try? c.decodeIfPresent(Int.self, forKey: .reviewed)) ?? 0
        correct = (try? c.decodeIfPresent(Int.self, forKey: .correct)) ?? 0
        accuracy = (try? c.decodeIfPresent(Double.self, forKey: .accuracy)) ?? 0
        xpGained = (try? c.decodeIfPresent(Int.self, forKey: .xpGained)) ?? 0
        totalXp = try? c.decodeIfPresent(Int.self, forKey: .totalXp)
        streak = try? c.decodeIfPresent(Streak.self, forKey: .streak)
        streakExtended = (try? c.decodeIfPresent(Bool.self, forKey: .streakExtended)) ?? false
        dailyXp = try? c.decodeIfPresent(Int.self, forKey: .dailyXp)
        dailyGoal = try? c.decodeIfPresent(Int.self, forKey: .dailyGoal)
        goalJustReached = (try? c.decodeIfPresent(Bool.self, forKey: .goalJustReached)) ?? false
        dueCount = (try? c.decodeIfPresent(Int.self, forKey: .dueCount)) ?? 0
        nextDueAt = try? c.decodeIfPresent(String.self, forKey: .nextDueAt)
    }
}

/// GET /api/review/status response.
struct ReviewStatusResponse: Decodable, Equatable {
    let language: String
    let dueCount: Int
    let nextDueAt: String?
    let deckSize: Int
    /// New words can be generated right now.
    let canAddNewWords: Bool
}

// MARK: - My words

/// unverified | learning | known (src/lib/knowledge/rules.ts).
enum WordKnowledgeStatus: String, CaseIterable, Identifiable {
    case known, learning, unverified
    var id: String { rawValue }

    var label: String {
        switch self {
        case .known: return "Known"
        case .learning: return "Learning"
        case .unverified: return "Unverified"
        }
    }

    var hint: String {
        switch self {
        case .known: return "Recalled on its own on different days"
        case .learning: return "Tested on its own, not yet known"
        case .unverified: return "Only met inside sentences so far"
        }
    }
}

struct VocabularyListItem: Decodable, Hashable, Identifiable {
    let id: String
    let word: String
    let translation: String
    let romanization: String?
    let exampleSentence: String?
    let maturity: String?
    let source: String?
    let nextReview: String?
    let lapses: Int
    let status: String
    let inDeck: Bool
    /// Starred by the learner to focus on.
    var focused: Bool
    /// 0 (new) – 5 (solid); nil when the server doesn't track it.
    let strength: Int?

    var knowledge: WordKnowledgeStatus { WordKnowledgeStatus(rawValue: status) ?? .learning }

    private enum CodingKeys: String, CodingKey {
        case id, word, translation, romanization, exampleSentence, maturity, source, nextReview, lapses, status, inDeck, focused, strength
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        id = try c.decode(String.self, forKey: .id)
        word = try c.decode(String.self, forKey: .word)
        translation = (try? c.decodeIfPresent(String.self, forKey: .translation)) ?? ""
        romanization = try? c.decodeIfPresent(String.self, forKey: .romanization)
        exampleSentence = try? c.decodeIfPresent(String.self, forKey: .exampleSentence)
        maturity = try? c.decodeIfPresent(String.self, forKey: .maturity)
        source = try? c.decodeIfPresent(String.self, forKey: .source)
        nextReview = try? c.decodeIfPresent(String.self, forKey: .nextReview)
        lapses = (try? c.decodeIfPresent(Int.self, forKey: .lapses)) ?? 0
        status = (try? c.decodeIfPresent(String.self, forKey: .status)) ?? "learning"
        inDeck = (try? c.decodeIfPresent(Bool.self, forKey: .inDeck)) ?? true
        focused = (try? c.decodeIfPresent(Bool.self, forKey: .focused)) ?? false
        strength = try? c.decodeIfPresent(Int.self, forKey: .strength)
    }
}

/// GET /api/vocabulary/:id — one word with everything tracked about it.
struct WordDetailResponse: Decodable {
    struct Tally: Decodable, Hashable {
        let correct: Int
        let wrong: Int
        var total: Int { correct + wrong }
    }

    struct Event: Decodable, Hashable {
        /// "recognition" or "recall".
        let tier: String
        let correct: Bool
        let at: String
    }

    let word: VocabularyListItem
    let exampleTranslation: String?
    let addedAt: String?
    let recognition: Tally
    let recall: Tally
    /// Times it was used correctly inside a sentence.
    let inSentences: Int
    /// Separate days it was recalled on (two make it known).
    let strongDays: Int
    /// Latest answers on its own, newest first.
    let history: [Event]
}

/// PATCH /api/vocabulary/:id
struct WordFocusResponse: Decodable {
    let item: VocabularyListItem
}

struct VocabularyKnowledgeCounts: Decodable, Equatable {
    let total: Int
    let known: Int
    let learning: Int
    let unverified: Int
    let needsWork: Int?

    func count(_ status: WordKnowledgeStatus) -> Int {
        switch status {
        case .known: return known
        case .learning: return learning
        case .unverified: return unverified
        }
    }
}

struct VocabularyListResponse: Decodable {
    struct Counts: Decodable {
        let total: Int
        let new: Int
        let learning: Int
        let young: Int
        let mature: Int
    }

    let counts: Counts?
    /// Every tracked word by what the learner can be said to know.
    let knowledge: VocabularyKnowledgeCounts
    let weakest: [VocabularyListItem]
    let items: [VocabularyListItem]
    let hasMore: Bool
    /// Starred words.
    let focusCount: Int

    private enum CodingKeys: String, CodingKey { case counts, knowledge, weakest, items, hasMore, focusCount }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        counts = try? c.decodeIfPresent(Counts.self, forKey: .counts)
        knowledge = try c.decode(VocabularyKnowledgeCounts.self, forKey: .knowledge)
        weakest = (try? c.decodeIfPresent([VocabularyListItem].self, forKey: .weakest)) ?? []
        items = (try? c.decodeIfPresent([VocabularyListItem].self, forKey: .items)) ?? []
        hasMore = (try? c.decodeIfPresent(Bool.self, forKey: .hasMore)) ?? false
        focusCount = (try? c.decodeIfPresent(Int.self, forKey: .focusCount)) ?? 0
    }
}

struct AddVocabularyResponse: Decodable {
    let item: VocabularyListItem
    let created: Bool
}

struct DeleteVocabularyResponse: Decodable {
    let deleted: Bool?
}
