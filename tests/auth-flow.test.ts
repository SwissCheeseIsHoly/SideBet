// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const auth = vi.hoisted(() => ({
  initialize: vi.fn(),
  getSession: vi.fn(),
  onAuthStateChange: vi.fn(),
  signUp: vi.fn(),
  resend: vi.fn(),
}));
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
  supabase: { auth },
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
    type("password", "test-password");
  });
  await act(async () =>
    document.querySelector<HTMLFormElement>(".auth-panel")!.requestSubmit(),
  );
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
      type("password", "test-password");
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
