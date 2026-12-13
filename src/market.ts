// Each private bet has independent quantities and a creator-backed LMSR.
// Clients estimate quotes. The shared database reprices before accepting.
export const SHARE_SCALE = 1_000_000;
export const MAX_OUTCOME_SHARES = 1_000_000_000;
export const MIN_MARKET_FUNDING = 10;
export const MAX_MARKET_FUNDING = 1_000_000;
export const MIN_MARKET_BUDGET = 0.01;
export const MAX_MARKET_BUDGET = 1_000_000;

export interface MarketState {
  quantities: readonly number[];
  /** Agreed backing limit B, not the log cost curve parameter b. */
  subsidy: number;
}

export function toShareUnits(value: number) {
  if (
    !Number.isFinite(value) ||
    value < 0 ||
    value > MAX_OUTCOME_SHARES ||
    Number(value.toFixed(6)) !== value
  )
    throw new Error("Use at most six decimal places for shares.");
  return Math.round(value * SHARE_SCALE);
}

export function fromShareUnits(units: number) {
  if (
    !Number.isSafeInteger(units) ||
    units < 0 ||
    units > SHARE_SCALE * MAX_OUTCOME_SHARES
  )
    throw new Error("Share amount is out of range.");
  return units / SHARE_SCALE;
}

function validCredits(value: number, min: number, max: number) {
  return (
    Number.isFinite(value) &&
    value >= min &&
    value <= max &&
    Number(value.toFixed(2)) === value
  );
}

function curve({ quantities, subsidy }: MarketState) {
  if (!validCredits(subsidy, MIN_MARKET_FUNDING, MAX_MARKET_FUNDING))
    throw new Error("Set a host backing limit of 10 to 1,000,000 credits.");
  if (quantities.length < 2 || quantities.length > 8)
    throw new Error("A bet needs 2 to 8 possible outcomes.");
  for (const quantity of quantities) toShareUnits(quantity);
  return subsidy / Math.log(quantities.length);
}

function checkIndex(index: number, count: number) {
  if (!Number.isInteger(index) || index < 0 || index >= count)
    throw new Error("Pick an outcome.");
}

export function marketPrices(state: MarketState) {
  const b = curve(state);
  const maximum = Math.max(...state.quantities);
  const weights = state.quantities.map((q) => Math.exp((q - maximum) / b));
  const sum = weights.reduce((a, v) => a + v, 0);
  return weights.map((w) => w / sum);
}

// Cost = change in b * log(sum(exp(q / b))). Center both evaluations at
// their largest holding so buying a cheap side cannot overflow exp().
function forwardCost(
  quantities: readonly number[],
  b: number,
  index: number,
  shares: number,
) {
  const max = Math.max(...quantities);
  const rise = Math.max(0, shares - (max - quantities[index]));
  const total = quantities.reduce((a, q) => a + Math.exp((q - max) / b), 0);
  if (shares < b / 2) {
    const p = Math.exp((quantities[index] - max) / b) / total;
    return b * Math.log1p(p * Math.expm1(shares / b));
  }
  const next = quantities.reduce(
    (a, q, i) =>
      a + Math.exp((q - max + (i === index ? shares : 0) - rise) / b),
    0,
  );
  return Math.max(0, rise + b * Math.log(next / total));
}

function updated(state: MarketState, index: number, change: number) {
  const quantities = [...state.quantities];
  quantities[index] = fromShareUnits(toShareUnits(quantities[index]) + change);
  return { quantities, subsidy: state.subsidy };
}

export function quoteBuy(
  input: MarketState & { optionIndex: number; budget: number },
) {
  const b = curve(input);
  const { quantities, optionIndex: i, budget, subsidy } = input;
  checkIndex(i, quantities.length);
  if (!validCredits(budget, MIN_MARKET_BUDGET, MAX_MARKET_BUDGET))
    throw new Error(
      "Enter 0.01 to 1,000,000 credits, with up to two decimal places.",
    );
  const budgetCents = Math.round(budget * 100);
  const centCost = (units: number) =>
    Math.max(
      1,
      Math.ceil(forwardCost(quantities, b, i, units / SHARE_SCALE) * 100),
    );
  // A heavily discounted outcome can buy enough to catch up to the leader.
  let low = 0;
  let high = Math.min(
    MAX_OUTCOME_SHARES * SHARE_SCALE - toShareUnits(quantities[i]),
    Math.ceil(
      (Math.max(...quantities) - quantities[i] + budget + subsidy) *
        SHARE_SCALE,
    ),
  );
  while (low < high) {
    const mid = low + Math.ceil((high - low) / 2);
    if (centCost(mid) <= budgetCents) low = mid;
    else high = mid - 1;
  }
  if (!low) throw new Error("No more shares available for this outcome.");
  const costCents = centCost(low);
  return {
    shareUnits: low,
    shares: fromShareUnits(low),
    costCents,
    cost: costCents / 100,
    unusedBudget: (budgetCents - costCents) / 100,
    pricesBefore: marketPrices(input),
    pricesAfter: marketPrices(updated(input, i, low)),
  };
}

export function quoteSell(
  input: MarketState & {
    optionIndex: number;
    shares: number;
    ownedShares: number;
  },
) {
  const b = curve(input);
  const { quantities, optionIndex: i, shares, ownedShares } = input;
  checkIndex(i, quantities.length);
  const units = toShareUnits(shares);
  if (!units) throw new Error("Enter a positive number of shares.");
  if (units > toShareUnits(ownedShares) || ownedShares > quantities[i])
    throw new Error("You can only sell shares you own.");
  const after = updated(input, i, -units);
  // Reverse the corresponding buy with identical arguments, rounding down.
  const proceedsCents = Math.floor(
    forwardCost(after.quantities, b, i, shares) * 100,
  );
  return {
    shares,
    shareUnits: units,
    proceedsCents,
    proceeds: proceedsCents / 100,
    pricesBefore: marketPrices(input),
    pricesAfter: marketPrices(after),
  };
}

export interface MarketPosition {
  userId: string;
  shareUnits: readonly number[];
  netCostCents: number;
}

export function settleMarket(input: {
  positions: readonly MarketPosition[];
  subsidy: number;
  optionCount: number;
  winningOption: number;
}) {
  const { positions, subsidy, optionCount, winningOption } = input;
  if (!Number.isInteger(optionCount) || optionCount < 2 || optionCount > 8)
    throw new Error("Invalid outcome count.");
  const totals = Array<number>(optionCount).fill(0);
  curve({ quantities: totals, subsidy });
  checkIndex(winningOption, optionCount);
  const seen = new Set<string>();
  let sponsorProfitCents = 0;
  const traders = positions.map(({ userId, shareUnits, netCostCents }) => {
    if (
      !userId ||
      seen.has(userId) ||
      !Number.isSafeInteger(netCostCents) ||
      shareUnits.length !== optionCount
    )
      throw new Error("Invalid trader ledger.");
    seen.add(userId);
    for (let j = 0; j < optionCount; j++) {
      fromShareUnits(shareUnits[j]);
      totals[j] += shareUnits[j];
      fromShareUnits(totals[j]);
    }
    const payoutCents = Math.floor(
      shareUnits[winningOption] / (SHARE_SCALE / 100),
    );
    const profitCents = payoutCents - netCostCents;
    sponsorProfitCents -= profitCents;
    if (
      !Number.isSafeInteger(sponsorProfitCents) ||
      !Number.isSafeInteger(profitCents)
    )
      throw new Error("The ledger exceeds the supported credit range.");
    return { userId, payoutCents, profitCents };
  });
  if (sponsorProfitCents < -Math.round(subsidy * 100))
    throw new Error("The result would exceed the agreed host backing limit.");
  return { traders, sponsorProfitCents };
}
