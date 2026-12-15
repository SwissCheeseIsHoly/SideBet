import Foundation
import Testing
@testable import SideBetCore

struct BoardTests {
    private let now = Date(timeIntervalSince1970: 1_767_225_600) // 2026-01-01 UTC

    private func bet(_ id: String, _ status: String = "open", deadline: String? = nil) -> Bet {
        Bet(id: id, creator_id: "host", title: "Bet \(id)", description: "",
            category: "Everyday", stake: 10, deadline: deadline, market_kind: "fixed",
            liquidity: nil, quantities: nil, market_version: 0, status: status,
            options: ["Yes", "No"], outcome: nil, resolution_note: "", created_at: id)
    }

    private func board(_ bets: [Bet], _ picks: [String: String], approved: [String] = []) -> Snapshot {
        let me = Profile(id: "me", display_name: "Alex", handle: "alex", bio: "", avatar_color: "#ff0000", invite_code: nil)
        let host = Profile(id: "host", display_name: "Mia", handle: "mia", bio: "", avatar_color: "#ff0000", invite_code: nil)
        return Snapshot(is_admin: false, suspended: false, profile: me, profiles: [me,host],
          friendships: [
            Friendship(id: "1", sender_id: "host", recipient_id: "me", status: "accepted", created_at: ""),
            Friendship(id: "2", sender_id: "me", recipient_id: "other", status: "pending", created_at: ""),
            Friendship(id: "3", sender_id: "third", recipient_id: "me", status: "pending", created_at: "")
          ], bets: bets,
          participants: picks.map { Participant(bet_id: $0.key, user_id: "me", option: nil, status: $0.value) }
            + bets.map { Participant(bet_id: $0.id, user_id: "host", option: "Yes", status: "joined") },
          votes: approved.map { Vote(bet_id: $0, user_id: "me", approved: true) },
          obligations: [], settlements: [], comments: [], market_positions: [], market_accounts: [], market_trades: [])
    }

    @Test func handlesPostgresTimestampsAndExactLockBoundary() throws {
        let scheduled = bet("1", deadline: "2026-01-01T00:00:00+00:00")
        let after = bet("2", deadline: "2026-01-01T00:00:00.123456+00:00")
        let state = board([scheduled,after], ["1":"joined","2":"joined"])
        #expect(scheduled.lockDate == now)
        let fractional = try #require(after.lockDate)
        #expect(abs(fractional.timeIntervalSince(now) - 0.123456) < 0.001)
        #expect(state.betStatus(scheduled, now: now).text == "Result due")
        #expect(state.betStatus(after, now: now).text == "Open")
        #expect(bet("3").lockDate == nil)
    }

    @Test func reviewsAndInvitesComeFirstAndDeclinesLeaveActiveBoard() {
        let bets = [bet("1"), bet("2","proposed"), bet("3","proposed"), bet("4"),
                    bet("5","resolved"), bet("6","cancelled"), bet("7")]
        let state = board(bets, ["1":"invited","2":"joined","3":"joined","4":"joined","7":"declined"],
                          approved:["3"])
        #expect(state.board(past: false, now: now).map(\.id) == ["2","1","4","3"])
        #expect(state.board(past: true, now: now).map(\.id) == ["7","6","5"])
        #expect(state.betStatus(bets[6], now: now).text == "Declined")
    }

    @Test func requestsIgnoreOutgoingAndOnlyAcceptedFriendsAreInvitable() {
        let state = board([], [:])
        #expect(state.requests == 1)
        #expect(state.friends.map(\.id) == ["host"])
    }
}
