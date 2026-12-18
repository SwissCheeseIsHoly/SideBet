import Foundation

// Match sb_snapshot() directly so a website and phone can share the same bets.
// Timestamps stay as ISO strings, including PostgreSQL’s optional fractional seconds.
struct Profile: Codable, Identifiable, Hashable, Sendable {
    let id: String
    let display_name: String
    let handle: String
    let bio: String
    let avatar_color: String
    let invite_code: String?  // Only returned for the current player.
}

struct Friendship: Codable, Identifiable, Hashable, Sendable {
    let id: String
    let sender_id: String
    let recipient_id: String
    let status: String
    let created_at: String
}

struct Bet: Codable, Identifiable, Hashable, Sendable {
    let id: String
    let creator_id: String
    let title: String
    let description: String
    let category: String
    let stake: Double
    let deadline: String?
    let market_kind: String
    let liquidity: Double?
    let quantities: [Double]?
    let market_version: Int
    let status: String
    let options: [String]
    let outcome: String?
    let resolution_note: String
    let created_at: String
}

struct Participant: Codable, Hashable, Sendable {
    let bet_id: String
    let user_id: String
    let option: String?
    let status: String
}

struct Vote: Codable, Hashable, Sendable {
    let bet_id: String
    let user_id: String
    let approved: Bool
}

struct Obligation: Codable, Identifiable, Hashable, Sendable {
    let id: String
    let bet_id: String
    let debtor_id: String
    let creditor_id: String
    let amount: Double
    let remaining: Double
    let created_at: String
}

struct Settlement: Codable, Identifiable, Hashable, Sendable {
    let id: String
    let debtor_id: String
    let creditor_id: String
    let amount: Double
    let method: String
    let note: String
    let status: String
    let created_at: String
}

struct Comment: Codable, Identifiable, Hashable, Sendable {
    let id: String
    let bet_id: String
    let user_id: String
    let body: String
    let created_at: String
}

struct MarketHolding: Codable, Hashable, Sendable {
    let bet_id: String
    let user_id: String
    let option_index: Int
    let shares: Double
}

struct MarketAccount: Codable, Hashable, Sendable {
    let bet_id: String
    let user_id: String
    let net_spent: Double
}

struct MarketTrade: Codable, Identifiable, Hashable, Sendable {
    let id: String
    let bet_id: String
    let user_id: String
    let option_index: Int
    let shares: Double
    let side: String
    let budget: Double?
    let market_version: Int
    let amount: Double
    let created_at: String
}

struct Snapshot: Codable, Sendable {
    let is_admin: Bool
    let suspended: Bool
    let profile: Profile
    let profiles: [Profile]
    let friendships: [Friendship]
    let bets: [Bet]
    let participants: [Participant]
    let votes: [Vote]
    let obligations: [Obligation]
    let settlements: [Settlement]
    let comments: [Comment]
    let market_positions: [MarketHolding]
    let market_accounts: [MarketAccount]
    let market_trades: [MarketTrade]
}
