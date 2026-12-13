// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import MarketTrading from "../src/MarketTrading";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { getDemoSnapshot, resetDemo, runDemoAction } from "../src/demo";
import { tradeDemoMarket } from "../src/demo-market";
import type { Snapshot } from "../src/types";

const storage = new Map<string, string>();
const save = (snapshot: Snapshot) =>
  storage.set("sidebet_v5_demo", JSON.stringify({ version: 1, snapshot }));
const input = {
  title: "Will the home team win?",
  description: "Official final score.",
  category: "Sports",
  options: ["Yes", "No"],
  option: "Yes",
  stake: 15.5,
  friend_ids: ["demo-josh"],
  market_kind: "lmsr",
  liquidity: 100,
  accept_backing: true,
  deadline: null,
};
afterEach(() => vi.unstubAllGlobals());
beforeEach(() => {
  storage.clear();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => storage.get(key),
    setItem: (key: string, value: string) => storage.set(key, value),
  });
  resetDemo();
});

it("requires explicit host consent and commits the opening order privately", async () => {
  for (const invalid of [
    { accept_backing: false },
    { accept_backing: "true" },
    { liquidity: 9.99 },
    { liquidity: 10.001 },
  ]) {
    await expect(
      runDemoAction("create_bet", { ...input, ...invalid }),
    ).rejects.toThrow();
  }
  const original = getDemoSnapshot();
  await runDemoAction("create_bet", input);
  const next = getDemoSnapshot();
  const bet = next.bets[0];
  expect(bet).toMatchObject({
    market_kind: "lmsr",
    market_version: 1,
    liquidity: 100,
    deadline: null,
  });
  expect(
    next.market_accounts?.filter((a) => a.bet_id === bet.id),
  ).toMatchObject([{ user_id: "demo-you", net_spent: 15.5 }]);
  expect(next.bets.slice(1)).toEqual(original.bets);
  await expect(
    runDemoAction("join_bet", { id: bet.id, option: "No" }),
  ).rejects.toThrow(/Buy shares/);
});

it("saves one trade per request and rejects stale quotes or unauthorized changes atomically", async () => {
  const before = getDemoSnapshot();
  const bet = before.bets.find((b) => b.market_kind === "lmsr")!;
  const payload = {
    id: bet.id,
    side: "buy",
    budget: 30,
    option_index: 1,
    expected_version: bet.market_version,
    request_id: crypto.randomUUID(),
  };
  await runDemoAction("trade_market", payload);
  const after = getDemoSnapshot();
  expect(after.market_trades!.length).toBe(before.market_trades!.length + 1);
  expect(
    after.market_accounts!.find((a) => a.user_id === "demo-you")!.net_spent,
  ).toBe(40);
  await runDemoAction("trade_market", payload);
  await expect(
    runDemoAction("trade_market", { ...payload, budget: 15 }),
  ).rejects.toThrow(/already used/);
  await expect(
    runDemoAction("trade_market", {
      ...payload,
      request_id: crypto.randomUUID(),
    }),
  ).rejects.toThrow(/Prices changed/);
  await expect(
    runDemoAction("trade_market", {
      ...payload,
      request_id: crypto.randomUUID(),
      expected_version: 5,
      min_shares: 1_000_000,
    }),
  ).rejects.toThrow(/Prices changed/);
  await expect(
    runDemoAction("trade_market", {
      ...payload,
      request_id: crypto.randomUUID(),
      expected_version: 5,
      side: "sell",
      shares: 1_000_000,
    }),
  ).rejects.toThrow(/only sell/);
  expect(getDemoSnapshot()).toEqual(after);
});

it("preserves guest voting after full cash-out and books no IOUs before unanimous confirmation", async () => {
  const fixture = getDemoSnapshot();
  const bet = fixture.bets.find((b) => b.market_kind === "lmsr")!;
  const mine = fixture.market_positions!.find(
    (p) => p.bet_id === bet.id && p.user_id === "demo-you",
  )!;
  await runDemoAction("trade_market", {
    id: bet.id,
    side: "sell",
    option_index: 0,
    shares: mine.shares,
    expected_version: bet.market_version,
    request_id: crypto.randomUUID(),
  });
  const after = getDemoSnapshot();
  expect(
    after.market_positions!.find((p) => p.user_id === "demo-you")!.shares,
  ).toBe(0);
  expect(
    after.market_accounts!.find((a) => a.user_id === "demo-you")!.net_spent,
  ).toBeLessThan(0);
  expect(after.obligations).toEqual(fixture.obligations);
  await expect(runDemoAction("decline_bet", { id: bet.id })).rejects.toThrow(
    /still vote/,
  );
  await expect(
    runDemoAction("propose_result", { id: bet.id, outcome: "Yes" }),
  ).rejects.toThrow(/Lock picks/);
  const proposal = after.bets.find((b) => b.id === bet.id)!;
  proposal.status = "proposed";
  proposal.outcome = "No";
  for (const other of after.participants.filter(
    (p) => p.bet_id === bet.id && p.user_id !== "demo-you",
  )) {
    after.votes.push({
      bet_id: bet.id,
      user_id: other.user_id,
      approved: true,
    });
  }
  save(after);
  await runDemoAction("vote_result", { id: bet.id, approve: true });
  const resolved = getDemoSnapshot();
  const debts = resolved.obligations.filter((o) => o.bet_id === bet.id);
  expect(resolved.bets.find((b) => b.id === bet.id)!.status).toBe("resolved");
  expect(
    debts.every(
      (o) => o.creditor_id === "demo-you" && o.debtor_id !== "demo-you",
    ),
  ).toBe(true);
  expect(debts.reduce((sum, d) => sum + Math.round(d.amount * 100), 0)).toBe(
    -Math.round(
      after.market_accounts!.find((a) => a.user_id === "demo-you")!.net_spent *
        100,
    ),
  );
});

it("blocks cancelling after a guest trades and closes trading at either lock", async () => {
  await runDemoAction("create_bet", input);
  const snapshot = getDemoSnapshot();
  const bet = snapshot.bets[0];
  tradeDemoMarket(snapshot, bet, "demo-josh", {
    side: "buy",
    option_index: 1,
    budget: 31,
    request_id: crypto.randomUUID(),
    expected_version: 1,
  });
  save(snapshot);
  const order = {
    id: bet.id,
    side: "buy",
    option_index: 0,
    budget: 1,
    request_id: crypto.randomUUID(),
    expected_version: 2,
  };
  await expect(runDemoAction("cancel_bet", { id: bet.id })).rejects.toThrow(
    /guest/,
  );
  await runDemoAction("lock_bet", { id: bet.id });
  await expect(runDemoAction("trade_market", order)).rejects.toThrow(/locked/);
  bet.deadline = new Date(Date.now() - 60_000).toISOString();
  save(snapshot);
  await expect(runDemoAction("trade_market", order)).rejects.toThrow(/locked/);
  await runDemoAction("propose_result", { id: bet.id, outcome: "Yes" });
  expect(getDemoSnapshot().bets[0].status).toBe("proposed");
});

it("supports manual fixed bets and rejects malformed closing times", async () => {
  const fixed = { ...input, market_kind: "fixed", deadline: undefined };
  await runDemoAction("create_bet", fixed);
  const bet = getDemoSnapshot().bets[0];
  expect(bet.deadline).toBeNull();
  await runDemoAction("join_bet", { id: bet.id, option: "No" });
  await expect(
    runDemoAction("propose_result", { id: bet.id, outcome: "No" }),
  ).rejects.toThrow(/Lock picks/);
  for (const deadline of [
    "",
    "unknown",
    Date.now() + 60_000,
    new Date(Date.now() + 400 * 86_400_000).toISOString(),
  ])
    await expect(
      runDemoAction("create_bet", { ...fixed, deadline }),
    ).rejects.toThrow(/future/);
});

it("requires fresh reviews after price changes and retries the identical order after a network failure", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const container = document.body.appendChild(document.createElement("div"));
  const root = createRoot(container);
  const onTrade = vi.fn(async (_payload: Record<string, unknown>) => false);
  const render = async (snapshot: Snapshot) => {
    const bet = snapshot.bets.find((b) => b.market_kind === "lmsr")!;
    await act(async () =>
      root.render(
        createElement(MarketTrading, {
          bet,
          onTrade,
          me: snapshot.profile.id,
          open: bet.status === "open",
          busy: false,
          positions: snapshot.market_positions!,
          accounts: snapshot.market_accounts!,
          trades: snapshot.market_trades!,
        }),
      ),
    );
  };
  const click = async (text: string) => {
    const button = Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent?.startsWith(text),
    );
    expect(button?.disabled).toBe(false);
    await act(async () => button!.click());
  };
  try {
    const snapshot = getDemoSnapshot();
    await render(snapshot);
    const input = container.querySelector("input")!;
    expect(input.type).toBe("text");
    async function enter(value: string) {
      await act(async () => {
        Object.getOwnPropertyDescriptor(
          HTMLInputElement.prototype,
          "value",
        )!.set!.call(input, value);
        input.dispatchEvent(new Event("input", { bubbles: true }));
      });
    }
    await enter("");
    expect(input.value).toBe("");
    await enter("00034");
    expect(input.value).toBe("34");
    await click("3×");
    expect(input.value).toBe("20");
    await click("Review wager");
    expect(onTrade).not.toHaveBeenCalled();
    const next = getDemoSnapshot();
    const bet = next.bets.find((b) => b.market_kind === "lmsr")!;
    tradeDemoMarket(next, bet, "demo-josh", {
      request_id: crypto.randomUUID(),
      expected_version: bet.market_version,
      side: "buy",
      option_index: 1,
      budget: 20,
    });
    await render(next);
    expect(container.querySelector("[role=alert]")?.textContent).toContain(
      "updated quote",
    );
    expect(container.textContent).not.toContain("Confirm wager");
    await click("Review wager");
    await click("Confirm wager");
    await click("Confirm wager");
    expect(onTrade).toHaveBeenCalledTimes(2);
    expect(onTrade.mock.calls[0][0]).toMatchObject({
      side: "buy",
      budget: 20,
      expected_version: 5,
      request_id: expect.any(String),
    });
    expect(onTrade.mock.calls[0][0]).toEqual(onTrade.mock.calls[1][0]);
    await click("Edit");
    await click("Cash out");
    const owned = next.market_positions!.find(
      (p) => p.user_id === next.profile.id,
    )!.shares;
    expect(Number(container.querySelector("input")!.value)).toBe(owned);
    await click("Half");
    expect(Number(container.querySelector("input")!.value)).toBeCloseTo(
      owned / 2,
      5,
    );
    await click("All");
    await click("Review cash-out");
    await click("Confirm cash-out");
    expect(onTrade.mock.calls[2][0]).toMatchObject({
      side: "sell",
      shares: owned,
      expected_version: 5,
      min_proceeds: expect.any(Number),
    });
    bet.status = "locked";
    await render(next);
    expect(container.querySelector("form")).toBeNull();
  } finally {
    await act(async () => root.unmount());
    container.remove();
  }
});
