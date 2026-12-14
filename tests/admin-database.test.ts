import { PGlite } from "@electric-sql/pglite";
import { readFileSync, readdirSync } from "node:fs";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Snapshot } from "../src/types";

type State = Snapshot & { is_admin: boolean; suspended: boolean };
type Dashboard = {
  users: { id: string; suspended: boolean }[];
  bets: { id: string; status: string }[];
  disputes: {
    id: string;
    bet_id: string;
    reporter_id: string;
    outcome: string;
    note: string;
    reviewed_at: string | null;
    review_note: string | null;
  }[];
  activity: { kind: string; detail: string }[];
};
const owner = crypto.randomUUID();
const host = crypto.randomUUID();
const guest = crypto.randomUUID();
const sessions = new Map(
  [owner, host, guest].map((id) => [id, crypto.randomUUID()]),
);
let db: PGlite;

async function as(
  id: string | null,
  options: { age?: number; method?: string; session?: string } = {},
) {
  await db.exec("reset role");
  const token = id
    ? {
        sub: id,
        role: "authenticated",
        is_anonymous: false,
        session_id: options.session ?? sessions.get(id),
        amr: [
          {
            method: options.method ?? "password",
            timestamp: Math.floor(Date.now() / 1000) - (options.age ?? 1),
          },
        ],
      }
    : {};
  await db.query(
    "select set_config('request.jwt.claim.sub',$1,false), set_config('request.jwt.claims',$2,false)",
    [id ?? "", JSON.stringify(token)],
  );
  await db.exec(id ? "set role authenticated" : "set role anon");
}

async function rpc<T = State>(
  name: string,
  payload?: Record<string, unknown>,
): Promise<T> {
  const result =
    payload === undefined
      ? await db.query<{ result: T }>(`select public.sb_${name}() as result`)
      : await db.query<{ result: T }>(
          `select public.sb_${name}($1::jsonb) as result`,
          [JSON.stringify(payload)],
        );
  return result.rows[0].result;
}

const dashboard = () => rpc<Dashboard>("admin_dashboard");
const moderate = (
  action: string,
  id: string,
  reason = "Reviewed for testing",
) => rpc<Dashboard>("admin_action", { id, action, reason });
const remove = (id: string, confirmation = "DELETE") =>
  rpc<boolean>("delete_account", { id, confirmation });

async function createBet(join = true, market = false) {
  await as(guest);
  const code = (await rpc("snapshot")).profile.invite_code;
  await as(host);
  const { friendships } = await rpc("connect_friend", { code });
  await as(guest);
  await rpc("respond_friend", { id: friendships[0].id, accept: true });
  await as(host);
  const created = await rpc("create_bet", {
    title: "Match winner",
    options: ["Home", "Away"],
    option: "Home",
    stake: 25,
    ...(market
      ? { market_kind: "lmsr", liquidity: 100, accept_backing: true }
      : {}),
    friend_ids: [guest],
  });
  const id = created.bets[0].id;
  if (join) {
    await as(guest);
    await rpc("join_bet", { id, option: "Away" });
  }
  return id;
}
async function propose(id: string) {
  await as(host);
  await rpc("lock_bet", { id });
  await rpc("propose_result", { id, outcome: "Away" });
  await as(guest);
}

beforeAll(async () => {
  db = new PGlite();
  await db.exec(`
    create role anon nologin;
    create role authenticated nologin;
    create schema auth;
    create table auth.users (
      id uuid primary key, raw_user_meta_data jsonb default '{}', email text,
      email_confirmed_at timestamptz, is_anonymous boolean default false,
      created_at timestamptz default now(), last_sign_in_at timestamptz
    );
    create table auth.sessions (
      id uuid primary key, user_id uuid references auth.users on delete cascade,
      not_after timestamptz
    );
    create function auth.jwt() returns jsonb language sql stable as $$
      select nullif(current_setting('request.jwt.claims',true),'')::jsonb
    $$;
    create function auth.uid() returns uuid language sql stable as $$
      select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid
    $$;
    grant usage on schema public,auth to anon,authenticated;
  `);
  const directory = new URL("../supabase/migrations/", import.meta.url);
  for (const name of readdirSync(directory)
    .filter((f) => f.endsWith(".sql"))
    .sort()) {
    await db.exec(readFileSync(new URL(name, directory), "utf8"));
  }
}, 60_000);

afterAll(async () => {
  await db?.close();
});
beforeEach(async () => {
  await db.exec("reset role");
  await db.exec(
    "truncate table auth.users, public.sb_profiles, public.sb_bets, sb_private.moderation_log cascade",
  );
  for (const [id, name] of [
    [owner, "Site owner"],
    [host, "Home captain"],
    [guest, "Away captain"],
  ]) {
    await db.query(
      "insert into auth.users(id,raw_user_meta_data,email,email_confirmed_at,last_sign_in_at) values($1,$2::jsonb,$3,now(),now())",
      [
        id,
        JSON.stringify({ display_name: name, is_admin: id === guest }),
        id + "@example.test",
      ],
    );
    await db.query("insert into auth.sessions(id,user_id) values($1,$2)", [
      sessions.get(id),
      id,
    ]);
  }
  await db.query("insert into sb_private.owners(user_id) values($1)", [owner]);
  for (const id of [owner, host, guest]) {
    await as(id);
    await rpc("snapshot");
  }
});

describe("Private owner access", () => {
  it("rejects visitors and regular users including a forged metadata role", async () => {
    await as(null);
    await expect(dashboard()).rejects.toThrow(/permission denied/);
    await expect(moderate("suspend", guest)).rejects.toThrow(
      /permission denied/,
    );
    await as(guest);
    expect((await rpc("snapshot")).is_admin).toBe(false);
    await expect(dashboard()).rejects.toThrow(/admin|owner|permission denied/i);
    await expect(moderate("suspend", host)).rejects.toThrow(
      /admin|owner|permission denied/i,
    );
    await expect(db.query("select * from sb_private.disputes")).rejects.toThrow(
      /permission denied/,
    );
    await expect(
      db.query("insert into sb_private.owners(user_id) values($1)", [guest]),
    ).rejects.toThrow(/permission denied/);
    await as(owner);
    expect((await rpc("snapshot")).is_admin).toBe(true);
    const view = await dashboard();
    expect(view.users).toHaveLength(3);
    expect(view.users.find((u) => u.id === host)?.suspended).toBe(false);
    expect(view.activity).toEqual(expect.any(Array));
  });

  it("requires a fresh password session belonging to the owner on reads and writes", async () => {
    for (const proof of [
      { age: 601 },
      { method: "otp" },
      { session: sessions.get(guest) },
      { session: crypto.randomUUID() },
    ]) {
      await as(owner, proof);
      await expect(dashboard()).rejects.toThrow(/password/i);
      await expect(moderate("suspend", guest)).rejects.toThrow(/password/i);
    }
    await db.exec("reset role");
    await db.query(
      "update auth.sessions set not_after=now()-interval '1 second' where user_id=$1",
      [owner],
    );
    await as(owner);
    await expect(dashboard()).rejects.toThrow(/password/i);
    await expect(moderate("suspend", guest)).rejects.toThrow(/password/i);
  });
});

describe("Owner actions and dispute review", () => {
  it("requires a reason, protects the owner and supports reversible suspension", async () => {
    const id = await createBet(false);
    await as(owner);
    await expect(moderate("suspend", owner)).rejects.toThrow(/moderated/);
    await expect(moderate("suspend", guest, "  ")).rejects.toThrow();
    await expect(moderate("suspend", guest, "x".repeat(301))).rejects.toThrow();
    const view = await moderate("suspend", guest);
    expect(view.users.find((u) => u.id === guest)?.suspended).toBe(true);
    expect(view.activity).toContainEqual(
      expect.objectContaining({
        kind: "Moderation",
        detail: expect.stringContaining("Reviewed for testing"),
      }),
    );
    await as(guest);
    expect((await rpc("snapshot")).suspended).toBe(true);
    await expect(rpc("join_bet", { id, option: "Away" })).rejects.toThrow();
    await as(owner);
    await moderate("restore", guest);
    await as(guest);
    expect((await rpc("snapshot")).suspended).toBe(false);
    await rpc("join_bet", { id, option: "Away" });
  });

  it("lets suspended members resolve, then settle obligations made before suspension", async () => {
    const id = await createBet();
    await as(owner);
    await moderate("suspend", guest);
    await propose(id);
    const result = await rpc("vote_result", { id, approve: true });
    expect(result.obligations[0].remaining).toBe(25);
    await as(host);
    const pending = await rpc("send_settlement", {
      creditor_id: guest,
      amount: 25,
      method: "Other",
    });
    await as(guest);
    const settled = await rpc("respond_settlement", {
      id: pending.settlements[0].id,
      accept: true,
    });
    expect(settled.obligations[0].remaining).toBe(0);
  });

  it("blocks new purchases during suspension but lets players reduce existing positions", async () => {
    const id = await createBet(false, true);
    const trade = { id, side: "buy", option_index: 1, budget: 15 };
    await as(guest);
    await rpc("trade_market", {
      ...trade,
      request_id: crypto.randomUUID(),
      expected_version: 1,
    });
    await as(owner);
    await moderate("suspend", guest);
    await as(guest);
    await expect(
      rpc("trade_market", {
        ...trade,
        request_id: crypto.randomUUID(),
        expected_version: 2,
      }),
    ).rejects.toThrow(/suspended/);
    const sold = await rpc("trade_market", {
      id,
      side: "sell",
      option_index: 1,
      shares: 1,
      request_id: crypto.randomUUID(),
      expected_version: 2,
    });
    expect(sold.market_trades).toHaveLength(3);
    expect(sold.bets[0].market_version).toBe(3);
  });

  it("allows cancellation before another player joins", async () => {
    const id = await createBet(false);
    await as(owner);
    const result = await moderate("cancel", id);
    expect(result.bets.find((b) => b.id === id)?.status).toBe("cancelled");
    await as(guest);
    await expect(rpc("join_bet", { id, option: "Away" })).rejects.toThrow();
  });

  it("allows locking a joined bet while protecting it from cancellation and forced settlement", async () => {
    const id = await createBet();
    await as(owner);
    await expect(moderate("cancel", id)).rejects.toThrow(/joined/);
    await expect(moderate("resolve", id)).rejects.toThrow(/moderation action/);
    expect(
      (await moderate("lock", id)).bets.find((b) => b.id === id)?.status,
    ).toBe("locked");
    await as(host);
    const snapshot = await rpc("snapshot");
    expect(snapshot.bets[0].status).toBe("locked");
    expect(snapshot.obligations).toHaveLength(0);
  });

  it("captures a rejected proposal and records review without changing the result or issuing IOUs", async () => {
    const id = await createBet();
    await propose(id);
    await rpc("vote_result", { id, approve: false, note: "Wrong scoreboard" });
    await as(owner);
    const dispute = (await dashboard()).disputes.find((d) => d.bet_id === id)!;
    expect(dispute).toMatchObject({
      reporter_id: guest,
      outcome: "Away",
      note: "Wrong scoreboard",
      reviewed_at: null,
    });
    const view = await moderate(
      "review",
      dispute.id,
      "Asked players to check the score",
    );
    const reviewed = view.disputes.find((d) => d.id === dispute.id)!;
    expect(reviewed.reviewed_at).toBeTruthy();
    expect(reviewed.review_note).toBe("Asked players to check the score");
    await expect(moderate("review", dispute.id)).rejects.toThrow(
      /no longer awaiting/,
    );
    await as(host);
    const snapshot = await rpc("snapshot");
    expect(snapshot.bets[0]).toMatchObject({ status: "locked", outcome: null });
    expect(snapshot.obligations).toHaveLength(0);
  });
});

describe("Name availability and account deletion", () => {
  it("allows public availability checks and blocks duplicate display names at the database boundary", async () => {
    await as(null);
    const available = async (name: string) =>
      (
        await db.query<{ available: boolean }>(
          "select public.sb_name_available($1) as available",
          [name],
        )
      ).rows[0].available;
    expect(await available("New player")).toBe(true);
    expect(await available("  ")).toBe(false);
    await expect(db.query("select * from sb_private.names")).rejects.toThrow(
      /permission denied/,
    );
    expect(await available("  HOME   captain  ")).toBe(false);
    await as(guest);
    await expect(
      rpc("update_profile", {
        display_name: "home CAPTAIN",
        handle: "guest_name",
      }),
    ).rejects.toThrow(/name|taken/i);
    expect((await rpc("snapshot")).profile.display_name).toBe("Away captain");
  });

  it("reserves both types of name for the same person and releases them on a successful rename", async () => {
    await as(host);
    await rpc("update_profile", { display_name: "Riley", handle: "riley" });
    await as(guest);
    await expect(
      rpc("update_profile", { display_name: "Newbie", handle: "RILEY" }),
    ).rejects.toThrow(/taken/);
    await expect(
      rpc("update_profile", { display_name: "riley", handle: "other" }),
    ).rejects.toThrow(/taken/);
    await as(host);
    await rpc("update_profile", { display_name: "Riley W", handle: "riley_w" });
    await as(guest);
    expect(
      (await rpc("update_profile", { display_name: "Riley", handle: "riley" }))
        .profile.handle,
    ).toBe("riley");
  });

  it("grants a distinct name to a late confirmation after two players choose the same name", async () => {
    const late = crypto.randomUUID();
    await db.exec("reset role");
    await db.query(
      "insert into auth.users(id,raw_user_meta_data,email,email_confirmed_at) values($1,$2::jsonb,$3,now())",
      [
        late,
        JSON.stringify({ display_name: "Home captain" }),
        late + "@example.test",
      ],
    );
    await as(late);
    const name = (await rpc("snapshot")).profile.display_name;
    expect(name.toLowerCase()).not.toBe("home captain");
    expect((await rpc("snapshot")).profile.display_name).toBe(name);
    await as(host);
    expect((await rpc("snapshot")).profile.display_name).toBe("Home captain");
  });

  it("rejects missing confirmation, owner deletion, other account IDs, revoked or stale credentials", async () => {
    await as(null);
    await expect(remove(guest)).rejects.toThrow(/permission denied/);
    await as(owner);
    await expect(remove(owner)).rejects.toThrow(/ownership/);
    await as(guest);
    await expect(remove(host)).rejects.toThrow(/confirm your own/);
    await expect(remove(guest, "")).rejects.toThrow(/DELETE/);
    for (const proof of [
      { age: 601 },
      { method: "otp" },
      { session: sessions.get(host) },
      { session: crypto.randomUUID() },
    ]) {
      await as(guest, proof);
      await expect(remove(guest)).rejects.toThrow(/password/i);
    }
    await as(guest);
    expect(await remove(guest)).toBe(true);
    await expect(rpc("snapshot")).rejects.toThrow();
  });

  it("protects open bets and both sides of an IOU, then anonymizes settled history and removes login access", async () => {
    const id = await createBet();
    await expect(remove(guest)).rejects.toThrow(/active bets/i);
    await propose(id);
    await rpc("vote_result", { id, approve: true });
    await expect(remove(guest)).rejects.toThrow(/outstanding credits/i);
    await as(host);
    await expect(remove(host)).rejects.toThrow(/outstanding credits/i);
    const pending = await rpc("send_settlement", {
      creditor_id: guest,
      amount: 25,
      method: "Other",
    });
    await as(guest);
    await rpc("respond_settlement", {
      id: pending.settlements[0].id,
      accept: true,
    });
    expect(await remove(guest)).toBe(true);
    await expect(rpc("snapshot")).rejects.toThrow(/sign in/i);
    expect((await db.query("select id from public.sb_bets")).rows).toHaveLength(
      0,
    );
    expect(
      (await db.query("select id from public.sb_obligations")).rows,
    ).toHaveLength(0);
    await db.exec("reset role");
    expect(
      (await db.query("select id from auth.users where id=$1", [guest])).rows,
    ).toHaveLength(0);
    expect(
      (await db.query("select id from auth.sessions where user_id=$1", [guest]))
        .rows,
    ).toHaveLength(0);
    await as(host);
    const snapshot = await rpc("snapshot");
    expect(snapshot.friendships).toHaveLength(0);
    expect(snapshot.bets[0]).toMatchObject({
      id,
      status: "resolved",
      outcome: "Away",
    });
    expect(snapshot.obligations[0]).toMatchObject({ amount: 25, remaining: 0 });
    expect(snapshot.profiles.map((p) => p.display_name)).not.toContain(
      "Away captain",
    );
  });
});
