import Foundation

/// An error the server sent (`{ "error": "...", "code": "..." }`) or a transport failure.
struct APIError: LocalizedError, Equatable {
    let status: Int
    let message: String
    let code: String?

    var errorDescription: String? { message }

    var isUnauthorized: Bool { status == 401 }
    var isQuotaExceeded: Bool { status == 429 || code == "ai_quota_exceeded" }

    static func transport(_ error: Error) -> APIError {
        APIError(status: 0, message: "Can't reach Flucent. Check your connection and try again.", code: nil)
    }
}

/// Body for requests that send nothing.
struct EmptyBody: Encodable {}

/// Response for requests whose body we ignore.
struct EmptyResponse: Decodable {}

/// Talks to the Flucent backend (the Next.js API) with the signed-in user's Bearer token.
///
///     let summary: LearnerSummary = try await APIClient.shared.get("/api/learn/summary", query: ["language": "de"])
///     let result: Foo = try await APIClient.shared.post("/api/lessons/start", body: StartBody(language: "de"))
@MainActor
final class APIClient {
    static let shared = APIClient()

    /// Set by AuthStore. Returns the current token, if signed in.
    var tokenProvider: () -> String? = { nil }
    /// Set by AuthStore. Called when the server rejects the token.
    var onUnauthorized: () -> Void = {}

    let session: URLSession
    let decoder: JSONDecoder
    let encoder: JSONEncoder

    private init() {
        let configuration = URLSessionConfiguration.default
        configuration.timeoutIntervalForRequest = 90
        configuration.requestCachePolicy = .useProtocolCachePolicy
        configuration.httpCookieStorage = nil
        configuration.httpShouldSetCookies = false
        session = URLSession(configuration: configuration)
        decoder = JSONDecoder()
        encoder = JSONEncoder()
    }

    var baseURL: URL { AppConfig.baseURL }

    // MARK: - Typed helpers

    func get<T: Decodable>(_ path: String, query: [String: String?] = [:]) async throws -> T {
        try await send("GET", path, query: query, body: Optional<EmptyBody>.none)
    }

    func post<T: Decodable, B: Encodable>(_ path: String, body: B, query: [String: String?] = [:]) async throws -> T {
        try await send("POST", path, query: query, body: body)
    }

    func post<T: Decodable>(_ path: String, query: [String: String?] = [:]) async throws -> T {
        try await send("POST", path, query: query, body: Optional<EmptyBody>.none)
    }

    func put<T: Decodable, B: Encodable>(_ path: String, body: B) async throws -> T {
        try await send("PUT", path, body: body)
    }

    func patch<T: Decodable, B: Encodable>(_ path: String, body: B) async throws -> T {
        try await send("PATCH", path, body: body)
    }

    func delete<T: Decodable>(_ path: String, query: [String: String?] = [:]) async throws -> T {
        try await send("DELETE", path, query: query, body: Optional<EmptyBody>.none)
    }

    func send<T: Decodable, B: Encodable>(
        _ method: String,
        _ path: String,
        query: [String: String?] = [:],
        body: B?
    ) async throws -> T {
        var request = makeRequest(method, path, query: query)
        if let body {
            request.setValue("application/json", forHTTPHeaderField: "Content-Type")
            request.httpBody = try encoder.encode(body)
        }
        let data = try await perform(request)
        if T.self == EmptyResponse.self, let empty = EmptyResponse() as? T {
            return empty
        }
        do {
            return try decoder.decode(T.self, from: data)
        } catch {
            #if DEBUG
            print("[API] decode \(T.self) from \(method) \(path) failed: \(error)")
            #endif
            throw APIError(status: -1, message: "Flucent sent something unexpected. Please update the app or try again.", code: "decode_failed")
        }
    }

    /// Raw bytes (audio clips, images). Returns nil for 204 No Content.
    func data(_ path: String, query: [String: String?] = [:], headers: [String: String] = [:]) async throws -> Data? {
        var request = makeRequest("GET", path, query: query)
        for (name, value) in headers { request.setValue(value, forHTTPHeaderField: name) }
        let (data, status) = try await performRaw(request)
        return status == 204 ? nil : data
    }

    /// Multipart upload (e.g. a recording to /api/transcribe).
    func upload<T: Decodable>(
        _ path: String,
        fileField: String,
        fileName: String,
        mimeType: String,
        fileData: Data,
        fields: [String: String] = [:]
    ) async throws -> T {
        let boundary = "flucent-\(UUID().uuidString)"
        var body = Data()
        for (name, value) in fields {
            body.append("--\(boundary)\r\nContent-Disposition: form-data; name=\"\(name)\"\r\n\r\n\(value)\r\n")
        }
        body.append("--\(boundary)\r\nContent-Disposition: form-data; name=\"\(fileField)\"; filename=\"\(fileName)\"\r\nContent-Type: \(mimeType)\r\n\r\n")
        body.append(fileData)
        body.append("\r\n--\(boundary)--\r\n")

        var request = makeRequest("POST", path, query: [:])
        request.setValue("multipart/form-data; boundary=\(boundary)", forHTTPHeaderField: "Content-Type")
        request.httpBody = body
        let data = try await perform(request)
        do {
            return try decoder.decode(T.self, from: data)
        } catch {
            throw APIError(status: -1, message: "Flucent sent something unexpected.", code: "decode_failed")
        }
    }

    // MARK: - Plumbing

    func url(_ path: String, query: [String: String?] = [:]) -> URL {
        var components = URLComponents(url: baseURL, resolvingAgainstBaseURL: false)!
        let pathOnly = path.split(separator: "?", maxSplits: 1).first.map(String.init) ?? path
        components.path = pathOnly.hasPrefix("/") ? pathOnly : "/" + pathOnly
        var items: [URLQueryItem] = []
        if let existing = path.split(separator: "?", maxSplits: 1).dropFirst().first {
            items += URLComponents(string: "?" + existing)?.queryItems ?? []
        }
        for (name, value) in query.sorted(by: { $0.key < $1.key }) {
            if let value { items.append(URLQueryItem(name: name, value: value)) }
        }
        components.queryItems = items.isEmpty ? nil : items
        // URLComponents leaves "+" alone; the server reads it as a space.
        components.percentEncodedQuery = components.percentEncodedQuery?.replacingOccurrences(of: "+", with: "%2B")
        return components.url!
    }

    private func makeRequest(_ method: String, _ path: String, query: [String: String?]) -> URLRequest {
        var request = URLRequest(url: url(path, query: query))
        request.httpMethod = method
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        request.setValue(Self.userAgent, forHTTPHeaderField: "User-Agent")
        if let token = tokenProvider() {
            request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        }
        return request
    }

    private func perform(_ request: URLRequest) async throws -> Data {
        let (data, _) = try await performRaw(request)
        return data
    }

    private func performRaw(_ request: URLRequest) async throws -> (Data, Int) {
        let data: Data
        let response: URLResponse
        do {
            (data, response) = try await session.data(for: request)
        } catch {
            if (error as? URLError)?.code == .cancelled { throw CancellationError() }
            throw APIError.transport(error)
        }
        let status = (response as? HTTPURLResponse)?.statusCode ?? 0
        guard (200..<300).contains(status) else {
            let payload = try? JSONDecoder().decode(ServerErrorPayload.self, from: data)
            let error = APIError(
                status: status,
                message: payload?.error ?? Self.defaultMessage(for: status),
                code: payload?.code
            )
            if error.isUnauthorized, request.value(forHTTPHeaderField: "Authorization") != nil {
                onUnauthorized()
            }
            throw error
        }
        return (data, status)
    }

    private static func defaultMessage(for status: Int) -> String {
        switch status {
        case 401: return "Please sign in again."
        case 403: return "That isn't available on your account."
        case 404: return "That couldn't be found."
        case 429: return "You've reached today's limit for this feature. It resets at midnight UTC."
        case 500...599: return "Flucent had a problem. Please try again in a moment."
        default: return "Something went wrong (\(status))."
        }
    }

    static let userAgent: String = {
        let version = Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "0"
        let build = Bundle.main.object(forInfoDictionaryKey: "CFBundleVersion") as? String ?? "0"
        return "FlucentApp/\(version) (\(build); iOS)"
    }()
}

private struct ServerErrorPayload: Decodable {
    let error: String?
    let code: String?
}

private extension Data {
    mutating func append(_ string: String) {
        append(Data(string.utf8))
    }
}
