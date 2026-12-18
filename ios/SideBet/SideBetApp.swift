import SwiftUI

@main
struct SideBetApp: App {
    @StateObject private var store = AppStore()
    @Environment(\.scenePhase) private var phase

    var body: some Scene {
        WindowGroup {
            Group {
                if let snapshot = store.snapshot {
                    HomeView(snapshot: snapshot).id(snapshot.profile.id)
                } else if store.starting {
                    VStack(spacing: 22) {
                        Wordmark()
                        ProgressView().tint(.sbRed)
                    }
                } else if let problem = store.startupError {
                    VStack(spacing: 20) {
                        Wordmark()
                        Text("Couldn’t load your bets").font(.title2.bold())
                        Text(problem).foregroundStyle(.secondary).multilineTextAlignment(.center)
                        Button("Try again") { Task { await store.start() } }.buttonStyle(PrimaryButtonStyle())
                        Button("Log out") { Task { await store.signOut() } }.buttonStyle(SecondaryButtonStyle())
                    }.padding(22).disabled(store.busy)
                } else {
                    WelcomeView()
                }
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .background(Color.sbBlack.ignoresSafeArea())
            .environmentObject(store)
            .preferredColorScheme(.dark)
            .tint(.sbRed)
            .task { if store.starting { await store.start() } }
            .task(id: phase == .active ? store.snapshot?.profile.id : nil) {
                guard phase == .active, store.snapshot != nil else { return }
                await store.keepCurrent()
            }
        }
    }
}

@MainActor
final class AppStore: ObservableObject {
    @Published private(set) var snapshot: Snapshot?
    @Published private(set) var busy = false
    @Published private(set) var starting = true
    @Published private(set) var startupError: String?
    @Published var message: String?
    private let service: SBService
    @Published private(set) var outOfDate = false
    private var revision: UInt = 0
    private var updatedAt: Date?

    init() {
        #if DEBUG && targetEnvironment(simulator)
        if ProcessInfo.processInfo.arguments.contains("-offlineUITests") {
            let config = URLSessionConfiguration.ephemeral
            config.protocolClasses = [FixtureHTTP.self]
            let testStore = DeviceSessionStore(serviceName: "SideBet.OfflineUITests")
            if !ProcessInfo.processInfo.arguments.contains("-keepTestSession") { testStore.clear() }
            service = SBService(http: URLSession(configuration: config), store: testStore)
            return
        }
        #endif
        service = SBService()
    }

    func name(_ id: String) -> String {
        if let me = snapshot?.profile, me.id == id { return me.display_name }
        return snapshot?.profiles.first { $0.id == id }?.display_name ?? "Former player"
    }

    // Starting any manual action invalidates a background read, even if the action fails.
    private func run<T>(_ operation: () async throws -> T) async -> T? {
        guard !busy else { return nil }
        revision &+= 1
        busy = true
        defer { busy = false }
        do {
            return try await operation()
        } catch SBServiceError.sessionExpired {
            snapshot = nil
            startupError = nil
            message = SBServiceError.sessionExpired.localizedDescription
        } catch {
            if starting {
                startupError = error.localizedDescription
            } else if !Task.isCancelled {
                message = error.localizedDescription
            }
        }
        return nil
    }

    func start() async {
        guard !busy else { return }
        starting = true
        startupError = nil
        defer { starting = false }
        _ = await run {
            if try await service.restore() { display(try await service.snapshot()) }
        }
    }

    private func loadAfterLogin() async throws {
        do { display(try await service.snapshot()) }
        catch SBServiceError.sessionExpired { throw SBServiceError.sessionExpired }
        catch { startupError = error.localizedDescription }
    }

    func signIn(email: String, password: String) async -> Bool {
        await run {
            try await service.signIn(email: email, password: password)
            try await loadAfterLogin()
            return true
        } ?? false
    }

    func signUp(name: String, email: String, password: String) async -> Bool? {
        await run {
            let active = try await service.signUp(name: name, email: email, password: password)
            if active { try await loadAfterLogin() }
            return active
        }
    }

    func resetPassword(email: String) async -> Bool {
        await run { try await service.resetPassword(email: email); return true } ?? false
    }

    func resendConfirmation(email: String) async -> Bool {
        await run { try await service.resendConfirmation(email: email); return true } ?? false
    }

    func signOut() async {
        _ = await run {
            snapshot = nil
            startupError = nil
            message = nil
            await service.signOut()
        }
    }

    func deleteAccount(password: String) async -> Bool {
        await run {
            try await service.deleteAccount(password: password)
            snapshot = nil
            message = nil
            return true
        } ?? false
    }

    private func display(_ next: Snapshot) {
        snapshot = next
        updatedAt = Date()
        outOfDate = false
    }

    // A refresh must never disable a field while someone is entering a wager.
    // SwiftUI cancels this loop on logout, account switch or leaving the foreground.
    func keepCurrent() async {
        guard let player = snapshot?.profile.id else { return }
        while !Task.isCancelled, snapshot?.profile.id == player {
            if !busy && (updatedAt?.timeIntervalSinceNow ?? -60) < -1 {
                let before = revision
                do {
                    let next = try await service.snapshot()
                    if !Task.isCancelled, before == revision, snapshot?.profile.id == player {
                        display(next)
                    }
                } catch {
                    guard !Task.isCancelled else { return }
                    if before == revision, snapshot?.profile.id == player {
                        if error as? SBServiceError == .sessionExpired {
                            snapshot = nil
                            message = error.localizedDescription
                            return
                        }
                        outOfDate = true
                    }
                }
            }
            do { try await Task.sleep(for: .seconds(20)) }
            catch { return }
        }
    }

    func refresh() async {
        guard snapshot != nil else { return }
        _ = await run {
            do { display(try await service.snapshot()) }
            catch {
                if !Task.isCancelled { outOfDate = true }
                throw error
            }
        }
    }

    @discardableResult
    func perform(_ name: String, _ payload: [String: Any]) async -> Bool {
        guard snapshot != nil else { return false }
        return await run {
            display(try await service.action(name, payload))
            return true
        } ?? false
    }
}

#if DEBUG && targetEnvironment(simulator)
import os

// Use the simulator's Keychain with a separate service name. No real accounts or network.
private final class FixtureHTTP: URLProtocol {
    private static let rejectOnce = OSAllocatedUnfairLock(
        initialState: ProcessInfo.processInfo.arguments.contains("-rejectFirstPassword")
    )
    override class func canInit(with request: URLRequest) -> Bool { true }
    override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }
    override func stopLoading() {}
    override func startLoading() {
        guard let url = request.url else { return }
        let response: String
        var status = 200
        switch url.lastPathComponent {
        case "token":
            let reject = Self.rejectOnce.withLock { flag in
                defer { flag = false }
                return flag
            }
            if reject {
                response = #"{"code":400,"error_code":"invalid_credentials","msg":"Invalid login credentials"}"#
                status = 400
            } else {
                response = #"{"access_token":"mock","refresh_token":"mock","expires_at":3000000000,"user":{"id":"me"}}"#
            }
        case "logout": response = "{}"
        case "sb_snapshot", "sb_create_bet", "sb_send_settlement", "sb_trade_market":
            response = Self.board
        default:
            client?.urlProtocol(self, didFailWithError: URLError(.unsupportedURL))
            return
        }
        client?.urlProtocol(self, didReceive: HTTPURLResponse(url: url, statusCode: status,
                            httpVersion: nil, headerFields: nil)!, cacheStoragePolicy: .notAllowed)
        client?.urlProtocol(self, didLoad: Data(response.utf8))
        client?.urlProtocolDidFinishLoading(self)
    }

    private static let board = #"""
    {
      "is_admin":false,"suspended":false,
      "profile":{"id":"me","display_name":"Alex","handle":"alex","bio":"","avatar_color":"#e73730","invite_code":"SB-000000000000"},
      "profiles":[{"id":"mia","display_name":"Mia","handle":"mia","bio":"","avatar_color":"#ff8040"}],
      "friendships":[{"id":"F","sender_id":"me","recipient_id":"mia","status":"accepted","created_at":"2026-01-01"}],
      "bets":[
        {"id":"rematch","creator_id":"mia","title":"Will Mia win the rematch?","description":"Best of three at the park","category":"Everyday","stake":10,"deadline":null,"market_kind":"lmsr","liquidity":50,"quantities":[18.8,0],"market_version":1,"status":"open","options":["Yes","No"],"outcome":null,"resolution_note":"","created_at":"2026-01-01"},
        {"id":"lap","creator_id":"me","title":"Sub-20 minute 5K on Sunday?","description":"Official chip time","category":"Everyday","stake":25,"deadline":null,"market_kind":"lmsr","liquidity":50,"quantities":[30,38],"market_version":2,"status":"open","options":["Yes","No"],"outcome":null,"resolution_note":"","created_at":"2026-01-02"}
      ],
      "participants":[{"bet_id":"rematch","user_id":"me","option":null,"status":"invited"},
                      {"bet_id":"rematch","user_id":"mia","option":"Yes","status":"joined"},
                      {"bet_id":"lap","user_id":"me","option":"No","status":"joined"},
                      {"bet_id":"lap","user_id":"mia","option":"Yes","status":"joined"}],
      "votes":[],"settlements":[],"comments":[],
      "obligations":[{"id":"debt","bet_id":"previous","debtor_id":"me","creditor_id":"mia","amount":15,"remaining":15,"created_at":"2026-01-02"}],
      "market_positions":[{"bet_id":"rematch","user_id":"mia","option_index":0,"shares":18.8}],
      "market_accounts":[{"bet_id":"rematch","user_id":"mia","net_spent":10}],"market_trades":[]
    }
    """#
}
#endif
