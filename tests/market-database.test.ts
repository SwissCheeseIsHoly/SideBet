import { afterAll, beforeAll, beforeEach, expect, it } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { readFileSync, readdirSync } from "node:fs";
import { marketPrices, quoteBuy, quoteSell } from "../src/market";
import type { Snapshot } from "../src/types";

const [host, bob, cara, outsider] = [1, 2, 3, 4].map(
  (n) => "00000000-0000-4000-8000-00000000000" + n,
);
const db = new PGlite();

async function as(id: string | null) {
  await db.exec("reset role");
  await db.query("select set_config('request.jwt.claim.sub', $1, false)", [
    id ?? "",
  ]);
  await db.exec(id ? "set role authenticated" : "set role anon");
}
async function rpc(name: string, payload?: Record<string, unknown>) {
  const sql =
    "select public.sb_" + name + (payload ? "($1::jsonb)" : "()") + " as data";
  return (
    await db.query<{ data: Snapshot }>(
      sql,
      payload ? [JSON.stringify(payload)] : [],
    )
  ).rows[0].data;
}
function create(overrides: Record<string, unknown> = {}) {
  return rpc("create_bet", {
    title: "Friday round",
    stake: 20,
    deadline: null,
    option: "Yes",
    options: ["Yes", "No"],
    friend_ids: [bob, cara],
    market_kind: "lmsr",
    liquidity: 100,
    accept_backing: true,
    ...overrides,
  });
}
function buy(id: string, version: number, index: number, budget: number) {
  return {
    id,
    side: "buy",
    option_index: index,
    budget,
    expected_version: version,
    request_id: crypto.randomUUID(),
  };
}
function sell(id: string, version: number, index: number, shares: number) {
  return {
    id,
    side: "sell",
    option_index: index,
    shares,
    expected_version: version,
    request_id: crypto.randomUUID(),
  };
}

beforeAll(async () => {
  await db.exec(`
    create role anon nologin;
    create role authenticated nologin;
    create schema auth;
    create table auth.users (id uuid primary key, raw_user_meta_data jsonb default '{}');
    create function auth.jwt() returns jsonb language sql stable as $$ select nullif(current_setting('request.jwt.claims',true),'')::jsonb $$;
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
    grant usage on schema public, auth to anon, authenticated;
  `);
  const directory = new URL("../supabase/migrations/", import.meta.url);
  for (const name of readdirSync(directory)
    .filter((f) => f.endsWith(".sql"))
    .sort()) {
    await db.exec(readFileSync(new URL(name, directory), "utf8"));
  }
  for (const id of [host, bob, cara, outsider]) {
    await db.exec("reset role");
    await db.query("insert into auth.users(id) values ($1)", [id]);
    await as(id);
    await rpc("snapshot");
  }
  await db.exec("reset role");
  for (const friend of [bob, cara]) {
    await db.query(
      "insert into public.sb_friendships(sender_id, recipient_id, status) values ($1, $2, 'accepted')",
      [host, friend],
    );
  }
}, 60_000);
beforeEach(async () => {
  await db.exec("reset role");
  await db.exec("truncate public.sb_bets cascade");
  await as(host);
});
afterAll(() => db.close());

it("requires backing consent and validates optional automatic lock times", async () => {
  for (const overrides of [
    { accept_backing: false },
    { accept_backing: "true" },
    { liquidity: 9.99 },
    { liquidity: 10.005 },
    { liquidity: 1_000_001 },
  ]) {
    await expect(create(overrides)).rejects.toThrow(/backing/);
  }
  for (const deadline of [
    "infinity",
    new Date(Date.now() - 1000).toISOString(),
    new Date(Date.now() + 400 * 86400000).toISOString(),
  ]) {
    await expect(create({ deadline })).rejects.toThrow(/future deadline/);
  }
  expect((await rpc("snapshot")).bets).toHaveLength(0);
  const result = await create({ deadline: undefined });
  expect(result.bets[0]).toMatchObject({
    market_kind: "lmsr",
    liquidity: 100,
    market_version: 1,
    deadline: null,
  });
  expect(result.market_accounts).toHaveLength(1);
  expect(result.market_accounts![0]).toMatchObject({
    user_id: host,
    net_spent: 20,
  });
  expect(result.market_trades![0].shares).toBeCloseTo(
    quoteBuy({ quantities: [0, 0], subsidy: 100, optionIndex: 0, budget: 20 })
      .shares,
    5,
  );
  await expect(
    rpc("propose_result", { id: result.bets[0].id, outcome: "Yes" }),
  ).rejects.toThrow(/Lock the bet/);
  expect(
    (await rpc("cancel_bet", { id: result.bets[0].id })).bets[0].status,
  ).toBe("cancelled");
});

it("keeps outsiders and anonymous visitors out and denies direct ledger edits", async () => {
  const { id } = (await create()).bets[0];
  const order = buy(id, 1, 1, 40);
  await as(null);
  await expect(rpc("trade_market", order)).rejects.toThrow(/permission denied/);
  await as(outsider);
  await expect(rpc("trade_market", order)).rejects.toThrow(/not found/);
  const snapshot = await rpc("snapshot");
  expect(snapshot).toMatchObject({
    market_accounts: [],
    market_positions: [],
    market_trades: [],
  });
  for (const table of ["accounts", "positions", "trades"]) {
    expect(
      (await db.query("select * from public.sb_market_" + table)).rows,
    ).toHaveLength(0);
  }
  await as(bob);
  for (const table of ["accounts", "positions", "trades"]) {
    expect(
      (await db.query("select * from public.sb_market_" + table)).rows,
    ).toHaveLength(1);
    await expect(
      db.query("delete from public.sb_market_" + table),
    ).rejects.toThrow(/permission denied/);
  }
  await expect(rpc("join_bet", { id, option: "Yes" })).rejects.toThrow(
    /Buy shares/,
  );
  await rpc("decline_bet", { id });
  expect((await rpc("trade_market", order)).market_accounts).toHaveLength(2);
});

it("applies exactly one trade per request, rejects stale versions, and isolates identical bets", async () => {
  const first = (await create()).bets[0];
  const second = (await create()).bets.find((b) => b.id !== first.id)!;
  const id = first.id;
  const order = buy(id, 1, 0, 43.55);
  await as(bob);
  const result = await rpc("trade_market", order);
  const quantities = result.bets.find((b) => b.id === id)!.quantities!;
  const odds = (q: number[]) =>
    marketPrices({ quantities: q, subsidy: 100 })[0];
  expect(odds(quantities)).toBeGreaterThan(odds(first.quantities!));
  expect(result.bets.find((b) => b.id === second.id)).toEqual(second);
  expect((await rpc("trade_market", order)).market_trades).toEqual(
    result.market_trades,
  );
  await expect(rpc("trade_market", { ...order, budget: 10 })).rejects.toThrow(
    /already used/,
  );
  await expect(rpc("trade_market", buy(id, 1, 0, 10))).rejects.toThrow(
    /Prices changed/,
  );
  await expect(
    rpc("trade_market", { ...buy(id, 2, 0, 10), expected_version: null }),
  ).rejects.toThrow(/Prices changed/);
  await expect(
    rpc("trade_market", { ...buy(id, 2, 0, 10), min_shares: 1000 }),
  ).rejects.toThrow(/quote changed/);
  for (const invalid of [
    buy(id, 2, 2, 10),
    buy(id, 2, 1, 0),
    buy(id, 2, 0, 0.009),
    sell(id, 2, 1, 10),
    sell(id, 2, 0, 1000000),
  ]) {
    await expect(rpc("trade_market", invalid)).rejects.toThrow();
  }
  expect((await rpc("snapshot")).market_trades).toEqual(result.market_trades);
});

it("prices repeat buys and partial/full sales without creating credits on an immediate round trip", async () => {
  const initial = await create();
  const { id, quantities } = initial.bets[0];
  await as(bob);
  const first = await rpc("trade_market", buy(id, 1, 1, 15.2));
  const second = await rpc("trade_market", buy(id, 2, 1, 37));
  const shares = second.market_positions!.find(
    (p) => p.user_id === bob,
  )!.shares;
  expect(shares).toBeGreaterThan(
    first.market_positions!.find((p) => p.user_id === bob)!.shares,
  );
  expect(
    second.market_accounts!.find((a) => a.user_id === bob)!.net_spent,
  ).toBe(52.2);
  const quote = quoteSell({
    quantities: second.bets[0].quantities!,
    subsidy: 100,
    optionIndex: 1,
    ownedShares: shares,
    shares: 10,
  });
  const partial = sell(id, 3, 1, 10);
  await expect(
    rpc("trade_market", { ...partial, min_proceeds: quote.proceeds + 1 }),
  ).rejects.toThrow(/quote changed/);
  const after = await rpc("trade_market", {
    ...partial,
    min_proceeds: quote.proceeds,
  });
  expect(after.market_trades!.at(-1)!.amount).toBe(quote.proceeds);
  const remaining = after.market_positions!.find(
    (p) => p.user_id === bob,
  )!.shares;
  const full = await rpc("trade_market", sell(id, 4, 1, remaining));
  expect(full.bets[0].quantities).toEqual(quantities);
  expect(
    full.market_accounts!.find((a) => a.user_id === bob)!.net_spent,
  ).toBeGreaterThanOrEqual(0);
  expect(full.participants.find((p) => p.user_id === bob)!.status).toBe(
    "joined",
  );
  await expect(rpc("decline_bet", { id })).rejects.toThrow(/still confirm/);
  await as(host);
  await expect(rpc("cancel_bet", { id })).rejects.toThrow(/guest/);
});

it("freezes all trading at the scheduled deadline, and permits a result only after lock", async () => {
  const { id } = (
    await create({ deadline: new Date(Date.now() + 86_400_000).toISOString() })
  ).bets[0];
  await as(bob);
  const order = buy(id, 1, 1, 35);
  await rpc("trade_market", order);
  await expect(rpc("propose_result", { id, outcome: "Yes" })).rejects.toThrow(
    /Lock the bet/,
  );
  await db.exec("reset role");
  await db.query(
    "update public.sb_bets set deadline = now() - interval '1 minute' where id = $1",
    [id],
  );
  await as(bob);
  await expect(rpc("trade_market", sell(id, 2, 1, 1))).rejects.toThrow(
    /locked/,
  );
  await expect(rpc("trade_market", buy(id, 2, 1, 1))).rejects.toThrow(/locked/);
  expect((await rpc("trade_market", order)).market_trades).toHaveLength(2);
  await as(cara);
  await expect(rpc("decline_bet", { id })).rejects.toThrow(/closed/);
  await as(host);
  expect(
    (await rpc("propose_result", { id, outcome: "Yes" })).bets[0].status,
  ).toBe("proposed");
});

it("keeps purchases and profitable cash-outs local, then settles only after all voters agree", async () => {
  const { id } = (await create({ options: ["Yes", "No", "Draw"] })).bets[0];
  await as(bob);
  const first = await rpc("trade_market", buy(id, 1, 1, 30));
  await as(cara);
  await rpc("trade_market", buy(id, 2, 1, 80));
  await as(bob);
  const shares = first.market_positions!.find((p) => p.user_id === bob)!.shares;
  const sold = await rpc("trade_market", sell(id, 3, 1, shares));
  const gain = -sold.market_accounts!.find((a) => a.user_id === bob)!.net_spent;
  expect(gain).toBeGreaterThan(0);
  expect(sold.obligations).toHaveLength(0);
  await as(host);
  await rpc("lock_bet", { id });
  await expect(rpc("trade_market", buy(id, 4, 1, 2))).rejects.toThrow(/locked/);
  await rpc("propose_result", { id, outcome: "No" });
  await as(cara);
  const pending = await rpc("vote_result", { id, approve: true });
  expect(pending.obligations).toHaveLength(0);
  await as(bob);
  const dispute = await rpc("vote_result", { id, approve: false });
  expect(dispute.bets[0].status).toBe("locked");
  expect(dispute.obligations).toHaveLength(0);
  await rpc("propose_result", { id, outcome: "Draw" });
  await as(host);
  await rpc("vote_result", { id, approve: true });
  await as(cara);
  const result = await rpc("vote_result", { id, approve: true });
  expect(result.bets[0].status).toBe("resolved");
  await expect(rpc("vote_result", { id, approve: true })).rejects.toThrow(
    /no result/,
  );
  await as(bob);
  expect((await rpc("snapshot")).obligations).toMatchObject([
    { debtor_id: cara, creditor_id: bob, amount: gain, remaining: gain },
  ]);
  await as(host);
  expect((await rpc("snapshot")).obligations).toMatchObject([
    {
      debtor_id: cara,
      creditor_id: host,
      amount: Math.round((80 - gain) * 100) / 100,
    },
  ]);
  expect(
    result.obligations.reduce((s, o) => s + Math.round(o.amount * 100), 0),
  ).toBe(8000);
});

it("supports extreme skew, one-cent catch-up, and winning shares while capping host backing", async () => {
  const { id } = (await create({ liquidity: 10, stake: 1_000_000 })).bets[0];
  await as(bob);
  const caughtUp = await rpc("trade_market", buy(id, 1, 1, 0.01));
  expect(caughtUp.bets[0].quantities![1]).toBeGreaterThan(999_000);
  await as(host);
  await rpc("lock_bet", { id });
  await rpc("propose_result", { id, outcome: "No" });
  await as(bob);
  const result = await rpc("vote_result", { id, approve: true });
  const owed = result.obligations[0].amount;
  expect(result.obligations[0]).toMatchObject({
    debtor_id: host,
    creditor_id: bob,
  });
  expect(owed).toBeLessThanOrEqual(1_000_000 + 10);
  expect(Math.round(owed * 100)).toBe(
    Math.floor(caughtUp.bets[0].quantities![1] * 100) - 1,
  );
});

it("matches mixed-stake quotes across eight outcomes and settles per-person winnings to exact cents", async () => {
  const initial = await create({
    options: ["Yes", "No", "C", "D", "E", "F", "G", "H"],
    stake: 5.61,
    liquidity: 59.81,
  });
  const id = initial.bets[0].id;
  let current = initial;
  for (let i = 0; i < 16; i++) {
    const actor = [host, bob, cara][i % 3];
    await as(actor);
    const index = (i + 1) % 8;
    const budget = (i * 431 + 1) / 100;
    const quote = quoteBuy({
      quantities: current.bets[0].quantities!,
      subsidy: 59.81,
      optionIndex: index,
      budget,
    });
    current = await rpc("trade_market", buy(id, i + 1, index, budget));
    expect(current.market_trades!.at(-1)!.shares).toBeCloseTo(quote.shares, 5);
    expect(current.market_trades!.at(-1)!.amount).toBe(quote.cost);
  }
  await as(host);
  await rpc("lock_bet", { id });
  await rpc("propose_result", { id, outcome: "H" });
  await as(bob);
  await rpc("vote_result", { id, approve: true });
  await as(cara);
  await rpc("vote_result", { id, approve: true });
  let guests = 0;
  for (const actor of [bob, cara, host]) {
    await as(actor);
    const snapshot = await rpc("snapshot");
    const net = snapshot.obligations.reduce(
      (total, o) =>
        total + (actor === o.debtor_id ? -1 : 1) * Math.round(o.amount * 100),
      0,
    );
    const spent = Math.round(
      snapshot.market_accounts!.find((a) => a.user_id === actor)!.net_spent *
        100,
    );
    const winning =
      snapshot.market_positions!.find(
        (p) => p.user_id === actor && p.option_index === 7,
      )?.shares ?? 0;
    const profit = Math.floor(Math.round(winning * 1_000_000) / 10_000) - spent;
    if (actor === host) {
      expect(net + guests).toBe(0);
      expect(net - profit).toBeGreaterThanOrEqual(-5981);
    } else {
      expect(net).toBe(profit);
      guests += profit;
    }
  }
});
