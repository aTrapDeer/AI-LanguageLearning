import Foundation

// Pure lesson logic ported from the web so the app grades and advances exactly like the player there:
// src/lib/lesson/text.ts, grader.ts, session.ts and rng.ts. The server re-grades the first-try answers
// on completion, so these must agree with it.

// MARK: - Text (src/lib/lesson/text.ts)

enum LessonText {
    private static let noSpaceLanguages: Set<String> = ["zh", "ja"]

    static func usesSpaces(_ language: String) -> Bool { !noSpaceLanguages.contains(language) }

    private static func isPunctuationOrSymbol(_ scalar: Unicode.Scalar) -> Bool {
        switch scalar.properties.generalCategory {
        case .connectorPunctuation, .dashPunctuation, .openPunctuation, .closePunctuation,
             .initialPunctuation, .finalPunctuation, .otherPunctuation,
             .mathSymbol, .currencySymbol, .modifierSymbol, .otherSymbol:
            return true
        default:
            return false
        }
    }

    private static func isMark(_ scalar: Unicode.Scalar) -> Bool {
        switch scalar.properties.generalCategory {
        case .nonspacingMark, .spacingMark, .enclosingMark: return true
        default: return false
        }
    }

    /// Harakat, Quranic marks, superscript alef and tatweel: optional in everyday Arabic writing.
    private static func isArabicOptionalMark(_ value: UInt32) -> Bool {
        (0x0610...0x061A).contains(value) || (0x064B...0x065F).contains(value) || value == 0x0670
            || (0x06D6...0x06ED).contains(value) || value == 0x0640
    }

    /// Case-, punctuation- and whitespace-insensitive form used for every answer comparison.
    static func normalizeForCompare(_ text: String, language: String?) -> String {
        var value = text.precomposedStringWithCompatibilityMapping // NFKC
        if language == "ar" {
            var scalars = String.UnicodeScalarView()
            for scalar in value.unicodeScalars where !isArabicOptionalMark(scalar.value) {
                switch scalar.value {
                case 0x0623, 0x0625, 0x0622, 0x0671: scalars.append(Unicode.Scalar(0x0627)!)
                case 0x0649: scalars.append(Unicode.Scalar(0x064A)!)
                default: scalars.append(scalar)
                }
            }
            value = String(scalars)
        }

        value = value.lowercased()
        // Punctuation and symbols become spaces; runs of whitespace collapse to one space.
        var collapsed = String.UnicodeScalarView()
        var pendingSpace = false
        for scalar in value.unicodeScalars {
            if isPunctuationOrSymbol(scalar) || scalar.properties.isWhitespace {
                pendingSpace = true
            } else {
                if pendingSpace && !collapsed.isEmpty { collapsed.append(" ") }
                pendingSpace = false
                collapsed.append(scalar)
            }
        }
        let result = String(collapsed)
        if let language, !usesSpaces(language) {
            return result.replacingOccurrences(of: " ", with: "")
        }
        return result
    }

    /// Additionally ignores accents and letter variants (ß/ss, ø/o, æ/ae), for "almost" feedback.
    static func looseForm(_ text: String, language: String?) -> String {
        let replaced = normalizeForCompare(text, language: language)
            .replacingOccurrences(of: "ß", with: "ss")
            .replacingOccurrences(of: "æ", with: "ae")
            .replacingOccurrences(of: "ø", with: "o")
            .replacingOccurrences(of: "œ", with: "oe")
        var stripped = String.UnicodeScalarView()
        for scalar in replaced.decomposedStringWithCanonicalMapping.unicodeScalars where !isMark(scalar) {
            stripped.append(scalar)
        }
        return String(stripped).precomposedStringWithCanonicalMapping
    }

    /// Edit distance over code points (like `Array.from` on the web).
    static func levenshtein(_ a: String, _ b: String) -> Int {
        let left = Array(a.unicodeScalars)
        let right = Array(b.unicodeScalars)
        if left.isEmpty { return right.count }
        if right.isEmpty { return left.count }
        var previous = Array(0...right.count)
        for i in 1...left.count {
            var current = [i] + Array(repeating: 0, count: right.count)
            for j in 1...right.count {
                let cost = left[i - 1] == right[j - 1] ? 0 : 1
                current[j] = min(previous[j] + 1, current[j - 1] + 1, previous[j - 1] + cost)
            }
            previous = current
        }
        return previous[right.count]
    }

    /// Byte-exact string equality (Swift's `==` uses canonical equivalence; the web compares code units).
    static func same(_ a: String, _ b: String) -> Bool {
        a.unicodeScalars.elementsEqual(b.unicodeScalars)
    }
}

// MARK: - Grader (src/lib/lesson/grader.ts)

enum LessonGrader {
    private static let articles: [String: [String]] = [
        "de": ["der", "die", "das", "ein", "eine", "einen"],
        "pt-BR": ["o", "a", "os", "as", "um", "uma"],
        "no": ["en", "ei", "et", "å"],
    ]

    /// Most taps a matching answer may report.
    private static let maxMatchAttempts = 200

    private static func wrong(_ expected: String, _ given: String, _ note: LessonGradeNote? = nil) -> LessonGradeResult {
        LessonGradeResult(correct: false, note: note, expected: expected, given: given)
    }

    private static func right(_ expected: String, _ given: String, _ note: LessonGradeNote? = nil) -> LessonGradeResult {
        LessonGradeResult(correct: true, note: note, expected: expected, given: given)
    }

    static func gradeChoice(options: [LessonChoiceOption], answerId: String, optionId: String) -> LessonGradeResult {
        let expected = options.first { $0.id == answerId }?.text ?? ""
        guard let chosen = options.first(where: { $0.id == optionId }) else { return wrong(expected, "") }
        return optionId == answerId ? right(expected, chosen.text) : wrong(expected, chosen.text)
    }

    static func gradeMatch(_ step: LessonMatchStep, attempts: [LessonMatchTap]) -> LessonGradeResult {
        let expected = step.pairs.map { "\($0.target.text) = \($0.english)" }.joined(separator: ", ")
        let byId = Dictionary(step.pairs.map { ($0.id, $0) }, uniquingKeysWith: { first, _ in first })
        if attempts.count > maxMatchAttempts { return wrong(expected, "") }

        var matched = Set<String>()
        var mixups: [LessonMatchTap] = []
        var seen = Set<String>()
        for attempt in attempts {
            guard byId[attempt.target] != nil, byId[attempt.english] != nil else { return wrong(expected, "") }
            if attempt.target == attempt.english {
                matched.insert(attempt.target)
            } else if !matched.contains(attempt.target), !matched.contains(attempt.english), !seen.contains("\(attempt.target)|\(attempt.english)") {
                seen.insert("\(attempt.target)|\(attempt.english)")
                mixups.append(attempt)
            }
        }

        if matched.count != byId.count { return wrong(expected, "") }
        if !mixups.isEmpty {
            let given = mixups.map { "\(byId[$0.target]!.target.text) = \(byId[$0.english]!.english)" }.joined(separator: ", ")
            var result = wrong(expected, given)
            result.mixups = mixups
            return result
        }
        return right(expected, expected)
    }

    static func gradeBuild(_ step: LessonBuildStep, tileIds: [String], language: String) -> LessonGradeResult {
        let expected = step.sentence.text
        let byId = Dictionary(step.tiles.map { ($0.id, $0.text) }, uniquingKeysWith: { first, _ in first })
        var used = Set<String>()
        var texts: [String] = []
        for id in tileIds.prefix(step.tiles.count) {
            guard let text = byId[id], !used.contains(id) else {
                return wrong(expected, texts.joined(separator: " "))
            }
            used.insert(id)
            texts.append(text)
        }

        let given = texts.joined(separator: language == "zh" ? "" : " ")
        let norms = texts.map { LessonText.normalizeForCompare($0, language: language) }
        let matches = step.solutions.contains { solution in
            solution.count == norms.count && zip(solution, norms).allSatisfy { LessonText.same($0, $1) }
        }
        return matches ? right(expected, given) : wrong(expected, given)
    }

    private static func stripArticle(_ text: String, language: String) -> String? {
        guard let list = articles[language] else { return nil }
        let parts = text.components(separatedBy: " ")
        guard parts.count > 1, let first = parts.first, list.contains(where: { LessonText.same($0, first) }) else { return nil }
        return parts.dropFirst().joined(separator: " ")
    }

    /// Tolerant typed-answer grading: case, punctuation and spacing never matter; a missing accent or a
    /// single typo in a longer word still counts (with a note), a missing article does not.
    static func gradeTyped(answer: String, accepted: [String], input: String, language: String) -> LessonGradeResult {
        let expected = answer
        let given = String(input.trimmingCharacters(in: .whitespacesAndNewlines).prefix(200))
        let answers = [answer] + accepted
        let normalizedGiven = LessonText.normalizeForCompare(given, language: language)
        if normalizedGiven.isEmpty { return wrong(expected, given) }

        if answers.contains(where: { LessonText.same(LessonText.normalizeForCompare($0, language: language), normalizedGiven) }) {
            return right(expected, given)
        }

        let looseGiven = LessonText.looseForm(given, language: language)
        if answers.contains(where: { LessonText.same(LessonText.looseForm($0, language: language), looseGiven) }) {
            return right(expected, given, .accent)
        }

        for candidate in answers {
            if let withoutArticle = stripArticle(LessonText.normalizeForCompare(candidate, language: language), language: language),
               LessonText.same(withoutArticle, normalizedGiven) || LessonText.same(LessonText.looseForm(withoutArticle, language: language), looseGiven) {
                return wrong(expected, given, .article)
            }
        }

        let typoMatch = answers.contains { candidate in
            let loose = LessonText.looseForm(candidate, language: language)
            return loose.unicodeScalars.count >= 6 && LessonText.levenshtein(loose, looseGiven) == 1
        }
        return typoMatch ? right(expected, given, .typo) : wrong(expected, given)
    }

    static func grade(_ step: LessonStep, answer: LessonAnswer, language: String) -> LessonGradeResult {
        switch (step, answer) {
        case (.choice(let choice), .choice(let optionId, _)):
            return gradeChoice(options: choice.options, answerId: choice.answerId, optionId: optionId)
        case (.fill(let fill), .choice(let optionId, _)):
            return gradeChoice(options: fill.options, answerId: fill.answerId, optionId: optionId)
        case (.listen(let listen), .choice(let optionId, let variant)):
            return variant == "fallback"
                ? gradeChoice(options: listen.fallback.options, answerId: listen.fallback.answerId, optionId: optionId)
                : gradeChoice(options: listen.options, answerId: listen.answerId, optionId: optionId)
        case (.match(let match), .match(let attempts)):
            return gradeMatch(match, attempts: attempts)
        case (.build(let build), .build(let tileIds)):
            return gradeBuild(build, tileIds: tileIds, language: language)
        case (.build(let build), _):
            return wrong(build.sentence.text, "")
        case (.type(let type), .type(let text)):
            return gradeTyped(answer: type.answer, accepted: type.accepted ?? [], input: text, language: language)
        case (.type(let type), _):
            return wrong(type.answer, "")
        default:
            return wrong("", "")
        }
    }
}

// MARK: - Session (src/lib/lesson/session.ts)

enum LessonSession {
    /// A missed exercise comes back at most this many extra times, so nobody gets stuck.
    static let maxRetries = 3

    struct Outcome {
        let stepId: String
        let graded: Bool
        var correct: Bool = false
        var answer: LessonAnswer? = nil
        var note: LessonGradeNote? = nil
        /// false: a miss is final and does not come back (matching). It still counts as a first-try miss.
        var requeue: Bool = true
    }

    static func initialProgress(for plan: LessonPlan) -> LessonProgress {
        LessonProgress(queue: plan.steps.map(\.id), done: 0, results: [:], retries: [:], combo: 0, bestCombo: 0)
    }

    static func isRetry(_ progress: LessonProgress, stepId: String) -> Bool {
        progress.results[stepId] != nil
    }

    static func apply(_ progress: LessonProgress, _ outcome: Outcome, maxRetries limit: Int? = nil) -> LessonProgress? {
        guard progress.queue.first == outcome.stepId else { return nil }

        let rest = Array(progress.queue.dropFirst())
        var next = progress
        next.queue = rest
        next.done = progress.done + 1

        guard outcome.graded else { return next }

        let correct = outcome.correct
        let firstTry = progress.results[outcome.stepId] == nil
        if firstTry, let answer = outcome.answer {
            next.results[outcome.stepId] = LessonFirstTryResult(correct: correct, answer: answer, note: outcome.note)
        }

        // Combos reward first-try answers; getting a re-queued item right keeps the combo but doesn't grow it.
        next.combo = !correct ? (outcome.requeue ? 0 : progress.combo) : (firstTry ? progress.combo + 1 : progress.combo)
        next.bestCombo = max(progress.bestCombo, next.combo)

        if !correct && outcome.requeue {
            let retries = progress.retries[outcome.stepId] ?? 0
            if retries < min(maxRetries, limit ?? maxRetries) {
                next.queue = rest + [outcome.stepId]
                next.retries[outcome.stepId] = retries + 1
            }
        }
        return next
    }

    /// 0...1 — completed steps over completed + remaining, so a re-queued miss nudges the bar back a bit.
    static func ratio(_ progress: LessonProgress) -> Double {
        let total = progress.done + progress.queue.count
        return total == 0 ? 1 : Double(progress.done) / Double(total)
    }

    static func isFinished(_ progress: LessonProgress) -> Bool { progress.queue.isEmpty }

    /// Combo counts worth celebrating.
    static func isComboMilestone(_ combo: Int) -> Bool {
        combo == 3 || combo == 5 || (combo >= 8 && combo % 4 == 0)
    }
}

// MARK: - Display shuffles (src/lib/lesson/rng.ts)

/// mulberry32 seeded from an FNV-1a hash of a string, as the web reshuffles options on a retry.
struct LessonRandom {
    private var state: UInt32

    init(seed: UInt32) { state = seed }

    init(_ string: String) { self.init(seed: LessonRandom.seed(from: string)) }

    static func seed(from value: String) -> UInt32 {
        var hash: UInt32 = 2_166_136_261
        for unit in value.utf16 {
            hash ^= UInt32(unit)
            hash = hash &* 16_777_619
        }
        return hash
    }

    mutating func next() -> Double {
        state = state &+ 0x6D2B_79F5
        var t = state
        t = (t ^ (t >> 15)) &* (t | 1)
        t ^= t &+ ((t ^ (t >> 7)) &* (t | 61))
        return Double(t ^ (t >> 14)) / 4_294_967_296
    }

    static func shuffled<T>(_ items: [T], seed: String) -> [T] {
        var rng = LessonRandom(seed)
        var result = items
        var index = result.count - 1
        while index > 0 {
            let swap = Int(rng.next() * Double(index + 1))
            result.swapAt(index, swap)
            index -= 1
        }
        return result
    }
}
