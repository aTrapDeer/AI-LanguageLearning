import Foundation

// Shared shapes returned by the Flucent API. Feature-specific models live next to their feature.

struct MobileUser: Codable, Equatable {
    let id: String
    let name: String?
    let email: String
    let image: String?
    let activeLanguage: String
    let learningLanguages: [String]
    let accountSetup: Bool

    var firstName: String {
        let trimmed = (name ?? "").trimmingCharacters(in: .whitespaces)
        return trimmed.split(separator: " ").first.map(String.init) ?? "there"
    }
}

struct MobileTokenResponse: Decodable {
    let token: String
    let expiresAt: String
    let user: MobileUser
}

// MARK: - Dashboard summary (GET /api/learn/summary)

struct CurriculumUnit: Codable, Identifiable, Hashable {
    let id: String
    let level: Int
    let order: Int
    let title: String
    let emoji: String
    let goal: String
    let vocabularyDomain: String
    let grammarFocus: String
}

struct LearnerSummaryUnit: Codable, Identifiable, Hashable {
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
    let unlocked: Bool
}

struct StreakInfo: Codable, Hashable {
    let current: Int
    let longest: Int
    let todayDone: Bool
    let atRisk: Bool
    let lastActiveDate: String?
}

struct LearnerSummary: Codable {
    struct Today: Codable {
        let localDate: String
        let xp: Int
        let goal: Int
        let ratio: Double
        let goalReached: Bool
    }

    struct Review: Codable {
        let dueCount: Int
    }

    struct VocabularyCounts: Codable {
        let total: Int
        let new: Int
        let learning: Int
        let young: Int
        let mature: Int
    }

    struct KnowledgeCounts: Codable {
        let total: Int
        let known: Int
        let learning: Int
        let unverified: Int
        let needsWork: Int
    }

    struct LevelProgress: Codable {
        let completedUnitIds: [String]
        let completed: Int
        let total: Int
        let ratio: Double
        let isComplete: Bool
    }

    let language: String
    let languageName: String
    let hasProgress: Bool
    let level: Int
    let cefr: String
    let levelLabel: String
    let isMaxLevel: Bool
    let totalXp: Int
    let streak: StreakInfo
    let today: Today
    let review: Review
    let vocabulary: VocabularyCounts
    let knowledge: KnowledgeCounts
    let levelProgress: LevelProgress
    let units: [LearnerSummaryUnit]
    let nextUnit: CurriculumUnit?
}

// MARK: - Any JSON

/// A JSON value of any shape, for payloads the app only partly understands.
enum JSONValue: Codable, Hashable {
    case string(String)
    case number(Double)
    case bool(Bool)
    case object([String: JSONValue])
    case array([JSONValue])
    case null

    init(from decoder: Decoder) throws {
        let container = try decoder.singleValueContainer()
        if container.decodeNil() { self = .null }
        else if let value = try? container.decode(Bool.self) { self = .bool(value) }
        else if let value = try? container.decode(Double.self) { self = .number(value) }
        else if let value = try? container.decode(String.self) { self = .string(value) }
        else if let value = try? container.decode([JSONValue].self) { self = .array(value) }
        else { self = .object(try container.decode([String: JSONValue].self)) }
    }

    func encode(to encoder: Encoder) throws {
        var container = encoder.singleValueContainer()
        switch self {
        case .string(let value): try container.encode(value)
        case .number(let value): try container.encode(value)
        case .bool(let value): try container.encode(value)
        case .object(let value): try container.encode(value)
        case .array(let value): try container.encode(value)
        case .null: try container.encodeNil()
        }
    }

    subscript(key: String) -> JSONValue? {
        if case .object(let object) = self { return object[key] }
        return nil
    }

    var stringValue: String? { if case .string(let value) = self { return value }; return nil }
    var doubleValue: Double? { if case .number(let value) = self { return value }; return nil }
    var intValue: Int? { doubleValue.map { Int($0) } }
    var boolValue: Bool? { if case .bool(let value) = self { return value }; return nil }
    var arrayValue: [JSONValue]? { if case .array(let value) = self { return value }; return nil }
}

// MARK: - Dates

enum LocalDate {
    /// The device's local calendar date as YYYY-MM-DD (what the API's `localDate` parameters expect).
    static func today(_ date: Date = Date()) -> String {
        let formatter = DateFormatter()
        formatter.calendar = Calendar(identifier: .gregorian)
        formatter.locale = Locale(identifier: "en_US_POSIX")
        formatter.timeZone = .current
        formatter.dateFormat = "yyyy-MM-dd"
        return formatter.string(from: date)
    }
}
