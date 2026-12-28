import Foundation

// Shapes of /api/practice/* (src/lib/practice/types.ts). A practice session is a lesson plan played by the
// lesson player: Smart practice, a word workout or a checkpoint.

enum PracticeMode: String, Codable, Hashable {
    case smart, words, checkpoint

    var title: String {
        switch self {
        case .smart: return "Smart practice"
        case .words: return "Word workout"
        case .checkpoint: return "Checkpoint"
        }
    }
}

/// POST /api/practice/session
struct PracticeRequest: Encodable, Hashable {
    /// The most words one workout trains (src/lib/practice/plan.ts MAX_WORKOUT_WORDS).
    static let maxWords = 10

    let language: String
    let mode: PracticeMode
    /// Word workout: the words to train. Without them, starred words first, then the weakest.
    var wordIds: [String]?
    /// Checkpoint: which one, e.g. "l1-checkpoint-1".
    var checkpointId: String?

    static func smart(_ language: Language) -> PracticeRequest {
        PracticeRequest(language: language.code, mode: .smart)
    }

    static func words(_ language: Language, ids: [String] = []) -> PracticeRequest {
        PracticeRequest(language: language.code, mode: .words, wordIds: ids.isEmpty ? nil : Array(ids.prefix(maxWords)))
    }

    static func checkpoint(_ language: Language, id: String) -> PracticeRequest {
        PracticeRequest(language: language.code, mode: .checkpoint, checkpointId: id)
    }
}

/// A practice session to play full-screen.
struct PracticeLaunch: Identifiable {
    let id = UUID()
    let language: Language
    let request: PracticeRequest
}

struct PracticeSession: Decodable {
    let sessionId: String
    let mode: PracticeMode
    /// "Smart practice", "Word workout" or the checkpoint's title.
    let title: String
    let resumed: Bool
    let plan: LessonPlan
    let progress: LessonProgress?
    /// Set when the session could only be quick checks.
    let notice: String?

    private enum CodingKeys: String, CodingKey { case sessionId, mode, title, resumed, plan, progress, notice }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        sessionId = try c.decode(String.self, forKey: .sessionId)
        let mode = (try? c.decodeIfPresent(PracticeMode.self, forKey: .mode)) ?? .smart
        self.mode = mode
        title = (try? c.decodeIfPresent(String.self, forKey: .title)) ?? mode.title
        resumed = (try? c.decodeIfPresent(Bool.self, forKey: .resumed)) ?? false
        plan = try c.decode(LessonPlan.self, forKey: .plan)
        progress = try? c.decodeIfPresent(LessonProgress.self, forKey: .progress)
        notice = try? c.decodeIfPresent(String.self, forKey: .notice)
    }
}

enum PracticeStartResponse: Decodable {
    case ready(PracticeSession)
    /// Nothing to practise yet, and why.
    case empty(message: String)

    private enum CodingKeys: String, CodingKey { case status, message }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        if try c.decode(String.self, forKey: .status) == "empty" {
            self = .empty(message: (try? c.decode(String.self, forKey: .message)) ?? "Finish a lesson first, then come back.")
        } else {
            self = .ready(try PracticeSession(from: decoder))
        }
    }
}

/// How one word did in a session, over the questions it was the answer to.
struct PracticeWordScore: Decodable, Hashable, Identifiable {
    let id: String
    let word: String
    let translation: String
    let romanization: String?
    let correct: Int
    let total: Int
    let strengthBefore: Int
    let strengthAfter: Int

    var missed: Bool { correct < total }
}

struct CheckpointResult: Decodable, Hashable {
    let id: String
    let level: Int
    let title: String
    let percent: Int
    let bestPercent: Int
    let passPercent: Int
    let passed: Bool
    let firstPass: Bool
}

/// POST /api/practice/sessions/:id/complete
struct PracticeCompleteResponse: Decodable {
    let alreadyCompleted: Bool
    let correctCount: Int
    let totalCount: Int
    let accuracy: Double
    let xpAwarded: Int
    let activity: LessonActivityResult?
    let knowledge: LessonKnowledgeSummary?
    /// Words still needing work after this session.
    let remaining: Int?
    let mode: PracticeMode?
    let words: [PracticeWordScore]?
    let checkpoint: CheckpointResult?
}

/// How firmly a word is held, 0–5 (src/lib/knowledge/strength.ts).
enum WordStrength {
    static let max = 5
    static let labels = ["New", "Shaky", "Recognised", "Recalled", "Known", "Solid"]

    static func label(_ strength: Int) -> String { labels[Swift.min(Swift.max(0, strength), Self.max)] }
}
