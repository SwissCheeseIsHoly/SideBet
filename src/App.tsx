import {
  authLinkKind,
  initialAuthLink,
  readPreference,
  savePreference,
  withoutAuthError,
  type AuthMode,
} from "./auth";

import AdminPanel from "./AdminPanel";
import { AccountDeletion, verifyPassword } from "./AccountDeletion";
import FrontDoor, { Brand } from "./FrontDoor";
import { chooseSport, sports, type Sport } from "./sports";
import { SportShot } from "./SportShot";
import { CreditInput } from "./CreditInput";
import { marketPrices, quoteBuy } from "./market";
import MarketTrading from "./MarketTrading";
import { Coffee, Briefcase, LayoutGrid } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import type { FormEvent, ReactNode } from "react";
import {
  ArrowDownLeft,
  ArrowUpRight,
  ArrowRight,
  Bell,
  Check,
  ChevronRight,
  CircleHelp,
  Clock3,
  Copy,
  Dices,
  Flag,
  Handshake,
  Home,
  Link2,
  LogOut,
  MessageCircle,
  Plus,
  Search,
  Settings2,
  Share2,
  ShieldCheck,
  Sparkles,
  Target,
  Trophy,
  Users,
  Wallet,
  X,
  Zap,
  RefreshCw,
} from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import type { Action, Bet, BetPreset, Profile, Snapshot } from "./types";
import { supabase, loadSnapshot, runAction } from "./data";
import { getDemoSnapshot, runDemoAction, resetDemo } from "./demo";
import { AuthForm, authTitles, authSubtitles } from "./AuthForm";
const categories = [
  "All bets",
  "Sports",
  "Game night",
  "Everyday",
  "Work",
  "Family",
];
const categoryIcon: Record<string, ReactNode> = {
  Sports: <Trophy size={18} />,
  "Game night": <Dices size={18} />,
  Everyday: <Coffee size={18} />,
  Work: <Briefcase size={18} />,
  Family: <Users size={18} />,
  Other: <Zap size={18} />,
};
const credits = (n: number) =>
  Number(n).toLocaleString(undefined, { maximumFractionDigits: 2 });
const dateLabel = (s: string) =>
  new Date(s).toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
const initials = (s: string) =>
  s
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((x) => x[0])
    .join("")
    .toUpperCase();
const avatarColors = [
  "#EBCFA6",
  "#CEDCB5",
  "#C7D8EC",
  "#E3C6DC",
  "#F0C1AD",
  "#D6D0ED",
];
const friendLink = (code: string) =>
  `${location.origin}${location.pathname}#invite/${encodeURIComponent(code)}`;
const shortError = (error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  return /sb_snapshot|schema cache|could not find.*function/i.test(message)
    ? "Your Supabase project needs the SideBet database update. Follow docs/SETUP.md, then try again."
    : message;
};
function Avatar({ person, size = "" }: { person?: Profile; size?: string }) {
  return (
    <span
      className={`avatar ${size}`}
      style={{ background: person?.avatar_color || "#dce0d1" }}
      title={person?.display_name}
    >
      {initials(person?.display_name || "?")}
    </span>
  );
}
function Empty({
  icon = <Target />,
  title,
  children,
}: {
  icon?: ReactNode;
  title: string;
  children: ReactNode;
}) {
  return (
    <div className="empty-state">
      <span className="empty-icon">{icon}</span>
      <h3>{title}</h3>
      <div>{children}</div>
    </div>
  );
}
function Modal({
  title,
  subtitle,
  onClose,
  children,
  wide = false,
}: {
  title: string;
  subtitle?: string;
  onClose: () => void;
  children: ReactNode;
  wide?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const previous = document.activeElement as HTMLElement;
    const old = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    ref.current?.focus();
    const handler = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      if (e.key === "Tab") {
        const els = Array.from(
          ref.current?.querySelectorAll<HTMLElement>(
            'button:not(:disabled),input:not(:disabled),select,textarea,a[href],[tabindex="0"]',
          ) || [],
        );
        const visible = els.filter((el) => el.getClientRects().length);
        const first = visible[0],
          last = visible.at(-1);
        if (
          e.shiftKey &&
          (document.activeElement === first ||
            document.activeElement === ref.current)
        ) {
          e.preventDefault();
          last?.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first?.focus();
        }
      }
    };
    document.addEventListener("keydown", handler);
    return () => {
      document.body.style.overflow = old;
      document.removeEventListener("keydown", handler);
      previous?.focus({ preventScroll: true });
    };
  }, [onClose]);
  return (
    <div
      className="modal-backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className={`modal ${wide ? "modal-wide" : ""}`}
        ref={ref}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby="modal-title"
      >
        <header className="modal-header">
          <div>
            <h2 id="modal-title">{title}</h2>
            {subtitle && <p>{subtitle}</p>}
          </div>
          <button
            className="icon-button"
            onClick={onClose}
            aria-label="Close dialog"
          >
            <X />
          </button>
        </header>
        {children}
        {wide && (
          <button
            type="button"
            className="secondary-btn mobile-dismiss"
            onClick={onClose}
          >
            Close
          </button>
        )}
      </div>
    </div>
  );
}

export default function App() {
  const [mode, setMode] = useState<"loading" | "landing" | "demo" | "live">(
    "loading",
  );
  const [sport, setSport] = useState<Sport>(sports[0]);
  const visitorSport = useRef<Sport | undefined>(undefined);
  const [state, setState] = useState<Snapshot | null>(null),
    [page, setPage] = useState("home");
  const [modal, setModal] = useState<
    "create" | "invite" | "auth" | "settle" | "delete" | null
  >(null);
  const [authMode, setAuthMode] = useState<AuthMode>("signup");
  const deleting = useRef(false);
  const [linkError, setLinkError] = useState(false);
  const [selected, setSelected] = useState<string | null>(null),
    [settleFriend, setSettleFriend] = useState("");
  const [error, setError] = useState(""),
    [toast, setToast] = useState(""),
    [busy, setBusy] = useState(false),
    [refreshing, setRefreshing] = useState(false);
  const [search, setSearch] = useState(""),
    [category, setCategory] = useState("All bets"),
    [filter, setFilter] = useState("active");
  const [inviteCode, setInviteCode] = useState(""),
    [ready, setReady] = useState(false);
  const [fromInvite, setFromInvite] = useState(false);
  const openedInvite = useRef("");
  const scope = useRef<{
    mode: typeof mode;
    userId: string | null;
    generation: number;
  }>({ mode: "loading", userId: null, generation: 0 });
  const snapshotRequest = useRef(0),
    actionInFlight = useRef(false),
    authIntent = useRef(false),
    recovering = useRef(false);
  function enterMode(next: typeof mode, userId: string | null = null) {
    if (scope.current.mode !== next || scope.current.userId !== userId) {
      // Only a new visit, sign-out or a change of player draws a new cover.
      // Repeated SIGNED_IN events for the same session never reach here.
      if (
        scope.current.mode === "loading" ||
        scope.current.mode === "live" ||
        next === "live"
      ) {
        const cover = chooseSport(
          userId,
          userId ? visitorSport.current : undefined,
        );
        visitorSport.current = userId ? undefined : cover;
        setSport(cover);
      }
      scope.current = {
        mode: next,
        userId,
        generation: scope.current.generation + 1,
      };
      snapshotRequest.current++;
      setState(null);
      setSelected(null);
      setSettleFriend("");
      setError("");
      setToast("");
      setRefreshing(false);
      setBusy(false);
      actionInFlight.current = false;
    }
    setMode(next);
  }
  function consumeInvite() {
    if (recovering.current) return;
    const pending = readPreference("sidebet_pending_invite");
    if (pending) {
      setInviteCode(pending);
      setFromInvite(true);
      setModal("invite");
      savePreference("sidebet_pending_invite", null);
    }
  }
  const refresh = async () => {
    const current = { ...scope.current };
    if (
      actionInFlight.current ||
      (current.mode !== "live" && current.mode !== "demo")
    )
      return;
    const request = ++snapshotRequest.current;
    setRefreshing(true);
    const relevant = () =>
      scope.current.generation === current.generation &&
      snapshotRequest.current === request;
    try {
      const data =
        current.mode === "demo" ? getDemoSnapshot() : await loadSnapshot();
      if (!relevant()) return;
      if (current.mode === "live" && data.profile.id !== current.userId) return;
      setState(data);
      setError("");
      if (current.mode === "live") consumeInvite();
    } catch (e) {
      if (relevant()) setError(shortError(e));
    } finally {
      if (relevant()) setRefreshing(false);
    }
  };
  useEffect(() => {
    let active = true,
      authEvents = 0,
      lastUserId: string | null = null;
    const loadSession = (userId: string) => {
      lastUserId = userId;
      // Confirmation can sign in this tab via a different tab's auth event.
      if (!recovering.current)
        setModal((current) => (current === "auth" ? null : current));
      savePreference("sidebet_demo", null);
      enterMode("live", userId);
      setReady(true);
      const generation = scope.current.generation;
      setTimeout(() => {
        if (active && scope.current.generation === generation) void refresh();
      }, 0);
    };
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, session) => {
      if (!active || session?.user.is_anonymous) return;
      if (event === "SIGNED_OUT") {
        authEvents++;
        lastUserId = null;
        setInviteCode("");
        setFromInvite(false);
        openedInvite.current = "";
        recovering.current = false;
        authIntent.current = false;
        enterMode("landing");
        setModal(null);
        setReady(true);
      }
      if ((event === "SIGNED_IN" || event === "PASSWORD_RECOVERY") && session) {
        authEvents++;
        if (
          event === "SIGNED_IN" &&
          scope.current.mode === "demo" &&
          lastUserId === session.user.id &&
          !authIntent.current
        )
          return;
        if (
          event === "SIGNED_IN" &&
          lastUserId &&
          session.user.id !== lastUserId
        )
          setModal(null);
        if (
          event === "SIGNED_IN" &&
          recovering.current &&
          session.user.id !== lastUserId
        ) {
          recovering.current = false;
          setModal(null);
        }
        if (event === "PASSWORD_RECOVERY") {
          recovering.current = true;
          setLinkError(false);
          setAuthMode("recovery");
          setModal("auth");
        }
        authIntent.current = false;
        loadSession(session.user.id);
      }
    });
    // Some in-app browsers miss the SDK's cross-tab sign-in notification.
    // Recheck storage when the user returns from their email app.
    const recheckSession = async () => {
      if (scope.current.mode !== "landing" && scope.current.mode !== "demo")
        return;
      const generation = scope.current.generation;
      const events = authEvents;
      try {
        const { data, error } = await supabase.auth.getSession();
        if (
          !active ||
          error ||
          !data.session ||
          data.session.user.is_anonymous ||
          events !== authEvents ||
          scope.current.generation !== generation ||
          (scope.current.mode === "demo" &&
            lastUserId === data.session.user.id &&
            !authIntent.current)
        )
          return;
        authEvents++;
        authIntent.current = false;
        loadSession(data.session.user.id);
      } catch {
        // Transient connectivity errors shouldn't interrupt a form in use.
      }
    };
    window.addEventListener("focus", recheckSession);
    const initialEvents = authEvents;
    // initialize() shares the SDK's existing initialization promise. getSession()
    // alone returns storage state and can hide a rejected email link.
    void supabase.auth
      .initialize()
      .then(async ({ error: callbackError }) => {
        const { data, error: err } = await supabase.auth.getSession();
        if (!active || authEvents !== initialEvents) return;
        if (err) throw err;
        const session = data.session?.user.is_anonymous ? null : data.session;
        const linkFailed =
          initialAuthLink &&
          (initialAuthLink === "error" || callbackError || !session);
        if (initialAuthLink) {
          const url = new URL(location.href);
          if (authLinkKind(url.hash, "")) url.hash = "";
          history.replaceState(history.state, "", withoutAuthError(url));
        }
        lastUserId = session?.user.id || null;
        if (session) {
          if (initialAuthLink === "recovery" && !linkFailed) {
            recovering.current = true;
            setAuthMode("recovery");
            setModal("auth");
          }
          loadSession(session.user.id);
          if (linkFailed)
            setToast(
              "Link unavailable. You’re still signed in to your existing account.",
            );
        } else if (linkFailed) {
          enterMode("landing");
          openAuth("login");
          setLinkError(true);
        } else if (
          readPreference("sidebet_demo") === "yes" &&
          !location.hash.startsWith("#invite/")
        ) {
          enterMode("demo");
          setState(getDemoSnapshot());
        } else enterMode("landing");
        setReady(true);
      })
      .catch((e) => {
        if (active && authEvents === initialEvents) {
          enterMode("landing");
          setError(shortError(e));
          setReady(true);
        }
      });
    return () => {
      active = false;
      scope.current.generation++;
      snapshotRequest.current++;
      window.removeEventListener("focus", recheckSession);
      subscription.unsubscribe();
    };
  }, []);
  useEffect(() => {
    const read = (event?: HashChangeEvent) => {
      const hash = location.hash.slice(1);
      // A pasted callback can change only the fragment on an existing tab.
      // Let the SDK consume a new session on a fresh page initialization.
      if (event && authLinkKind(location.hash, "")) {
        location.reload();
        return;
      }
      if (hash.startsWith("invite/")) {
        try {
          const code = decodeURIComponent(hash.slice(7));
          setInviteCode(code);
          savePreference("sidebet_pending_invite", code);
          if (mode === "live" && !recovering.current) {
            // Keep the invite until we have a profile, then consume it once.
            history.replaceState(history.state, "", "#home");
            setPage("home");
            if (event) consumeInvite();
          } else if (mode === "demo" && event) {
            savePreference("sidebet_demo", null);
            enterMode("landing");
            setModal(null);
          } else if (mode === "landing" && openedInvite.current !== code) {
            openedInvite.current = code;
            openAuth("signup");
          }
        } catch {
          setError(
            "This invite link is malformed. Ask your friend for a fresh link or enter their code.",
          );
        }
      } else if (
        [
          "",
          "how-it-works",
          "home",
          "bets",
          "friends",
          "balances",
          "profile",
          "activity",
          "admin",
        ].includes(hash)
      ) {
        setPage(hash || "home");
      }
    };
    read();
    window.addEventListener("hashchange", read);
    return () => window.removeEventListener("hashchange", read);
  }, [mode]);
  useEffect(() => {
    if (!toast) return;
    const id = setTimeout(() => setToast(""), 4500);
    return () => clearTimeout(id);
  }, [toast]);
  useEffect(() => {
    if (mode !== "live") return;
    const handler = () => {
      if (document.visibilityState === "visible") void refresh();
    };
    const interval = setInterval(handler, 20000);
    window.addEventListener("focus", handler);
    return () => {
      clearInterval(interval);
      window.removeEventListener("focus", handler);
    };
  }, [mode]);
  function navigate(next: string) {
    setPage(next);
    window.scrollTo(0, 0);
    setCategory("All bets");
    setFilter("active");
    location.hash = next;
    setSearch("");
  }
  const [idea, setIdea] = useState<BetPreset>();
  function exitDemo() {
    close();
    setIdea(undefined);
    savePreference("sidebet_demo", null);
    enterMode("landing");
    navigate("home");
  }
  function demo(preset?: BetPreset) {
    navigate("home");
    setIdea(preset);
    if (preset) setModal("create");
    savePreference("sidebet_demo", "yes");
    enterMode("demo");
    setState(getDemoSnapshot());
    setReady(true);
  }
  async function action(
    name: Action,
    payload: Record<string, unknown>,
    message = "Saved",
  ) {
    if (busy || actionInFlight.current) return false;
    const current = { ...scope.current };
    if (current.mode !== "demo" && current.mode !== "live") return false;
    actionInFlight.current = true;
    setBusy(true);
    setRefreshing(false);
    setError("");
    snapshotRequest.current++;
    const relevant = () => scope.current.generation === current.generation;
    try {
      let data: Snapshot;
      if (current.mode === "demo") {
        await runDemoAction(name, payload);
        data = getDemoSnapshot();
      } else {
        data = await runAction(name, payload);
      }
      if (
        !relevant() ||
        (current.mode === "live" && data.profile.id !== current.userId)
      )
        return false;
      setState(data);
      setToast(message);
      return true;
    } catch (e) {
      if (name === "trade_market" && current.mode === "live" && relevant()) {
        try {
          const fresh = await loadSnapshot();
          if (relevant() && fresh.profile.id === current.userId)
            setState(fresh);
        } catch {
          // Keep the original trade error visible if refreshing also fails.
        }
      }
      if (relevant()) setError(shortError(e));
      return false;
    } finally {
      if (relevant()) {
        actionInFlight.current = false;
        setBusy(false);
      }
    }
  }
  function openAuth(kind: "signup" | "login") {
    authIntent.current = true;
    setAuthMode(kind);
    setLinkError(false);
    setModal("auth");
  }
  async function copy(text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setToast("Copied to clipboard");
    } catch {
      setToast("Copy isn’t available here. Select and copy the link below.");
    }
  }
  const close = useCallback(() => {
    if (deleting.current) return;
    authIntent.current = false;
    recovering.current = false;
    setModal(null);
    setSelected(null);
    setError("");
  }, []);
  const closeInvite = useCallback(() => {
    setInviteCode("");
    setFromInvite(false);
    close();
  }, [close]);
  const me = state?.profile;
  const isOwner = mode === "live" && state?.is_admin === true;
  const person = (id: string) =>
    id === me?.id ? me : state?.profiles.find((p) => p.id === id);
  const myId = me?.id || "";
  const friends =
    state?.friendships
      .filter((f) => f.status === "accepted")
      .map((f) => person(f.sender_id === myId ? f.recipient_id : f.sender_id))
      .filter((p): p is Profile => !!p) || [];
  const requests =
    state?.friendships.filter(
      (f) => f.status === "pending" && f.recipient_id === myId,
    ) || [];
  const pendingSettlements =
    state?.settlements.filter(
      (s) => s.status === "pending" && s.creditor_id === myId,
    ) || [];
  // Update visible controls exactly when the next scheduled lock passes, even in demo.
  const [, setLockTick] = useState(0);
  const nextLock = Math.min(
    ...(state?.bets ?? [])
      .map((b) =>
        b.status === "open" && b.deadline ? Date.parse(b.deadline) : Infinity,
      )
      .filter((time) => time > Date.now()),
  );
  useEffect(() => {
    if (!Number.isFinite(nextLock)) return;
    let timer: number;
    const schedule = () => {
      const remaining = nextLock - Date.now();
      if (remaining <= 0) setLockTick((n) => n + 1);
      else
        timer = window.setTimeout(schedule, Math.min(remaining, 2_000_000_000));
    };
    schedule();
    return () => window.clearTimeout(timer);
  }, [nextLock]);
  const invitedBets =
    state?.bets.filter(
      (b) =>
        state.participants.some(
          (p) =>
            p.bet_id === b.id && p.user_id === myId && p.status === "invited",
        ) &&
        b.status === "open" &&
        (!b.deadline || new Date(b.deadline) > new Date()),
    ) || [];
  const pendingResults =
    state?.bets.filter(
      (b) =>
        b.status === "proposed" &&
        state.participants.some(
          (p) =>
            p.bet_id === b.id && p.user_id === myId && p.status === "joined",
        ) &&
        !state.votes.some(
          (v) => v.bet_id === b.id && v.user_id === myId && v.approved,
        ),
    ) || [];
  const pendingCount =
    requests.length +
    pendingSettlements.length +
    invitedBets.length +
    pendingResults.length;
  const showPrompt = !friends.length || pendingCount > 0;
  const owed =
    state?.obligations
      .filter((o) => o.creditor_id === myId)
      .reduce((n, o) => n + Number(o.remaining), 0) || 0;
  const owe =
    state?.obligations
      .filter((o) => o.debtor_id === myId)
      .reduce((n, o) => n + Number(o.remaining), 0) || 0;
  const activeBets =
    state?.bets.filter((b) => !["resolved", "cancelled"].includes(b.status)) ||
    [];
  const resolved =
    state?.bets.filter(
      (b) =>
        b.status === "resolved" &&
        state.participants.some(
          (p) =>
            p.bet_id === b.id && p.user_id === myId && p.status === "joined",
        ),
    ) || [];
  const wins = resolved.filter((b) =>
    b.market_kind === "lmsr"
      ? state?.obligations.some(
          (o) => o.bet_id === b.id && o.creditor_id === myId,
        )
      : state?.participants.some(
          (p) =>
            p.bet_id === b.id && p.user_id === myId && p.option === b.outcome,
        ),
  ).length;
  const bet = state?.bets.find((b) => b.id === selected);
  const filtered =
    state?.bets
      .filter((b) =>
        page === "home" || filter === "active"
          ? !["resolved", "cancelled"].includes(b.status)
          : filter === "history"
            ? ["resolved", "cancelled"].includes(b.status)
            : invitedBets.includes(b),
      )
      .filter((b) => category === "All bets" || b.category === category)
      .filter((b) =>
        `${b.title} ${b.description}`
          .toLowerCase()
          .includes(search.toLowerCase()),
      ) || [];
  const balancePeers = state
    ? Array.from(
        new Set([
          ...friends.map((f) => f.id),
          ...state.obligations.flatMap((o) => [o.debtor_id, o.creditor_id]),
          ...state.settlements.flatMap((s) => [s.debtor_id, s.creditor_id]),
        ]),
      )
        .filter((id) => id !== myId)
        .map(person)
        .filter((p): p is Profile => !!p)
    : [];
  const directionalBalance = (id: string, side: "owe" | "owed") =>
    state?.obligations
      .filter((o) =>
        side === "owe"
          ? o.debtor_id === myId && o.creditor_id === id
          : o.creditor_id === myId && o.debtor_id === id,
      )
      .reduce((n, o) => n + Number(o.remaining), 0) || 0;
  function startBet() {
    setIdea(undefined);
    setModal(friends.length ? "create" : "invite");
  }
  function statusLabel(b: Bet) {
    if (b.status === "open" && b.deadline && new Date(b.deadline) <= new Date())
      return "Ready for a result";
    return {
      open: "Open for picks",
      locked: "Picks locked",
      proposed: "Confirm the result",
      resolved: "All settled on a result",
      cancelled: "Cancelled",
    }[b.status];
  }
  function betCard(b: Bet) {
    const ps = state!.participants.filter(
      (p) => p.bet_id === b.id && p.status === "joined",
    );
    const mine = ps.find((p) => p.user_id === myId);
    const invited = invitedBets.includes(b);
    const prices =
      b.market_kind === "lmsr" && b.quantities && b.liquidity
        ? marketPrices({ quantities: b.quantities, subsidy: b.liquidity })
        : null;
    return (
      <button
        className={`bet-card category-${b.category.toLowerCase().replace(" ", "-")}`}
        key={b.id}
        onClick={() => setSelected(b.id)}
      >
        <div className="bet-card-top">
          <span className="category-icon">
            {categoryIcon[b.category] || <Target size={18} />}
          </span>
          <span
            className={`status ${b.status === "proposed" || invited ? "status-amber" : b.status === "resolved" ? "status-purple" : ""}`}
          >
            <i />
            {invited ? "You’re invited" : statusLabel(b)}
          </span>
          <ArrowUpRight className="card-arrow" size={19} />
        </div>
        <span className="bet-category">{b.category}</span>
        <h3>{b.title}</h3>
        <p className="bet-description">
          {b.description || "A friendly challenge. What’s your call?"}
        </p>
        <div className="outcome-pills">
          {b.options.slice(0, 3).map((o, index) => {
            const picked = prices
              ? state?.market_positions?.some(
                  (p) =>
                    p.bet_id === b.id &&
                    p.user_id === myId &&
                    p.option_index === index &&
                    p.shares > 0,
                )
              : mine?.option === o;
            return (
              <span className={picked ? "picked" : ""} key={o}>
                {picked && <Check size={13} />} {o}{" "}
                {prices && <b>{Math.round(prices[index] * 100)}%</b>}
              </span>
            );
          })}
          {b.options.length > 3 && <span>+{b.options.length - 3}</span>}
        </div>
        <div className="card-bottom">
          <span className="avatar-stack">
            {ps.slice(0, 3).map((p) => (
              <Avatar key={p.user_id} person={person(p.user_id)} size="tiny" />
            ))}
            <span>{ps.length} playing</span>
          </span>
          <span className="stake">
            {prices ? (
              "Flexible wager"
            ) : (
              <>
                <strong>{credits(b.stake)}</strong> cr / person
              </>
            )}
          </span>
        </div>
        <div className="card-deadline">
          <Clock3 size={12} />
          {b.status === "resolved"
            ? `Result: ${b.outcome}`
            : b.status !== "open"
              ? statusLabel(b)
              : b.deadline
                ? `Locks ${dateLabel(b.deadline)}`
                : "Host locks manually"}
        </div>
      </button>
    );
  }
  function requestsPanel() {
    return (
      <>
        {requests.map((r) => (
          <div className="request-row" key={r.id}>
            <Avatar person={person(r.sender_id)} />
            <div>
              <strong>{person(r.sender_id)?.display_name || "A friend"}</strong>
              <p>Wants to join your circle</p>
            </div>
            <button
              className="small-btn"
              disabled={busy}
              onClick={() =>
                action(
                  "respond_friend",
                  { id: r.id, accept: true },
                  "You’re connected!",
                )
              }
            >
              Accept
            </button>
            <button
              className="icon-button"
              disabled={busy}
              onClick={() =>
                action(
                  "respond_friend",
                  { id: r.id, accept: false },
                  "Request declined",
                )
              }
              aria-label="Decline friend request"
            >
              <X size={16} />
            </button>
          </div>
        ))}
        {invitedBets.map((b) => (
          <button
            className="request-row row-button"
            key={b.id}
            onClick={() => setSelected(b.id)}
          >
            <span className="mini-icon">
              {categoryIcon[b.category] || <Target size={18} />}
            </span>
            <div>
              <strong>{b.title}</strong>
              <p>
                You’re invited ·{" "}
                {b.market_kind === "lmsr"
                  ? "Choose your wager"
                  : credits(b.stake) + " credits each"}
              </p>
            </div>
            <ChevronRight size={18} />
          </button>
        ))}
        {pendingResults.map((b) => (
          <button
            className="request-row row-button"
            key={b.id}
            onClick={() => setSelected(b.id)}
          >
            <span className="mini-icon">
              <Flag size={19} />
            </span>
            <div>
              <strong>{b.title}</strong>
              <p>Confirm result: {b.outcome}</p>
            </div>
            <ChevronRight size={18} />
          </button>
        ))}
        {pendingSettlements.map((s) => (
          <div className="settlement-request" key={s.id}>
            <div className="request-row">
              <Avatar person={person(s.debtor_id)} />
              <div>
                <strong>
                  {person(s.debtor_id)?.display_name} marked {credits(s.amount)}{" "}
                  credits paid
                </strong>
                <p>
                  Via {s.method} · {dateLabel(s.created_at)}
                </p>
              </div>
            </div>
            <p className="payment-note">“{s.note}”</p>
            <div className="inline-actions">
              <button
                className="small-btn"
                disabled={busy}
                onClick={() =>
                  action(
                    "respond_settlement",
                    { id: s.id, accept: true },
                    "Payment confirmed. Your balance is updated.",
                  )
                }
              >
                Accept payment note
              </button>
              <button
                className="small-btn secondary"
                disabled={busy}
                onClick={() =>
                  action(
                    "respond_settlement",
                    { id: s.id, accept: false },
                    "Note declined. The balance is unchanged.",
                  )
                }
              >
                Decline
              </button>
            </div>
          </div>
        ))}
      </>
    );
  }

  return (
    <>
      {mode === "loading" || !ready ? (
        <main className="loading-screen">
          <Brand />
          <span className="loading-dot" />
          <p>Getting your circle together…</p>
        </main>
      ) : mode === "landing" || page === "how-it-works" ? (
        <FrontDoor
          sport={sport}
          guide={page === "how-it-works"}
          invited={!!inviteCode}
          signedIn={mode !== "landing"}
          error={error}
          login={() => {
            if (page === "how-it-works") navigate("home");
            openAuth("login");
          }}
          signup={() => {
            if (page === "how-it-works") navigate("home");
            openAuth("signup");
          }}
          navigate={navigate}
          onDemo={demo}
        />
      ) : (
        <div className="app-layout" inert={!!modal || !!bet}>
          <aside className="sidebar">
            <a
              href="#home"
              className="brand-link"
              onClick={() => navigate("home")}
            >
              <Brand />
            </a>
            <div className="sidebar-label">MENU</div>
            <nav aria-label="Main navigation">
              {[
                { id: "home", label: "Overview", icon: Home },
                { id: "bets", label: "Your bets", icon: Target },
                { id: "friends", label: "Friends", icon: Users },
                { id: "balances", label: "Settle up", icon: Wallet },
                { id: "activity", label: "Inbox", icon: Bell },
                ...(isOwner
                  ? [{ id: "admin", label: "Admin", icon: ShieldCheck }]
                  : []),
              ].map((n) => (
                <button
                  key={n.id}
                  className={`nav-item ${page === n.id ? "active" : ""}`}
                  aria-current={page === n.id ? "page" : undefined}
                  onClick={() => navigate(n.id)}
                >
                  <n.icon size={19} />
                  {n.label}
                  {n.id === "activity" && pendingCount > 0 && (
                    <span className="nav-badge">{pendingCount}</span>
                  )}
                </button>
              ))}
            </nav>
            <button className="new-bet-sidebar" onClick={startBet}>
              <Plus size={18} />{" "}
              {friends.length ? "Create a bet" : "Invite a friend"}
            </button>
            <div className="sidebar-bottom">
              <div className="sidebar-promo">
                <div className="promo-icon">
                  <Sparkles size={21} />
                </div>
                <strong>Better with your people.</strong>
                <p>Bring a friend. Start a rivalry.</p>
                <button onClick={() => setModal("invite")}>
                  Invite a friend <ArrowUpRight size={16} />
                </button>
              </div>
              <button
                className="sidebar-help"
                onClick={() => navigate("how-it-works")}
              >
                <CircleHelp size={17} /> How SideBet works
              </button>
              <button
                className={`sidebar-profile ${page === "profile" ? "selected" : ""}`}
                onClick={() => navigate("profile")}
              >
                <Avatar person={me} />
                <span>
                  <strong>{me?.display_name || "Your profile"}</strong>
                  <small>@{me?.handle || "sidebet"}</small>
                </span>
                <Settings2 size={17} />
              </button>
            </div>
          </aside>
          <div className="app-main">
            <header className="topbar">
              <div>
                <a
                  className="mobile-brand"
                  href="#home"
                  onClick={() => navigate("home")}
                  aria-label="SideBet home"
                >
                  <Brand />
                </a>
                <span className="breadcrumb">
                  SideBet <ChevronRight size={14} />{" "}
                  <strong>
                    {
                      {
                        home: "Overview",
                        bets: "Your bets",
                        friends: "Friends",
                        balances: "Settle up",
                        profile: "Profile",
                        activity: "Inbox",
                        admin: "Admin",
                      }[page]
                    }
                  </strong>
                </span>
              </div>
              <div className="topbar-actions">
                <span className="credit-label">
                  <span className="live-dot" />
                  {mode === "demo" ? "DEMO" : "PRIVATE GROUP"}
                </span>
                <button
                  className={`icon-button ${refreshing ? "spinning" : ""}`}
                  onClick={() => void refresh()}
                  aria-label="Refresh data"
                  disabled={refreshing}
                >
                  <RefreshCw size={17} />
                </button>
                <button
                  className="icon-button notification-button"
                  aria-current={page === "activity" ? "page" : undefined}
                  aria-label={`Inbox, ${pendingCount} pending items`}
                  onClick={() => navigate("activity")}
                >
                  <Bell size={20} />
                  {pendingCount > 0 && (
                    <i aria-hidden="true">
                      {pendingCount > 99 ? "99+" : pendingCount}
                    </i>
                  )}
                </button>
                <button
                  className="profile-trigger"
                  aria-current={page === "profile" ? "page" : undefined}
                  aria-label="View profile"
                  onClick={() => navigate("profile")}
                >
                  <Avatar person={me} size="small" />
                </button>
              </div>
            </header>
            {mode === "demo" && (
              <div className="demo-banner">
                <span>
                  <Sparkles size={14} /> Demo · Sample friends and credits
                </span>
                <div>
                  <button onClick={exitDemo}>Exit demo</button>
                  <button onClick={() => openAuth("signup")}>
                    Sign up <ArrowRight size={14} />
                  </button>
                </div>
              </div>
            )}
            <main className="content">
              {error && (!modal || !state) && !selected && (
                <div className="global-error" role="alert">
                  {error}
                  <button className="text-btn" onClick={() => void refresh()}>
                    Try again
                  </button>
                </div>
              )}
              {!state ? (
                <Empty
                  title={
                    error
                      ? "Couldn’t load your account"
                      : "Loading your dashboard…"
                  }
                  icon={<Settings2 />}
                >
                  {error && (
                    <p>
                      Check your connection and try refreshing. Your account is
                      still saved.
                    </p>
                  )}
                </Empty>
              ) : (
                <>
                  {state.suspended && (
                    <p className="form-error" role="status">
                      New bets, purchases, friend requests and comments are
                      suspended. You can still sell existing shares before lock,
                      confirm results and settle up.
                    </p>
                  )}
                  {page === "admin" &&
                    (isOwner ? (
                      <AdminPanel
                        userId={myId}
                        unlock={(password) => verifyPassword(myId, password)}
                      />
                    ) : (
                      <Empty title="Owner access required">
                        <button
                          className="secondary-btn"
                          onClick={() => navigate("home")}
                        >
                          Back to dashboard
                        </button>
                      </Empty>
                    ))}
                  {(page === "home" || page === "bets") && (
                    <>
                      <div
                        className={
                          page === "home" && !showPrompt
                            ? "page-heading dashboard-cover"
                            : "page-heading"
                        }
                      >
                        {page === "home" && !showPrompt && (
                          <SportShot sport={sport} compact />
                        )}
                        <div>
                          <span className="eyebrow">
                            {page === "home"
                              ? `HEY, ${me?.display_name.split(" ")[0].toUpperCase()}`
                              : "MAKE YOUR CALL"}
                          </span>
                          <h1>
                            {page === "home" ? "Your dashboard" : "Your bets"}
                          </h1>
                          <p>
                            {page === "home"
                              ? "Your private bets, invites and credit balances."
                              : "Review open bets, invitations and past results."}
                          </p>
                        </div>
                        <button className="primary-btn" onClick={startBet}>
                          <Plus size={18} />{" "}
                          {friends.length ? "Create a bet" : "Invite a friend"}
                        </button>
                      </div>
                      {page === "home" && (
                        <>
                          {showPrompt && (
                            <section className="next-up dashboard-cover">
                              <SportShot sport={sport} compact />
                              <div>
                                <span className="eyebrow">
                                  {pendingCount ? "INBOX" : "GET STARTED"}
                                </span>
                                <h2>
                                  {pendingCount
                                    ? `${pendingCount} ${pendingCount === 1 ? "item needs" : "items need"} your attention`
                                    : "Invite your first friend"}
                                </h2>
                                <p>
                                  {pendingCount
                                    ? "Check your invites, results and payment notes."
                                    : "Share your link or scan a QR code. Once you’re connected, start a private bet."}
                                </p>
                                <button
                                  className="primary-btn"
                                  onClick={() =>
                                    pendingCount
                                      ? navigate("activity")
                                      : setModal("invite")
                                  }
                                >
                                  {pendingCount
                                    ? "Open inbox"
                                    : "Invite a friend"}{" "}
                                  <ArrowRight size={16} />
                                </button>
                              </div>
                            </section>
                          )}
                          <div className="stat-grid">
                            <button
                              className="stat-card"
                              onClick={() => navigate("bets")}
                            >
                              <span className="stat-icon green">
                                <Target size={20} />
                              </span>
                              <div>
                                <span>Active bets</span>
                                <strong>
                                  {activeBets.length}
                                  <small>open</small>
                                </strong>
                              </div>
                              <ArrowUpRight size={16} />
                            </button>
                            <button
                              className="stat-card"
                              onClick={() => navigate("balances")}
                            >
                              <span className="stat-icon blue">
                                <ArrowDownLeft size={20} />
                              </span>
                              <div>
                                <span>You’re owed</span>
                                <strong>
                                  {credits(owed)}
                                  <small>credits</small>
                                </strong>
                              </div>
                              <ArrowUpRight size={16} />
                            </button>
                            <button
                              className="stat-card"
                              onClick={() => navigate("balances")}
                            >
                              <span className="stat-icon peach">
                                <ArrowUpRight size={20} />
                              </span>
                              <div>
                                <span>You owe</span>
                                <strong>
                                  {credits(owe)}
                                  <small>credits</small>
                                </strong>
                              </div>
                              <ArrowUpRight size={16} />
                            </button>
                            <button
                              className="stat-card"
                              onClick={() => navigate("friends")}
                            >
                              <span className="stat-icon lavender">
                                <Users size={20} />
                              </span>
                              <div>
                                <span>Friends</span>
                                <strong>
                                  {friends.length}
                                  <small>
                                    {friends.length === 1
                                      ? "friend"
                                      : "friends"}
                                  </small>
                                </strong>
                              </div>
                              <ArrowUpRight size={16} />
                            </button>
                          </div>
                        </>
                      )}
                      <div
                        className={page === "home" ? "dashboard-columns" : ""}
                      >
                        <section className="bets-section">
                          <div className="section-title">
                            <h2>
                              {page === "home" ? "Active bets" : "Bets"}{" "}
                              <span className="count-pill">
                                {filtered.length}
                              </span>
                            </h2>
                            {page === "home" ? (
                              <button
                                className="text-btn"
                                onClick={() => navigate("bets")}
                              >
                                View all <ArrowRight size={16} />
                              </button>
                            ) : (
                              <div className="tabs">
                                {[
                                  ["active", "Active"],
                                  ["invites", "Invitations"],
                                  ["history", "History"],
                                ].map(([v, l]) => (
                                  <button
                                    key={v}
                                    className={filter === v ? "selected" : ""}
                                    aria-pressed={filter === v}
                                    onClick={() => setFilter(v)}
                                  >
                                    {l}
                                  </button>
                                ))}
                              </div>
                            )}
                          </div>
                          <div className="bet-tools">
                            <div className="category-filters">
                              {categories.map((c) => (
                                <button
                                  key={c}
                                  className={category === c ? "selected" : ""}
                                  aria-pressed={category === c}
                                  onClick={() => setCategory(c)}
                                >
                                  {c === "All bets" ? (
                                    <LayoutGrid size={15} />
                                  ) : (
                                    categoryIcon[c]
                                  )}{" "}
                                  {c}
                                </button>
                              ))}
                            </div>
                            {page === "bets" && (
                              <label className="search-input">
                                <Search size={16} />
                                <input
                                  type="search"
                                  enterKeyHint="search"
                                  onKeyDown={(e) => {
                                    if (e.key === "Enter")
                                      e.currentTarget.blur();
                                  }}
                                  aria-label="Search bets"
                                  placeholder="Find a friendly wager…"
                                  value={search}
                                  onChange={(e) => setSearch(e.target.value)}
                                />
                              </label>
                            )}
                          </div>
                          {filtered.length ? (
                            <div className="bet-grid">
                              {filtered.map(betCard)}
                            </div>
                          ) : (
                            <Empty title="Your next good story starts here.">
                              <p>
                                {search
                                  ? "No bets match that search. Try another word."
                                  : friends.length
                                    ? "Create a bet, invite your people, and see who calls it."
                                    : "Connect with a friend to start a private bet."}
                              </p>
                              <button
                                className="primary-btn"
                                onClick={startBet}
                              >
                                <Plus size={16} />{" "}
                                {friends.length
                                  ? "Create a bet"
                                  : "Invite a friend"}
                              </button>
                            </Empty>
                          )}
                        </section>
                        {page === "home" && (
                          <aside className="right-column">
                            <section className="circle-panel">
                              <div className="section-title">
                                <h2>Friends</h2>
                                <button
                                  className="icon-button"
                                  onClick={() => setModal("invite")}
                                  aria-label="Invite a friend"
                                >
                                  <Plus size={17} />
                                </button>
                              </div>
                              {friends.slice(0, 4).map((f) => {
                                const net =
                                  directionalBalance(f.id, "owed") -
                                  directionalBalance(f.id, "owe");
                                return (
                                  <button
                                    className="friend-mini"
                                    key={f.id}
                                    onClick={() => navigate("balances")}
                                  >
                                    <Avatar person={f} />
                                    <span>
                                      <strong>{f.display_name}</strong>
                                      <small>
                                        {net === 0
                                          ? "All squared up"
                                          : net > 0
                                            ? `${credits(net)} cr ahead overall`
                                            : `${credits(-net)} cr behind overall`}
                                      </small>
                                    </span>
                                    {net === 0 ? (
                                      <Check size={15} className="muted" />
                                    ) : (
                                      <ArrowUpRight
                                        size={15}
                                        className="muted"
                                      />
                                    )}
                                  </button>
                                );
                              })}
                              {!friends.length && (
                                <p className="muted">
                                  Friends belong here. Invite your first friend.
                                </p>
                              )}
                              <button
                                className="invite-outline"
                                onClick={() => setModal("invite")}
                              >
                                <Link2 size={16} /> Invite your people
                              </button>
                            </section>
                            <section className="idea-panel">
                              <span className="eyebrow">
                                <Sparkles size={14} /> LITTLE BET, BIG ENERGY
                              </span>
                              <span className="idea-emoji">🍕</span>
                              <h3>
                                “Bet I can guess
                                <br />
                                your pizza order.”
                              </h3>
                              <p>Not every bet needs a scoreboard.</p>
                              <button className="text-btn" onClick={startBet}>
                                Make your own <ArrowUpRight size={15} />
                              </button>
                            </section>
                            {pendingCount > 0 && (
                              <button
                                className="inbox-nudge"
                                onClick={() => navigate("activity")}
                              >
                                <span className="stat-icon peach">
                                  <Bell size={18} />
                                </span>
                                <div>
                                  <strong>
                                    {pendingCount}{" "}
                                    {pendingCount === 1 ? "thing" : "things"}{" "}
                                    for you
                                  </strong>
                                  <small>
                                    Requests, results & settlement notes
                                  </small>
                                </div>
                                <ChevronRight size={16} />
                              </button>
                            )}
                          </aside>
                        )}
                      </div>
                    </>
                  )}
                  {page === "friends" && (
                    <>
                      <div className="page-heading">
                        <div>
                          <span className="eyebrow">BETTER TOGETHER</span>
                          <h1>Friends</h1>
                          <p>
                            For friends, family, coworkers, and your favorite
                            rivals.
                          </p>
                        </div>
                        <button
                          className="primary-btn"
                          onClick={() => setModal("invite")}
                        >
                          <Plus size={18} /> Add a friend
                        </button>
                      </div>
                      <div className="friend-invite-strip">
                        <div>
                          <Link2 size={25} />
                          <div>
                            <h3>Good times are one invite away.</h3>
                            <p>
                              Share your personal link or scan your QR code to
                              connect.
                            </p>
                          </div>
                        </div>
                        <button
                          className="dark-btn"
                          onClick={() => setModal("invite")}
                        >
                          Add or invite a friend <ArrowRight size={16} />
                        </button>
                      </div>
                      {requests.length > 0 && (
                        <section className="panel">
                          <h2>
                            Friend requests{" "}
                            <span className="count-pill">
                              {requests.length}
                            </span>
                          </h2>
                          {requests.map((r) => (
                            <div className="request-row" key={r.id}>
                              <Avatar person={person(r.sender_id)} />
                              <div>
                                <strong>
                                  {person(r.sender_id)?.display_name}
                                </strong>
                                <p>@{person(r.sender_id)?.handle}</p>
                              </div>
                              <button
                                className="small-btn"
                                disabled={busy}
                                onClick={() =>
                                  action(
                                    "respond_friend",
                                    { id: r.id, accept: true },
                                    "Friend added!",
                                  )
                                }
                              >
                                Accept
                              </button>
                              <button
                                className="small-btn secondary"
                                disabled={busy}
                                onClick={() =>
                                  action(
                                    "respond_friend",
                                    { id: r.id, accept: false },
                                    "Request declined",
                                  )
                                }
                              >
                                Decline
                              </button>
                            </div>
                          ))}
                        </section>
                      )}
                      <div className="section-title">
                        <h2>
                          The usual suspects{" "}
                          <span className="count-pill">{friends.length}</span>
                        </h2>
                      </div>
                      <div className="friends-grid">
                        {friends.map((f) => (
                          <article className="friend-card" key={f.id}>
                            <Avatar person={f} size="large" />
                            <h3>{f.display_name}</h3>
                            <span className="muted">@{f.handle}</span>
                            <p>
                              {f.bio || "Always up for a friendly challenge."}
                            </p>
                            <div className="friend-balance">
                              <span>
                                You owe{" "}
                                <b>
                                  {credits(directionalBalance(f.id, "owe"))} cr
                                </b>
                              </span>
                              <span>
                                Owes you{" "}
                                <b>
                                  {credits(directionalBalance(f.id, "owed"))} cr
                                </b>
                              </span>
                            </div>
                            <button
                              className="secondary-btn"
                              onClick={() => {
                                setIdea({
                                  title: "",
                                  category: "Sports",
                                  friendId: f.id,
                                });
                                setModal("create");
                              }}
                            >
                              Make a bet <ArrowUpRight size={15} />
                            </button>
                          </article>
                        ))}
                      </div>
                      {!friends.length && (
                        <Empty
                          icon={<Users />}
                          title="Invite your first friend"
                        >
                          <p>
                            Send your personal invite, or enter a friend’s code.
                          </p>
                          <button
                            className="primary-btn"
                            onClick={() => setModal("invite")}
                          >
                            Add a friend
                          </button>
                        </Empty>
                      )}
                      {state.friendships.some(
                        (f) => f.sender_id === myId && f.status === "pending",
                      ) && (
                        <section className="panel">
                          <h2>Sent requests</h2>
                          {state.friendships
                            .filter(
                              (f) =>
                                f.sender_id === myId && f.status === "pending",
                            )
                            .map((f) => (
                              <div className="request-row" key={f.id}>
                                <Avatar person={person(f.recipient_id)} />
                                <div>
                                  <strong>
                                    {person(f.recipient_id)?.display_name ||
                                      "Friend request"}
                                  </strong>
                                  <p>Waiting for them to accept</p>
                                </div>
                                <span className="status status-amber">
                                  Pending
                                </span>
                              </div>
                            ))}
                        </section>
                      )}
                    </>
                  )}
                  {page === "balances" && (
                    <>
                      <div className="page-heading">
                        <div>
                          <span className="eyebrow">
                            GOOD FRIENDS KEEP GOOD TABS
                          </span>
                          <h1>Settle up</h1>
                          <p>
                            One place for who owes who. No money moves through
                            SideBet.
                          </p>
                        </div>
                        <button
                          className="secondary-btn"
                          onClick={() => navigate("how-it-works")}
                        >
                          <CircleHelp size={17} /> How it works
                        </button>
                      </div>
                      <div className="balance-summary">
                        <article className="balance-card balance-owed">
                          <span>
                            <ArrowDownLeft size={19} /> You’re owed
                          </span>
                          <strong>
                            {credits(owed)}
                            <small> credits</small>
                          </strong>
                          <p>Waiting to come back your way.</p>
                        </article>
                        <article className="balance-card balance-owe">
                          <span>
                            <ArrowUpRight size={19} /> You owe
                          </span>
                          <strong>
                            {credits(owe)}
                            <small> credits</small>
                          </strong>
                          <p>A few friendly tabs to take care of.</p>
                        </article>
                        <article className="balance-explainer">
                          <Handshake size={30} />
                          <h3>Paid them back?</h3>
                          <p>
                            Send a payment note. Your friend confirms, and the
                            IOU updates. That’s it.
                          </p>
                        </article>
                      </div>
                      {pendingSettlements.length > 0 && (
                        <section className="panel">
                          <h2>Payment notes to confirm</h2>
                          {pendingSettlements.map((s) => (
                            <div className="settlement-request" key={s.id}>
                              <div className="request-row">
                                <Avatar person={person(s.debtor_id)} />
                                <div>
                                  <strong>
                                    {person(s.debtor_id)?.display_name} marked{" "}
                                    {credits(s.amount)} credits paid
                                  </strong>
                                  <p>Via {s.method}</p>
                                </div>
                              </div>
                              <p className="payment-note">“{s.note}”</p>
                              <div className="inline-actions">
                                <button
                                  className="small-btn"
                                  disabled={busy}
                                  onClick={() =>
                                    action(
                                      "respond_settlement",
                                      { id: s.id, accept: true },
                                      "Accepted. The IOU is updated.",
                                    )
                                  }
                                >
                                  Accept
                                </button>
                                <button
                                  className="small-btn secondary"
                                  disabled={busy}
                                  onClick={() =>
                                    action(
                                      "respond_settlement",
                                      { id: s.id, accept: false },
                                      "Declined. Balance unchanged.",
                                    )
                                  }
                                >
                                  Decline
                                </button>
                              </div>
                            </div>
                          ))}
                        </section>
                      )}
                      <section className="panel">
                        <div className="section-title">
                          <h2>Between friends</h2>
                          <span className="muted">Credits, not cash</span>
                        </div>
                        {balancePeers.length ? (
                          balancePeers.map((f) => {
                            const debt = directionalBalance(f.id, "owe"),
                              credit = directionalBalance(f.id, "owed");
                            const pending = state.settlements
                              .filter(
                                (s) =>
                                  s.debtor_id === myId &&
                                  s.creditor_id === f.id &&
                                  s.status === "pending",
                              )
                              .reduce((n, s) => n + Number(s.amount), 0);
                            return (
                              <div className="balance-row" key={f.id}>
                                <Avatar person={f} />
                                <div className="balance-person">
                                  <strong>{f.display_name}</strong>
                                  <small>
                                    {pending > 0
                                      ? `${credits(pending)} credits awaiting confirmation`
                                      : `@${f.handle}`}
                                  </small>
                                </div>
                                <div className="balance-numbers">
                                  <span>
                                    You owe <strong>{credits(debt)} cr</strong>
                                  </span>
                                  <span>
                                    Owes you{" "}
                                    <strong>{credits(credit)} cr</strong>
                                  </span>
                                </div>
                                {debt - pending > 0 ? (
                                  <button
                                    className="small-btn"
                                    onClick={() => {
                                      setSettleFriend(f.id);
                                      setModal("settle");
                                    }}
                                  >
                                    Mark paid <ArrowUpRight size={14} />
                                  </button>
                                ) : (
                                  <span className="settled-label">
                                    {pending > 0 ? (
                                      <>
                                        <Clock3 size={15} /> Note sent
                                      </>
                                    ) : debt === 0 && credit === 0 ? (
                                      <>
                                        <Check size={15} /> All square
                                      </>
                                    ) : (
                                      "Waiting on them"
                                    )}
                                  </span>
                                )}
                              </div>
                            );
                          })
                        ) : (
                          <Empty icon={<Wallet />} title="A clean slate.">
                            <p>
                              Balances appear after you and your friends confirm
                              a bet’s result.
                            </p>
                          </Empty>
                        )}
                      </section>
                      <section className="panel">
                        <h2>Payment note history</h2>
                        {state.settlements.length ? (
                          state.settlements
                            .slice()
                            .sort((a, b) =>
                              b.created_at.localeCompare(a.created_at),
                            )
                            .map((s) => (
                              <div className="history-row" key={s.id}>
                                <span
                                  className={`stat-icon ${s.status === "accepted" ? "green" : s.status === "declined" ? "peach" : "lavender"}`}
                                >
                                  {s.status === "accepted" ? (
                                    <Check size={18} />
                                  ) : s.status === "declined" ? (
                                    <X size={18} />
                                  ) : (
                                    <Clock3 size={18} />
                                  )}
                                </span>
                                <div>
                                  <strong>
                                    {s.debtor_id === myId
                                      ? "You"
                                      : person(s.debtor_id)?.display_name}{" "}
                                    →{" "}
                                    {s.creditor_id === myId
                                      ? "you"
                                      : person(s.creditor_id)?.display_name}
                                  </strong>
                                  <p>{s.note}</p>
                                  <small>
                                    {s.method} · {dateLabel(s.created_at)}
                                  </small>
                                </div>
                                <div className="history-amount">
                                  <strong>{credits(s.amount)} cr</strong>
                                  <span
                                    className={`status status-${s.status === "pending" ? "amber" : s.status === "declined" ? "gray" : "green"}`}
                                  >
                                    {s.status}
                                  </span>
                                </div>
                              </div>
                            ))
                        ) : (
                          <p className="muted">
                            No payment notes yet. When you mark a tab paid, it
                            will appear here.
                          </p>
                        )}
                      </section>
                      <section className="panel">
                        <h2>Where your credits came from</h2>
                        {state.obligations.length ? (
                          state.obligations.map((o) => (
                            <button
                              className="ledger-row"
                              key={o.id}
                              onClick={() => setSelected(o.bet_id)}
                            >
                              <div>
                                <strong>
                                  {state.bets.find((b) => b.id === o.bet_id)
                                    ?.title || "Confirmed bet"}
                                </strong>
                                <small>
                                  {person(o.debtor_id)?.display_name} owes{" "}
                                  {person(o.creditor_id)?.display_name}
                                </small>
                              </div>
                              <div>
                                <strong>{credits(o.remaining)} cr left</strong>
                                <small>Originally {credits(o.amount)} cr</small>
                              </div>
                              <ChevronRight size={16} />
                            </button>
                          ))
                        ) : (
                          <p className="muted">
                            Confirmed outcomes will create a clear record here.
                          </p>
                        )}
                      </section>
                    </>
                  )}
                  {page === "activity" && (
                    <>
                      <div className="page-heading">
                        <div>
                          <span className="eyebrow">YOU’RE UP</span>
                          <h1>Inbox</h1>
                          <p>
                            Friend requests, bet invitations, results, and
                            payment notes.
                          </p>
                        </div>
                        <button
                          className="secondary-btn"
                          onClick={() => void refresh()}
                        >
                          <RefreshCw size={16} /> Refresh
                        </button>
                      </div>
                      <section className="panel inbox-panel">
                        {pendingCount ? (
                          requestsPanel()
                        ) : (
                          <Empty icon={<Check />} title="You’re all caught up.">
                            <p>
                              We’ll put anything that needs your attention right
                              here.
                            </p>
                          </Empty>
                        )}
                      </section>
                    </>
                  )}
                  {page === "profile" && (
                    <>
                      <div className="page-heading">
                        <div>
                          <span className="eyebrow">ACCOUNT SETTINGS</span>
                          <h1>Your profile</h1>
                          <p>Choose how friends find you on SideBet.</p>
                        </div>
                        {isOwner && (
                          <button
                            className="secondary-btn"
                            onClick={() => navigate("admin")}
                          >
                            <ShieldCheck size={17} />
                            Admin dashboard
                          </button>
                        )}
                      </div>
                      <div className="profile-grid">
                        <section className="profile-summary panel">
                          <Avatar person={me} size="huge" />
                          <h2>{me?.display_name}</h2>
                          <span className="muted">@{me?.handle}</span>
                          <p>
                            {me?.bio ||
                              "Add a bio and let your people know what you’re about."}
                          </p>
                          <div className="profile-stats">
                            <div>
                              <strong>{friends.length}</strong>
                              <span>friends</span>
                            </div>
                            <div>
                              <strong>{resolved.length}</strong>
                              <span>finished bets</span>
                            </div>
                            <div>
                              <strong>{wins}</strong>
                              <span>good calls</span>
                            </div>
                          </div>
                          <button
                            className="secondary-btn"
                            onClick={() => setModal("invite")}
                          >
                            <Link2 size={16} /> Share your profile
                          </button>
                        </section>
                        <section className="panel">
                          <h2>Edit profile</h2>
                          <form
                            className="form-stack"
                            key={me?.id}
                            onSubmit={async (e) => {
                              e.preventDefault();
                              const f = new FormData(e.currentTarget);
                              await action(
                                "update_profile",
                                Object.fromEntries(f),
                                "Profile updated",
                              );
                            }}
                          >
                            <label>
                              Display name
                              <span className="field-hint">
                                Choose a unique name. Capitalization and extra
                                spaces don’t count.
                              </span>
                              <input
                                name="display_name"
                                defaultValue={me?.display_name}
                                required
                                minLength={1}
                                maxLength={60}
                              />
                            </label>
                            <label>
                              Username
                              <span className="field-hint">
                                3–32 letters, numbers, or underscores. Friends
                                can use this to find you.
                              </span>
                              <input
                                name="handle"
                                autoCapitalize="none"
                                autoCorrect="off"
                                spellCheck={false}
                                defaultValue={me?.handle}
                                required
                                pattern="[a-zA-Z0-9_]{3,32}"
                                minLength={3}
                                maxLength={32}
                              />
                            </label>
                            <label>
                              A little about you
                              <textarea
                                name="bio"
                                defaultValue={me?.bio}
                                placeholder="Competitive about board games. Bad at keeping a poker face."
                                maxLength={180}
                                rows={3}
                              />
                            </label>
                            <fieldset className="color-field">
                              <legend>Your color</legend>
                              {avatarColors.map((c) => (
                                <label
                                  className="color-choice"
                                  style={{ background: c }}
                                  key={c}
                                >
                                  <input
                                    type="radio"
                                    name="avatar_color"
                                    value={c}
                                    defaultChecked={
                                      me?.avatar_color === c ||
                                      (!avatarColors.includes(
                                        me?.avatar_color || "",
                                      ) &&
                                        c === avatarColors[0])
                                    }
                                  />
                                  <span>
                                    <Check size={16} />
                                  </span>
                                  <span className="sr-only">{c}</span>
                                </label>
                              ))}
                            </fieldset>
                            {error && !modal && !selected && (
                              <p className="form-error">{error}</p>
                            )}
                            <button className="primary-btn" disabled={busy}>
                              {busy ? "Saving…" : "Save profile"}{" "}
                              <Check size={16} />
                            </button>
                          </form>
                        </section>
                      </div>
                      <section className="panel account-panel">
                        <div>
                          <h3>
                            {mode === "demo"
                              ? "This is your demo playground."
                              : "Your account"}
                          </h3>
                          <p>
                            {mode === "demo"
                              ? "Demo changes stay in this browser. Create an account to connect with real friends."
                              : "Your bets and balances are saved to your SideBet account."}
                          </p>
                        </div>
                        {mode === "demo" ? (
                          <>
                            <button
                              className="secondary-btn"
                              onClick={() => {
                                resetDemo();
                                setState(getDemoSnapshot());
                                setToast("Demo reset to the starting lineup");
                              }}
                            >
                              Reset demo
                            </button>
                            <button
                              className="primary-btn"
                              onClick={() => openAuth("signup")}
                            >
                              Create account
                            </button>
                            <button className="text-btn" onClick={exitDemo}>
                              Leave demo
                            </button>
                          </>
                        ) : (
                          <button
                            className="secondary-btn"
                            onClick={async () => {
                              const { error: e } =
                                await supabase.auth.signOut();
                              if (e) setError(e.message);
                              else {
                                enterMode("landing");
                              }
                            }}
                          >
                            <LogOut size={16} /> Sign out
                          </button>
                        )}
                      </section>
                      {mode === "live" && (
                        <section className="panel account-panel account-danger">
                          <div>
                            <h3>Delete account</h3>
                            <p>
                              Remove your login and personal profile
                              permanently.
                            </p>
                          </div>
                          <button
                            className="secondary-btn"
                            onClick={() => setModal("delete")}
                          >
                            Delete account
                          </button>
                        </section>
                      )}
                    </>
                  )}
                  <footer className="app-footer">
                    <span>
                      <Dices size={16} /> Good friends. Great rivalries.
                    </span>
                    <button onClick={() => navigate("how-it-works")}>
                      How SideBet works <CircleHelp size={16} />
                    </button>
                  </footer>
                </>
              )}
            </main>
          </div>
          {state && (
            <nav className="mobile-nav" aria-label="Quick navigation">
              {[
                { id: "home", label: "Home", icon: Home },
                { id: "bets", label: "Bets", icon: Target },
                {
                  id: "create",
                  label: friends.length ? "New bet" : "Invite",
                  icon: Plus,
                },
                { id: "friends", label: "Friends", icon: Users },
                { id: "balances", label: "Settle", icon: Wallet },
              ].map(({ id, label, icon: Icon }) => (
                <button
                  key={id}
                  aria-current={page === id ? "page" : undefined}
                  aria-haspopup={id === "create" ? "dialog" : undefined}
                  onClick={id === "create" ? startBet : () => navigate(id)}
                >
                  <Icon size={23} aria-hidden="true" />
                  {label}
                </button>
              ))}
            </nav>
          )}
        </div>
      )}
      {toast && (
        <div className="toast" role="status">
          <Check size={17} />
          {toast}
        </div>
      )}
      {modal === "delete" && mode === "live" && state && (
        <Modal
          title="Delete your account?"
          subtitle={state.profile.display_name}
          onClose={close}
        >
          <AccountDeletion
            key={myId}
            state={state}
            onPending={(v) => {
              deleting.current = v;
            }}
            onClose={close}
            onDeleted={() => {
              if (scope.current.userId && scope.current.userId !== myId) return;
              savePreference("sidebet_pending_invite", null);
              savePreference("sidebet_demo", null);
              enterMode("landing");
              setModal(null);
              navigate("home");
              setToast("Your account has been deleted.");
            }}
          />
        </Modal>
      )}
      {modal === "auth" && (
        <Modal
          title={authTitles[authMode]}
          subtitle={authSubtitles[authMode]}
          onClose={close}
        >
          <AuthForm
            key={
              authMode === "recovery"
                ? "recovery-" + scope.current.userId
                : "account"
            }
            recoveryUserId={scope.current.userId}
            mode={authMode}
            changeMode={setAuthMode}
            inviteCode={inviteCode}
            linkError={linkError}
            onRecovered={() => {
              recovering.current = false;
              setToast("Password updated");
              setModal(null);
              consumeInvite();
            }}
          />
        </Modal>
      )}
      {modal === "create" && state && (
        <Modal
          title="Create a bet"
          subtitle="Choose your rules and invite friends. Only this group can change the odds."
          onClose={close}
          wide
        >
          <CreateBetForm
            preset={idea}
            friends={friends}
            busy={busy}
            error={error}
            onInvite={() => setModal("invite")}
            onSubmit={async (payload) => {
              if (
                await action(
                  "create_bet",
                  payload,
                  "Bet created. Your friends are invited!",
                )
              ) {
                setModal(null);
                setCategory("All bets");
                setFilter("active");
                navigate("bets");
              }
            }}
          />
        </Modal>
      )}
      {modal === "invite" && me && (
        <Modal
          title="Connect with a friend"
          subtitle={
            fromInvite
              ? "Your friend’s code is ready. Send a request to connect."
              : "Share your link or enter a friend’s code below."
          }
          onClose={closeInvite}
        >
          <div className="invite-content">
            {!fromInvite && (
              <>
                <div className="qr-card">
                  <div className="qr-code">
                    <QRCodeSVG
                      value={friendLink(me.invite_code || me.handle)}
                      size={148}
                      level="M"
                      title="Scan to connect on SideBet"
                    />
                  </div>
                  <div>
                    <Avatar person={me} />
                    <h3>{me.display_name}</h3>
                    <span>@{me.handle}</span>
                    <p>Scan to join my circle.</p>
                  </div>
                </div>
                <label className="form-label">YOUR PERSONAL FRIEND CODE</label>
                <div className="code-display">
                  <strong>{me.invite_code || me.handle}</strong>
                  <button
                    className="icon-button"
                    aria-label="Copy friend code"
                    onClick={() => copy(me.invite_code || me.handle)}
                  >
                    <Copy size={17} />
                  </button>
                </div>
                <div className="share-link">
                  <input
                    readOnly
                    aria-label="Your invite link"
                    value={friendLink(me.invite_code || me.handle)}
                    onFocus={(e) => e.target.select()}
                  />
                  <button
                    className="small-btn"
                    onClick={() =>
                      copy(friendLink(me.invite_code || me.handle))
                    }
                  >
                    <Link2 size={15} /> Copy link
                  </button>
                </div>
                {mode === "live" && typeof navigator.share === "function" && (
                  <button
                    className="secondary-btn mobile-share"
                    onClick={async () => {
                      try {
                        await navigator.share({
                          title: "SideBet",
                          text: "Join my circle on SideBet",
                          url: friendLink(me.invite_code || me.handle),
                        });
                      } catch (err) {
                        if (
                          !(
                            err instanceof DOMException &&
                            err.name === "AbortError"
                          )
                        )
                          setToast(
                            "Sharing unavailable. Use Copy link instead.",
                          );
                      }
                    }}
                  >
                    <Share2 size={18} /> Share invite
                  </button>
                )}
                <div className="divider">
                  <span>OR ENTER A FRIEND’S CODE</span>
                </div>
              </>
            )}
            <form
              className="form-stack"
              onSubmit={async (e) => {
                e.preventDefault();
                const raw = inviteCode.trim();
                let code = raw;
                try {
                  if (raw.includes("#invite/"))
                    code = decodeURIComponent(raw.split("#invite/")[1]);
                } catch {
                  setError(
                    "This invite link is malformed. Enter your friend’s code instead.",
                  );
                  return;
                }
                if (
                  await action(
                    "connect_friend",
                    { code },
                    "Friend request sent. They’ll see it in their inbox.",
                  )
                ) {
                  setInviteCode("");
                  setFromInvite(false);
                  close();
                }
              }}
            >
              <label>
                Friend’s code, username, or invite link
                <input
                  value={inviteCode}
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  onChange={(e) => setInviteCode(e.target.value)}
                  placeholder="Paste a link or enter a code"
                  required
                  maxLength={300}
                />
              </label>
              {error && (
                <p className="form-error" role="alert">
                  {error}
                </p>
              )}
              <button className="primary-btn" disabled={busy}>
                {busy ? "Sending…" : "Send friend request"}{" "}
                <ArrowUpRight size={16} />
              </button>
            </form>
            {mode === "demo" && (
              <div className="info-box">
                Accept Riley’s request in Friends to try the demo. Sign up to
                share your own link.
              </div>
            )}
            <p className="form-footnote">
              <ShieldCheck size={15} /> They’ll accept your request before you
              can invite each other to bets.
            </p>
          </div>
        </Modal>
      )}
      {modal === "settle" && state && (
        <Modal
          title="Made good on your bet?"
          subtitle="Send a note. Your friend confirms. The tab gets smaller."
          onClose={close}
        >
          <form
            className="form-stack"
            onSubmit={async (e) => {
              e.preventDefault();
              const f = new FormData(e.currentTarget);
              if (
                await action(
                  "send_settlement",
                  {
                    creditor_id: settleFriend,
                    amount: Number(f.get("amount")),
                    method: f.get("method"),
                    note: String(f.get("note")).trim(),
                  },
                  "Payment note sent. Your balance updates when they accept.",
                )
              )
                setModal(null);
            }}
          >
            <div className="settle-to">
              <Avatar person={person(settleFriend)} />
              <div>
                <span>Sending a payment note to</span>
                <strong>{person(settleFriend)?.display_name}</strong>
              </div>
            </div>
            <label>
              Credits you’ve paid off
              <CreditInput
                name="amount"
                max={Math.max(
                  0,
                  Math.round(
                    (directionalBalance(settleFriend, "owe") -
                      state.settlements
                        .filter(
                          (s) =>
                            s.debtor_id === myId &&
                            s.creditor_id === settleFriend &&
                            s.status === "pending",
                        )
                        .reduce((n, s) => n + Number(s.amount), 0)) *
                      100,
                  ) / 100,
                )}
                defaultValue={
                  Math.round(
                    (directionalBalance(settleFriend, "owe") -
                      state.settlements
                        .filter(
                          (s) =>
                            s.debtor_id === myId &&
                            s.creditor_id === settleFriend &&
                            s.status === "pending",
                        )
                        .reduce((n, s) => n + Number(s.amount), 0)) *
                      100,
                  ) / 100
                }
                required
              />
            </label>
            <label>
              How did you settle up?
              <select name="method">
                <option>Venmo</option>
                <option>Cash</option>
                <option>Cash App</option>
                <option>PayPal</option>
                <option>Zelle</option>
                <option>Other</option>
              </select>
            </label>
            <label>
              Leave a note
              <textarea
                name="note"
                placeholder="Just sent you 40 via Venmo for our game-night bet."
                required
                minLength={3}
                maxLength={500}
                rows={3}
              />
            </label>
            <div className="info-box">
              <ShieldCheck size={18} /> This records a payment you already
              arranged. SideBet won’t send money or contact Venmo.
            </div>
            {error && (
              <p className="form-error" role="alert">
                {error}
              </p>
            )}
            <button className="primary-btn" disabled={busy}>
              {busy ? "Sending…" : "Send payment note"} <ArrowRight size={16} />
            </button>
          </form>
        </Modal>
      )}
      {bet && state && !modal && (
        <Modal
          title={bet.title}
          subtitle={`${bet.category} · Created by ${person(bet.creator_id)?.display_name || "a friend"}`}
          onClose={close}
          wide
        >
          <BetDetail
            bet={bet}
            state={state}
            person={person}
            busy={busy}
            error={error}
            isDemo={mode === "demo"}
            action={action}
            status={statusLabel(bet)}
          />
        </Modal>
      )}
    </>
  );
}

function CreateBetForm({
  preset,
  friends,
  busy,
  error,
  onInvite,
  onSubmit,
}: {
  preset?: BetPreset;
  friends: Profile[];
  busy: boolean;
  error: string;
  onInvite: () => void;
  onSubmit: (payload: Record<string, unknown>) => Promise<void>;
}) {
  const [options, setOptions] = useState(["Yes", "No"]),
    [stake, setStake] = useState(preset?.pick === undefined ? "20" : "10"),
    [backing, setBacking] = useState("100"),
    [scheduled, setScheduled] = useState(false),
    [selectedFriends, setSelectedFriends] = useState<string[]>(
      preset?.friendId ? [preset.friendId] : [],
    ),
    [choice, setChoice] = useState(preset?.pick ?? 0);
  const localDate = (d: Date) =>
    new Date(d.getTime() - d.getTimezoneOffset() * 60000)
      .toISOString()
      .slice(0, 16);
  const [deadline] = useState(localDate(new Date(Date.now() + 86400000)));
  let opening: ReturnType<typeof quoteBuy> | undefined;
  try {
    opening = quoteBuy({
      quantities: options.map(() => 0),
      subsidy: Number(backing),
      optionIndex: choice,
      budget: Number(stake),
    });
  } catch {
    /* Invalid drafts have no preview. */
  }
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    await onSubmit({
      title: String(f.get("title")).trim(),
      description: String(f.get("description")).trim(),
      category: f.get("category"),
      stake: Number(stake),
      market_kind: "lmsr",
      liquidity: Number(backing),
      accept_backing: f.get("accept_backing") === "on",
      deadline: scheduled
        ? new Date(String(f.get("deadline"))).toISOString()
        : null,
      options: options.map((o) => o.trim()),
      option: options[choice].trim(),
      friend_ids: selectedFriends,
    });
  }
  return (
    <form className="form-stack" onSubmit={submit}>
      <label>
        What’s the bet?
        <input
          name="title"
          defaultValue={preset?.title}
          required
          minLength={5}
          maxLength={120}
          placeholder="Will Josh win at pickleball?"
        />
      </label>
      <div className="form-columns">
        <label>
          Category
          <select name="category" defaultValue={preset?.category}>
            {categories.slice(1).map((c) => (
              <option key={c}>{c}</option>
            ))}
            <option>Other</option>
          </select>
        </label>
        <div className="lock-setting">
          <label className="check-row">
            <input
              type="checkbox"
              checked={scheduled}
              onChange={(e) => setScheduled(e.target.checked)}
            />{" "}
            Set a lock time
          </label>
          {scheduled ? (
            <label>
              Trading locks at
              <input
                name="deadline"
                type="datetime-local"
                min={localDate(new Date(Date.now() + 60000))}
                defaultValue={deadline}
                required
              />
            </label>
          ) : (
            <p className="field-hint">Optional. You can lock manually.</p>
          )}
        </div>
      </div>
      <label>
        The ground rules
        <span className="field-hint">
          Make the outcome clear so everyone knows what they’re agreeing to.
        </span>
        <textarea
          name="description"
          required
          minLength={5}
          maxLength={1000}
          placeholder="Best of three this Saturday. The final score decides it. Everyone confirms the result."
          rows={3}
        />
      </label>
      <fieldset>
        <legend>
          The possible outcomes{" "}
          <span className="field-hint">Pick your side, too.</span>
        </legend>
        <div className="outcome-inputs">
          {options.map((o, i) => (
            <div
              key={i}
              className={`outcome-input ${choice === i ? "selected" : ""}`}
            >
              <label className="outcome-pick">
                <input
                  type="radio"
                  name="your_pick"
                  checked={choice === i}
                  onChange={() => setChoice(i)}
                  aria-label={`Choose outcome ${i + 1}`}
                />
              </label>
              <input
                type="text"
                value={o}
                onChange={(e) =>
                  setOptions(
                    options.map((v, j) => (j === i ? e.target.value : v)),
                  )
                }
                required
                minLength={1}
                maxLength={60}
                aria-label={`Outcome ${i + 1}`}
              />
              {options.length > 2 && (
                <button
                  type="button"
                  className="icon-button"
                  aria-label={`Remove outcome ${i + 1}`}
                  onClick={() => {
                    setOptions(options.filter((_, j) => i !== j));
                    setChoice(
                      choice === i ? 0 : choice > i ? choice - 1 : choice,
                    );
                  }}
                >
                  <X size={15} />
                </button>
              )}
            </div>
          ))}
        </div>
        {options.length < 6 && (
          <button
            type="button"
            className="text-btn"
            onClick={() => setOptions([...options, ""])}
          >
            <Plus size={15} /> Add an outcome
          </button>
        )}
      </fieldset>
      <div className="market-setup">
        <div className="form-columns">
          <label>
            Opening wager (credits)
            <CreditInput
              id="stake"
              value={stake}
              onValueChange={setStake}
              required
            />
          </label>
          <label>
            Host backing (credits)
            <CreditInput
              id="backing"
              min={10}
              value={backing}
              onValueChange={setBacking}
              required
            />
          </label>
        </div>
        {opening && (
          <p>
            You'll start with about <b>{credits(opening.shares)} shares</b> of “
            {options[choice]}”. Friends choose their own wager.
          </p>
        )}
        <p>
          Backing lets friends cash out before the lock. A higher limit makes
          prices move more slowly. The minimum is 10 credits.
        </p>
        <label className="check-row">
          <input key={backing} type="checkbox" name="accept_backing" required />
          <span>
            I accept up to <b>{credits(Number(backing) || 0)} credits</b> of
            host risk in addition to my wagers. Once a friend trades, I can’t
            cancel.
          </span>
        </label>
      </div>
      <fieldset>
        <legend>
          Who’s in?
          <span className="field-hint">
            Select 1–20 friends. They choose whether to join.
          </span>
        </legend>
        {friends.length ? (
          <div className="friend-picker">
            {friends.map((f) => (
              <label
                key={f.id}
                className={selectedFriends.includes(f.id) ? "selected" : ""}
              >
                <Avatar person={f} size="small" />
                <span>{f.display_name}</span>
                <input
                  type="checkbox"
                  checked={selectedFriends.includes(f.id)}
                  onChange={(e) =>
                    setSelectedFriends(
                      e.target.checked
                        ? [...selectedFriends, f.id]
                        : selectedFriends.filter((x) => x !== f.id),
                    )
                  }
                />
              </label>
            ))}
          </div>
        ) : (
          <div className="info-box">
            Connect with a friend to create your first bet.{" "}
            <button className="text-btn" type="button" onClick={onInvite}>
              Add a friend <ArrowRight size={15} />
            </button>
          </div>
        )}
      </fieldset>
      <div className="form-footnote">
        <ShieldCheck size={17} /> Private to invited friends. No IOUs until
        everyone confirms the result.
      </div>
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      <button
        className="primary-btn full-width"
        disabled={
          busy || !selectedFriends.length || selectedFriends.length > 20
        }
      >
        {busy ? "Getting the crew together…" : "Create bet & invite friends"}{" "}
        <ArrowUpRight size={17} />
      </button>
    </form>
  );
}

function BetDetail({
  bet,
  state,
  person,
  busy,
  error,
  isDemo,
  action,
  status,
}: {
  bet: Bet;
  state: Snapshot;
  person: (id: string) => Profile | undefined;
  busy: boolean;
  error: string;
  isDemo: boolean;
  action: (
    name: Action,
    payload: Record<string, unknown>,
    message?: string,
  ) => Promise<boolean>;
  status: string;
}) {
  const me = state.profile.id;
  const participants = state.participants.filter((p) => p.bet_id === bet.id);
  const joined = participants.filter((p) => p.status === "joined");
  const mine = participants.find((p) => p.user_id === me);
  const market = bet.market_kind === "lmsr";
  const canCancel =
    !market ||
    !state.market_accounts?.some(
      (a) => a.bet_id === bet.id && a.user_id !== bet.creator_id,
    );
  const open =
    bet.status === "open" &&
    (!bet.deadline || new Date(bet.deadline) > new Date());
  const canPropose =
    (bet.status === "locked" || (bet.status === "open" && !open)) &&
    mine?.status === "joined" &&
    joined.length >= 2;
  const voted = state.votes.some(
    (v) => v.bet_id === bet.id && v.user_id === me && v.approved,
  );
  const votes = state.votes.filter((v) => v.bet_id === bet.id && v.approved);
  const comments = state.comments.filter((c) => c.bet_id === bet.id);
  const [disputing, setDisputing] = useState(false);
  const [outcome, setOutcome] = useState(bet.options[0]),
    [cancelConfirm, setCancelConfirm] = useState(false);
  return (
    <div className="bet-detail">
      <div className="detail-banner">
        <span className="detail-emoji">
          {categoryIcon[bet.category] || <Target />}
        </span>
        <div>
          <span
            className={`status ${bet.status === "proposed" ? "status-amber" : ""}`}
          >
            <i />
            {status}
          </span>
          <strong>
            {market ? (
              <>
                {credits(bet.liquidity || 0)}{" "}
                <small>credits of host backing</small>
              </>
            ) : (
              <>
                {credits(bet.stake)} <small>credits per player</small>
              </>
            )}
          </strong>
        </div>
        <div>
          <span className="muted">Picks close</span>
          <strong className="date-value">
            {bet.status !== "open"
              ? "Closed"
              : bet.deadline
                ? dateLabel(bet.deadline)
                : "Host locks manually"}
          </strong>
        </div>
      </div>
      <section>
        <h3>The ground rules</h3>
        <p className="preserve-whitespace">{bet.description}</p>
        <p className="detail-rule">
          {market
            ? "Buy more or cash out before trading locks. Everyone who trades confirms the result before IOUs are recorded."
            : "Each losing stake is split equally among the winners after everyone confirms."}
        </p>
      </section>
      {market ? (
        <>
          <MarketTrading
            key={bet.id}
            bet={bet}
            positions={state.market_positions ?? []}
            accounts={state.market_accounts ?? []}
            trades={state.market_trades ?? []}
            me={me}
            open={open && !!mine}
            busy={busy}
            onTrade={(payload) =>
              action("trade_market", { ...payload, id: bet.id }, "Trade saved")
            }
          />
          {open && mine?.status === "invited" && (
            <button
              className="text-btn"
              disabled={busy}
              onClick={() =>
                action("decline_bet", { id: bet.id }, "Invitation declined")
              }
            >
              Sit this one out
            </button>
          )}
          {error && (
            <p className="form-error" role="alert">
              {error}
            </p>
          )}
        </>
      ) : (
        <section>
          <h3>What’s your call?</h3>
          <div className="detail-options">
            {bet.options.map((o) => {
              const players = joined.filter((p) => p.option === o);
              return (
                <button
                  key={o}
                  disabled={!open || busy || !mine}
                  className={`option-card ${mine?.option === o && mine.status === "joined" ? "selected" : ""}`}
                  onClick={() =>
                    action(
                      "join_bet",
                      { id: bet.id, option: o },
                      mine?.status === "joined"
                        ? "Your pick is updated"
                        : "You’re in!",
                    )
                  }
                >
                  <strong>
                    {o}
                    {mine?.option === o && mine.status === "joined" && (
                      <Check size={16} />
                    )}
                  </strong>
                  <span>
                    {players.length} {players.length === 1 ? "pick" : "picks"}{" "}
                    {players.length > 0 &&
                      "· " +
                        players
                          .map((p) =>
                            p.user_id === me
                              ? "You"
                              : person(p.user_id)?.display_name.split(" ")[0],
                          )
                          .join(", ")}
                  </span>
                </button>
              );
            })}
          </div>
          {open && mine?.status === "invited" && (
            <p className="field-hint">
              Choose a side to agree to a {credits(bet.stake)}-credit stake and
              join this bet.
            </p>
          )}
          {open &&
            mine &&
            mine.user_id !== bet.creator_id &&
            mine.status !== "declined" && (
              <button
                className="text-btn"
                disabled={busy}
                onClick={() =>
                  action(
                    "decline_bet",
                    { id: bet.id },
                    "You’re sitting this one out.",
                  )
                }
              >
                {mine.status === "joined"
                  ? "Leave before picks lock"
                  : "Sit this one out"}
              </button>
            )}
        </section>
      )}
      <section>
        <h3>
          The lineup <span className="count-pill">{participants.length}</span>
        </h3>
        <div className="lineup">
          {participants.map((p) => (
            <div key={p.user_id}>
              <Avatar person={person(p.user_id)} size="small" />
              <span>
                <strong>
                  {p.user_id === me ? "You" : person(p.user_id)?.display_name}
                </strong>
                <small>
                  {p.status === "joined"
                    ? market
                      ? (state.market_positions ?? [])
                          .filter(
                            (h) =>
                              h.bet_id === bet.id &&
                              h.user_id === p.user_id &&
                              h.shares > 0,
                          )
                          .map(
                            (h) =>
                              `${h.shares.toLocaleString(undefined, { maximumFractionDigits: 6 })} ${bet.options[h.option_index]}`,
                          )
                          .join(" · ") || "Cashed out · still votes"
                      : p.option
                    : p.status === "invited"
                      ? "Invited · hasn’t joined"
                      : "Sitting out"}
                </small>
              </span>
              {p.user_id === bet.creator_id && (
                <span className="tiny-label">HOST</span>
              )}
            </div>
          ))}
        </div>
      </section>
      {canPropose && (
        <section className="result-box">
          <h3>So, what happened?</h3>
          <p>Propose the winning outcome. Everyone who joined gets a say.</p>
          <form
            className="form-stack"
            onSubmit={async (e) => {
              e.preventDefault();
              const f = new FormData(e.currentTarget);
              await action(
                "propose_result",
                { id: bet.id, outcome, note: String(f.get("note")) },
                "Result proposed. Waiting for everyone to confirm.",
              );
            }}
          >
            <label>
              Winning outcome
              <select
                value={outcome}
                onChange={(e) => setOutcome(e.target.value)}
              >
                {bet.options.map((o) => (
                  <option key={o}>{o}</option>
                ))}
              </select>
            </label>
            <label>
              How was it decided?
              <textarea
                name="note"
                required
                minLength={3}
                maxLength={500}
                placeholder="Final score, the agreed proof, or what happened."
                rows={2}
              />
            </label>
            <button className="primary-btn" disabled={busy}>
              Propose result <Flag size={16} />
            </button>
          </form>
        </section>
      )}
      {bet.status === "proposed" && (
        <section className="result-box">
          <span className="eyebrow">
            <Flag size={14} /> RESULT TO CONFIRM
          </span>
          <h3>{bet.outcome}</h3>
          <p>{bet.resolution_note}</p>
          <p>
            <strong>
              {votes.length} of {joined.length}
            </strong>{" "}
            players have confirmed.
          </p>
          {mine?.status === "joined" && !voted ? (
            disputing ? (
              <form
                className="form-stack"
                onSubmit={async (e) => {
                  e.preventDefault();
                  const note = String(
                    new FormData(e.currentTarget).get("note") || "",
                  ).trim();
                  if (
                    await action(
                      "vote_result",
                      { id: bet.id, approve: false, note },
                      "Result disputed. Discuss and propose a new outcome.",
                    )
                  )
                    setDisputing(false);
                }}
              >
                {!isDemo && (
                  <label>
                    What needs review? (optional)
                    <span className="field-hint">
                      Only the site owner sees this note. The group can propose
                      another result.
                    </span>
                    <textarea
                      name="note"
                      rows={3}
                      maxLength={500}
                      placeholder="Explain what happened…"
                    />
                  </label>
                )}
                <div className="inline-actions">
                  <button
                    type="button"
                    className="secondary-btn"
                    disabled={busy}
                    onClick={() => setDisputing(false)}
                  >
                    Back
                  </button>
                  <button className="primary-btn" disabled={busy}>
                    Confirm dispute
                  </button>
                </div>
              </form>
            ) : (
              <div className="inline-actions">
                <button
                  className="primary-btn"
                  disabled={busy}
                  onClick={() =>
                    action(
                      "vote_result",
                      { id: bet.id, approve: true },
                      "Result confirmation saved",
                    )
                  }
                >
                  <Check size={16} /> That’s right
                </button>
                <button
                  className="secondary-btn"
                  disabled={busy}
                  onClick={() => setDisputing(true)}
                >
                  Dispute result
                </button>
              </div>
            )
          ) : (
            <p className="form-footnote">
              <Clock3 size={16} />{" "}
              {voted
                ? "You’ve confirmed. Waiting for the rest of the crew."
                : "Joined players are confirming this result."}
            </p>
          )}
        </section>
      )}
      {bet.status === "resolved" && (
        <section className="result-box">
          <span className="eyebrow">
            <Trophy size={14} /> EVERYONE CALLED IT
          </span>
          <h3>The result: {bet.outcome}</h3>
          <p>{bet.resolution_note}</p>
          <p>Confirmed by all players. Any credit IOUs are in Settle up.</p>
        </section>
      )}
      {bet.creator_id === me && bet.status === "open" && (
        <div className="host-controls">
          {open && (
            <button
              className="secondary-btn"
              disabled={busy}
              onClick={() =>
                action(
                  "lock_bet",
                  { id: bet.id },
                  "Picks locked. No one can join or change sides now.",
                )
              }
            >
              <Flag size={16} /> Lock picks now
            </button>
          )}
          {canCancel &&
            (!cancelConfirm ? (
              <button
                className="text-btn danger"
                onClick={() => setCancelConfirm(true)}
              >
                Cancel bet
              </button>
            ) : (
              <div className="cancel-confirm">
                <p>Cancel for everyone? No credits will be owed.</p>
                <button
                  className="small-btn danger-btn"
                  disabled={busy}
                  onClick={async () => {
                    if (
                      await action(
                        "cancel_bet",
                        { id: bet.id },
                        "Bet cancelled. No IOUs created.",
                      )
                    )
                      setCancelConfirm(false);
                  }}
                >
                  Yes, cancel bet
                </button>
                <button
                  className="text-btn"
                  onClick={() => setCancelConfirm(false)}
                >
                  Keep playing
                </button>
              </div>
            ))}
        </div>
      )}
      <section className="comments">
        <h3>
          <MessageCircle size={18} /> The friendly back-and-forth{" "}
          <span className="count-pill">{comments.length}</span>
        </h3>
        {comments.length ? (
          comments.map((c) => (
            <div className="comment" key={c.id}>
              <Avatar person={person(c.user_id)} size="small" />
              <div>
                <strong>
                  {person(c.user_id)?.display_name}
                  <small>{dateLabel(c.created_at)}</small>
                </strong>
                <p>{c.body}</p>
              </div>
            </div>
          ))
        ) : (
          <p className="muted">
            A little friendly trash talk? A question about the rules? Start
            here.
          </p>
        )}
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            const form = e.currentTarget;
            const body = String(new FormData(form).get("body")).trim();
            if (
              await action("add_comment", { id: bet.id, body }, "Comment added")
            )
              form.reset();
          }}
        >
          <label className="sr-only" htmlFor="comment-body">
            Add a comment
          </label>
          <textarea
            id="comment-body"
            name="body"
            placeholder="Keep it friendly…"
            required
            maxLength={1000}
            rows={2}
          />
          <button className="small-btn" disabled={busy}>
            Post <ArrowUpRight size={14} />
          </button>
        </form>
      </section>
      {isDemo && (
        <div className="info-box">
          You’re playing as Alex in this demo. Sample friends won’t take actions
          on their own. Create a real account for shared play.
        </div>
      )}
      {error && !market && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
