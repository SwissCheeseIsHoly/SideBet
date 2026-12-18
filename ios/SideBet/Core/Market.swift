import Foundation

/// Estimates only. Supabase checks the version and recalculates before accepting a trade.
struct LocalMarket {
    private static let scale = 1_000_000.0
    private static let maxQuantity = 1_000_000_000.0
    let quantities: [Double]
    private let backing: Double
    private let curve: Double

    init?(quantities: [Double], backing: Double) {
        guard (2...8).contains(quantities.count), (10...1_000_000).contains(backing),
              Self.roundsExactly(backing, scale: 100),
              quantities.allSatisfy({ (0...Self.maxQuantity).contains($0) && Self.roundsExactly($0, scale: Self.scale) })
        else { return nil }
        self.quantities = quantities
        self.backing = backing
        curve = backing / log(Double(quantities.count))
    }

    private static func roundsExactly(_ value: Double, scale: Double) -> Bool {
        (value * scale).rounded() / scale == value
    }

    /// Accept a decimal comma from the phone keyboard, never grouping or exponents.
    static func credits(_ text: String, minimum: Double = 0.01) -> Double? {
        let value = text.replacingOccurrences(of: ",", with: ".")
        guard value.range(of: #"^(?:[0-9]+(?:\.[0-9]{0,2})?|\.[0-9]{1,2})$"#,
                          options: .regularExpression) != nil,
              let number = Double(value), (minimum...1_000_000).contains(number) else { return nil }
        return number
    }

    var prices: [Double] {
        let peak = quantities.max() ?? 0
        let weights = quantities.map { exp(($0 - peak) / curve) }
        let sum = weights.reduce(0, +)
        return weights.map { $0 / sum }
    }

    /// Compute the change in log cost around the largest quantity, including very skewed groups.
    private func cost(from q: [Double], index: Int, shares: Double) -> Double {
        let peak = q.max() ?? 0
        let rise = max(0, shares - (peak - q[index]))
        let total = q.reduce(0.0) { $0 + exp(($1 - peak) / curve) }
        if shares < curve / 2 {
            let price = exp((q[index] - peak) / curve) / total
            return curve * log1p(price * expm1(shares / curve))
        }
        var next = 0.0
        for i in q.indices {
            let delta = i == index ? shares : 0
            next += exp((q[i] - peak + delta - rise) / curve)
        }
        return max(0, rise + curve * log(next / total))
    }

    struct Quote {
        let index: Int
        let budget: Double?
        let shares: Double
        let credits: Double

        func payload(id: String, version: Int, request: UUID) -> [String: Any] {
            var body: [String: Any] = [
                "id": id, "expected_version": version,
                "request_id": request.uuidString, "option_index": index
            ]
            if let budget {
                body["side"] = "buy"
                body["budget"] = budget
                // Allow a single microshare of rounding difference with Postgres numeric.
                body["min_shares"] = max(1, (shares * scale).rounded() - 1) / scale
            } else {
                body["side"] = "sell"
                body["shares"] = shares
                body["min_proceeds"] = credits
            }
            return body
        }
    }

    func buy(_ index: Int, budget: Double) -> Quote? {
        guard quantities.indices.contains(index), (0.01...1_000_000).contains(budget),
              Self.roundsExactly(budget, scale: 100) else { return nil }
        let scale = Self.scale
        let peak = quantities.max() ?? 0
        let limit = min(Self.maxQuantity, peak + budget + backing)
        var upper = Int(ceil((limit - quantities[index]) * scale))
        var lower = 0
        func cents(_ units: Int) -> Double {
            max(1, ceil(100 * cost(from: quantities, index: index, shares: Double(units) / scale)))
        }
        while lower < upper {
            let mid = lower + (upper - lower + 1) / 2
            if cents(mid) <= (budget * 100).rounded() {
                lower = mid
            } else {
                upper = mid - 1
            }
        }
        guard lower > 0 else { return nil }
        return Quote(index: index, budget: budget, shares: Double(lower) / scale, credits: cents(lower) / 100)
    }

    func sell(_ index: Int, shares: Double, owned: Double) -> Quote? {
        guard quantities.indices.contains(index), shares > 0, shares <= owned, owned <= quantities[index],
              Self.roundsExactly(shares, scale: Self.scale) else { return nil }
        var remaining = quantities
        remaining[index] = ((remaining[index] - shares) * Self.scale).rounded() / Self.scale
        let proceeds = floor(cost(from: remaining, index: index, shares: shares) * 100) / 100
        return Quote(index: index, budget: nil, shares: shares, credits: proceeds)
    }

    static func payout(shares: Double) -> Double {
        floor((shares * scale).rounded() / 10_000) / 100
    }
}
