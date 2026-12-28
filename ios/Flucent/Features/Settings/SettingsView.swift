import SwiftUI

struct SettingsView: View {
    @Environment(AuthStore.self) private var auth
    @Environment(AppState.self) private var appState

    @State private var notifications = NotificationManager.shared
    @State private var remindersOn = NotificationManager.shared.remindersEnabled
    @State private var reminderTime = Self.date(from: NotificationManager.shared.reminderTime)
    @State private var showingServer = false
    @State private var testSent = false

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    HStack(spacing: 14) {
                        Text(String(auth.user?.firstName.prefix(1) ?? "?").uppercased())
                            .font(.title2.weight(.bold)).foregroundStyle(.white)
                            .frame(width: 48, height: 48)
                            .background(Theme.ink700, in: Circle())
                        VStack(alignment: .leading) {
                            Text(auth.user?.name ?? "Learner").font(.headline)
                            Text(auth.user?.email ?? "").font(.subheadline).foregroundStyle(.secondary)
                        }
                    }
                    .padding(.vertical, 4)
                }

                Section("Learning") {
                    Picker("Studying", selection: Binding(
                        get: { auth.activeLanguage.code },
                        set: { code in Task { try? await auth.setActiveLanguage(code) } }
                    )) {
                        ForEach(auth.user?.learningLanguages ?? [], id: \.self) { code in
                            if let language = Language.find(code) {
                                Text("\(language.flag) \(language.name)").tag(code)
                            }
                        }
                    }
                    NavigationLink("Add a language") {
                        WebScreen(title: "Languages", path: "/account-setup")
                    }
                }

                Section {
                    Toggle("Daily practice reminder", isOn: $remindersOn)
                        .onChange(of: remindersOn) { _, isOn in
                            Task { await setReminders(isOn) }
                        }
                    if remindersOn {
                        DatePicker("Time", selection: $reminderTime, displayedComponents: .hourAndMinute)
                            .onChange(of: reminderTime) { _, value in
                                notifications.reminderTime = Calendar.current.dateComponents([.hour, .minute], from: value)
                                Task { await appState.reloadSummary(language: auth.activeLanguage) }
                            }
                        Button(testSent ? "Sent — lock your phone to see it" : "Send a test notification") {
                            Task { await notifications.sendTest(); testSent = true }
                        }
                        .disabled(testSent)
                    }
                    if notifications.authorization == .denied {
                        Button("Notifications are off for Flucent. Open Settings") {
                            if let url = URL(string: UIApplication.openSettingsURLString) { UIApplication.shared.open(url) }
                        }
                        .font(.footnote)
                    }
                } header: {
                    Text("Notifications")
                } footer: {
                    Text("Skipped on days you've already practised. While you have a streak going, a second reminder at 9:30 PM warns you before it ends.")
                }

                Section("About") {
                    NavigationLink("Privacy policy") { WebScreen(title: "Privacy", path: "/privacy") }
                    NavigationLink("Terms of use") { WebScreen(title: "Terms", path: "/terms") }
                    LabeledContent("Version", value: Self.versionString)
                    if AppConfig.showsDeveloperOptions {
                        Button("Server: \(AppConfig.baseURL.absoluteString)") { showingServer = true }
                    }
                }

                Section {
                    Button("Sign out", role: .destructive) { auth.signOut() }
                }
            }
            .navigationTitle("Me")
            .task {
                await notifications.refreshAuthorization()
                // Reminders may have been turned on from Home's card since this screen was created.
                if remindersOn != notifications.remindersEnabled { remindersOn = notifications.remindersEnabled }
            }
            .sheet(isPresented: $showingServer) {
                NavigationStack { ServerSettingsView() }
            }
        }
    }

    private func setReminders(_ isOn: Bool) async {
        if isOn {
            await notifications.refreshAuthorization()
            if notifications.authorization != .authorized {
                let granted = await notifications.requestPermission()
                if !granted { remindersOn = false; return }
            }
        }
        notifications.remindersEnabled = isOn
        await appState.reloadSummary(language: auth.activeLanguage)
    }

    private static func date(from components: DateComponents) -> Date {
        Calendar.current.date(bySettingHour: components.hour ?? 19, minute: components.minute ?? 0, second: 0, of: Date()) ?? Date()
    }

    private static var versionString: String {
        let version = Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "?"
        let build = Bundle.main.object(forInfoDictionaryKey: "CFBundleVersion") as? String ?? "?"
        return "\(version) (\(build))"
    }
}
