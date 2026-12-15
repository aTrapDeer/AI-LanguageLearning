import AuthenticationServices
import SwiftUI

struct SignInView: View {
    @Environment(AuthStore.self) private var auth
    @Environment(\.webAuthenticationSession) private var webAuthenticationSession

    @State private var mode: Mode = .signIn
    @State private var name = ""
    @State private var email = ""
    @State private var password = ""
    @State private var error: String?
    @State private var isWorking = false
    @State private var showingServerPicker = false
    @FocusState private var focused: Field?

    enum Mode { case signIn, register }
    enum Field { case name, email, password }

    var body: some View {
        ZStack {
            Theme.paper.ignoresSafeArea()
            // Soft brand glows on paper, like the website's sign-in page.
            RadialGradient(colors: [Theme.ink200.opacity(0.55), .clear], center: .topLeading, startRadius: 10, endRadius: 420)
                .ignoresSafeArea()
            RadialGradient(colors: [Theme.ember200.opacity(0.45), .clear], center: .topTrailing, startRadius: 10, endRadius: 360)
                .ignoresSafeArea()
            ScrollView {
                VStack(spacing: 28) {
                    header
                    form
                }
                .padding(.horizontal, 24)
                .padding(.vertical, 40)
            }
            .scrollDismissesKeyboard(.interactively)
        }
        .sheet(isPresented: $showingServerPicker) {
            NavigationStack { ServerSettingsView() }
        }
    }

    private var header: some View {
        VStack(spacing: 14) {
            Image("Logo")
                .resizable().scaledToFit().frame(width: 84, height: 84)
                .shadow(color: Theme.ink900.opacity(0.18), radius: 14, y: 8)
                .onLongPressGesture(minimumDuration: 1.2) {
                    if AppConfig.showsDeveloperOptions { showingServerPicker = true }
                }
            Text("Flucent").font(Theme.display(40)).foregroundStyle(Theme.ink950)
            Text("Learn a language that sticks.")
                .font(.title3.weight(.medium))
                .foregroundStyle(Theme.ink600)
        }
        .padding(.top, 24)
    }

    private var form: some View {
        VStack(spacing: 14) {
            Picker("", selection: $mode) {
                Text("Sign in").tag(Mode.signIn)
                Text("Create account").tag(Mode.register)
            }
            .pickerStyle(.segmented)
            .padding(.bottom, 4)

            if mode == .register {
                field("Your name", text: $name, field: .name)
                    .textContentType(.name)
                    .textInputAutocapitalization(.words)
            }
            field("Email", text: $email, field: .email)
                .textContentType(.emailAddress)
                .keyboardType(.emailAddress)
                .textInputAutocapitalization(.never)
                .autocorrectionDisabled()
            secureField

            if mode == .register {
                Text("At least 8 characters, with upper- and lower-case letters and a number.")
                    .font(.footnote)
                    .foregroundStyle(Theme.ink600)
                    .frame(maxWidth: .infinity, alignment: .leading)
            }

            if let error {
                NoticeBanner(message: error)
                    .background(Color.white, in: RoundedRectangle(cornerRadius: 12))
            }

            Button(action: submit) {
                if isWorking {
                    ProgressView().tint(.white)
                } else {
                    Text(mode == .signIn ? "Sign in" : "Create account")
                }
            }
            .buttonStyle(PrimaryButtonStyle())
            .disabled(isWorking)
            .padding(.top, 4)

            HStack {
                Rectangle().fill(Theme.ink100).frame(height: 1)
                Text("or").font(.footnote).foregroundStyle(Theme.ink400)
                Rectangle().fill(Theme.ink100).frame(height: 1)
            }
            .padding(.vertical, 6)

            Button(action: continueWithGoogle) {
                HStack(spacing: 10) {
                    Image(systemName: "globe")
                    Text("Continue with Google")
                }
            }
            .buttonStyle(SecondaryButtonStyle())
            .disabled(isWorking)

            if AppConfig.showsDeveloperOptions {
                Button("Server: \(AppConfig.baseURL.host ?? "?")") { showingServerPicker = true }
                    .font(.footnote)
                    .foregroundStyle(Theme.ink400)
                    .padding(.top, 8)
            }
        }
    }

    private func field(_ placeholder: String, text: Binding<String>, field: Field) -> some View {
        TextField("", text: text, prompt: Text(placeholder).foregroundStyle(Theme.ink400))
            .focused($focused, equals: field)
            .submitLabel(.next)
            .onSubmit { focused = field == .name ? .email : .password }
            .inputStyle()
    }

    private var secureField: some View {
        SecureField("", text: $password, prompt: Text("Password").foregroundStyle(Theme.ink400))
            .textContentType(mode == .signIn ? .password : .newPassword)
            .focused($focused, equals: .password)
            .submitLabel(.go)
            .onSubmit(submit)
            .inputStyle()
    }

    private func submit() {
        guard !isWorking else { return }
        error = nil
        if email.isEmpty || password.isEmpty || (mode == .register && name.count < 2) {
            error = mode == .register ? "Enter your name, email and a password." : "Enter your email and password."
            return
        }
        isWorking = true
        Task {
            defer { isWorking = false }
            do {
                if mode == .signIn {
                    try await auth.signIn(email: email, password: password)
                } else {
                    try await auth.register(name: name, email: email, password: password)
                }
            } catch {
                self.error = error.localizedDescription
            }
        }
    }

    /// Google only returns sign-ins to public https sites (or localhost), so a Mac's dev server on Wi-Fi can't use it.
    private var googleBlockedHere: Bool {
        let url = AppConfig.baseURL
        guard url.scheme != "https" else { return false }
        return url.host != "localhost" && url.host != "127.0.0.1"
    }

    private func continueWithGoogle() {
        error = nil
        if googleBlockedHere {
            error = "Google sign-in only works with the live Flucent server. While testing against this Mac, use email and password."
            return
        }
        isWorking = true
        let request = auth.beginWebSignIn()
        Task {
            defer { isWorking = false }
            do {
                let callback = try await webAuthenticationSession.authenticate(
                    using: request.url,
                    callbackURLScheme: "flucent",
                    preferredBrowserSession: .shared
                )
                try await auth.completeWebSignIn(callbackURL: callback, verifier: request.verifier)
            } catch let error as ASWebAuthenticationSessionError where error.code == .canceledLogin {
                return
            } catch {
                self.error = error.localizedDescription
            }
        }
    }
}

private extension View {
    func inputStyle() -> some View {
        self
            .font(.body)
            .foregroundStyle(Theme.ink950)
            .padding(.horizontal, 16)
            .frame(minHeight: 54)
            .background(Color.white, in: RoundedRectangle(cornerRadius: 14, style: .continuous))
            .overlay(RoundedRectangle(cornerRadius: 14, style: .continuous).stroke(Theme.ink100, lineWidth: 1.5))
    }
}

/// Developer setting: which backend to use (Debug builds only).
struct ServerSettingsView: View {
    @Environment(\.dismiss) private var dismiss
    @State private var choice = AppConfig.server
    @State private var custom = AppConfig.customURLString

    var body: some View {
        Form {
            Section {
                Picker("Server", selection: $choice) {
                    ForEach(ServerChoice.allCases) { Text($0.label).tag($0) }
                }
                .pickerStyle(.inline)
                .labelsHidden()
                if choice == .custom {
                    TextField("https://…", text: $custom)
                        .textInputAutocapitalization(.never)
                        .autocorrectionDisabled()
                        .keyboardType(.URL)
                }
            } footer: {
                Text("This Mac: \(AppConfig.devServerURL.absoluteString)\nRun `npm run dev:lan` on the Mac and keep the iPhone on the same Wi-Fi.")
            }
        }
        .navigationTitle("Server")
        .toolbar {
            ToolbarItem(placement: .confirmationAction) {
                Button("Done") {
                    AppConfig.server = choice
                    AppConfig.customURLString = custom
                    dismiss()
                }
            }
        }
    }
}
