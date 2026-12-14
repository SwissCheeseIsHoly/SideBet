// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const auth = vi.hoisted(() => ({
  initialize: vi.fn(),
  getSession: vi.fn(),
  onAuthStateChange: vi.fn(),
  signUp: vi.fn(),
  resend: vi.fn(),
  resetPasswordForEmail: vi.fn(),
  updateUser: vi.fn(),
  getUser: vi.fn(),
  signInWithPassword: vi.fn(),
  signOut: vi.fn(),
}));
const rpc = vi.hoisted(() => vi.fn());
const profile = {
  id: "confirmed-user",
  display_name: "Avery Cole",
  handle: "avery",
  avatar_color: "#CCC",
  invite_code: "SB-123",
  bio: "",
};
const session = { user: profile };
const loadSnapshot = vi.fn(async () => ({
  profile,
  profiles: [profile],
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
}));
vi.mock("../src/data", () => ({
  supabase: { auth, rpc },
  loadSnapshot,
  runAction: vi.fn(),
}));

let notify: (event: string, detail: typeof session) => void;
let root: import("react-dom/client").Root;
let act: typeof import("react").act;

beforeEach(() => {
  vi.resetModules();
  vi.clearAllMocks();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("scrollTo", vi.fn());
  localStorage.clear();
  sessionStorage.clear();
  auth.onAuthStateChange.mockImplementation((listener) => {
    notify = listener;
    return { data: { subscription: { unsubscribe: vi.fn() } } };
  });
  rpc.mockResolvedValue({ data: true, error: null });
  auth.initialize.mockResolvedValue({ error: null });
  auth.getSession.mockResolvedValue({ data: { session: null }, error: null });
});
afterEach(async () => {
  if (root) await act(async () => root.unmount());
  document.body.replaceChildren();
  vi.unstubAllGlobals();
});

async function render(path: string) {
  history.replaceState(null, "", path);
  const React = await import("react");
  act = React.act;
  const { createRoot } = await import("react-dom/client");
  const { default: App } = await import("../src/App");
  root = createRoot(document.body.appendChild(document.createElement("div")));
  await act(async () => root.render(React.createElement(App)));
}
async function settle() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}
function type(name: string, value: string) {
  const input = document.querySelector<HTMLInputElement>(
    `input[name="${name}"]`,
  )!;
  Object.getOwnPropertyDescriptor(
    HTMLInputElement.prototype,
    "value",
  )!.set!.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

it("signs in after a confirmation in another tab and opens the pending friend invite", async () => {
  auth.signUp.mockResolvedValue({ data: { session: null }, error: null });
  sessionStorage.setItem("sidebet_demo", "yes");
  await render("/SideBet/#invite/SB-ABC123");
  expect(document.querySelector("[role=dialog] h2")?.textContent).toContain(
    "Create your account",
  );
  await act(async () => {
    type("display_name", "Avery Cole");
    type("email", "avery@example.test");
    type("password", "TestA1");
  });
  await act(async () =>
    document.querySelector<HTMLFormElement>(".auth-panel")!.requestSubmit(),
  );
  expect(rpc).toHaveBeenCalledWith("sb_name_available", {
    candidate: "Avery Cole",
  });
  expect(auth.signUp).toHaveBeenCalledWith(
    expect.objectContaining({
      email: "avery@example.test",
      options: expect.objectContaining({
        emailRedirectTo: location.origin + "/SideBet/",
      }),
    }),
  );
  expect(document.querySelector("[role=dialog] h2")?.textContent).toContain(
    "Confirm your email",
  );
  await act(async () => notify("SIGNED_IN", session));
  await settle();
  expect(loadSnapshot).toHaveBeenCalled();
  expect(document.querySelector(".auth-panel")).toBeNull();
  expect(
    document.querySelector<HTMLInputElement>(".invite-content input[required]")
      ?.value,
  ).toEqual("SB-ABC123");
  expect(sessionStorage.getItem("sidebet_demo")).toBeNull();
  expect(document.querySelector(".invite-content .qr-card")).toBeNull();
  expect(location.hash).toBe("#home");
  expect(localStorage.getItem("sidebet_pending_invite")).toBeNull();
});

it("closes a waiting confirmation form when a second tab signs in without an invite", async () => {
  await render("/SideBet/");
  const login = Array.from(document.querySelectorAll("button")).find((b) =>
    /log in/i.test(b.textContent!),
  )!;
  await act(async () => login.click());
  const confirm = Array.from(
    document.querySelectorAll(".auth-panel button"),
  ).find((b) =>
    /resend confirmation/i.test(b.textContent!),
  ) as HTMLButtonElement;
  await act(async () => confirm.click());
  expect(document.querySelector("[role=dialog] h2")?.textContent).toContain(
    "Confirm your email",
  );
  await act(async () => notify("SIGNED_IN", session));
  await settle();
  expect(loadSnapshot).toHaveBeenCalled();
  expect(document.querySelector(".auth-panel")).toBeNull();
});

it("loads a verified signup session instead of a stale demo without requiring an additional auth event", async () => {
  sessionStorage.setItem("sidebet_demo", "yes");
  auth.getSession.mockResolvedValue({ data: { session }, error: null });
  await render("/SideBet/#type=signup&access_token=fixture");
  await settle();
  expect(loadSnapshot).toHaveBeenCalled();
  expect(document.body.textContent).toContain("Avery");
  expect(sessionStorage.getItem("sidebet_demo")).toBeNull();
});

it("recovers from used email links without showing provider text or dropping the user on an unexplained landing page", async () => {
  auth.initialize.mockResolvedValue({ error: { code: "otp_expired" } });
  await render(
    "/SideBet/#error=access_denied&error_code=otp_expired&error_description=untrusted",
  );
  expect(document.querySelector("[role=alert]")?.textContent).toMatch(
    /expired/,
  );
  expect(document.body.textContent).toContain("Resend confirmation email");
  expect(document.body.textContent).not.toContain("untrusted");
  expect(location.hash).toBe("");
  expect(loadSnapshot).not.toHaveBeenCalled();
});

it("keeps the password recovery prompt open across a sign-in refresh", async () => {
  auth.getSession.mockResolvedValue({ data: { session }, error: null });
  await render("/SideBet/#type=recovery&access_token=fixture");
  await act(async () => notify("SIGNED_IN", session));
  await settle();
  expect(document.querySelector("[role=dialog] h2")?.textContent).toContain(
    "Choose a new password",
  );
  expect(
    document.querySelector('input[autocomplete="new-password"]'),
  ).not.toBeNull();
});

it("rechecks the session when an email app returns without a cross-tab notification", async () => {
  await render("/SideBet/#invite/SB-ABC123");
  auth.getSession.mockResolvedValue({ data: { session }, error: null });
  await act(async () => {
    window.dispatchEvent(new Event("focus"));
  });
  await settle();
  expect(loadSnapshot).toHaveBeenCalled();
  expect(document.querySelector(".auth-panel")).toBeNull();
  expect(
    document.querySelector<HTMLInputElement>(".invite-content input[required]")
      ?.value,
  ).toEqual("SB-ABC123");
});

it("opens signup and accepts the invite when the browser blocks site preferences", async () => {
  auth.signUp.mockResolvedValue({ data: { session: null }, error: null });
  const get = vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
    throw new DOMException("Blocked");
  });
  const set = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
    throw new DOMException("Blocked");
  });
  const remove = vi
    .spyOn(Storage.prototype, "removeItem")
    .mockImplementation(() => {
      throw new DOMException("Blocked");
    });
  try {
    await render("/SideBet/#invite/SB-XYZ");
    await act(async () => {
      type("display_name", "Avery Cole");
      type("email", "avery@example.test");
      type("password", "TestA1");
    });
    await act(async () =>
      document.querySelector<HTMLFormElement>(".auth-panel")!.requestSubmit(),
    );
    expect(auth.signUp).toHaveBeenCalledOnce();
    await act(async () => notify("SIGNED_IN", session));
    await settle();
    expect(
      document.querySelector<HTMLInputElement>(
        ".invite-content input[required]",
      )?.value,
    ).toEqual("SB-XYZ");
  } finally {
    get.mockRestore();
    set.mockRestore();
    remove.mockRestore();
  }
});

it("discards an invalid callback but preserves an earlier valid account", async () => {
  auth.initialize.mockResolvedValue({ error: { code: "otp_expired" } });
  auth.getSession.mockResolvedValue({ data: { session }, error: null });
  await render("/SideBet/#error_code=otp_expired");
  await settle();
  expect(loadSnapshot).toHaveBeenCalled();
  expect(document.body.textContent).toContain("Avery");
  expect(document.body.textContent).toContain("existing account");
  expect(document.querySelector(".auth-panel")).toBeNull();
  expect(location.hash).toBe("");
});

it("ignores old anonymous sessions through signup, refocus and auth events", async () => {
  const guest = { user: { ...profile, is_anonymous: true } };
  auth.getSession.mockResolvedValue({ data: { session: guest }, error: null });
  await render("/SideBet/#invite/SB-XYZ");
  await act(async () => {
    notify("SIGNED_IN", guest);
    window.dispatchEvent(new Event("focus"));
  });
  await settle();
  expect(loadSnapshot).not.toHaveBeenCalled();
  expect(document.querySelector("[role=dialog] h2")?.textContent).toContain(
    "Create your account",
  );
  await act(async () => notify("SIGNED_IN", session));
  await settle();
  expect(
    document.querySelector<HTMLInputElement>(".invite-content input[required]")
      ?.value,
  ).toBe("SB-XYZ");
});

it("offers an immediate profile retry after a failed invite load and keeps the code", async () => {
  auth.getSession.mockResolvedValue({ data: { session }, error: null });
  loadSnapshot.mockRejectedValueOnce(new Error("Connection lost"));
  await render("/SideBet/#invite/SB-XYZ");
  await settle();
  const retry = document.querySelector<HTMLButtonElement>(
    ".global-error button",
  );
  expect(retry?.textContent).toBe("Try again");
  await act(async () => retry!.click());
  expect(
    document.querySelector<HTMLInputElement>(".invite-content input[required]")
      ?.value,
  ).toBe("SB-XYZ");
  expect(location.hash).toBe("#home");
});

async function submitAuth() {
  await act(async () =>
    document.querySelector<HTMLFormElement>(".auth-panel")!.requestSubmit(),
  );
}

it("prevents signup with a duplicate display name and keeps the form ready for a correction", async () => {
  rpc.mockResolvedValueOnce({ data: false, error: null });
  auth.signUp.mockResolvedValue({ data: { session: null }, error: null });
  await render("/SideBet/#invite/SB-ABC");
  await act(async () => {
    type("display_name", "  Avery   Cole ");
    type("email", "avery@example.test");
    type("password", "TestA1");
  });
  await submitAuth();
  expect(rpc).toHaveBeenCalledWith("sb_name_available", {
    candidate: "Avery Cole",
  });
  expect(auth.signUp).not.toHaveBeenCalled();
  expect(
    document.querySelector(".auth-panel [role=alert]")?.textContent,
  ).toMatch(/name is taken/);
  await act(async () => type("display_name", "Avery Cole 2"));
  await submitAuth();
  expect(auth.signUp).toHaveBeenCalledWith(
    expect.objectContaining({
      options: expect.objectContaining({
        data: { display_name: "Avery Cole 2" },
      }),
    }),
  );
});

it("never submits signup or leaks backend details when name availability is unavailable", async () => {
  rpc.mockResolvedValueOnce({
    data: null,
    error: { message: "backend details" },
  });
  await render("/SideBet/#invite/SB-ABC");
  await act(async () => {
    type("display_name", "Avery");
    type("email", "avery@example.test");
    type("password", "TestA1");
  });
  await submitAuth();
  expect(auth.signUp).not.toHaveBeenCalled();
  expect(
    document.querySelector(".auth-panel [role=alert]")?.textContent,
  ).toMatch(/couldn’t check/);
  expect(document.body.textContent).not.toContain("backend details");
});

it("offers Forgot password after a stale link, keeps the email and sends one recovery request to the safe app path", async () => {
  auth.resetPasswordForEmail.mockResolvedValue({ error: null });
  await render("/SideBet/?error_code=otp_expired");
  await act(async () => type("email", "avery@example.test"));
  const forgot = Array.from(
    document.querySelectorAll<HTMLButtonElement>(".auth-panel button"),
  ).find((b) => b.textContent === "Forgot password?");
  await act(async () => forgot!.click());
  expect(document.querySelector(".auth-panel [name=password]")).toBeNull();
  expect(
    document.querySelector(".auth-panel button[type=submit]")?.textContent,
  ).toContain("Send reset link");
  await submitAuth();
  expect(auth.resetPasswordForEmail).toHaveBeenCalledWith(
    "avery@example.test",
    {
      redirectTo: location.origin + "/SideBet/",
    },
  );
  expect(
    document.querySelector(".auth-panel [role=status]")?.textContent,
  ).toMatch(/If that email.*newest link/);
  await submitAuth();
  expect(auth.resetPasswordForEmail).toHaveBeenCalledOnce();
  expect(auth.updateUser).not.toHaveBeenCalled();
});

it("requires a matching compliant password and saves the new one for the recovered user", async () => {
  auth.getSession.mockResolvedValue({ data: { session }, error: null });
  auth.updateUser.mockResolvedValue({ data: { user: profile }, error: null });
  await render("/SideBet/#type=recovery&access_token=fixture");
  await settle();
  await act(async () => {
    type("password", "testa1");
    type("confirm_password", "testa1");
  });
  await submitAuth();
  expect(
    document.querySelector(".auth-panel [role=alert]")?.textContent,
  ).toMatch(/uppercase/);
  await act(async () => type("password", "TestA1"));
  await submitAuth();
  expect(
    document.querySelector(".auth-panel [role=alert]")?.textContent,
  ).toMatch(/don’t match/);
  expect(auth.updateUser).not.toHaveBeenCalled();
  await act(async () => type("confirm_password", "TestA1"));
  await submitAuth();
  expect(auth.updateUser).toHaveBeenCalledOnce();
  expect(auth.updateUser).toHaveBeenCalledWith({ password: "TestA1" });
  expect(document.querySelector(".auth-panel")).toBeNull();
  expect(document.body.textContent).toContain("Password updated");
});

it("does not reset another user's password after switching accounts in a second tab", async () => {
  auth.getSession.mockResolvedValue({ data: { session }, error: null });
  await render("/SideBet/#type=recovery&access_token=fixture");
  await settle();
  auth.getSession.mockResolvedValue({
    data: { session: { user: { id: "other-user" } } },
    error: null,
  });
  await act(async () => {
    type("password", "TestA1");
    type("confirm_password", "TestA1");
  });
  await submitAuth();
  expect(auth.updateUser).not.toHaveBeenCalled();
  expect(
    document.querySelector(".auth-panel [role=alert]")?.textContent,
  ).toMatch(/reset session ended/);
});

it("closes the recovery form immediately when another account signs in", async () => {
  auth.getSession.mockResolvedValue({ data: { session }, error: null });
  await render("/SideBet/#type=recovery&access_token=fixture");
  await settle();
  expect(
    document.querySelector(".auth-panel [name=confirm_password]"),
  ).not.toBeNull();
  await act(async () =>
    notify("SIGNED_IN", { user: { ...profile, id: "other-user" } }),
  );
  await settle();
  expect(document.querySelector(".auth-panel")).toBeNull();
  expect(auth.updateUser).not.toHaveBeenCalled();
});

it("denies a player navigating directly to the admin page without fetching admin records", async () => {
  auth.getSession.mockResolvedValue({ data: { session }, error: null });
  await render("/SideBet/#admin");
  await settle();
  expect(document.body.textContent).toContain("Owner access required");
  expect(rpc).not.toHaveBeenCalled();
  expect(document.querySelector(".admin-gate")).toBeNull();
});

it("unlocks owner controls only after checking the current account password", async () => {
  const snapshot = { ...(await loadSnapshot()), is_admin: true };
  loadSnapshot.mockResolvedValueOnce(snapshot);
  auth.getSession.mockResolvedValue({ data: { session }, error: null });
  auth.getUser.mockResolvedValue({
    data: { user: { ...profile, email: "owner@example.test" } },
    error: null,
  });
  auth.signInWithPassword.mockResolvedValue({
    data: { session, user: profile },
    error: null,
  });
  rpc.mockResolvedValueOnce({
    data: { users: [], bets: [], disputes: [], activity: [] },
    error: null,
  });
  await render("/SideBet/#admin");
  await settle();
  expect(document.body.textContent).toContain("Unlock dashboard");
  expect(rpc).not.toHaveBeenCalled();
  await act(async () => type("password", "fixture"));
  await act(async () =>
    document.querySelector<HTMLFormElement>(".admin-gate")!.requestSubmit(),
  );
  expect(auth.signInWithPassword).toHaveBeenCalledWith({
    email: "owner@example.test",
    password: "fixture",
  });
  expect(rpc).toHaveBeenCalledWith("sb_admin_dashboard");
  expect(document.body.textContent).toContain("Lock dashboard");
});

it("requires typed confirmation and a valid password before deleting the current player", async () => {
  auth.getSession.mockResolvedValue({ data: { session }, error: null });
  auth.getUser.mockResolvedValue({
    data: { user: { ...profile, email: "player@example.test" } },
    error: null,
  });
  auth.signInWithPassword
    .mockResolvedValueOnce({ error: { status: 400 } })
    .mockResolvedValue({ data: { session, user: profile }, error: null });
  auth.signOut.mockResolvedValue({ error: null });
  await render("/SideBet/#profile");
  await settle();
  await act(async () =>
    document
      .querySelector<HTMLButtonElement>(".account-danger button")!
      .click(),
  );
  const form = document.querySelector<HTMLFormElement>(".delete-form")!;
  expect(
    form.querySelector<HTMLButtonElement>("button[type=submit]")!.disabled,
  ).toBe(true);
  await act(async () => {
    type("password", "wrong");
    type("confirmation", "DELETE");
  });
  await act(async () => form.requestSubmit());
  expect(document.body.textContent).toContain("couldn’t verify");
  expect(rpc).not.toHaveBeenCalled();
  await act(async () => type("password", "fixture"));
  await act(async () => form.requestSubmit());
  expect(rpc).toHaveBeenCalledWith("sb_delete_account", {
    payload: { id: profile.id, confirmation: "DELETE" },
  });
  expect(auth.signOut).toHaveBeenCalledWith({ scope: "local" });
  expect(document.body.textContent).toContain("Your account has been deleted");
  expect(document.querySelector(".delete-form")).toBeNull();
});

it("keeps a sport through sign-in and refresh, and rotates for the next login", async () => {
  localStorage.setItem("sidebet_home_sport", "mountain-biking");
  await render("/SideBet/");
  const shot = () =>
    document
      .querySelector<HTMLImageElement>("img.sport-shot")
      ?.getAttribute("src");
  const first = shot();
  expect(first).toMatch(/^\.\/sports\//);
  expect(first).not.toContain("mountain-biking");
  await act(async () => notify("SIGNED_IN", session));
  await settle();
  expect(shot()).toBe(first);
  await act(async () => notify("SIGNED_IN", session));
  await settle();
  expect(shot()).toBe(first);
  await act(async () => notify("SIGNED_OUT", session));
  const second = shot();
  expect(second).toMatch(/^\.\/sports\//);
  expect(second).not.toBe(first);
  await act(async () => notify("SIGNED_IN", session));
  await settle();
  expect(shot()).toBe(second);
});

it("shows one cover without carousel controls and carries its question into a demo draft", async () => {
  await render("/SideBet/");
  const { sports } = await import("../src/sports");
  const images = document.querySelectorAll("img.sport-shot");
  expect(images).toHaveLength(1);
  expect(
    document.querySelector(
      '[aria-label="Next sport"],[aria-label="Previous sport"],.sport-controls',
    ),
  ).toBeNull();
  const current = sports.find(
    (s) => images[0].getAttribute("src") === "./sports/" + s.id + ".webp",
  )!;
  expect(document.querySelector(".sample-pick h2")?.textContent).toBe(
    current.question,
  );
  const click = async (selector: string) =>
    act(async () =>
      document.querySelector<HTMLButtonElement>(selector)!.click(),
    );
  await click(".sample-sides button:last-child");
  await click(".sample-return button");
  expect(
    document.querySelector<HTMLInputElement>('input[name="title"]')?.value,
  ).toBe(current.question);
  expect(document.querySelector<HTMLInputElement>("#stake")?.value).toBe("10");
  expect(
    document.querySelector<HTMLInputElement>('[aria-label="Choose outcome 2"]')
      ?.checked,
  ).toBe(true);
  expect(
    document.querySelector<HTMLInputElement>('[name="accept_backing"]')
      ?.checked,
  ).toBe(false);
});

it("opens the invite from quick navigation before the first friendship and keeps focus while typing", async () => {
  auth.getSession.mockResolvedValue({ data: { session }, error: null });
  await render("/SideBet/");
  await settle();
  const invite = document.querySelector<HTMLButtonElement>(
    '.mobile-nav [aria-haspopup="dialog"]',
  )!;
  expect(invite.textContent).toBe("Invite");
  await act(async () => invite.click());
  const field = document.querySelector<HTMLInputElement>(
    ".invite-content form input",
  )!;
  field.focus();
  await act(async () => {
    Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    )!.set!.call(field, "testcode");
    field.dispatchEvent(new Event("input", { bubbles: true }));
  });
  expect(document.activeElement).toBe(field);
  expect(document.querySelector(".app-layout")?.hasAttribute("inert")).toBe(
    true,
  );
  await act(async () =>
    document
      .querySelector<HTMLButtonElement>('[aria-label="Close dialog"]')!
      .click(),
  );
  expect(document.querySelector(".app-layout")?.hasAttribute("inert")).toBe(
    false,
  );
});

it("switches mobile destinations and keeps the chosen side when another outcome is removed", async () => {
  sessionStorage.setItem("sidebet_demo", "yes");
  await render("/SideBet/");
  const click = async (selector: string) =>
    act(async () =>
      document.querySelector<HTMLButtonElement>(selector)!.click(),
    );
  const tabs = Array.from(
    document.querySelectorAll<HTMLButtonElement>(".mobile-nav button"),
  );
  expect(tabs.map((t) => t.textContent)).toEqual([
    "Home",
    "Bets",
    "New bet",
    "Friends",
    "Settle",
  ]);
  for (const [i, hash] of [
    [1, "bets"],
    [3, "friends"],
    [4, "balances"],
    [0, "home"],
  ] as const) {
    await act(async () => tabs[i].click());
    expect(location.hash).toBe("#" + hash);
    expect(tabs[i].getAttribute("aria-current")).toBe("page");
  }
  await act(async () => tabs[2].click());
  expect(document.querySelector("#modal-title")?.textContent).toBe(
    "Create a bet",
  );
  await click(".outcome-inputs + button");
  await click('[aria-label="Choose outcome 3"]');
  await click('[aria-label="Remove outcome 1"]');
  expect(
    document
      .querySelector('[name="your_pick"]:checked')
      ?.getAttribute("aria-label"),
  ).toBe("Choose outcome 2");
  await click(".mobile-dismiss");
  expect(document.querySelector('[role="dialog"]')).toBeNull();
  expect(location.hash).toBe("#home");
});

it("offers native sharing for a live profile and leaves the copy link available if dismissed", async () => {
  const share = vi
    .fn()
    .mockRejectedValue(new DOMException("Dismissed", "AbortError"));
  Object.defineProperty(navigator, "share", {
    value: share,
    configurable: true,
  });
  try {
    auth.getSession.mockResolvedValue({ data: { session }, error: null });
    await render("/SideBet/");
    await settle();
    await act(async () =>
      document
        .querySelector<HTMLButtonElement>(
          '.mobile-nav [aria-haspopup="dialog"]',
        )!
        .click(),
    );
    await act(async () =>
      document.querySelector<HTMLButtonElement>(".mobile-share")!.click(),
    );
    expect(share).toHaveBeenCalledWith(
      expect.objectContaining({
        url: location.origin + "/SideBet/#invite/SB-123",
      }),
    );
    expect(document.querySelector(".share-link button")?.textContent).toContain(
      "Copy link",
    );
    expect(document.querySelector(".toast")).toBeNull();
  } finally {
    Reflect.deleteProperty(navigator, "share");
  }
});
