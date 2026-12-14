// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createElement, act } from "react";
import { createRoot, type Root } from "react-dom/client";
import AdminPanel from "../src/AdminPanel";

const rpc = vi.hoisted(() => vi.fn());
vi.mock("../src/data", () => ({ supabase: { rpc } }));
const unlock = vi.fn();
const date = "2026-12-01T06:00:00Z";
const user = {
  id: "u1",
  display_name: "Amy B",
  email: "amy@example.test",
  handle: "amy",
  confirmed: true,
  created_at: date,
  suspended: false,
  last_sign_in_at: date,
};
const bet = {
  id: "b1",
  title: "Game one",
  creator_id: user.id,
  participants: 2,
  created_at: date,
  status: "open",
  deadline: null,
};
const dashboard = {
  users: [
    user,
    {
      ...user,
      id: "u2",
      display_name: "Bert",
      handle: "bert",
      email: "player@example.test",
    },
    {
      ...user,
      id: "u3",
      display_name: "Carl",
      handle: "",
      email: "unconfirmed@example.test",
      confirmed: false,
      last_sign_in_at: null,
    },
  ],
  bets: [
    bet,
    { ...bet, id: "b2", title: "Game two", participants: 1 },
    { ...bet, id: "b3", title: "Finished", status: "resolved" },
  ],
  disputes: [
    {
      id: "d1",
      bet_id: bet.id,
      title: bet.title,
      outcome: "Yes",
      reporter_id: "u2",
      note: "Check score",
      created_at: date,
      reviewed_at: null,
      review_note: null,
    },
  ],
  activity: [{ kind: "signup", detail: "New player", created_at: date }],
};
let root: Root;
const render = async (userId = user.id) => {
  await act(async () =>
    root.render(createElement(AdminPanel, { userId, unlock })),
  );
};
beforeEach(async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  rpc.mockReset().mockResolvedValue({ data: dashboard, error: null });
  unlock.mockReset().mockResolvedValue(undefined);
  root = createRoot(document.body.appendChild(document.createElement("div")));
  await render();
});
afterEach(async () => {
  await act(async () => root.unmount());
  document.body.replaceChildren();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});
const buttons = (text: string) =>
  Array.from(document.querySelectorAll("button")).filter((b) =>
    b.textContent?.startsWith(text),
  );
async function click(text: string) {
  const items = buttons(text);
  expect(items).toHaveLength(1);
  await act(async () => items[0].click());
}
async function login() {
  const input = document.querySelector<HTMLInputElement>(
    "input[name=password]",
  )!;
  input.value = "fixture";
  await click("Unlock dashboard");
}

it("does not request private data until the password check succeeds and clears it on account change", async () => {
  unlock.mockRejectedValueOnce(new Error("Check your password."));
  await login();
  expect(rpc).not.toHaveBeenCalled();
  expect(
    document.querySelector<HTMLInputElement>("input[name=password]")!.value,
  ).toBe("");
  expect(document.body.textContent).toContain("Check your password.");
  await login();
  expect(unlock).toHaveBeenCalledWith("fixture");
  expect(rpc).toHaveBeenCalledWith("sb_admin_dashboard");
  expect(document.body.textContent).toContain("amy@example.test");
  await render("u2");
  expect(document.body.textContent).not.toContain("amy@example.test");
  expect(buttons("Unlock dashboard")).toHaveLength(1);
});

it("finds pending accounts by email and prevents moderation on self or unconfirmed accounts", async () => {
  await login();
  expect(buttons("Suspend user")).toHaveLength(1);
  const input = document.querySelector("input[type=search]")!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    )!.set!.call(input, "UNCONFIRMED@");
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  expect(document.body.textContent).toContain("Carl");
  expect(document.body.textContent).toContain("No login yet");
  expect(document.body.textContent).not.toContain("Bert");
  expect(buttons("Suspend user")).toHaveLength(0);
});

it("shows only eligible moderation actions and checks a note before sending a review", async () => {
  await login();
  await click("Bets");
  expect(buttons("Lock bet")).toHaveLength(1);
  expect(buttons("Cancel bet")).toHaveLength(1);
  await click("Needs review");
  await click("Mark reviewed");
  expect(rpc).toHaveBeenCalledTimes(1);
  const reason = document.querySelector("textarea")!;
  reason.value = "    ";
  await click("Save review");
  expect(rpc).toHaveBeenCalledTimes(1);
  reason.value = "  Players are checking the score.  ";
  rpc.mockResolvedValueOnce({
    data: { ...dashboard, disputes: [] },
    error: null,
  });
  await click("Save review");
  expect(rpc).toHaveBeenLastCalledWith("sb_admin_action", {
    payload: {
      action: "review",
      id: "d1",
      reason: "Players are checking the score.",
    },
  });
  expect(document.body.textContent).toContain("No disputes need review.");
  await click("Recent events");
  expect(document.body.textContent).toContain("New player");
});

it("hides cached private data on permission loss, manual lock or ten-minute expiry", async () => {
  vi.useFakeTimers();
  await login();
  rpc.mockResolvedValueOnce({
    data: null,
    error: { code: "42501", message: "Permission denied." },
  });
  await click("Refresh");
  expect(document.body.textContent).not.toContain("amy@example.test");
  await login();
  await click("Lock dashboard");
  expect(document.body.textContent).not.toContain("amy@example.test");
  await login();
  await act(async () => {
    vi.advanceTimersByTime(10 * 60 * 1000);
  });
  expect(document.body.textContent).not.toContain("amy@example.test");
  expect(document.body.textContent).toContain("Admin access expired");
});
