import { expect, vi } from "vitest";

// Exercise the pinned SDK's URL parsing and session setup. Mock only the
// network so this never creates a user or sends a confirmation email.
// Each test file has its own browser and a single Supabase client.
export async function verifyCallback(kind: "signup" | "recovery") {
  const { StrictMode, act, createElement } = await import("react");
  const { createRoot } = await import("react-dom/client");
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("BroadcastChannel", undefined);
  vi.stubGlobal("scrollTo", vi.fn());
  const user = {
    id: "fixture-user",
    display_name: "Sydney",
    handle: "sydney",
    avatar_color: "#ABC",
    bio: "",
  };
  const requests: string[] = [];
  const auth = "fixture-access";
  const passwordUpdates: string[] = [];
  const headers: (string | null)[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string | Request, init: RequestInit) => {
      const path = new URL(typeof input === "string" ? input : input.url)
        .pathname;
      requests.push(path);
      if (path === "/auth/v1/user") {
        if (init.method === "PUT") {
          headers.push(new Headers(init.headers).get("authorization"));
          passwordUpdates.push(JSON.parse(String(init.body)).password);
        }
        return Response.json({
          id: user.id,
          email_confirmed_at: new Date().toISOString(),
        });
      }
      if (path === "/rest/v1/rpc/sb_snapshot") {
        headers.push(new Headers(init.headers).get("authorization"));
        return Response.json({
          profile: user,
          profiles: [user],
          friendships: [],
          bets: [],
          participants: [],
          comments: [],
          votes: [],
          obligations: [],
          settlements: [],
          market_positions: [],
          market_accounts: [],
          market_trades: [],
        });
      }
      return Response.json({ message: "Unexpected request" }, { status: 400 });
    }),
  );
  sessionStorage.setItem("sidebet_demo", "yes");
  const fragment = new URLSearchParams({
    access_token: auth,
    expires_in: "3600",
    refresh_token: "fixture-refresh",
    token_type: "bearer",
    type: kind,
  });
  history.replaceState(null, "", "/SideBet/#" + fragment);
  const { default: App } = await import("../src/App");
  const { supabase } = await import("../src/data");
  const root = createRoot(
    document.body.appendChild(document.createElement("div")),
  );
  try {
    await act(async () => {
      root.render(createElement(StrictMode, null, createElement(App)));
    });
    await act(async () => {
      await vi.waitFor(() => expect(headers.length).toBeGreaterThan(0), {
        interval: 5,
        timeout: 1500,
      });
    });
    expect(requests[0]).toBe("/auth/v1/user");
    expect(headers.every((value) => value === "Bearer " + auth)).toBe(true);
    expect(location.hash).toBe("");
    expect(sessionStorage.getItem("sidebet_demo")).toBeNull();
    expect(document.body.textContent).toContain("Sydney");
    if (kind === "recovery") {
      const form = document.querySelector<HTMLFormElement>(".auth-panel")!;
      expect(form).not.toBeNull();
      expect(form.textContent).toContain("Save new password");
      expect(passwordUpdates).toHaveLength(0);
      await act(async () => {
        form.querySelector<HTMLInputElement>("[name=password]")!.value =
          "TestA1";
        form.querySelector<HTMLInputElement>("[name=confirm_password]")!.value =
          "TestA1";
        form.requestSubmit();
      });
      expect(passwordUpdates).toEqual(["TestA1"]);
      expect(headers.at(-1)).toBe("Bearer " + auth);
      expect(document.body.textContent).toContain("Password updated");
    } else {
      expect(passwordUpdates).toHaveLength(0);
    }
    expect(document.querySelector(".auth-panel")).toBeNull();
  } finally {
    await act(async () => root.unmount());
    await supabase.auth.stopAutoRefresh();
    localStorage.clear();
    sessionStorage.clear();
    vi.unstubAllGlobals();
  }
}
