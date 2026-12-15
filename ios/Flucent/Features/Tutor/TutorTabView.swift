import SwiftUI

/// The Tutor tab: chat with an AI tutor that corrects gently (src/app/learn/[lang], src/components/chat).
/// Resumes the latest conversation; a new one starts from the scenario picker.
struct TutorTabView: View {
    @Environment(AuthStore.self) private var auth

    var body: some View {
        NavigationStack {
            TutorHomeView(language: auth.activeLanguage)
                .id(auth.activeLanguage.code)
        }
    }
}

private struct TutorHomeView: View {
    let language: Language

    @Environment(AppState.self) private var appState
    @State private var model: TutorChatModel
    @State private var showPicker = false
    @State private var webLink: TutorWebLink?

    @AppStorage(TutorPreferences.showTranslation) private var showTranslation = false
    @AppStorage(TutorPreferences.showRomanization) private var showRomanization = false
    @AppStorage(TutorPreferences.slowAudio) private var slowAudio = false
    @AppStorage(TutorPreferences.autoPlay) private var autoPlay = false

    init(language: Language) {
        self.language = language
        _model = State(initialValue: TutorChatModel(language: language))
    }

    var body: some View {
        ZStack {
            Theme.paper.ignoresSafeArea()
            content
        }
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            ToolbarItem(placement: .principal) { titleView }
            ToolbarItem(placement: .topBarTrailing) { menu }
        }
        .overlay(alignment: .top) { toast }
        .navigationDestination(item: $webLink) { link in
            WebScreen(title: link.title, path: link.path)
        }
        .sheet(isPresented: $showPicker) {
            NavigationStack {
                TutorScenarioPickerView(
                    model: model,
                    onStarted: { showPicker = false },
                    onOpenWeb: { link in
                        showPicker = false
                        // Push once the sheet is gone, or the navigation can be dropped.
                        Task {
                            try? await Task.sleep(for: .milliseconds(450))
                            webLink = link
                        }
                    }
                )
                .navigationTitle("New conversation")
                .navigationBarTitleDisplayMode(.inline)
                .toolbar {
                    ToolbarItem(placement: .cancellationAction) {
                        Button("Back to chat") { showPicker = false }
                            .disabled(model.starting != nil)
                    }
                }
            }
            .interactiveDismissDisabled(model.starting != nil)
            .environment(appState)
        }
        .task { await model.load() }
        .onChange(of: model.summaryChanges) { _, _ in
            Task { await appState.reloadSummary(language: language) }
        }
        .onChange(of: appState.tab) { _, tab in
            if tab != .tutor {
                if model.recorder.isRecording { model.cancelRecording() }
            }
        }
        .onDisappear {
            if model.recorder.isRecording { model.cancelRecording() }
        }
    }

    @ViewBuilder
    private var content: some View {
        switch model.loadState {
        case .loading:
            VStack(spacing: 14) {
                TutorTypingIndicator(label: "Loading your conversation")
                    .frame(width: 80)
                Text("Loading your conversation…").font(.subheadline).foregroundStyle(Theme.ink600)
            }
        case .failed(let message):
            ErrorStateView(message: message) { Task { await model.load() } }
        case .loaded:
            if model.session != nil {
                TutorChatView(
                    model: model,
                    showTranslation: showTranslation,
                    showRomanization: showRomanization,
                    slowAudio: slowAudio
                )
            } else if model.unavailable {
                ScrollView {
                    TutorUnavailableView().padding(16).padding(.top, 24)
                }
            } else {
                TutorScenarioPickerView(model: model, onStarted: {}, onOpenWeb: { webLink = $0 })
                    .refreshable { await model.load() }
            }
        }
    }

    private var titleView: some View {
        VStack(spacing: 0) {
            Text("\(language.flag) \(model.session?.title ?? "\(language.name) tutor")")
                .font(.headline)
                .foregroundStyle(Theme.ink950)
                .lineLimit(1)
            if !model.levelLabel.isEmpty {
                Text(model.levelLabel).font(.caption2).foregroundStyle(Theme.ink600).lineLimit(1)
            }
        }
        .accessibilityElement(children: .combine)
    }

    private var menu: some View {
        Menu {
            if model.session != nil && !model.unavailable {
                Button {
                    showPicker = true
                } label: {
                    Label("New conversation", systemImage: "square.and.pencil")
                }
            }
            Section("Display & audio") {
                Toggle(isOn: $showTranslation) { Label("Always show translations", systemImage: "character.bubble") }
                if language.needsRomanization {
                    Toggle(isOn: $showRomanization) {
                        Label("Always show \(language.romanizationName ?? "romanization")", systemImage: "textformat.abc")
                    }
                }
                Toggle(isOn: $autoPlay) { Label("Read replies aloud", systemImage: "speaker.wave.2") }
                Toggle(isOn: $slowAudio) { Label("Slow audio", systemImage: "tortoise") }
            }
            Section("More practice") {
                Button {
                    webLink = TutorWebLink(title: "Voice conversation", path: "/learn/conversation?lang=\(language.code)")
                } label: {
                    Label("Voice conversation", systemImage: "waveform")
                }
                Button {
                    webLink = TutorWebLink(title: "Missions", path: "/mission?lang=\(language.code)")
                } label: {
                    Label("Missions", systemImage: "flag.checkered")
                }
                Button {
                    appState.tab = .learn
                } label: {
                    Label("Lesson path", systemImage: "map")
                }
            }
        } label: {
            Image(systemName: "ellipsis.circle")
        }
        .accessibilityLabel("Chat options")
    }

    @ViewBuilder
    private var toast: some View {
        if let text = model.toast {
            Text(text)
                .font(.subheadline.weight(.bold))
                .foregroundStyle(Theme.ink950)
                .padding(.horizontal, 16)
                .padding(.vertical, 8)
                .background(Theme.ember300, in: Capsule())
                .shadow(color: Theme.ink950.opacity(0.15), radius: 8, y: 4)
                .padding(.top, 8)
                .transition(.move(edge: .top).combined(with: .opacity))
                .accessibilityAddTraits(.updatesFrequently)
                .id(text)
        }
    }
}
