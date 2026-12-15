import Foundation
#if canImport(FoundationNetworking)
import FoundationNetworking
#endif

private struct Failure: Error {
    let reason: String
    init(_ reason: String) { self.reason = reason }
}

private func check(_ condition: Bool, _ reason: String) throws {
    if !condition { throw Failure(reason) }
}

// Neither fixture player can touch Keychain. Only sign-in is simulated.
private struct NoPersistence: SessionStore {
    func read() -> String? { nil }
    func write(_ token: String) {}
    func clear() {}
}

// Intercept every request. The runner executes one RPC at a time, over pipes.
private final class PipeHTTP: URLProtocol, @unchecked Sendable {
    override class func canInit(with request: URLRequest) -> Bool { true }
    override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }
    override func stopLoading() {}

    private func body() throws -> Data {
        if let body = request.httpBody { return body }
        guard let stream = request.httpBodyStream else { throw Failure("Missing body") }
        stream.open()
        defer { stream.close() }
        var result = Data()
        var buffer = [UInt8](repeating: 0, count: 4096)
        while true {
            let count = stream.read(&buffer, maxLength: buffer.count)
            if count < 0 { throw Failure("Failed reading POST body") }
            if count == 0 { return result }
            result.append(contentsOf: buffer.prefix(count))
        }
    }

    override func startLoading() {
        do {
            guard let url = request.url, request.httpMethod == "POST" else { throw Failure("Expected POST") }
            let route = url.path + (url.query.map { "?" + $0 } ?? "")
            let auth = request.value(forHTTPHeaderField: "Authorization") ?? ""
            let raw = String(decoding: try body(), as: UTF8.self)
            var line = try JSONEncoder().encode([route, auth, raw])
            line.append(10)
            try FileHandle.standardOutput.write(contentsOf: line)
            guard let reply = readLine() else { throw Failure("Database runner closed") }
            let data = Data(reply.utf8)
            let json = try JSONSerialization.jsonObject(with: data) as? [String: Any]
            let status = json?["code"] as? String == "P0001" ? 400 : 200
            guard let response = HTTPURLResponse(url: url, statusCode: status, httpVersion: nil, headerFields: nil)
            else { throw Failure("Invalid response") }
            client?.urlProtocol(self, didReceive: response, cacheStoragePolicy: .notAllowed)
            client?.urlProtocol(self, didLoad: data)
            client?.urlProtocolDidFinishLoading(self)
        } catch {
            client?.urlProtocol(self, didFailWithError: error)
        }
    }
}

@main
private struct NativeFlow {
    static func expectRejection(_ player: SBService, _ action: String, _ payload: [String: Any],
                                containing reason: String) async throws {
        do {
            _ = try await player.action(action, payload)
            throw Failure("Unexpected success for " + action)
        } catch SBServiceError.message(let message) {
            try check(message.contains(reason), "Unexpected rejection for " + action + " — " + message)
        }
    }

    static func player(_ name: String) async throws -> SBService {
        let config = URLSessionConfiguration.ephemeral
        config.protocolClasses = [PipeHTTP.self]
        let api = SBService(http: URLSession(configuration: config), store: NoPersistence())
        try await api.signIn(email: name + "@example.invalid", password: "TestOnly1")
        return api
    }

    static func market(_ bet: Bet) throws -> LocalMarket {
        guard let quantities = bet.quantities, let backing = bet.liquidity,
              let market = LocalMarket(quantities: quantities, backing: backing)
        else { throw Failure("Invalid market state") }
        return market
    }

    static func run() async throws {
        let host = try await player("host")
        let guest = try await player("guest")
        let owner = try await host.snapshot().profile
        let original = try await guest.snapshot().profile
        let friend = try await guest.action("update_profile", [
            "display_name": "Guest Player", "handle": "guest_player", "bio": "Game on",
            "avatar_color": original.avatar_color
        ]).profile
        try check(friend.handle == "guest_player" && friend.display_name == "Guest Player" &&
                  original.invite_code == friend.invite_code, "Profile update changed the invite or lost the username")
        guard let code = owner.invite_code else { throw Failure("Missing invitation code") }
        let request = try await guest.action("connect_friend", ["code": code])
        guard let pending = request.friendships.first, pending.status == "pending",
              pending.recipient_id == owner.id else { throw Failure("Missing friend request") }
        let accepted = try await host.action("respond_friend", ["id": pending.id, "accept": true])
        try check(accepted.friends.first?.id == friend.id, "Friendship was not accepted")

        let board = try await host.action("create_bet", [
            "title": "Will the home team win?", "category": "Everyday", "description": "",
            "stake": 5.13, "market_kind": "lmsr", "liquidity": 100.1, "accept_backing": true,
            "options": ["Yes", "No"], "option": "Yes", "friend_ids": [friend.id]
        ])
        guard let bet = board.bets.first, bet.stake == 5.13, bet.market_version == 1,
              let invited = try await guest.snapshot().bets.first, invited.id == bet.id,
              let buy = try market(invited).buy(1, budget: 15.2)
        else { throw Failure("Initial invitation or quote missing") }
        let purchase = buy.payload(id: bet.id, version: invited.market_version, request: UUID())
        let bought = try await guest.action("trade_market", purchase)
        let retried = try await guest.action("trade_market", purchase)
        try check(retried.market_trades == bought.market_trades && Set(retried.market_positions) == Set(bought.market_positions),
                  "Retrying a purchase changed the position")
        let stale = buy.payload(id: bet.id, version: invited.market_version, request: UUID())
        try await expectRejection(guest, "trade_market", stale, containing: "Prices changed")
        guard let updated = bought.bets.first, updated.market_version == 2,
              let held = bought.market_positions.first(where: { $0.user_id == friend.id })?.shares,
              abs(held - buy.shares) < 0.000002 else { throw Failure("Purchase differs from quote") }
        let half = floor((held * 1_000_000).rounded() / 2) / 1_000_000
        guard let sell = try market(updated).sell(1, shares: half, owned: held), sell.credits > 0
        else { throw Failure("Missing partial sale quote") }
        let sale = sell.payload(id: bet.id, version: updated.market_version, request: UUID())
        let sold = try await guest.action("trade_market", sale)
        try check(sold.market_trades.count == 3 && sold.market_trades.last?.amount == sell.credits,
                  "Sale differs from quote")

        let locked = try await host.action("lock_bet", ["id": bet.id])
        try check(locked.bets.first?.status == "locked", "Lock failed")
        guard let lockedVersion = locked.bets.first?.market_version else { throw Failure("Missing locked market") }
        let late = buy.payload(id: bet.id, version: lockedVersion, request: UUID())
        try await expectRejection(guest, "trade_market", late, containing: "locked")
        let proposed = try await host.action("propose_result", ["id": bet.id, "outcome": "No"])
        try check(proposed.bets.first?.status == "proposed", "Result proposal failed")
        let disputed = try await guest.action("vote_result", [
            "id": bet.id, "approve": false, "note": "Check the final score"
        ])
        try check(disputed.bets.first?.status == "locked" && disputed.obligations.isEmpty,
                  "Disputing a result should leave picks locked without an IOU")
        _ = try await host.action("propose_result", ["id": bet.id, "outcome": "Yes"])
        let resolved = try await guest.action("vote_result", ["id": bet.id, "approve": true])
        guard resolved.bets.first?.status == "resolved", resolved.obligations.count == 1,
              let debt = resolved.obligations.first, debt.debtor_id == friend.id, debt.creditor_id == owner.id,
              debt.remaining > 0, (debt.remaining * 100).rounded() == ((buy.credits - sell.credits) * 100).rounded()
        else { throw Failure("Unexpected IOU after confirmation") }

        let payment: [String: Any] = [
            "creditor_id": owner.id, "amount": debt.remaining, "method": "Other", "note": "Covered lunch"
        ]
        let sent = try await guest.action("send_settlement", payment)
        guard let note = sent.settlements.first, note.status == "pending",
              sent.obligations.first?.remaining == debt.remaining else { throw Failure("Incorrect pending balance") }
        try await expectRejection(guest, "send_settlement", payment, containing: "pending")
        try await expectRejection(guest, "respond_settlement", ["id": note.id, "accept": true],
                                  containing: "Only the recipient")
        let declined = try await host.action("respond_settlement", ["id": note.id, "accept": false])
        try check(declined.settlements.first?.status == "declined" && declined.obligations.first?.remaining == debt.remaining,
                  "Declining a note should leave the original IOU intact")
        let resent = try await guest.action("send_settlement", payment)
        guard let retry = resent.settlements.first(where: { $0.status == "pending" }), retry.id != note.id
        else { throw Failure("Could not send another note after a decline") }
        let received = try await host.action("respond_settlement", ["id": retry.id, "accept": true])
        try await expectRejection(host, "respond_settlement", ["id": retry.id, "accept": true],
                                  containing: "already been answered")
        for state in [received, try await guest.snapshot()] {
            try check(state.settlements.contains { $0.id == retry.id && $0.status == "accepted" }
                      && state.obligations.first?.remaining == 0,
                      "Balances did not settle for both players")
        }
    }

    static func main() async {
        do { try await run() }
        catch {
            FileHandle.standardError.write(Data("Native test failed: \(error)\n".utf8))
            exit(1)
        }
    }
}
