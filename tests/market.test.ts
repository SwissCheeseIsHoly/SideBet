import { expect, it } from "vitest";
import {
  marketPrices,
  fromShareUnits,
  quoteBuy,
  quoteSell,
  settleMarket,
  toShareUnits,
  type MarketPosition,
} from "../src/market";

const empty = { quantities: [0, 0], subsidy: 100 };

it("starts each group evenly and lets later buyers boost a previous buyer's cash-out", () => {
  const prices = marketPrices(empty);
  expect(prices).toEqual([0.5, 0.5]);
  const first = quoteBuy({ ...empty, optionIndex: 0, budget: 100 });
  const second = quoteBuy({
    ...empty,
    quantities: [first.shares, 0],
    optionIndex: 0,
    budget: 100,
  });
  expect(first.pricesAfter[0]).toBeGreaterThan(0.5);
  expect(second.pricesAfter[0]).toBeGreaterThan(first.pricesAfter[0]);
  expect(second.shares).toBeLessThan(first.shares);
  const sale = quoteSell({
    ...empty,
    quantities: [fromShareUnits(first.shareUnits + second.shareUnits), 0],
    optionIndex: 0,
    shares: first.shares,
    ownedShares: first.shares,
  });
  expect(sale.proceeds).toBeGreaterThan(first.cost);
  expect(sale.pricesAfter[0]).toBeLessThan(second.pricesAfter[0]);
  expect(marketPrices(empty)).toEqual(prices);
});

it("prices a one-cent catch-up trade against an extremely skewed leader", () => {
  const quote = quoteBuy({
    quantities: [999_000_000, 0],
    subsidy: 10,
    optionIndex: 1,
    budget: 0.01,
  });
  expect(quote.costCents).toBe(1);
  expect(quote.shares).toBeGreaterThan(998_999_000);
  expect(quote.pricesAfter[1]).toBeGreaterThan(0);
  expect(quote.pricesAfter[0] + quote.pricesAfter[1]).toBeCloseTo(1, 10);
});

it("caps quantities and returns unused credits when a budget cannot be filled", () => {
  const top = { quantities: [999_999_999.75, 0], subsidy: 10 };
  const quote = quoteBuy({ ...top, optionIndex: 0, budget: 3 });
  expect(quote.shares).toBe(0.25);
  expect(quote.cost + quote.unusedBudget).toBe(3);
  expect(() =>
    quoteBuy({
      ...top,
      quantities: [1_000_000_000, 0],
      optionIndex: 0,
      budget: 1,
    }),
  ).toThrow();
});

it("does not accept fractional cents, invalid holdings or unsupported states", () => {
  for (const budget of [0, 0.001, 1.2345, -1, NaN, Infinity, 1_000_001])
    expect(() => quoteBuy({ ...empty, optionIndex: 0, budget })).toThrow();
  for (const quantities of [
    [1],
    Array(9).fill(0),
    Array(2),
    [0, -1],
    [NaN, 2],
    [0, 0.0000001],
  ])
    expect(() => marketPrices({ ...empty, quantities })).toThrow();
  for (const shares of [0, 0.0000001, NaN, 2, -1])
    expect(() =>
      quoteSell({
        ...empty,
        quantities: [5, 0],
        optionIndex: 0,
        ownedShares: 1,
        shares,
      }),
    ).toThrow();
  for (const subsidy of [9.99, 100.001, 1_000_001, NaN])
    expect(() => marketPrices({ ...empty, subsidy })).toThrow();
});

it("cannot gain a cent by splitting an immediate round trip", () => {
  for (const subsidy of [10, 100, 1_000_000]) {
    for (const quantities of [
      [0, 0],
      [1.234, 5.2, 2.02],
      [0, 999_000_000],
      [899_000_000, 0],
    ]) {
      for (const budget of [0.01, 1, 10, 12.34, 1_000_000]) {
        const state = { subsidy, quantities, optionIndex: 0 };
        const buy = quoteBuy({ ...state, budget });
        const current = [...quantities];
        current[0] = fromShareUnits(toShareUnits(current[0]) + buy.shareUnits);
        const sell = quoteSell({
          ...state,
          quantities: current,
          shares: buy.shares,
          ownedShares: buy.shares,
        });
        expect(sell.proceedsCents).toBeLessThanOrEqual(buy.costCents);
        const partial = quoteSell({
          ...state,
          quantities: current,
          shares: fromShareUnits(Math.floor(buy.shareUnits / 2)),
          ownedShares: buy.shares,
        });
        current[0] = fromShareUnits(
          toShareUnits(current[0]) - partial.shareUnits,
        );
        const left = fromShareUnits(buy.shareUnits - partial.shareUnits);
        const full = quoteSell({
          ...state,
          quantities: current,
          shares: left,
          ownedShares: left,
        });
        expect(partial.proceedsCents + full.proceedsCents).toBeLessThanOrEqual(
          buy.costCents,
        );
      }
    }
  }
});

it("settles sold shares and rounds each winning share payout down before netting", () => {
  const result = settleMarket({
    positions: [
      { userId: "buyer", shareUnits: [12_349_999, 0], netCostCents: 500 },
      { userId: "seller", shareUnits: [0, 0], netCostCents: -24 },
      { userId: "loser", shareUnits: [0, 10_000_000], netCostCents: 600 },
    ],
    winningOption: 0,
    optionCount: 2,
    subsidy: 10,
  });
  expect(result.traders.map((t) => t.profitCents)).toEqual([734, 24, -600]);
  expect(result.sponsorProfitCents).toBe(-158);
  expect(() =>
    settleMarket({
      positions: [
        { userId: "fake", shareUnits: [200_000_000, 0], netCostCents: 1 },
      ],
      winningOption: 0,
      optionCount: 2,
      subsidy: 10,
    }),
  ).toThrow(/backing/);
});

it("conserves credits within the host cap for every outcome after 1,800 mixed buys and sells", () => {
  let seed = 52378;
  function random(upper: number) {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return Math.floor((seed / 2 ** 32) * upper);
  }
  for (const optionCount of [2, 3, 8])
    for (const subsidy of [10, 157.3, 1_000_000]) {
      const positions: (MarketPosition & { shareUnits: number[] })[] =
        Array.from({ length: 6 }, (_, i) => ({
          userId: String(i),
          shareUnits: Array(optionCount).fill(0),
          netCostCents: 0,
        }));
      const quantities = Array<number>(optionCount).fill(0);
      for (let step = 0; step < 200; step++) {
        const optionIndex = random(optionCount);
        const actor = positions[random(positions.length)];
        const state = { subsidy, quantities, optionIndex };
        const owned = actor.shareUnits[optionIndex];
        if (owned > 0 && random(3) !== 0) {
          const sale = quoteSell({
            ...state,
            ownedShares: fromShareUnits(owned),
            shares: fromShareUnits(random(2) ? owned : 1 + random(owned)),
          });
          actor.shareUnits[optionIndex] -= sale.shareUnits;
          actor.netCostCents -= sale.proceedsCents;
        } else {
          const budgetCents = 1 + random(100_000);
          const buy = quoteBuy({ ...state, budget: budgetCents / 100 });
          expect(buy.costCents).toBeLessThanOrEqual(budgetCents);
          actor.shareUnits[optionIndex] += buy.shareUnits;
          actor.netCostCents += buy.costCents;
        }
        quantities[optionIndex] = fromShareUnits(
          positions.reduce((sum, p) => sum + p.shareUnits[optionIndex], 0),
        );
        for (
          let winningOption = 0;
          winningOption < optionCount;
          winningOption++
        ) {
          const result = settleMarket({
            positions,
            subsidy,
            optionCount,
            winningOption,
          });
          expect(result.sponsorProfitCents).toBeGreaterThanOrEqual(
            -Math.round(subsidy * 100),
          );
          expect(
            result.traders.reduce(
              (sum, t) => sum + t.profitCents,
              result.sponsorProfitCents,
            ),
          ).toBe(0);
        }
      }
    }
});
