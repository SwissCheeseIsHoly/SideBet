import Foundation

extension Snapshot {
    var friends: [Profile] {
        let ids = Set(friendships.filter { $0.status == "accepted" }.map {
            $0.sender_id == profile.id ? $0.recipient_id : $0.sender_id
        })
        return profiles.filter { ids.contains($0.id) && $0.id != profile.id }.sorted {
            $0.display_name.localizedCaseInsensitiveCompare($1.display_name) == .orderedAscending
        }
    }

    var requests: Int {
        friendships.filter { $0.status == "pending" && $0.recipient_id == profile.id }.count
        + settlements.filter { $0.status == "pending" && $0.creditor_id == profile.id }.count
    }

    func betStatus(_ bet: Bet, now: Date) -> (text: String, attention: Bool) {
        let mine = participants.first { $0.bet_id == bet.id && $0.user_id == profile.id }
        if mine?.status == "declined" { return ("Declined", false) }
        switch bet.status {
        case "resolved": return (bet.outcome ?? "Settled", false)
        case "cancelled": return ("Cancelled", false)
        case "proposed":
            let voted = votes.contains { $0.bet_id == bet.id && $0.user_id == profile.id && $0.approved }
            return mine?.status == "joined" && !voted ? ("Review result", true) : ("Under review", false)
        default:
            if bet.status == "locked" || (bet.lockDate.map { $0 <= now } ?? false) {
                return mine?.status == "joined" ? ("Result due", true) : ("Locked", false)
            }
            if mine?.status == "invited" { return ("Your invite", true) }
            return (bet.creator_id == profile.id ? "Hosting" : "Open", false)
        }
    }

    func board(past: Bool, now: Date) -> [Bet] {
        let visible = bets.filter { bet in
            let finished = ["resolved", "cancelled"].contains(bet.status)
            let declined = participants.contains { $0.user_id == profile.id && $0.bet_id == bet.id && $0.status == "declined" }
            return past == (finished || declined)
        }
        return visible.sorted { lhs, rhs in
            let a = betStatus(lhs, now: now).attention
            let b = betStatus(rhs, now: now).attention
            if !past && a != b { return a }
            return lhs.created_at > rhs.created_at
        }
    }
}

extension Bet {
    var lockDate: Date? {
        guard let deadline else { return nil }
        return (try? Date(deadline, strategy: Date.ISO8601FormatStyle(includingFractionalSeconds: true)))
            ?? (try? Date(deadline, strategy: .iso8601))
    }
}
