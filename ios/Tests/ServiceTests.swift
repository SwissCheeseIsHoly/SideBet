import Foundation
#if canImport(FoundationNetworking)
import FoundationNetworking
#endif
import Testing
@testable import SideBetCore

private final class TestStore: SessionStore, @unchecked Sendable {
    private let lock = NSLock()
    private var token: String?
    func read() -> String? { lock.withLock { token } }
    func write(_ token: String) { lock.withLock { self.token = token } }
    func clear() { lock.withLock { token = nil } }
}

// Intercept every request in the injected URLSession, including unexpected ones.
private final class StubHTTP: URLProtocol, @unchecked Sendable {
    struct Reply {
        let status: Int
        let body: String
        init(_ body: String, status: Int = 200) {
            self.body = body
            self.status = status
        }
    }

    final class Queue: @unchecked Sendable {
        private let lock = NSLock()
        private var replies: [Reply] = []
        private var log: [URLRequest] = []
        var requests: [URLRequest] { lock.withLock { log } }

        func reset(_ replies: [Reply]) {
            lock.withLock {
                self.replies = replies
                log.removeAll()
            }
        }

        func reply(to request: URLRequest) -> Reply {
            var recorded = request
            // URLSession can convert the POST body to a stream before interception.
            if request.httpBody == nil, let stream = request.httpBodyStream {
                stream.open()
                defer { stream.close() }
                var bytes = [UInt8](repeating: 0, count: 1024)
                var data = Data()
                while true {
                    let count = stream.read(&bytes, maxLength: bytes.count)
                    guard count > 0 else { break }
                    data.append(contentsOf: bytes.prefix(count))
                }
                recorded.httpBody = data
            }
            return lock.withLock {
                log.append(recorded)
                return replies.isEmpty ? Reply("{}", status: 500) : replies.removeFirst()
            }
        }
    }

    static let queue = Queue()
    override class func canInit(with request: URLRequest) -> Bool { true }
    override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }
    override func stopLoading() {}
    override func startLoading() {
        let reply = Self.queue.reply(to: request)
        let response = HTTPURLResponse(url: request.url!, statusCode: reply.status,
                                       httpVersion: "HTTP/1.1", headerFields: nil)!
        client?.urlProtocol(self, didReceive: response, cacheStoragePolicy: .notAllowed)
        client?.urlProtocol(self, didLoad: Data(reply.body.utf8))
        client?.urlProtocolDidFinishLoading(self)
    }
}

// The URLProtocol queue is shared only by this suite.
@Suite(.serialized)
struct ServiceTests {
    private let store = TestStore()
    private let email = "alex@example.org"
    private let password = "Fixture1"
    private let session = StubHTTP.Reply(#"{"user":{"id":"A"},"expires_at":3000000000,"access_token":"first","refresh_token":"saved"}"#)
    private let rotated = StubHTTP.Reply(#"{"user":{"id":"A"},"expires_at":3000000000,"access_token":"second","refresh_token":"rotated"}"#)
    private let user = StubHTTP.Reply(#"{"id":"A","email":"alex@example.org"}"#)
    private let snapshot = StubHTTP.Reply(#"""
    {
      "is_admin":false,"suspended":false,
      "profile":{"id":"A","display_name":"Alex","handle":"alex","bio":"","avatar_color":"#abcdef","invite_code":"TEST"},
      "profiles":[{"id":"B","display_name":"Bob","handle":"bob","bio":"","avatar_color":"#adefad"}],
      "friendships":[{"id":"F","sender_id":"A","recipient_id":"B","status":"accepted","created_at":"2026-01-01T00:00:00+00"}],
      "bets":[{"id":"Z","creator_id":"B","title":"The bet","description":"The rules","category":"Game night","stake":10.5,"deadline":null,"market_kind":"fixed","liquidity":null,"quantities":null,"market_version":0,"status":"open","options":["Yes","No"],"outcome":null,"resolution_note":"","created_at":"2026-01-01T00:00:00+00"}],
      "participants":[{"bet_id":"Z","user_id":"A","option":null,"status":"invited"}],
      "votes":[],"obligations":[],"settlements":[],"comments":[],
      "market_positions":[],"market_accounts":[],"market_trades":[]
    }
    """#)

    private func service(_ replies: StubHTTP.Reply...) -> SBService {
        StubHTTP.queue.reset(replies)
        let config = URLSessionConfiguration.ephemeral
        config.protocolClasses = [StubHTTP.self]
        return SBService(http: URLSession(configuration: config), store: store)
    }

    private var requests: [URLRequest] { StubHTTP.queue.requests }
    private var paths: [String] { requests.compactMap { $0.url?.path } }

    @Test func signupAndRecoveryUseWebConfirmation() async throws {
        let api = service(.init("true"), user, .init("{}"), .init("{}"))
        #expect(try await api.restore() == false)
        await #expect(throws: SBServiceError.self) {
            try await api.signUp(name: "Alex", email: email, password: "weak")
        }
        #expect(requests.isEmpty)
        #expect(try await api.signUp(name: "Alex", email: email, password: password) == false)
        #expect(store.read() == nil)
        try await api.resetPassword(email: email)
        try await api.resendConfirmation(email: email)
        #expect(paths == ["/rest/v1/rpc/sb_name_available", "/auth/v1/signup", "/auth/v1/recover", "/auth/v1/resend"])
        for request in requests.dropFirst() {
            let url = try #require(request.url)
            let query = URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems
            #expect(query == [URLQueryItem(name: "redirect_to", value: "https://swisscheeseisholy.github.io/SideBet/")])
        }
    }

    @Test func passwordGrantErrorsShowGuidanceAndAllowAnotherLogin() async throws {
        let api = service(
            .init(#"{"code":401,"error_code":"invalid_credentials"}"#, status: 401),
            .init(#"{"error":"invalid_grant"}"#, status: 400),
            .init(#"{"code":"email_not_confirmed"}"#, status: 401),
            session, snapshot
        )
        for _ in 0..<2 {
            await #expect(throws: SBServiceError.message("Check your email and password, or reset your password.")) {
                try await api.signIn(email: email, password: password)
            }
        }
        await #expect(throws: SBServiceError.message("Confirm your email before logging in. You can request another link.")) {
            try await api.signIn(email: email, password: password)
        }
        #expect(store.read() == nil)
        try await api.signIn(email: email, password: password)
        #expect(try await api.snapshot().profile.id == "A")
        #expect(store.read() == "saved")
        #expect(requests.prefix(4).allSatisfy { $0.url?.query == "grant_type=password" })
    }

    @Test func failedPasswordCheckDoesNotSignOutThePlayer() async throws {
        let api = service(session, user, .init(#"{"code":"invalid_credentials"}"#, status: 401), snapshot)
        try await api.signIn(email: email, password: password)
        await #expect(throws: SBServiceError.message("Check your email and password, or reset your password.")) {
            try await api.deleteAccount(password: "Wrong1")
        }
        #expect(store.read() == "saved")
        #expect(try await api.snapshot().profile.id == "A")
        #expect(paths == ["/auth/v1/token", "/auth/v1/user", "/auth/v1/token", "/rest/v1/rpc/sb_snapshot"])
    }

    @Test func gatewayRejectionDoesNotRefreshOrDiscardAnActiveSession() async throws {
        let api = service(session, .init(#"{"message":"Invalid API key"}"#, status: 401), snapshot)
        try await api.signIn(email: email, password: password)
        await #expect(throws: SBServiceError.message("SideBet couldn’t complete that request. Try again in a moment.")) {
            try await api.snapshot()
        }
        #expect(store.read() == "saved")
        #expect(try await api.snapshot().profile.id == "A")
        #expect(paths == ["/auth/v1/token", "/rest/v1/rpc/sb_snapshot", "/rest/v1/rpc/sb_snapshot"])
    }

    @Test(arguments: ["{}", #"{"code":"PGRST301"}"#])
    func retriesWithNewTokenAndDecodesBet(rejection: String) async throws {
        let api = service(session, .init(rejection, status: 401), rotated, snapshot, snapshot)
        try await api.signIn(email: email, password: password)
        #expect(store.read() == "saved")
        let state = try await api.snapshot()
        #expect(state.profile.id == "A")
        let bet = try #require(state.bets.first)
        #expect(bet.deadline == nil)
        #expect(bet.stake == 10.5)
        #expect(store.read() == "rotated")
        let updated = try await api.action("vote_result", ["id": "Z", "approve": true])
        let friend = try #require(updated.profiles.first)
        #expect(friend.invite_code == nil)
        #expect(paths == ["/auth/v1/token", "/rest/v1/rpc/sb_snapshot", "/auth/v1/token",
                          "/rest/v1/rpc/sb_snapshot", "/rest/v1/rpc/sb_vote_result"])
        let headers = requests.compactMap { $0.value(forHTTPHeaderField: "Authorization") }
        #expect(headers == ["Bearer first", "Bearer second", "Bearer second"])
    }

    @Test func restoreSharesOneRefreshAndLogoutIsLocal() async throws {
        store.write("saved")
        let api = service(rotated, .init(""))
        async let first = api.restore()
        async let second = api.restore()
        let results = try await (first, second)
        #expect(results.0 && results.1)
        #expect(store.read() == "rotated")
        await api.signOut()
        #expect(store.read() == nil)
        #expect(paths == ["/auth/v1/token", "/auth/v1/logout"])
        #expect(requests.first?.url?.query == "grant_type=refresh_token")
        #expect(requests.last?.url?.query == "scope=local")
    }

    @Test(arguments: [400, 401, 403])
    func rejectedRefreshClearsStoredSession(status: Int) async throws {
        store.write("expired")
        let api = service(.init(#"{"error_code":"refresh_token_not_found"}"#, status: status))
        #expect(try await api.restore() == false)
        #expect(store.read() == nil)
    }

    @Test func unexpectedUnauthorizedAndServerFailuresPreserveSession() async throws {
        store.write("saved")
        let api = service(.init("{}", status: 401), .init(#"{"code":"session_expired"}"#, status: 503),
                          .init(#"{"error":"invalid_grant"}"#, status: 429), rotated, snapshot)
        for _ in 0..<2 {
            await #expect(throws: SBServiceError.message("SideBet couldn’t complete that request. Try again in a moment.")) {
                try await api.restore()
            }
            #expect(store.read() == "saved")
        }
        await #expect(throws: SBServiceError.message("Too many requests. Wait a minute and try again.")) {
            try await api.restore()
        }
        #expect(store.read() == "saved")
        #expect(try await api.restore())
        #expect(store.read() == "rotated")
        #expect(try await api.snapshot().profile.id == "A")
    }

    @Test func unexpectedBadRequestPreservesRefreshTokenForRetry() async throws {
        store.write("saved")
        let api = service(.init(#"{"code":"bad_json"}"#, status: 400), rotated)
        await #expect(throws: SBServiceError.self) { try await api.restore() }
        #expect(store.read() == "saved")
        #expect(try await api.restore())
        #expect(store.read() == "rotated")
    }

    @Test func relativeLifetimesWorkForPasswordAndRefreshGrants() async throws {
        let short = StubHTTP.Reply(#"{"user":{"id":"A"},"expires_in":30,"access_token":"first","refresh_token":"saved"}"#)
        let fresh = StubHTTP.Reply(#"{"user":{"id":"A"},"expires_in":3600,"access_token":"second","refresh_token":"rotated"}"#)
        let api = service(short, fresh, snapshot, snapshot)
        try await api.signIn(email: email, password: password)
        #expect(store.read() == "saved")
        _ = try await api.snapshot()
        _ = try await api.snapshot()
        #expect(store.read() == "rotated")
        #expect(paths == ["/auth/v1/token", "/auth/v1/token", "/rest/v1/rpc/sb_snapshot", "/rest/v1/rpc/sb_snapshot"])
        #expect(requests.last?.value(forHTTPHeaderField: "Authorization") == "Bearer second")
    }

    @Test func sendsExactDecimalNumbersAndPreservesBooleans() async throws {
        let api = service(session, snapshot, snapshot, snapshot, snapshot)
        try await api.signIn(email: email, password: password)
        _ = try await api.action("create_bet", ["stake": 5.13, "liquidity": 10.1, "accept_backing": true])
        _ = try await api.action("trade_market", ["side": "buy", "budget": 0.1, "min_shares": 0.999999])
        _ = try await api.action("trade_market", ["side": "sell", "shares": 34.987653, "min_proceeds": 0.1])
        _ = try await api.action("send_settlement", ["amount": 0.09, "creditor_id": "B", "method": "Other"])
        // Decode raw JSON as Decimal. Reading back as Double would hide extra digits.
        struct Envelope: Decodable {
            struct Fields: Decodable {
                let stake, liquidity, budget, min_shares, shares, min_proceeds, amount: Decimal?
                let accept_backing: Bool?
            }
            let payload: Fields
        }
        let bodies = try requests.dropFirst().map { request in
            let data = try #require(request.httpBody)
            return try JSONDecoder().decode(Envelope.self, from: data).payload
        }
        try #require(bodies.count == 4)
        #expect(bodies[0].stake == Decimal(string: "5.13"))
        #expect(bodies[0].liquidity == Decimal(string: "10.1"))
        #expect(bodies[0].accept_backing == true)
        #expect(bodies[1].budget == Decimal(string: "0.1"))
        #expect(bodies[1].min_shares == Decimal(string: "0.999999"))
        #expect(bodies[2].shares == Decimal(string: "34.987653"))
        #expect(bodies[2].min_proceeds == Decimal(string: "0.1"))
        #expect(bodies[3].amount == Decimal(string: "0.09"))
    }

    @Test func deletionRequiresReauthenticationAndServerApproval() async throws {
        let blocked = StubHTTP.Reply(#"{"code":"P0001","message":"Finish active bets."}"#, status: 400)
        let api = service(session, user, rotated, blocked, user, rotated, .init("true"))
        try await api.signIn(email: email, password: password)
        await #expect(throws: SBServiceError.message("Finish active bets.")) {
            try await api.deleteAccount(password: password)
        }
        #expect(store.read() == "rotated")
        try await api.deleteAccount(password: password)
        #expect(store.read() == nil)
        let sequence = ["/auth/v1/user", "/auth/v1/token", "/rest/v1/rpc/sb_delete_account"]
        #expect(paths == ["/auth/v1/token"] + sequence + sequence)
        #expect(requests.last?.value(forHTTPHeaderField: "Authorization") == "Bearer second")
    }
}
