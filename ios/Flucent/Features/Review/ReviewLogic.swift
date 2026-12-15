import Foundation

/// SM-2 scheduler, a port of src/lib/srs.ts `scheduleReview`. Used only to preview the next interval
/// on the grade buttons and to keep a card's state current until the server confirms the grade.
enum ReviewScheduler {
    static let defaultEase = 2.5
    static let minEase = 1.3
    static let maxEase = 3.0
    static let maxIntervalDays = 365.0
    static let relearnDelayMinutes = 10.0

    struct Result {
        let state: ReviewSrsState
        let nextReview: Date
    }

    private static func clampEase(_ value: Double) -> Double {
        (min(maxEase, max(minEase, value)) * 100).rounded() / 100
    }

    private static func clampInterval(_ value: Double) -> Double {
        min(maxIntervalDays, max(1, value.rounded()))
    }

    private static func sanitize(_ state: ReviewSrsState) -> ReviewSrsState {
        func finite(_ value: Double, _ fallback: Double) -> Double { value.isFinite && value >= 0 ? value : fallback }
        let ease = finite(state.ease, defaultEase)
        return ReviewSrsState(
            intervalDays: finite(state.intervalDays, 0),
            ease: clampEase(ease == 0 ? defaultEase : ease),
            repetitions: max(0, state.repetitions),
            lapses: max(0, state.lapses)
        )
    }

    static func schedule(_ state: ReviewSrsState, grade: ReviewGrade, now: Date = Date()) -> Result {
        let current = sanitize(state)

        if grade == .again {
            return Result(
                state: ReviewSrsState(
                    intervalDays: 0,
                    ease: clampEase(current.ease - 0.2),
                    repetitions: 0,
                    lapses: current.repetitions > 0 ? current.lapses + 1 : current.lapses
                ),
                nextReview: now.addingTimeInterval(relearnDelayMinutes * 60)
            )
        }

        let repetitions = current.repetitions + 1
        let previous = current.intervalDays
        var ease = current.ease
        var interval: Double

        switch grade {
        case .hard:
            ease = clampEase(ease - 0.15)
            interval = repetitions == 1 ? 1 : clampInterval(max(previous + 1, previous * 1.2))
        case .good:
            if repetitions == 1 {
                interval = 1
            } else if repetitions == 2 {
                interval = max(3, clampInterval(previous + 1))
            } else {
                interval = clampInterval(max(previous + 1, previous * ease))
            }
        default:
            ease = clampEase(ease + 0.15)
            if repetitions == 1 {
                interval = 4
            } else {
                let goodInterval = repetitions == 2 ? max(3, previous + 1) : max(previous + 1, previous * current.ease)
                interval = clampInterval(max(goodInterval + 1, previous * ease * 1.3))
            }
        }

        interval = min(maxIntervalDays, interval)
        return Result(
            state: ReviewSrsState(intervalDays: interval, ease: ease, repetitions: repetitions, lapses: current.lapses),
            nextReview: now.addingTimeInterval(interval * 86_400)
        )
    }

    /// Compact label for each grade ("10 min", "3 d"), as src/lib/review/intervals.ts previewIntervals.
    static func preview(_ state: ReviewSrsState, now: Date = Date()) -> [ReviewGrade: String] {
        var labels: [ReviewGrade: String] = [:]
        for grade in ReviewGrade.allCases {
            let next = schedule(state, grade: grade, now: now)
            labels[grade] = ReviewFormat.interval(next.nextReview.timeIntervalSince(now))
        }
        return labels
    }
}

/// Human-readable intervals and due times (src/lib/review/intervals.ts).
enum ReviewFormat {
    private static let minute: TimeInterval = 60
    private static let hour: TimeInterval = 3_600
    private static let day: TimeInterval = 86_400

    private static func roundTo(_ value: Double, _ step: Double) -> Double { (value / step).rounded() * step }

    private static func trimmed(_ value: Double) -> String {
        value == value.rounded() ? String(Int(value)) : String(format: "%.1f", value)
    }

    static func interval(_ seconds: TimeInterval) -> String {
        let safe = seconds.isFinite ? max(0, seconds) : 0
        if safe < hour { return "\(max(1, Int((safe / minute).rounded()))) min" }
        if safe < day { return "\(Int((safe / hour).rounded())) h" }
        let days = safe / day
        if days < 30 { return "\(Int(days.rounded())) d" }
        if days < 365 { return "\(trimmed(roundTo(days / 30, 0.5))) mo" }
        return "\(trimmed(roundTo(days / 365, 0.5))) y"
    }

    /// "now", "in 10 minutes", "in 3 hours", "tomorrow", "in 4 days", "in 2 months".
    static func dueIn(_ iso: String?, now: Date = Date()) -> String? {
        guard let date = ReviewDates.parse(iso) else { return nil }
        let diff = date.timeIntervalSince(now)
        if diff <= 30 { return "now" }
        if diff < hour {
            let minutes = max(1, Int((diff / minute).rounded()))
            return "in \(minutes) \(minutes == 1 ? "minute" : "minutes")"
        }
        if diff < day {
            let hours = Int((diff / hour).rounded())
            return hours >= 24 ? "tomorrow" : "in \(hours) \(hours == 1 ? "hour" : "hours")"
        }
        let days = Int((diff / day).rounded())
        if days <= 1 { return "tomorrow" }
        if days < 45 { return "in \(days) days" }
        let months = Int((Double(days) / 30).rounded())
        return "in \(months) \(months == 1 ? "month" : "months")"
    }
}

/// ISO timestamps from the API ("2026-12-14T21:21:00.000Z", with or without fractions).
enum ReviewDates {
    private static let fractional: ISO8601DateFormatter = {
        let formatter = ISO8601DateFormatter()
        formatter.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        return formatter
    }()

    private static let plain: ISO8601DateFormatter = {
        let formatter = ISO8601DateFormatter()
        formatter.formatOptions = [.withInternetDateTime]
        return formatter
    }()

    private static let sql: DateFormatter = {
        let formatter = DateFormatter()
        formatter.locale = Locale(identifier: "en_US_POSIX")
        formatter.timeZone = TimeZone(identifier: "UTC")
        formatter.dateFormat = "yyyy-MM-dd HH:mm:ss"
        return formatter
    }()

    static func parse(_ value: String?) -> Date? {
        guard let value, !value.isEmpty else { return nil }
        return fractional.date(from: value) ?? plain.date(from: value) ?? sql.date(from: value)
    }
}

/// Client-side card order for a review session (src/lib/review/queue.ts). A card graded "again" goes
/// back a few places so it returns later in the same session.
struct ReviewQueue: Equatable {
    /// Cards shown before an "again" card comes back.
    static let requeueGap = 3
    /// Grades accepted per card per session (src/lib/review/plan.ts MAX_GRADES_PER_CARD).
    static let maxGradesPerCard = 4

    /// Card ids still to show; the first is the current card.
    private(set) var order: [String]
    private(set) var done: [String] = []
    private(set) var grades: [String: [ReviewGrade]] = [:]
    let total: Int

    init(cardIds: [String]) {
        var seen = Set<String>()
        order = cardIds.filter { seen.insert($0).inserted }
        total = order.count
    }

    var currentId: String? { order.first }
    var isFinished: Bool { order.isEmpty }
    var remaining: Int { order.count }
    var progress: Double { total == 0 ? 1 : Double(done.count) / Double(total) }

    func attempts(for id: String) -> Int { grades[id]?.count ?? 0 }

    mutating func gradeCurrent(_ grade: ReviewGrade, requeue allowRequeue: Bool = true) {
        guard let id = order.first else { return }
        let rest = Array(order.dropFirst())
        grades[id, default: []].append(grade)
        let tries = grades[id]?.count ?? 0
        if grade == .again && allowRequeue && tries < Self.maxGradesPerCard {
            let position = min(rest.count, Self.requeueGap)
            order = Array(rest[..<position]) + [id] + Array(rest[position...])
        } else {
            order = rest
            done.append(id)
        }
    }

    /// Removes a card wherever it is (e.g. the server refused it).
    mutating func drop(_ id: String) {
        guard order.contains(id) else { return }
        order.removeAll { $0 == id }
        done.append(id)
    }

    struct Stats {
        let reviewed: Int
        /// Cards whose first grade this session was not "again".
        let correct: Int
        /// Ids of cards that needed "again" at least once.
        let struggled: [String]
    }

    /// Mirrors the server's scoring (first grade per card), for display before the server confirms.
    var stats: Stats {
        let graded = grades.filter { !$0.value.isEmpty }
        let ordered = (done + order).filter { graded[$0] != nil }
        var seen = Set<String>()
        let uniqueOrdered = ordered.filter { seen.insert($0).inserted }
        return Stats(
            reviewed: graded.count,
            correct: graded.values.filter { $0.first != .again }.count,
            struggled: uniqueOrdered.filter { graded[$0]?.contains(.again) == true }
        )
    }
}

/// Streak celebration rules (src/lib/review/scoring.ts).
enum ReviewStreaks {
    static let milestones = [3, 7, 14, 30, 50, 100, 150, 200, 365, 500, 1000]

    static func milestone(_ streak: Int) -> Int? { milestones.contains(streak) ? streak : nil }
    static func next(after streak: Int) -> Int? { milestones.first { $0 > streak } }
}
