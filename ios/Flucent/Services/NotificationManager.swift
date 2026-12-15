import Foundation
import Observation
import UserNotifications

/// Practice reminders as local notifications: one per day at the learner's chosen time, skipped for
/// days they've already practised. Scheduled two weeks ahead and re-planned whenever the app opens
/// or a session finishes, so they keep coming even if the app isn't opened for a while.
@MainActor
@Observable
final class NotificationManager: NSObject {
    static let shared = NotificationManager()

    private static let enabledKey = "reminders.enabled"
    private static let hourKey = "reminders.hour"
    private static let minuteKey = "reminders.minute"
    private static let idPrefix = "flucent.reminder."
    private static let daysAhead = 14

    private(set) var authorization: UNAuthorizationStatus = .notDetermined

    var remindersEnabled: Bool {
        get { UserDefaults.standard.object(forKey: Self.enabledKey) as? Bool ?? false }
        set { UserDefaults.standard.set(newValue, forKey: Self.enabledKey) }
    }

    /// Reminder time (default 7:00 pm).
    var reminderTime: DateComponents {
        get {
            let defaults = UserDefaults.standard
            let hour = defaults.object(forKey: Self.hourKey) as? Int ?? 19
            let minute = defaults.object(forKey: Self.minuteKey) as? Int ?? 0
            return DateComponents(hour: hour, minute: minute)
        }
        set {
            UserDefaults.standard.set(newValue.hour ?? 19, forKey: Self.hourKey)
            UserDefaults.standard.set(newValue.minute ?? 0, forKey: Self.minuteKey)
        }
    }

    private override init() {
        super.init()
        UNUserNotificationCenter.current().delegate = self
    }

    func refreshAuthorization() async {
        authorization = await UNUserNotificationCenter.current().notificationSettings().authorizationStatus
    }

    /// Asks for permission; turns reminders on when granted.
    @discardableResult
    func requestPermission() async -> Bool {
        let granted = (try? await UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .sound, .badge])) ?? false
        await refreshAuthorization()
        if granted { remindersEnabled = true }
        return granted
    }

    /// Re-plans the reminders. `practisedToday` skips today's; `streak` personalises the message.
    func reschedule(practisedToday: Bool, streak: Int, dueReviews: Int, languageName: String) async {
        let center = UNUserNotificationCenter.current()
        let pending = await center.pendingNotificationRequests().map(\.identifier).filter { $0.hasPrefix(Self.idPrefix) }
        center.removePendingNotificationRequests(withIdentifiers: pending)

        await refreshAuthorization()
        guard remindersEnabled, authorization == .authorized || authorization == .provisional else { return }

        let calendar = Calendar.current
        let time = reminderTime
        let now = Date()
        for offset in 0..<Self.daysAhead {
            guard let day = calendar.date(byAdding: .day, value: offset, to: calendar.startOfDay(for: now)),
                  let fireDate = calendar.date(bySettingHour: time.hour ?? 19, minute: time.minute ?? 0, second: 0, of: day),
                  fireDate > now else { continue }
            if offset == 0 && practisedToday { continue }

            let content = UNMutableNotificationContent()
            content.sound = .default
            if offset <= 1 && streak > 0 {
                content.title = "Keep your \(streak)-day streak 🔥"
                content.body = "A five-minute \(languageName) lesson keeps it alive."
            } else if offset == 0 && dueReviews > 0 {
                content.title = "\(dueReviews) words are ready to review"
                content.body = "A quick review now makes them stick."
            } else {
                content.title = Self.messages[offset % Self.messages.count].0
                content.body = Self.messages[offset % Self.messages.count].1.replacingOccurrences(of: "{language}", with: languageName)
            }

            let components = calendar.dateComponents([.year, .month, .day, .hour, .minute], from: fireDate)
            let trigger = UNCalendarNotificationTrigger(dateMatching: components, repeats: false)
            let request = UNNotificationRequest(identifier: "\(Self.idPrefix)\(offset)-\(components.day ?? 0)", content: content, trigger: trigger)
            try? await center.add(request)
        }
    }

    func cancelAll() {
        let center = UNUserNotificationCenter.current()
        center.removeAllPendingNotificationRequests()
        center.setBadgeCount(0)
    }

    /// Sends a test reminder in a few seconds (Settings → "Send a test").
    func sendTest() async {
        let content = UNMutableNotificationContent()
        content.title = "Flucent reminders are on"
        content.body = "This is what your daily practice reminder looks like."
        content.sound = .default
        let request = UNNotificationRequest(
            identifier: "flucent.test.\(UUID().uuidString)",
            content: content,
            trigger: UNTimeIntervalNotificationTrigger(timeInterval: 5, repeats: false)
        )
        try? await UNUserNotificationCenter.current().add(request)
    }

    private static let messages: [(String, String)] = [
        ("Time for a little {language}?", "Your next lesson is ready. Five minutes is enough."),
        ("Your words miss you", "A quick review keeps your {language} words from fading."),
        ("Practice makes it stick", "Pick up where you left off in {language}."),
        ("A few minutes today", "Small daily sessions beat long weekly ones."),
    ]
}

extension NotificationManager: UNUserNotificationCenterDelegate {
    // Show reminders even when the app is open.
    nonisolated func userNotificationCenter(
        _ center: UNUserNotificationCenter,
        willPresent notification: UNNotification
    ) async -> UNNotificationPresentationOptions {
        [.banner, .sound]
    }
}
