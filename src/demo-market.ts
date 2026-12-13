import {
  fromShareUnits,
  quoteBuy,
  quoteSell,
  settleMarket,
  toShareUnits,
} from "./market";
import type { Bet, Snapshot } from "./types";

export function tradeDemoMarket(
  snapshot: Snapshot,
  bet: Bet,
  actor: string,
  payload: Record<string, unknown>,
) {
  const positions = (snapshot.market_positions ??= []);
  const accounts = (snapshot.market_accounts ??= []);
  const trades = (snapshot.market_trades ??= []);
  const {
    request_id: request,
    option_index: optionIndex,
    side,
    expected_version: version,
  } = payload;
  if (
    typeof request !== "string" ||
    !request ||
    typeof optionIndex !== "number" ||
    typeof version !== "number"
  )
    throw new Error("Review the trade before confirming.");
  const previous = trades.find((t) => t.id === request && t.user_id === actor);
  if (previous) {
    if (
      previous.bet_id !== bet.id ||
      previous.side !== side ||
      previous.option_index !== optionIndex ||
      previous.market_version !== version + 1 ||
      (side === "buy"
        ? previous.budget !== payload.budget
        : previous.shares !== payload.shares)
    )
      throw new Error("This trade request was already used.");
    return;
  }
  const participant = snapshot.participants.find(
    (p) => p.bet_id === bet.id && p.user_id === actor,
  );
  if (!participant) throw new Error("Only invited friends can trade here.");
  if (bet.market_kind !== "lmsr" || !bet.quantities || !bet.liquidity)
    throw new Error("This bet uses fixed stakes.");
  if (
    bet.status !== "open" ||
    (bet.deadline && new Date(bet.deadline).getTime() <= Date.now())
  )
    throw new Error("Trading is locked for this bet.");
  if (version !== bet.market_version)
    throw new Error("Prices changed. Review a fresh quote and try again.");
  const state = {
    quantities: bet.quantities,
    subsidy: bet.liquidity,
    optionIndex,
  };
  let position = positions.find(
    (p) =>
      p.bet_id === bet.id &&
      p.user_id === actor &&
      p.option_index === optionIndex,
  );
  let account = accounts.find(
    (a) => a.bet_id === bet.id && a.user_id === actor,
  );
  let shares: number, amount: number, delta: number, budget: number | undefined;
  if (side === "buy" && typeof payload.budget === "number") {
    budget = payload.budget;
    const quote = quoteBuy({ ...state, budget });
    if (quote.shares < Number(payload.min_shares ?? 0))
      throw new Error("Prices changed. Review your trade.");
    shares = quote.shares;
    amount = quote.cost;
    delta = quote.shareUnits;
  } else if (side === "sell" && typeof payload.shares === "number") {
    const quote = quoteSell({
      ...state,
      shares: payload.shares,
      ownedShares: position?.shares ?? 0,
    });
    if (quote.proceeds < Number(payload.min_proceeds ?? 0))
      throw new Error("Prices changed. Review your trade.");
    shares = quote.shares;
    amount = quote.proceeds;
    delta = -quote.shareUnits;
  } else throw new Error("Choose an amount to buy or sell.");
  if (!position) {
    position = {
      bet_id: bet.id,
      user_id: actor,
      option_index: optionIndex,
      shares: 0,
    };
    positions.push(position);
  }
  if (!account) {
    account = { bet_id: bet.id, user_id: actor, net_spent: 0 };
    accounts.push(account);
  }
  position.shares = fromShareUnits(toShareUnits(position.shares) + delta);
  bet.quantities[optionIndex] = fromShareUnits(
    toShareUnits(bet.quantities[optionIndex]) + delta,
  );
  account.net_spent =
    (Math.round(account.net_spent * 100) +
      Math.round(amount * 100) * (side === "buy" ? 1 : -1)) /
    100;
  bet.market_version = version + 1;
  participant.status = "joined";
  participant.option = bet.options[optionIndex];
  trades.push({
    id: request,
    bet_id: bet.id,
    user_id: actor,
    side,
    option_index: optionIndex,
    shares,
    amount,
    budget,
    market_version: bet.market_version,
    created_at: new Date().toISOString(),
  });
}

export function settleDemoMarket(snapshot: Snapshot, bet: Bet, viewer: string) {
  const result = settleMarket({
    subsidy: bet.liquidity!,
    optionCount: bet.options.length,
    winningOption: bet.options.indexOf(bet.outcome!),
    positions: (snapshot.market_accounts ?? [])
      .filter((a) => a.bet_id === bet.id)
      .map((a) => ({
        userId: a.user_id,
        netCostCents: Math.round(a.net_spent * 100),
        shareUnits: bet.options.map((_, index) =>
          toShareUnits(
            snapshot.market_positions?.find(
              (p) =>
                p.bet_id === bet.id &&
                p.user_id === a.user_id &&
                p.option_index === index,
            )?.shares ?? 0,
          ),
        ),
      })),
  });
  const profits = new Map(result.traders.map((t) => [t.userId, t.profitCents]));
  profits.set(
    bet.creator_id,
    (profits.get(bet.creator_id) ?? 0) + result.sponsorProfitCents,
  );
  const sorted = [...profits].sort(([a], [b]) => a.localeCompare(b));
  const debtors = sorted
    .filter(([, n]) => n < 0)
    .map(([id, n]) => ({ id, remaining: -n }));
  const creditors = sorted
    .filter(([, n]) => n > 0)
    .map(([id, n]) => ({ id, remaining: n }));
  for (const debtor of debtors)
    for (const creditor of creditors) {
      const value = Math.min(debtor.remaining, creditor.remaining);
      if (value <= 0) continue;
      if (debtor.id === viewer || creditor.id === viewer)
        snapshot.obligations.push({
          id: crypto.randomUUID(),
          bet_id: bet.id,
          debtor_id: debtor.id,
          creditor_id: creditor.id,
          amount: value / 100,
          remaining: value / 100,
          created_at: new Date().toISOString(),
        });
      debtor.remaining -= value;
      creditor.remaining -= value;
    }
  bet.status = "resolved";
}

// A sample market follows the exact same rules as one created in the demo.
export function seedMarket(snapshot: Snapshot) {
  const bet: Bet = {
    id: "bet-three-pointer",
    title: "Will Josh hit a three on his first try?",
    creator_id: "demo-josh",
    description:
      "One shot from behind the arc. No warm-ups. Sam records the attempt.",
    category: "Sports",
    stake: 30,
    deadline: null,
    created_at: new Date().toISOString(),
    status: "open",
    outcome: null,
    resolution_note: "",
    options: ["Yes", "No"],
    market_kind: "lmsr",
    quantities: [0, 0],
    liquidity: 100,
    market_version: 0,
  };
  snapshot.bets.unshift(bet);
  const players = ["demo-josh", "demo-maya", snapshot.profile.id, "demo-sam"];
  players.forEach((user_id, index) => {
    snapshot.participants.push({
      bet_id: bet.id,
      user_id,
      option: null,
      status: "invited",
    });
    tradeDemoMarket(snapshot, bet, user_id, {
      request_id: "demo-three-" + index,
      side: "buy",
      option_index: [0, 1, 0, 0][index],
      budget: [30, 25, 10, 20][index],
      expected_version: index,
    });
  });
}
