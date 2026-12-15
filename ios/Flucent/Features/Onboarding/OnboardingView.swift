import SwiftUI

/// First run: pick languages and a starting level for each (POST /api/user/account-setup).
struct OnboardingView: View {
    @Environment(AuthStore.self) private var auth

    @State private var step: Step = .languages
    @State private var selected: [String] = []
    @State private var levels: [String: String] = [:]
    @State private var isSaving = false
    @State private var error: String?

    enum Step { case languages, levels }

    var body: some View {
        NavigationStack {
            ZStack(alignment: .bottom) {
                Theme.paper.ignoresSafeArea()
                ScrollView {
                    VStack(alignment: .leading, spacing: 20) {
                        if step == .languages { languagesStep } else { levelsStep }
                        if let error { NoticeBanner(message: error) }
                    }
                    .padding(20)
                    .padding(.bottom, 100)
                }
                footer
            }
            .toolbar {
                if step == .levels {
                    ToolbarItem(placement: .topBarLeading) {
                        Button { withAnimation { step = .languages } } label: { Image(systemName: "chevron.left") }
                    }
                }
                ToolbarItem(placement: .topBarTrailing) {
                    Button("Sign out") { auth.signOut() }.font(.subheadline)
                }
            }
        }
    }

    private var languagesStep: some View {
        VStack(alignment: .leading, spacing: 16) {
            Text("Hi \(auth.user?.firstName ?? "there") 👋").font(.title3.weight(.semibold)).foregroundStyle(Theme.ink600)
            Text("What do you want to learn?").font(Theme.display(30)).foregroundStyle(Theme.ink950)
            Text("Pick one or more. You can add others later.").foregroundStyle(Theme.ink600)
            VStack(spacing: 10) {
                ForEach(Language.all) { language in
                    let isOn = selected.contains(language.code)
                    Button {
                        withAnimation(.snappy) {
                            if isOn { selected.removeAll { $0 == language.code } } else { selected.append(language.code) }
                        }
                    } label: {
                        HStack(spacing: 14) {
                            Text(language.flag).font(.system(size: 32))
                            VStack(alignment: .leading, spacing: 2) {
                                Text(language.name).font(.headline).foregroundStyle(Theme.ink950)
                                Text(language.nativeName).font(.subheadline).foregroundStyle(Theme.ink600)
                            }
                            Spacer()
                            Image(systemName: isOn ? "checkmark.circle.fill" : "circle")
                                .font(.title2)
                                .foregroundStyle(isOn ? Theme.ink500 : Theme.ink200)
                        }
                        .padding(14)
                        .background(Color.white, in: RoundedRectangle(cornerRadius: 18, style: .continuous))
                        .overlay(RoundedRectangle(cornerRadius: 18, style: .continuous).stroke(isOn ? Theme.ink500 : Theme.ink100, lineWidth: isOn ? 2 : 1))
                    }
                    .buttonStyle(.plain)
                }
            }
        }
    }

    private var levelsStep: some View {
        VStack(alignment: .leading, spacing: 16) {
            Text("How much do you know already?").font(Theme.display(28)).foregroundStyle(Theme.ink950)
            Text("This sets where your lessons start. You can test out of levels later.").foregroundStyle(Theme.ink600)
            ForEach(selected, id: \.self) { code in
                if let language = Language.find(code) {
                    VStack(alignment: .leading, spacing: 10) {
                        Text("\(language.flag) \(language.name)").font(.headline).foregroundStyle(Theme.ink950)
                        ForEach(ProficiencyOption.all) { option in
                            let isOn = (levels[code] ?? "1") == option.choice
                            Button {
                                levels[code] = option.choice
                            } label: {
                                HStack {
                                    VStack(alignment: .leading, spacing: 2) {
                                        Text(option.label).font(.subheadline.weight(.semibold)).foregroundStyle(Theme.ink950)
                                        Text(option.description).font(.footnote).foregroundStyle(Theme.ink600)
                                    }
                                    Spacer()
                                    Image(systemName: isOn ? "largecircle.fill.circle" : "circle")
                                        .foregroundStyle(isOn ? Theme.ink500 : Theme.ink200)
                                }
                                .padding(12)
                                .background(isOn ? Theme.ink50 : Color.white, in: RoundedRectangle(cornerRadius: 14, style: .continuous))
                            }
                            .buttonStyle(.plain)
                        }
                    }
                    .card(padding: 14)
                }
            }
        }
    }

    private var footer: some View {
        VStack {
            Button(action: next) {
                if isSaving { ProgressView().tint(.white) } else { Text(step == .languages ? "Continue" : "Start learning") }
            }
            .buttonStyle(PrimaryButtonStyle())
            .disabled(selected.isEmpty || isSaving)
            .opacity(selected.isEmpty ? 0.5 : 1)
        }
        .padding(20)
        .background(.ultraThinMaterial)
    }

    private func next() {
        if step == .languages {
            withAnimation { step = .levels }
            return
        }
        isSaving = true
        error = nil
        struct Body: Encodable {
            let learningLanguages: [String]
            let activeLanguage: String
            let proficiencyLevels: [String: String]
        }
        let body = Body(
            learningLanguages: selected,
            activeLanguage: selected[0],
            proficiencyLevels: Dictionary(uniqueKeysWithValues: selected.map { ($0, levels[$0] ?? "1") })
        )
        Task {
            defer { isSaving = false }
            do {
                let _: JSONValue = try await APIClient.shared.post("/api/user/account-setup", body: body)
                await auth.refreshUser()
                _ = await NotificationManager.shared.requestPermission()
            } catch {
                self.error = error.localizedDescription
            }
        }
    }
}
