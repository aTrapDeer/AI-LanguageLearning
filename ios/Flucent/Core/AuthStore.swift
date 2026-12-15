import CryptoKit
import Foundation
import Observation

/// Who is signed in, and the sign-in/out flows. One instance, injected into the environment.
@MainActor
@Observable
final class AuthStore {
    enum State: Equatable {
        case loading
        case signedOut
        case signedIn(MobileUser)
    }

    private(set) var state: State = .loading
    private(set) var token: String?

    private static let tokenKey = "session.token"
    private static let expiryKey = "session.expiresAt"
    private static let userKey = "flucent.cachedUser"

    var user: MobileUser? {
        if case .signedIn(let user) = state { return user }
        return nil
    }

    /// The language the learner is studying right now.
    var activeLanguage: Language {
        Language.find(user?.activeLanguage) ?? Language.find(user?.learningLanguages.first) ?? Language.all[0]
    }

    init() {
        token = Keychain.get(Self.tokenKey)
        APIClient.shared.tokenProvider = { [weak self] in self?.token }
        APIClient.shared.onUnauthorized = { [weak self] in self?.signOut() }
    }

    /// Restores the saved session on launch, refreshing the token and user.
    func bootstrap() async {
        guard token != nil else {
            state = .signedOut
            return
        }
        if let cached = cachedUser() {
            state = .signedIn(cached)
        }
        do {
            let response: MobileTokenResponse = try await APIClient.shared.post("/api/mobile/auth/refresh")
            apply(response)
        } catch let error as APIError where error.isUnauthorized {
            signOut()
        } catch {
            // Offline or server hiccup: keep the cached user if we have one.
            if cachedUser() == nil { state = .signedOut }
        }
    }

    func signIn(email: String, password: String) async throws {
        struct Body: Encodable { let email: String; let password: String }
        let response: MobileTokenResponse = try await APIClient.shared.post(
            "/api/mobile/auth/login",
            body: Body(email: email.trimmingCharacters(in: .whitespaces), password: password)
        )
        apply(response)
    }

    func register(name: String, email: String, password: String) async throws {
        struct Body: Encodable { let name: String; let email: String; let password: String }
        let _: JSONValue = try await APIClient.shared.post(
            "/api/register",
            body: Body(name: name.trimmingCharacters(in: .whitespaces), email: email.trimmingCharacters(in: .whitespaces), password: password)
        )
        try await signIn(email: email, password: password)
    }

    // MARK: Web sign-in (Google) with a PKCE handoff

    struct WebSignIn {
        let url: URL
        let verifier: String
    }

    /// The URL to open in a web authentication session, and the verifier to keep for the exchange.
    func beginWebSignIn() -> WebSignIn {
        var bytes = [UInt8](repeating: 0, count: 32)
        _ = SecRandomCopyBytes(kSecRandomDefault, bytes.count, &bytes)
        let verifier = Data(bytes).base64URLEncoded()
        let challenge = Data(SHA256.hash(data: Data(verifier.utf8))).base64URLEncoded()
        let callbackPath = "/api/mobile/auth/complete?challenge=\(challenge)"
        let url = APIClient.shared.url("/login", query: ["callbackUrl": callbackPath])
        return WebSignIn(url: url, verifier: verifier)
    }

    /// Finishes web sign-in with the flucent://auth/callback?code=… URL.
    func completeWebSignIn(callbackURL: URL, verifier: String) async throws {
        guard let code = URLComponents(url: callbackURL, resolvingAgainstBaseURL: false)?
            .queryItems?.first(where: { $0.name == "code" })?.value else {
            throw APIError(status: 0, message: "Sign-in was cancelled.", code: "cancelled")
        }
        struct Body: Encodable { let code: String; let verifier: String }
        let response: MobileTokenResponse = try await APIClient.shared.post(
            "/api/mobile/auth/exchange",
            body: Body(code: code, verifier: verifier)
        )
        apply(response)
    }

    // MARK: Account

    /// Re-reads the user (after onboarding, a language change, …).
    func refreshUser() async {
        guard token != nil else { return }
        if let response: MobileTokenResponse = try? await APIClient.shared.post("/api/mobile/auth/refresh") {
            apply(response)
        }
    }

    func setActiveLanguage(_ code: String) async throws {
        struct Body: Encodable { let language: String }
        let _: JSONValue = try await APIClient.shared.put("/api/user/active-language", body: Body(language: code))
        await refreshUser()
    }

    func signOut() {
        token = nil
        Keychain.delete(Self.tokenKey)
        Keychain.delete(Self.expiryKey)
        UserDefaults.standard.removeObject(forKey: Self.userKey)
        WebSessionBridge.clearCookies()
        NotificationManager.shared.cancelAll()
        state = .signedOut
    }

    private func apply(_ response: MobileTokenResponse) {
        token = response.token
        Keychain.set(response.token, for: Self.tokenKey)
        Keychain.set(response.expiresAt, for: Self.expiryKey)
        if let data = try? JSONEncoder().encode(response.user) {
            UserDefaults.standard.set(data, forKey: Self.userKey)
        }
        state = .signedIn(response.user)
    }

    private func cachedUser() -> MobileUser? {
        guard let data = UserDefaults.standard.data(forKey: Self.userKey) else { return nil }
        return try? JSONDecoder().decode(MobileUser.self, from: data)
    }
}

extension Data {
    func base64URLEncoded() -> String {
        base64EncodedString()
            .replacingOccurrences(of: "+", with: "-")
            .replacingOccurrences(of: "/", with: "_")
            .replacingOccurrences(of: "=", with: "")
    }
}
