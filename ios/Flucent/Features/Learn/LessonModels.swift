import Foundation

// Shapes of /api/lessons/* as the web defines them:
// src/lib/lesson/types.ts (plan, steps, answers), src/lib/lesson/session.ts (progress),
// src/lib/lesson/api-types.ts (start / complete / path), src/lib/story/api-types.ts (story + mission on the path).
// Fields the server may leave out (older stored plans, best-effort extras) are optional.

// MARK: - Path (GET /api/lessons/path?language=&level=)

struct LessonPathResponse: Decodable {
    let language: String
    let hasProgress: Bool
    let learnerLevel: Int
    let level: Int
    let units: [LessonPathUnit]
    /// Scored quizzes sitting between the units (absent on older servers).
    let checkpoints: [LessonPathCheckpoint]?
}

/// A checkpoint on the path: a scored quiz on the units before it (src/lib/checkpoints.ts PathCheckpoint).
struct LessonPathCheckpoint: Decodable, Identifiable, Hashable {
    let id: String
    let number: Int
    let title: String
    /// The unit it comes after.
    let afterUnitId: String
    let unlocked: Bool
    /// Units of it still to pass.
    let unitsLeft: Int
    let passed: Bool
    /// Best score so far; nil when never finished.
    let bestPercent: Int?
    let passPercent: Int
}

/// `StoryPathUnit` = `PathUnit` (a curriculum unit with stars, locks, unfinished attempt) + story + mission.
struct LessonPathUnit: Decodable, Identifiable, Hashable {
    let id: String
    let level: Int
    let order: Int
    let title: String
    let emoji: String
    let goal: String
    let vocabularyDomain: String
    let grammarFocus: String
    let stars: Int
    let completed: Bool
    /// Can be started now: earlier levels are open, the current level unlocks in order.
    let unlocked: Bool
    /// 0...1 when there is an unfinished attempt.
    let inProgress: Double?
    /// Not passed, but open because the learner passed this level's stage of the level test.
    let testedOut: Bool
    /// Present once the unit's lesson is passed (absent when stories couldn't be listed).
    let story: LessonUnitStoryStatus?
    /// The role-play mission passing the unit unlocks (absent without a text model).
    let mission: LessonUnitMissionLink?
}

struct LessonUnitStoryStatus: Decodable, Hashable {
    let available: Bool
    let ready: Bool
    let completed: Bool
    let bestCorrect: Int?
    let bestTotal: Int?
}

struct LessonUnitMissionLink: Decodable, Hashable {
    let id: String
    let title: String
    let emoji: String
    let unlocked: Bool
    let passed: Bool
    let bestStars: Int
    let lockReason: String?
    let href: String
}

/// GET /api/level-test?language= (src/lib/level-test/types.ts LevelTestStatus), only what the path shows.
struct LessonLevelTestStatus: Decodable {
    let language: String
    let learnerLevel: Int
    let passMark: Double?
    let minutesPerStage: Int?
    /// "no_progress" | "max_level" | "in_progress" | "cooldown" | "available"
    let state: String
    let nextAvailableAt: String?
}

// MARK: - Start (POST /api/lessons/start { language, unitId })

struct LessonStartRequest: Encodable {
    let language: String
    let unitId: String?
}

struct LessonStartResponse: Decodable {
    let attemptId: String
    let resumed: Bool
    /// "pool" | "generated" | "starter"
    let source: String
    let unit: CurriculumUnit
    let plan: LessonPlan
    let progress: LessonProgress?

    private enum CodingKeys: String, CodingKey {
        case attemptId, resumed, source, unit, plan, progress
    }

    init(from decoder: Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        attemptId = try container.decode(String.self, forKey: .attemptId)
        resumed = (try? container.decode(Bool.self, forKey: .resumed)) ?? false
        source = (try? container.decode(String.self, forKey: .source)) ?? "pool"
        unit = try container.decode(CurriculumUnit.self, forKey: .unit)
        plan = try container.decode(LessonPlan.self, forKey: .plan)
        // Resume state is a convenience: if it can't be read, the lesson starts from the top.
        progress = try? container.decodeIfPresent(LessonProgress.self, forKey: .progress)
    }
}

// MARK: - Plan

/// Target-language text plus an optional Latin reading aid (Pinyin, RR, transliteration).
struct LessonTargetText: Decodable, Hashable {
    let text: String
    let romanization: String?
}

/// A word's picture: `url` (e.g. "/api/images/<uuid>") is filled in per response once a picture exists.
struct LessonPlanPicture: Decodable, Hashable {
    let key: String
    let description: String?
    let url: String?
}

struct LessonPlanWord: Decodable, Hashable {
    let key: String
    let word: String
    let translation: String
    let romanization: String?
    let partOfSpeech: String?
    let alternatives: [String]?
    let example: String?
    let exampleTranslation: String?
    let exampleRomanization: String?
    let picture: LessonPlanPicture?
}

struct LessonReviewWord: Decodable, Hashable {
    let id: String
    let word: String
    let translation: String
    let romanization: String?
    let imageKey: String?
}

/// `{ kind: "word", key } | { kind: "review" | "check", vocabId, word } | { kind: "sentence", index }`
struct LessonStepRef: Decodable, Hashable {
    let kind: String
    let key: String?
    let vocabId: String?
    let word: String?
    let index: Int?
}

struct LessonSentenceWord: Decodable, Hashable {
    let lemma: String
    let gloss: String
    let romanization: String?
    let partOfSpeech: String?
    let vocabId: String?
}

struct LessonChoiceOption: Decodable, Hashable, Identifiable {
    let id: String
    let text: String
    let romanization: String?
    /// The text is in the target language (render with its script direction and reading aid).
    let isTarget: Bool
}

struct LessonIntroStep: Decodable, Hashable {
    let id: String
    let word: LessonPlanWord
    /// The learner has met this word before; it is being shown again.
    let again: Bool?
}

struct LessonTipStep: Decodable, Hashable {
    let id: String
    let title: String
    let body: String
}

struct LessonChoiceStep: Decodable, Hashable {
    let id: String
    let ref: LessonStepRef?
    let explanation: String?
    /// "toEnglish": see the target word, pick its meaning. "toTarget": see English, pick the word.
    let direction: String
    let prompt: LessonTargetText
    let options: [LessonChoiceOption]
    let answerId: String
    let isReview: Bool?
    let quickCheck: Bool?
    /// Only on "toTarget" questions (next to the target word it would give the answer away).
    let picture: LessonPlanPicture?

    var toEnglish: Bool { direction != "toTarget" }
}

struct LessonListenStep: Decodable, Hashable {
    let id: String
    let ref: LessonStepRef?
    let explanation: String?
    let audio: LessonTargetText
    let options: [LessonChoiceOption]
    let answerId: String
    /// Played instead when the learner can't listen (a written meaning question).
    let fallback: LessonChoiceStep
}

struct LessonMatchPair: Decodable, Hashable, Identifiable {
    let id: String
    let key: String?
    let target: LessonTargetText
    let english: String
}

struct LessonMatchStep: Decodable, Hashable {
    let id: String
    let ref: LessonStepRef?
    let explanation: String?
    let pairs: [LessonMatchPair]
    /// Display orders (pair ids) for the two columns.
    let targetOrder: [String]
    let englishOrder: [String]
}

struct LessonFillStep: Decodable, Hashable {
    let id: String
    let ref: LessonStepRef?
    let explanation: String?
    let words: [LessonSentenceWord]?
    let untracked: [String]?
    let blankWord: LessonSentenceWord?
    let optionWords: [String: LessonSentenceWord]?
    let before: String
    let after: String
    /// The blanked text exactly as it appears in the sentence.
    let blank: String
    let sentence: LessonTargetText
    let translation: String
    let options: [LessonChoiceOption]
    let answerId: String
}

struct LessonBuildTile: Decodable, Hashable, Identifiable {
    let id: String
    let text: String
}

struct LessonBuildStep: Decodable, Hashable {
    let id: String
    let ref: LessonStepRef?
    let explanation: String?
    let words: [LessonSentenceWord]?
    let untracked: [String]?
    let translation: String
    let sentence: LessonTargetText
    let tiles: [LessonBuildTile]
    /// Accepted orders as normalised token sequences (first is the canonical sentence).
    let solutions: [[String]]
}

struct LessonTypeStep: Decodable, Hashable {
    let id: String
    let ref: LessonStepRef?
    let explanation: String?
    /// English meaning to translate.
    let prompt: String
    let answer: String
    /// Other spellings accepted as fully correct.
    let accepted: [String]?
    let quickCheck: Bool?
}

/// One step of a lesson. A step whose kind this app doesn't know (or can't read) becomes `.unsupported`
/// and is skipped by the player instead of failing the whole lesson.
enum LessonStep: Decodable, Identifiable, Hashable {
    case intro(LessonIntroStep)
    case tip(LessonTipStep)
    case choice(LessonChoiceStep)
    case listen(LessonListenStep)
    case match(LessonMatchStep)
    case fill(LessonFillStep)
    case build(LessonBuildStep)
    case type(LessonTypeStep)
    case unsupported(id: String, kind: String, graded: Bool)

    private enum CodingKeys: String, CodingKey {
        case id, kind, graded
    }

    init(from decoder: Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        let id = try container.decode(String.self, forKey: .id)
        let kind = (try? container.decode(String.self, forKey: .kind)) ?? ""
        let graded = (try? container.decode(Bool.self, forKey: .graded)) ?? false

        func read<T: Decodable>(_ type: T.Type) -> T? {
            do {
                return try T(from: decoder)
            } catch {
                #if DEBUG
                print("[Lesson] couldn't read \(kind) step \(id): \(error)")
                #endif
                return nil
            }
        }

        switch kind {
        case "intro": if let step = read(LessonIntroStep.self) { self = .intro(step); return }
        case "tip": if let step = read(LessonTipStep.self) { self = .tip(step); return }
        case "choice": if let step = read(LessonChoiceStep.self) { self = .choice(step); return }
        case "listen": if let step = read(LessonListenStep.self) { self = .listen(step); return }
        case "match": if let step = read(LessonMatchStep.self) { self = .match(step); return }
        case "fill": if let step = read(LessonFillStep.self) { self = .fill(step); return }
        case "build": if let step = read(LessonBuildStep.self) { self = .build(step); return }
        case "type": if let step = read(LessonTypeStep.self) { self = .type(step); return }
        default: break
        }
        self = .unsupported(id: id, kind: kind, graded: graded)
    }

    var id: String {
        switch self {
        case .intro(let step): return step.id
        case .tip(let step): return step.id
        case .choice(let step): return step.id
        case .listen(let step): return step.id
        case .match(let step): return step.id
        case .fill(let step): return step.id
        case .build(let step): return step.id
        case .type(let step): return step.id
        case .unsupported(let id, _, _): return id
        }
    }

    var isGraded: Bool {
        switch self {
        case .intro, .tip: return false
        case .unsupported(_, _, let graded): return graded
        default: return true
        }
    }

    var isMatch: Bool {
        if case .match = self { return true }
        return false
    }

    /// Short "why" shown after a wrong answer.
    var explanation: String? {
        switch self {
        case .choice(let step): return step.explanation
        case .listen(let step): return step.explanation
        case .match(let step): return step.explanation
        case .fill(let step): return step.explanation
        case .build(let step): return step.explanation
        case .type(let step): return step.explanation
        default: return nil
        }
    }
}

struct LessonTip: Decodable, Hashable {
    let title: String
    let body: String
}

struct LessonPlan: Decodable {
    let version: Int?
    let lessonId: String
    let unitId: String
    let language: String
    let title: String
    let steps: [LessonStep]
    let newWords: [LessonPlanWord]?
    let reviewWords: [LessonReviewWord]?
    let tip: LessonTip?
    let culture: String?
    /// How often a missed exercise comes back (lessons: the session default).
    let maxRetries: Int?
}

// MARK: - Answers and progress

/// One tap pair in a matching exercise, sent as `[targetPairId, englishPairId]`.
struct LessonMatchTap: Codable, Hashable {
    let target: String
    let english: String

    init(target: String, english: String) {
        self.target = target
        self.english = english
    }

    init(from decoder: Decoder) throws {
        var container = try decoder.unkeyedContainer()
        target = try container.decode(String.self)
        english = try container.decode(String.self)
    }

    func encode(to encoder: Encoder) throws {
        var container = encoder.unkeyedContainer()
        try container.encode(target)
        try container.encode(english)
    }
}

/// `{ type: "choice", optionId, variant? } | { type: "match", attempts } | { type: "build", tileIds } | { type: "type", text }`.
/// An answer of a shape this app doesn't know (from a resumed attempt) is kept as-is and sent back unchanged.
enum LessonAnswer: Codable, Hashable {
    case choice(optionId: String, variant: String?)
    case match(attempts: [LessonMatchTap])
    case build(tileIds: [String])
    case type(text: String)
    case raw(JSONValue)

    private enum CodingKeys: String, CodingKey {
        case type, optionId, variant, attempts, tileIds, text
    }

    init(from decoder: Decoder) throws {
        if let container = try? decoder.container(keyedBy: CodingKeys.self),
           let type = try? container.decode(String.self, forKey: .type) {
            switch type {
            case "choice":
                if let optionId = try? container.decode(String.self, forKey: .optionId) {
                    self = .choice(optionId: optionId, variant: try? container.decodeIfPresent(String.self, forKey: .variant))
                    return
                }
            case "match":
                if let attempts = try? container.decode([LessonMatchTap].self, forKey: .attempts) {
                    self = .match(attempts: attempts)
                    return
                }
            case "build":
                if let tileIds = try? container.decode([String].self, forKey: .tileIds) {
                    self = .build(tileIds: tileIds)
                    return
                }
            case "type":
                if let text = try? container.decode(String.self, forKey: .text) {
                    self = .type(text: text)
                    return
                }
            default:
                break
            }
        }
        self = .raw(try JSONValue(from: decoder))
    }

    func encode(to encoder: Encoder) throws {
        if case .raw(let value) = self {
            try value.encode(to: encoder)
            return
        }
        var container = encoder.container(keyedBy: CodingKeys.self)
        switch self {
        case .choice(let optionId, let variant):
            try container.encode("choice", forKey: .type)
            try container.encode(optionId, forKey: .optionId)
            try container.encodeIfPresent(variant, forKey: .variant)
        case .match(let attempts):
            try container.encode("match", forKey: .type)
            try container.encode(attempts, forKey: .attempts)
        case .build(let tileIds):
            try container.encode("build", forKey: .type)
            try container.encode(tileIds, forKey: .tileIds)
        case .type(let text):
            try container.encode("type", forKey: .type)
            try container.encode(text, forKey: .text)
        case .raw:
            break
        }
    }

    var isFallbackVariant: Bool {
        if case .choice(_, let variant) = self { return variant == "fallback" }
        return false
    }
}

/// Correct-but-imperfect ("accent", "typo") or a specific reason for a miss ("article").
enum LessonGradeNote: String, Codable, Hashable {
    case accent, typo, article
}

struct LessonFirstTryResult: Codable, Hashable {
    let correct: Bool
    let answer: LessonAnswer
    let note: LessonGradeNote?

    init(correct: Bool, answer: LessonAnswer, note: LessonGradeNote?) {
        self.correct = correct
        self.answer = answer
        self.note = note
    }

    private enum CodingKeys: String, CodingKey { case correct, answer, note }

    init(from decoder: Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        correct = (try? container.decode(Bool.self, forKey: .correct)) ?? false
        answer = try container.decode(LessonAnswer.self, forKey: .answer)
        let rawNote = try? container.decodeIfPresent(String.self, forKey: .note)
        note = rawNote.flatMap(LessonGradeNote.init(rawValue:))
    }

    func encode(to encoder: Encoder) throws {
        var container = encoder.container(keyedBy: CodingKeys.self)
        try container.encode(correct, forKey: .correct)
        try container.encode(answer, forKey: .answer)
        try container.encode(note, forKey: .note) // null when there is no note, like the web
    }
}

/// Player progress through a plan (src/lib/lesson/session.ts LessonProgress): saved after every step so
/// an unfinished lesson resumes exactly where it was left.
struct LessonProgress: Codable, Hashable {
    var v: Int = 1
    var queue: [String]
    var done: Int
    var results: [String: LessonFirstTryResult]
    var retries: [String: Int]
    var combo: Int
    var bestCombo: Int
}

/// The local grade of an answer (src/lib/lesson/types.ts GradeResult).
struct LessonGradeResult: Hashable {
    let correct: Bool
    let note: LessonGradeNote?
    /// The correct answer, for display.
    let expected: String
    /// What the learner gave, as text.
    let given: String
    var mixups: [LessonMatchTap]? = nil
}

// MARK: - Save (PATCH /api/lessons/attempts/:id { progress })

struct LessonSaveProgressRequest: Encodable {
    let progress: LessonProgress
}

// MARK: - Complete (POST /api/lessons/attempts/:id/complete)

struct LessonCompleteRequest: Encodable {
    struct Result: Encodable {
        let stepId: String
        let answer: LessonAnswer
    }

    let results: [Result]
    let localDate: String?
}

/// src/lib/db/activity.ts ActivityResult.
struct LessonActivityResult: Decodable, Hashable {
    let xpGained: Int
    let totalXp: Int
    let level: Int
    let previousLevel: Int
    let leveledUp: Bool
    let streak: StreakInfo
    let dailyXp: Int
    let dailyGoal: Int
    let goalJustReached: Bool
    let localDate: String
}

struct LessonWordResult: Decodable, Hashable {
    let word: String
    let translation: String
    let romanization: String?
    /// Missed on the first try: due for review right away.
    let missed: Bool
    /// Newly added to the review deck by this lesson.
    let isNew: Bool
}

/// src/lib/knowledge/evidence.ts WordChangeSummary.
struct LessonWordChange: Decodable, Hashable, Identifiable {
    let id: String
    let word: String
    let translation: String
    let romanization: String?
    let before: String
    let after: String
    let change: String
}

/// src/lib/knowledge/evidence.ts KnowledgeSessionSummary.
struct LessonKnowledgeSummary: Decodable, Hashable {
    let verified: [LessonWordChange]
    let strengthened: [LessonWordChange]
    let needsWork: [LessonWordChange]
    let seenInContext: Int

    var isEmpty: Bool { verified.isEmpty && strengthened.isEmpty && needsWork.isEmpty && seenInContext == 0 }
}

struct LessonNextUnit: Decodable, Hashable {
    let id: String
    let title: String
    let emoji: String
    let level: Int
}

struct LessonCompleteResponse: Decodable {
    let alreadyCompleted: Bool
    let unitId: String
    let correctCount: Int
    let totalCount: Int
    let accuracy: Double
    let stars: Int
    let xpAwarded: Int
    let isFirstPass: Bool
    let bestStars: Int
    /// Null when the attempt had already been completed.
    let activity: LessonActivityResult?
    let words: [LessonWordResult]
    let reviewedCount: Int?
    let knowledge: LessonKnowledgeSummary?
    let nextUnit: LessonNextUnit?
    /// The unit's listening story can be had.
    let storyAvailable: Bool?
}

// MARK: - Errors

/// The `code`s /api/lessons/* answer with (src/lib/lesson/api-types.ts LessonErrorCode).
enum LessonErrorCode: String {
    case invalidRequest = "invalid_request"
    case languageNotSetup = "language_not_setup"
    case unitNotFound = "unit_not_found"
    case unitLocked = "unit_locked"
    case generationUnavailable = "generation_unavailable"
    case generationFailed = "generation_failed"
    case aiQuotaExceeded = "ai_quota_exceeded"
    case attemptNotFound = "attempt_not_found"
    case lessonIncomplete = "lesson_incomplete"
    case tooFast = "too_fast"
    case serverError = "server_error"
}
