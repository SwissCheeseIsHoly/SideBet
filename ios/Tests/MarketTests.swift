import Foundation
import Testing
@testable import SideBetCore

@Test func eachGroupPricesItsOwnTrades() throws {
    let initial = try #require(LocalMarket(quantities: [0, 0], backing: 100))
    let early = try #require(initial.buy(0, budget: 100))
    let next = try #require(LocalMarket(quantities: [early.shares, 0], backing: 100))
    let later = try #require(next.buy(0, budget: 100))
    let both = try #require(LocalMarket(quantities: [early.shares + later.shares, 0], backing: 100))
    let exit = try #require(both.sell(0, shares: early.shares, owned: early.shares))
    #expect(early.shares == 158.49625)
    #expect(early.shares > later.shares)
    #expect(exit.credits == 126.30)
    #expect(next.prices[0] < both.prices[0])
    #expect(initial.prices == [0.5, 0.5])
    #expect(LocalMarket.payout(shares: early.shares) == 158.49)
}

@Test func quotesCarryLimitsVersionAndRetryIdentity() throws {
    let group = try #require(LocalMarket(quantities: [15, 20, 5], backing: 50))
    let buy = try #require(group.buy(2, budget: 2.50))
    let id = UUID()
    let ticket = buy.payload(id: "private", version: 5, request: id)
    #expect(ticket["side"] as? String == "buy")
    #expect(ticket["budget"] as? Double == 2.50)
    #expect(ticket["option_index"] as? Int == 2)
    #expect(ticket["expected_version"] as? Int == 5)
    #expect(ticket["request_id"] as? String == id.uuidString)
    #expect((ticket["min_shares"] as? Double ?? 0) > 0)
    let sell = try #require(group.sell(1, shares: 5, owned: 10))
    let sale = sell.payload(id: "private", version: 5, request: UUID())
    #expect(sale["side"] as? String == "sell")
    #expect(sale["shares"] as? Double == 5)
    #expect(sale["min_proceeds"] as? Double == sell.credits)
    #expect(JSONSerialization.isValidJSONObject(ticket))
    #expect(JSONSerialization.isValidJSONObject(sale))
}

@Test func rejectsInvalidAmountsAndHandlesSkew() throws {
    #expect(LocalMarket.credits("10,05") == 10.05)
    #expect(LocalMarket.credits(".01") == 0.01)
    for value in ["", "0", "-5", "1e3", "1.0001", "1,000", "1000001"] {
        #expect(LocalMarket.credits(value) == nil)
    }
    #expect(LocalMarket(quantities: [0], backing: 10) == nil)
    #expect(LocalMarket(quantities: [0, 0], backing: 9.99) == nil)
    let group = try #require(LocalMarket(quantities: [999_000_000, 0], backing: 10))
    #expect(group.buy(3, budget: 5) == nil)
    #expect(group.buy(1, budget: .infinity) == nil)
    #expect(group.sell(0, shares: 0.1, owned: 0.01) == nil)
    let tiny = try #require(group.buy(1, budget: 0.01))
    #expect(tiny.credits == 0.01)
    #expect(tiny.shares > 998_999_000)
}

@Test func splittingAnImmediateCashOutDoesNotGenerateCredits() throws {
    func roundedShares(_ count: Double) -> Double { (count * 1e6).rounded() / 1e6 }
    for backing in [10.0, 100, 1_000_000] {
        for initial in [[0.0, 0], [1.234, 5.2, 2.02], [0, 999_000_000], [899_000_000, 0]] {
            for budget in [0.01, 1.0, 10, 12.34, 1_000_000] {
                let market = try #require(LocalMarket(quantities: initial, backing: backing))
                let buy = try #require(market.buy(0, budget: budget))
                var q = initial
                q[0] = roundedShares(q[0] + buy.shares)
                let after = try #require(LocalMarket(quantities: q, backing: backing))
                let full = try #require(after.sell(0, shares: buy.shares, owned: buy.shares))
                #expect(full.credits <= buy.credits)
                let half = floor((buy.shares * 1e6).rounded() / 2) / 1e6
                let first = try #require(after.sell(0, shares: half, owned: buy.shares))
                q[0] = roundedShares(q[0] - half)
                let later = try #require(LocalMarket(quantities: q, backing: backing))
                let left = roundedShares(buy.shares - half)
                let final = try #require(later.sell(0, shares: left, owned: left))
                #expect(((first.credits + final.credits) * 100).rounded() <= (buy.credits * 100).rounded())
            }
        }
    }
}
