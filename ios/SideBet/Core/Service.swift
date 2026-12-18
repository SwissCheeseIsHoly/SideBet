import Foundation
#if canImport(FoundationNetworking)
import FoundationNetworking
#endif
#if canImport(Security)
import Security
#endif

enum SBServiceError: LocalizedError, Equatable {
    case sessionExpired
    case storage
    case invalidResponse
    case message(String)

    var errorDescription: String? {
        switch self {
        case .sessionExpired: return "Your session expired. Please log in again."
        case .storage: return "Unlock your device and try signing in again."
        case .invalidResponse: return "SideBet couldn’t read the response. Refresh before trying again."
        case .message(let text): return text
        }
    }
}

// Only the rotating refresh token persists. Passwords, access tokens and snapshots stay in memory.
protocol SessionStore: Sendable {
    func read() throws -> String?
    func write(_ token: String) throws
    func clear()
}

struct DeviceSessionStore: SessionStore {
    private let serviceName: String
    init(serviceName: String = "SideBet.Supabase") { self.serviceName = serviceName }

    #if canImport(Security)
    private var query: [String: Any] {
        [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: serviceName,
            kSecAttrAccount as String: "refresh-token"
        ]
    }

    func read() throws -> String? {
        var request = query
        request[kSecReturnData as String] = true
        var item: CFTypeRef?
        let result = SecItemCopyMatching(request as CFDictionary, &item)
        if result == errSecItemNotFound { return nil }
        guard result == errSecSuccess, let data = item as? Data,
              let token = String(data: data, encoding: .utf8) else { throw SBServiceError.storage }
        return token
    }

    func write(_ token: String) throws {
        let attributes: [String: Any] = [
            kSecValueData as String: Data(token.utf8),
            kSecAttrAccessible as String: kSecAttrAccessibleWhenUnlockedThisDeviceOnly
        ]
        let result = SecItemUpdate(query as CFDictionary, attributes as CFDictionary)
        if result == errSecSuccess { return }
        if result == errSecItemNotFound {
            let item = query.merging(attributes) { _, new in new }
            if SecItemAdd(item as CFDictionary, nil) == errSecSuccess { return }
        }
        throw SBServiceError.storage
    }

    func clear() { SecItemDelete(query as CFDictionary) }
    #else
    func read() throws -> String? { nil }
    func write(_ token: String) throws { throw SBServiceError.storage }
    func clear() {}
    #endif
}

actor SBService {
    // Same public project as src/data.ts. All player access is authorized by the server.
    private static let endpoint = URL(string: "https://rrfiyvflpzegpzrcpdhd.supabase.co")!
    private static let publishableKey = "sb_publishable_7M8Q3It7KJvj28_zS1zBJw_8RWc29fF"
    private static let redirect = URLQueryItem(
        name: "redirect_to", value: "https://swisscheeseisholy.github.io/SideBet/"
    )
    private static let actions: Set<String> = [
        "update_profile", "connect_friend", "respond_friend", "create_bet", "trade_market",
        "join_bet", "decline_bet", "lock_bet", "cancel_bet", "propose_result", "vote_result",
        "send_settlement", "respond_settlement", "add_comment"
    ]

    private struct User: Decodable {
        let id: String
        let email: String?
        let is_anonymous: Bool?
    }

    private struct Session: Decodable {
        let access_token: String
        let refresh_token: String
        let expires_at: TimeInterval
        let user: User

        private enum CodingKeys: String, CodingKey {
            case access_token, refresh_token, expires_at, expires_in, user
        }

        init(from decoder: Decoder) throws {
            let values = try decoder.container(keyedBy: CodingKeys.self)
            access_token = try values.decode(String.self, forKey: .access_token)
            refresh_token = try values.decode(String.self, forKey: .refresh_token)
            user = try values.decode(User.self, forKey: .user)
            // Like the web client, fall back to the relative lifetime if needed.
            if let expiry = try values.decodeIfPresent(TimeInterval.self, forKey: .expires_at), expiry > 0 {
                expires_at = expiry
            } else {
                let lifetime = try values.decode(TimeInterval.self, forKey: .expires_in)
                guard lifetime > 0 else { throw SBServiceError.invalidResponse }
                expires_at = Date().timeIntervalSince1970 + lifetime
            }
        }
    }

    private let http: URLSession
    private let store: any SessionStore
    private var current: Session?
    private var refreshTask: Task<Session, Error>?
    private var generation = UUID()

    init(http: URLSession = URLSession(configuration: .ephemeral), store: (any SessionStore)? = nil) {
        self.http = http
        self.store = store ?? DeviceSessionStore()
    }

    func restore() async throws -> Bool {
        if current != nil { return true }
        guard let token = try store.read() else { return false }
        do {
            _ = try await refresh(token)
            return true
        } catch SBServiceError.sessionExpired {
            return false
        }
    }

    func signIn(email: String, password: String) async throws {
        let attempt = beginLogin()
        let session = try await passwordGrant(email: email, password: password)
        try save(session, attempt: attempt)
    }

    /// Confirmation and recovery use the same HTTPS callback as the web app.
    /// A false result means the player must confirm in their email app, then log in.
    func signUp(name: String, email: String, password: String) async throws -> Bool {
        let cleanName = name.split(whereSeparator: { $0.isWhitespace }).joined(separator: " ")
        let address = try validatedEmail(email)
        guard (1...60).contains(cleanName.unicodeScalars.count) else {
            throw SBServiceError.message("Enter a display name of 1 to 60 characters.")
        }
        guard password.unicodeScalars.count >= 6,
              password.range(of: "[A-Z]", options: .regularExpression) != nil,
              password.range(of: "[0-9]", options: .regularExpression) != nil else {
            throw SBServiceError.message("Use at least 6 characters, including an uppercase letter and a number.")
        }
        let attempt = beginLogin()
        let check = try await request("rest/v1/rpc/sb_name_available", body: ["candidate": cleanName])
        guard try decode(Bool.self, from: check) else {
            throw SBServiceError.message("That name is taken. Try another name or add a number.")
        }
        try checkAttempt(attempt)
        let data = try await request("auth/v1/signup", query: [Self.redirect], body: [
            "email": address, "password": password, "data": ["display_name": cleanName]
        ])
        try checkAttempt(attempt)
        if let session = try? JSONDecoder().decode(Session.self, from: data) {
            try save(session, attempt: attempt)
            return true
        }
        _ = try decode(User.self, from: data)
        return false
    }

    func resetPassword(email: String) async throws {
        _ = try await request("auth/v1/recover", query: [Self.redirect], body: ["email": validatedEmail(email)])
    }

    func resendConfirmation(email: String) async throws {
        _ = try await request("auth/v1/resend", query: [Self.redirect], body: [
            "type": "signup", "email": validatedEmail(email)
        ])
    }

    func signOut() async {
        let token = current?.access_token
        clearSession()
        if let token {
            // Keep other devices signed in. Local logout also works without connectivity.
            _ = try? await request("auth/v1/logout", query: [URLQueryItem(name: "scope", value: "local")],
                                   token: token)
        }
    }

    /// Only called after explicit typed confirmation in account settings.
    func deleteAccount(password: String) async throws {
        let attempt = generation
        guard let userID = current?.user.id else { throw SBServiceError.sessionExpired }
        let userData = try await authorized("auth/v1/user", body: nil)
        let user = try decode(User.self, from: userData)
        guard user.id == userID, user.is_anonymous != true, let email = user.email else {
            throw SBServiceError.sessionExpired
        }
        let verified = try await passwordGrant(email: email, password: password)
        try checkAttempt(attempt)
        guard verified.user.id == userID else { throw SBServiceError.sessionExpired }
        try save(verified, attempt: attempt)
        let result = try await request("rest/v1/rpc/sb_delete_account", token: verified.access_token,
                                       body: ["payload": ["id": userID, "confirmation": "DELETE"]])
        try checkAttempt(attempt)
        guard try decode(Bool.self, from: result) else { throw SBServiceError.invalidResponse }
        clearSession()
    }

    func snapshot() async throws -> Snapshot {
        try await load("sb_snapshot", body: [:])
    }

    func action(_ name: String, _ payload: [String: Any]) async throws -> Snapshot {
        guard Self.actions.contains(name) else { throw SBServiceError.message("Unknown action.") }
        // Foundation can write 0.1 as 0.10000000000000001. PostgreSQL enforces
        // exact cents and microshares, so send the same decimal numbers as the web app.
        var fields = payload
        for key in ["stake", "liquidity", "budget", "shares", "min_shares", "min_proceeds", "amount"] {
            guard let value = payload[key] as? Double else { continue }
            guard value.isFinite else { throw SBServiceError.invalidResponse }
            fields[key] = NSDecimalNumber(string: String(value), locale: Locale(identifier: "en_US_POSIX"))
        }
        return try await load("sb_" + name, body: ["payload": fields])
    }

    private func load(_ function: String, body: [String: Any]) async throws -> Snapshot {
        let data = try await authorized("rest/v1/rpc/" + function, body: body)
        let snapshot = try decode(Snapshot.self, from: data)
        guard snapshot.profile.id == current?.user.id else { throw SBServiceError.sessionExpired }
        return snapshot
    }

    private func validatedEmail(_ input: String) throws -> String {
        let email = input.trimmingCharacters(in: .whitespacesAndNewlines)
        guard email.range(of: #"^[^\s@]+@[^\s@]+\.[^\s@.]+$"#, options: .regularExpression) != nil else {
            throw SBServiceError.message("Check the spelling of your email address.")
        }
        return email
    }

    private func passwordGrant(email: String, password: String) async throws -> Session {
        let data = try await request("auth/v1/token", query: [URLQueryItem(name: "grant_type", value: "password")],
                                     body: ["email": validatedEmail(email), "password": password])
        return try decode(Session.self, from: data)
    }

    private func beginLogin() -> UUID {
        generation = UUID()
        refreshTask?.cancel()
        refreshTask = nil
        return generation
    }

    private func checkAttempt(_ attempt: UUID) throws {
        guard generation == attempt else { throw CancellationError() }
    }

    private func save(_ session: Session, attempt: UUID) throws {
        try checkAttempt(attempt)
        guard session.user.is_anonymous != true, !session.user.id.isEmpty,
              !session.access_token.isEmpty, !session.refresh_token.isEmpty else {
            throw SBServiceError.invalidResponse
        }
        try store.write(session.refresh_token)
        current = session
    }

    private func clearSession() {
        _ = beginLogin()
        current = nil
        store.clear()
    }

    // Supabase rotates refresh tokens. All concurrent requests await one exchange.
    private func refresh(_ token: String) async throws -> Session {
        if let refreshTask { return try await refreshTask.value }
        let attempt = generation
        let task = Task<Session, Error> {
            defer { if generation == attempt { refreshTask = nil } }
            do {
                let data = try await request("auth/v1/token",
                    query: [URLQueryItem(name: "grant_type", value: "refresh_token")],
                    body: ["refresh_token": token])
                let session = try decode(Session.self, from: data)
                try checkAttempt(attempt)
                if let active = current, session.user.id != active.user.id { throw SBServiceError.sessionExpired }
                try save(session, attempt: attempt)
                return session
            } catch SBServiceError.sessionExpired {
                if generation == attempt { clearSession() }
                throw SBServiceError.sessionExpired
            }
        }
        refreshTask = task
        return try await task.value
    }

    private func authorized(_ path: String, body: [String: Any]?) async throws -> Data {
        guard var session = current else { throw SBServiceError.sessionExpired }
        let attempt = generation
        if session.expires_at <= Date().timeIntervalSince1970 + 60 {
            session = try await refresh(session.refresh_token)
        }
        try checkAttempt(attempt)
        let data: Data
        do {
            data = try await request(path, token: session.access_token, body: body)
        } catch SBServiceError.sessionExpired {
            // Retry once only on an explicit authorization rejection. Never replay a timed-out mutation.
            try checkAttempt(attempt)
            guard let active = current else { throw SBServiceError.sessionExpired }
            if active.access_token == session.access_token {
                session = try await refresh(active.refresh_token)
            } else {
                session = active
            }
            try checkAttempt(attempt)
            do {
                data = try await request(path, token: session.access_token, body: body)
            } catch SBServiceError.sessionExpired {
                if generation == attempt { clearSession() }
                throw SBServiceError.sessionExpired
            }
        }
        try checkAttempt(attempt)
        return data
    }

    private func decode<T: Decodable>(_ type: T.Type, from data: Data) throws -> T {
        guard let value = try? JSONDecoder().decode(type, from: data) else {
            throw SBServiceError.invalidResponse
        }
        return value
    }

    private func request(_ path: String, query: [URLQueryItem] = [], token: String? = nil,
                         body: [String: Any]? = [:]) async throws -> Data {
        var url = Self.endpoint.appendingPathComponent(path)
        if !query.isEmpty { url.append(queryItems: query) }
        var request = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 20)
        request.setValue(Self.publishableKey, forHTTPHeaderField: "apikey")
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        if let token { request.setValue("Bearer " + token, forHTTPHeaderField: "Authorization") }
        if path.hasPrefix("auth/") {
            request.setValue("2024-01-01", forHTTPHeaderField: "X-Supabase-Api-Version")
        }
        if let body {
            guard JSONSerialization.isValidJSONObject(body) else { throw SBServiceError.invalidResponse }
            request.httpMethod = "POST"
            request.httpBody = try JSONSerialization.data(withJSONObject: body)
        }
        let (data, response) = try await http.data(for: request)
        guard let status = (response as? HTTPURLResponse)?.statusCode else {
            throw SBServiceError.invalidResponse
        }
        guard (200...299).contains(status) else {
            if status == 429 { throw SBServiceError.message("Too many requests. Wait a minute and try again.") }
            let retry = SBServiceError.message("SideBet couldn’t complete that request. Try again in a moment.")
            guard (400...499).contains(status) else { throw retry }
            let error = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any]
            let code = error?["error_code"] as? String ?? error?["code"] as? String ?? error?["error"] as? String
            let grant = query.first { $0.name == "grant_type" }?.value
            // A 401 on a password grant (including reauthentication) isn't a rejected session.
            switch code {
            case "invalid_credentials",
                 "invalid_grant" where grant == "password":
                throw SBServiceError.message("Check your email and password, or reset your password.")
            case "email_not_confirmed": throw SBServiceError.message("Confirm your email before logging in. You can request another link.")
            case "user_banned": throw SBServiceError.message("This account is suspended.")
            case "signup_disabled": throw SBServiceError.message("New signups are temporarily unavailable.")
            case "user_already_exists", "email_exists": throw SBServiceError.message("Try logging in or resetting your password.")
            case "weak_password": throw SBServiceError.message("Choose a stronger password.")
            case "email_address_invalid": throw SBServiceError.message("Check the spelling of your email address.")
            case "P0001":
                // The project's explicit RPC exceptions are written for players.
                if let message = error?["message"] as? String { throw SBServiceError.message(message) }
            default: break
            }
            // Only explicit refresh rejections may discard a saved refresh token.
            let invalidRefresh = grant == "refresh_token" && [400, 401, 403].contains(status)
                && ["refresh_token_not_found", "refresh_token_already_used", "session_not_found",
                    "session_expired", "invalid_grant"].contains(code ?? "")
            // A gateway may reject the app's API key before checking the player's token.
            // Retry bare 401s and explicit bearer-token errors, never other gateway errors.
            let rejectedBearer = status == 401 && (data.isEmpty || error?.isEmpty == true
                || ["PGRST301", "PGRST303", "bad_jwt", "session_expired", "session_not_found",
                    "user_not_found"].contains(code ?? ""))
            if invalidRefresh || (token != nil && (rejectedBearer || code == "28000")) {
                throw SBServiceError.sessionExpired
            }
            throw retry
        }
        return data
    }
}
