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
            .onChange(of: phase) { _, next in
                if next == .active && store.snapshot != nil { Task { await store.refresh() } }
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

    init(service: SBService = SBService()) { self.service = service }

    func name(_ id: String) -> String {
        if let me = snapshot?.profile, me.id == id { return me.display_name }
        return snapshot?.profiles.first { $0.id == id }?.display_name ?? "Former player"
    }

    // Serialize reads with writes so an older refresh can't overwrite a newly accepted action.
    private func run<T>(_ operation: () async throws -> T) async -> T? {
        guard !busy else { return nil }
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
            if try await service.restore() { snapshot = try await service.snapshot() }
        }
    }

    private func loadAfterLogin() async throws {
        starting = true
        defer { starting = false }
        do { snapshot = try await service.snapshot() }
        catch {
            startupError = error.localizedDescription
            throw error
        }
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

    func refresh() async {
        guard snapshot != nil else { return }
        _ = await run { snapshot = try await service.snapshot() }
    }

    @discardableResult
    func perform(_ name: String, _ payload: [String: Any]) async -> Bool {
        guard snapshot != nil else { return false }
        return await run {
            snapshot = try await service.action(name, payload)
            return true
        } ?? false
    }
}
