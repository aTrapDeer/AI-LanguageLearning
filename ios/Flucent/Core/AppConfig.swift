import Foundation

/// Which backend the app talks to. Debug builds default to the Mac's dev server, Release builds to production.
enum ServerChoice: String, CaseIterable, Identifiable {
    case production
    case local
    case custom

    var id: String { rawValue }

    var label: String {
        switch self {
        case .production: return "Production (flucent.app)"
        case .local: return "This Mac (dev server)"
        case .custom: return "Custom URL"
        }
    }
}

enum AppConfig {
    static let productionURL = URL(string: "https://www.flucent.app")!

    private static let serverKey = "flucent.server"
    private static let customURLKey = "flucent.server.custom"

    /// The Mac's dev server address baked in at build time (FLUCENT_DEV_SERVER in project.yml).
    static var devServerURL: URL {
        #if targetEnvironment(simulator)
        return URL(string: "http://localhost:3000")!
        #else
        if let raw = Bundle.main.object(forInfoDictionaryKey: "FlucentDevServer") as? String,
           let url = URL(string: raw), url.host != nil {
            return url
        }
        return URL(string: "http://localhost:3000")!
        #endif
    }

    static var defaultServer: ServerChoice {
        let raw = Bundle.main.object(forInfoDictionaryKey: "FlucentDefaultServer") as? String
        return ServerChoice(rawValue: raw ?? "") ?? .production
    }

    static var server: ServerChoice {
        get { ServerChoice(rawValue: UserDefaults.standard.string(forKey: serverKey) ?? "") ?? defaultServer }
        set { UserDefaults.standard.set(newValue.rawValue, forKey: serverKey) }
    }

    static var customURLString: String {
        get { UserDefaults.standard.string(forKey: customURLKey) ?? "" }
        set { UserDefaults.standard.set(newValue, forKey: customURLKey) }
    }

    static var baseURL: URL {
        switch server {
        case .production:
            return productionURL
        case .local:
            return devServerURL
        case .custom:
            if let url = URL(string: customURLString.trimmingCharacters(in: .whitespaces)), url.host != nil {
                return url
            }
            return productionURL
        }
    }

    /// Whether the server-picker in Settings is shown (always in Debug; hidden in TestFlight/App Store builds).
    static var showsDeveloperOptions: Bool {
        #if DEBUG
        return true
        #else
        return false
        #endif
    }
}
