// From the repo root: node ios/Integration/run.mjs
// Only stdin/stdout pipes connect the native client to an in-memory database.
import { PGlite } from "@electric-sql/pglite";
import { execFileSync, spawn } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { once } from "node:events";

const db = new PGlite();
const players = new Map([
  ["host", "00000000-0000-4000-8000-000000000001"],
  ["guest", "00000000-0000-4000-8000-000000000002"],
]);
const actions = new Set([
  "sb_snapshot",
  "sb_update_profile",
  "sb_connect_friend",
  "sb_respond_friend",
  "sb_create_bet",
  "sb_trade_market",
  "sb_lock_bet",
  "sb_propose_result",
  "sb_vote_result",
  "sb_send_settlement",
  "sb_respond_settlement",
]);

async function seed() {
  await db.exec(`
    create role anon nologin;
    create role authenticated nologin;
    create schema auth;
    create table auth.users (id uuid primary key, raw_user_meta_data jsonb);
    create function auth.jwt() returns jsonb language sql stable as $$
      select nullif(current_setting('request.jwt.claims', true),'')::jsonb
    $$;
    create function auth.uid() returns uuid language sql stable as $$
      select nullif(current_setting('request.jwt.claim.sub', true),'')::uuid
    $$;
    grant usage on schema public, auth to anon, authenticated;
  `);
  const directory = new URL("../../supabase/migrations/", import.meta.url);
  for (const file of readdirSync(directory)
    .filter((f) => f.endsWith(".sql"))
    .sort()) {
    await db.exec(readFileSync(new URL(file, directory), "utf8"));
  }
  for (const [name, id] of players) {
    await db.query("insert into auth.users values ($1, $2::jsonb)", [
      id,
      JSON.stringify({ display_name: name }),
    ]);
  }
}

async function respond([path, authorization, body]) {
  if (path === "/auth/v1/token?grant_type=password") {
    const token = JSON.parse(body).email.split("@")[0];
    const id = players.get(token);
    if (!id) throw new Error("Unexpected fixture account");
    return JSON.stringify({
      user: { id },
      access_token: token,
      refresh_token: "test",
      expires_in: 3600,
    });
  }
  const id = players.get(authorization.match(/^Bearer (\w+)$/)?.[1]);
  const fn = path.match(/^\/rest\/v1\/rpc\/(sb_\w+)$/)?.[1];
  if (!id || !actions.has(fn)) throw new Error("Unexpected request to " + path);
  await db.exec("reset role");
  await db.query("select set_config('request.jwt.claim.sub', $1, false)", [id]);
  await db.exec("set role authenticated");
  // Avoid a JS number round-trip. PostgreSQL must see all original decimal digits.
  const snapshot = fn === "sb_snapshot";
  const args = snapshot ? "" : "$1::jsonb -> 'payload'";
  const sql = `select public.${fn}(${args})::text as result`;
  try {
    const { rows } = await db.query(sql, snapshot ? [] : [body]);
    return rows[0].result;
  } catch (error) {
    // Mirror PostgREST's response for a user-facing database exception.
    // Unexpected SQL or transport failures must still fail the whole test.
    if (error.code !== "P0001") throw error;
    return JSON.stringify({ code: error.code, message: error.message });
  }
}

async function run(binary) {
  const client = spawn(binary, [], {
    stdio: ["pipe", "pipe", "inherit"],
    timeout: 60000,
  });
  const exit = once(client, "close");
  try {
    for await (const line of createInterface({ input: client.stdout })) {
      const response = await respond(JSON.parse(line));
      client.stdin.write(response + "\n");
    }
    const [code, signal] = await exit;
    if (code !== 0)
      throw new Error("Native client exited with " + (signal ?? code));
  } finally {
    if (client.exitCode === null) client.kill();
  }
}

const temp = mkdtempSync(join(tmpdir(), "sidebet-offline-"));
try {
  const binary = join(temp, "client");
  const core = new URL("../SideBet/Core/", import.meta.url);
  const sources = readdirSync(core)
    .filter((f) => f.endsWith(".swift"))
    .map((f) => fileURLToPath(new URL(f, core)));
  execFileSync(
    "swiftc",
    [
      "-swift-version",
      "5",
      ...sources,
      fileURLToPath(new URL("Client.swift", import.meta.url)),
      "-o",
      binary,
    ],
    { stdio: "inherit" },
  );
  await seed();
  await run(binary);
  console.log(
    "PASS: native Swift → in-memory PostgreSQL. Friends, trade retries, stale prices, cash-out, lock, disputes, declined notes and settled balances.",
  );
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
} finally {
  rmSync(temp, { recursive: true, force: true });
  await db.close();
}
