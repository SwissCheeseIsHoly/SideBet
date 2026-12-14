import { useEffect, useRef, useState } from "react";
import type { FormEvent, ReactNode } from "react";
import {
  Activity,
  ArrowRight,
  CheckCircle2,
  Flag,
  LockKeyhole,
  RefreshCw,
  Search,
  ShieldCheck,
  Target,
  Users,
} from "lucide-react";
import { supabase } from "./data";
import "./admin.css";

type Props = { userId: string; unlock: (password: string) => Promise<void> };
type Member = {
  id: string;
  display_name: string;
  handle: string;
  email: string | null;
  confirmed: boolean;
  suspended: boolean;
  created_at: string;
  last_sign_in_at: string | null;
};
type ModeratedBet = {
  id: string;
  creator_id: string;
  title: string;
  status: string;
  participants: number;
  deadline: string | null;
  created_at: string;
};
type Dispute = {
  id: string;
  bet_id: string;
  title: string;
  outcome: string;
  reporter_id: string;
  note: string;
  created_at: string;
  reviewed_at: string | null;
  review_note: string | null;
};
type Dashboard = {
  users: Member[];
  bets: ModeratedBet[];
  disputes: Dispute[];
  activity: { kind: string; detail: string; created_at: string }[];
};

const actions = {
  suspend: {
    title: "Suspend user",
    confirm: "Confirm suspension",
    effect:
      "Restrict new activity. They can still finish existing commitments.",
    done: "User suspended.",
  },
  restore: {
    title: "Restore access",
    confirm: "Confirm restoration",
    effect: "Allow this player to start and join bets again.",
    done: "Access restored.",
  },
  lock: {
    title: "Lock bet",
    confirm: "Confirm lock",
    effect:
      "Stop trades and new picks immediately. Players can still agree on a result.",
    done: "Bet locked.",
  },
  cancel: {
    title: "Cancel bet",
    confirm: "Confirm cancellation",
    effect:
      "Permanently close this bet. No guest has joined and no IOUs will be created.",
    done: "Bet cancelled.",
  },
  review: {
    title: "Mark reviewed",
    confirm: "Save review",
    effect:
      "Record your review. Players still decide the result together. Their balances won’t change.",
    done: "Review saved.",
  },
};
type Change = { action: keyof typeof actions; id: string; target: string };
type Section = keyof Dashboard;
const filters = {
  users: ["All users", "Unconfirmed", "Suspended"],
  bets: ["All bets", "Open", "Locked", "Proposed", "Resolved", "Cancelled"],
  disputes: ["Needs review", "Reviewed"],
  activity: [],
};
const pageSize = 20;
const accessTime = 10 * 60 * 1000;
const formatDate = (date: string) =>
  new Date(date).toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
function betStatus(bet: ModeratedBet) {
  if (
    bet.status === "open" &&
    bet.deadline &&
    Date.parse(bet.deadline) <= Date.now()
  )
    return "locked";
  return bet.status;
}

export default function AdminPanel(props: Props) {
  // Remount on identity change so a new session never inherits a prior dashboard.
  return <AdminSession key={props.userId} {...props} />;
}

function AdminSession({ userId, unlock }: Props) {
  const [data, setData] = useState<Dashboard | null>(null);
  const [section, setSection] = useState<Section>("users");
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState(0);
  const [limit, setLimit] = useState(pageSize);
  const [pending, setPending] = useState<Change | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const request = useRef(0);
  const expires = useRef(0);
  const inFlight = useRef(false);
  const [deadline, setDeadline] = useState(0);

  function clearSelection() {
    setPending(null);
    setError("");
    setMessage("");
    setLimit(pageSize);
  }
  function select(next: Section) {
    clearSelection();
    setSection(next);
    setFilter(0);
    setSearch("");
  }
  function lock(text = "") {
    request.current++;
    expires.current = 0;
    inFlight.current = false;
    setBusy(false);
    setDeadline(0);
    setData(null);
    select("users");
    setError(text);
  }
  useEffect(
    () => () => {
      request.current++;
    },
    [],
  );
  useEffect(() => {
    if (!deadline) return;
    const expire = () => {
      if (expires.current === deadline && Date.now() >= deadline)
        lock("Admin access expired. Enter your password again.");
    };
    const timer = window.setTimeout(expire, Math.max(0, deadline - Date.now()));
    document.addEventListener("visibilitychange", expire);
    window.addEventListener("focus", expire);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", expire);
      window.removeEventListener("focus", expire);
    };
  }, [deadline]);

  async function load(
    options: { password?: string; change?: Change; reason?: string } = {},
  ) {
    if (inFlight.current) return;
    inFlight.current = true;
    const id = ++request.current;
    setBusy(true);
    setError("");
    setMessage("");
    const { password, change, reason } = options;
    try {
      if (password !== undefined) {
        const start = Date.now();
        await unlock(password);
        if (request.current !== id) return;
        expires.current = start + accessTime;
        setDeadline(expires.current);
      }
      if (expires.current <= Date.now())
        return lock("Please unlock the dashboard again.");
      const result = change
        ? await supabase.rpc("sb_admin_action", {
            payload: { action: change.action, id: change.id, reason },
          })
        : await supabase.rpc("sb_admin_dashboard");
      if (request.current !== id) return;
      if (
        expires.current <= Date.now() ||
        result.error?.code === "42501" ||
        result.error?.code === "28000"
      )
        return lock(
          "Access denied or expired. Check your account and unlock again.",
        );
      if (result.error) throw new Error(result.error.message);
      if (
        !Array.isArray(result.data?.users) ||
        !Array.isArray(result.data?.bets) ||
        !Array.isArray(result.data?.disputes) ||
        !Array.isArray(result.data?.activity)
      )
        throw new Error("The dashboard could not load. Please try again.");
      setData(result.data as Dashboard);
      setPending(null);
      if (change) setMessage(actions[change.action].done);
      else if (password === undefined) setMessage("Dashboard updated.");
    } catch (e) {
      if (request.current !== id) return;
      setError(
        e instanceof Error ? e.message : "Couldn’t reach SideBet. Try again.",
      );
    } finally {
      if (request.current === id) {
        inFlight.current = false;
        setBusy(false);
      }
    }
  }

  function authenticate(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const password = String(
      new FormData(e.currentTarget).get("password") || "",
    );
    e.currentTarget.reset();
    if (password) void load({ password });
  }
  function apply(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!pending) return;
    const reason = String(
      new FormData(e.currentTarget).get("reason") || "",
    ).trim();
    if (reason.length < 3 || reason.length > 300) {
      setError("Enter a note between 3 and 300 characters.");
      return;
    }
    void load({ change: pending, reason });
  }

  if (!data)
    return (
      <section className="admin-panel admin-locked">
        <form onSubmit={authenticate} className="admin-gate">
          <div className="admin-emblem">
            <ShieldCheck size={28} />
          </div>
          <span className="eyebrow">OWNER ACCESS</span>
          <h1>Admin dashboard</h1>
          <p>
            Enter your SideBet password to manage users, bets and disputes. The
            dashboard locks again after 10 minutes.
          </p>
          <label>
            SideBet password
            <input
              type="password"
              name="password"
              autoComplete="current-password"
              required
              disabled={busy}
            />
          </label>
          {error && (
            <p role="alert" className="form-error">
              {error}
            </p>
          )}
          <button className="primary-btn" disabled={busy}>
            {busy ? "Checking…" : "Unlock dashboard"}
            <ArrowRight size={17} />
          </button>
        </form>
      </section>
    );

  const names = new Map(data.users.map((user) => [user.id, user.display_name]));
  const openReviews = data.disputes.filter((d) => !d.reviewed_at).length;
  const summaries = [
    ["users", "Users", data.users.length, Users],
    ["bets", "Bets", data.bets.length, Target],
    ["disputes", "Needs review", openReviews, Flag],
    ["activity", "Recent events", data.activity.length, Activity],
  ] as const;
  const query = search.trim().toLowerCase().replace(/^@/, "");
  const matches = (...values: (string | null | undefined)[]) =>
    values.some((value) => value?.toLowerCase().includes(query));
  const filterText = filters[section][filter];
  const rows: ReactNode[] = [];
  let rowCount = 0;
  function addRow(id: string, content: ReactNode, change?: Change) {
    rowCount++;
    if (rowCount > limit) return;
    const selected =
      pending && pending.id === id && pending.action === change?.action;
    rows.push(
      <li key={id} className="admin-entry">
        <div className="admin-row">
          <div className="admin-details">{content}</div>
          {change && !selected && (
            <button
              className="secondary-btn"
              disabled={busy}
              onClick={() => {
                setError("");
                setMessage("");
                setPending(change);
              }}
            >
              {actions[change.action].title}
            </button>
          )}
        </div>
        {selected && (
          <form className="admin-decision" onSubmit={apply}>
            <h3>
              {actions[pending.action].title} · {pending.target}
            </h3>
            <p>{actions[pending.action].effect}</p>
            <label>
              {pending.action === "review"
                ? "Review note"
                : "Reason for this action"}
              <textarea
                name="reason"
                required
                minLength={3}
                maxLength={300}
                rows={2}
                autoFocus
                disabled={busy}
              />
            </label>
            {error && (
              <p role="alert" className="form-error">
                {error}
              </p>
            )}
            <div className="admin-tools">
              <button className="primary-btn" disabled={busy}>
                {busy ? "Saving…" : actions[pending.action].confirm}
              </button>
              <button
                className="secondary-btn"
                type="button"
                disabled={busy}
                onClick={() => {
                  setPending(null);
                  setError("");
                }}
              >
                Go back
              </button>
            </div>
          </form>
        )}
      </li>,
    );
  }

  if (section === "users") {
    for (const u of data.users) {
      if (
        !matches(u.display_name, u.handle, u.email) ||
        (filter === 1 && u.confirmed) ||
        (filter === 2 && !u.suspended)
      )
        continue;
      const owner = u.id === userId;
      addRow(
        u.id,
        <>
          <div className="admin-line">
            <strong>{u.display_name}</strong>
            {u.handle && <span>@{u.handle}</span>}
            {owner && <span className="admin-chip">You</span>}
            <span className="admin-chip" data-warning={!u.confirmed}>
              {u.confirmed ? "Confirmed" : "Unconfirmed"}
            </span>
            {u.suspended && (
              <span className="admin-chip" data-warning="true">
                Suspended
              </span>
            )}
          </div>
          <p>{u.email || "No email on file"}</p>
          <small>
            Joined {formatDate(u.created_at)} ·{" "}
            {u.last_sign_in_at
              ? "Last login " + formatDate(u.last_sign_in_at)
              : "No login yet"}
          </small>
        </>,
        owner || !u.handle || !u.confirmed
          ? undefined
          : {
              id: u.id,
              action: u.suspended ? "restore" : "suspend",
              target: u.display_name,
            },
      );
    }
  } else if (section === "bets") {
    for (const b of data.bets) {
      const status = betStatus(b);
      const creator = names.get(b.creator_id);
      if (
        !matches(b.title, creator) ||
        (filter && status !== filterText.toLowerCase())
      )
        continue;
      const action =
        b.status === "open" && b.participants <= 1
          ? "cancel"
          : status === "open"
            ? "lock"
            : null;
      addRow(
        b.id,
        <>
          <div className="admin-line">
            <strong>{b.title}</strong>
            <span className="admin-chip">{status}</span>
          </div>
          <p>
            Hosted by {creator || "Former player"} · {b.participants} joined
          </p>
          <small>Created {formatDate(b.created_at)}</small>
        </>,
        action ? { id: b.id, action, target: b.title } : undefined,
      );
    }
  } else if (section === "disputes") {
    for (const d of data.disputes) {
      const reporter = names.get(d.reporter_id);
      if (
        Boolean(d.reviewed_at) !== Boolean(filter) ||
        !matches(d.title, reporter, d.outcome, d.note)
      )
        continue;
      addRow(
        d.id,
        <>
          <div className="admin-line">
            <strong>{d.title}</strong>
            <span className="admin-chip" data-warning={!d.reviewed_at}>
              {d.reviewed_at ? "Reviewed" : "Needs review"}
            </span>
          </div>
          <p>
            {reporter || "Former player"} disputed “{d.outcome}”
          </p>
          {d.note && <p className="admin-note">{d.note}</p>}
          <small>{formatDate(d.created_at)}</small>
          {d.reviewed_at && (
            <p className="admin-note">
              Review · {formatDate(d.reviewed_at)}
              <br />
              {d.review_note}
            </p>
          )}
        </>,
        d.reviewed_at
          ? undefined
          : { id: d.id, action: "review", target: d.title },
      );
    }
  } else {
    data.activity.forEach((item, index) => {
      if (!matches(item.kind, item.detail)) return;
      addRow(
        String(index),
        <>
          <div className="admin-line">
            <strong>{item.kind.replaceAll("_", " ")}</strong>
            <small>{formatDate(item.created_at)}</small>
          </div>
          <p>{item.detail}</p>
        </>,
      );
    });
  }
  return (
    <section className="admin-panel">
      <div className="page-heading">
        <div>
          <span className="eyebrow">
            <ShieldCheck size={15} /> OWNER ACCESS
          </span>
          <h1>Admin dashboard</h1>
        </div>
        <div className="admin-tools">
          <button
            className="secondary-btn"
            onClick={() => void load()}
            disabled={busy || !!pending}
          >
            <RefreshCw size={15} />
            {busy ? "Updating…" : "Refresh"}
          </button>
          <button className="secondary-btn" onClick={() => lock()}>
            <LockKeyhole size={15} />
            Lock dashboard
          </button>
        </div>
      </div>
      <nav className="admin-counts" aria-label="Admin views">
        {summaries.map(([key, label, count, Icon]) => (
          <button
            key={key}
            disabled={busy}
            aria-pressed={section === key}
            onClick={() => select(key)}
          >
            <span>
              <Icon size={16} />
              {label}
            </span>
            <strong>{count.toLocaleString()}</strong>
          </button>
        ))}
      </nav>
      <section className="admin-list" aria-busy={busy}>
        <div className="admin-filters">
          <h2>
            {
              {
                users: "Users",
                bets: "Bets",
                disputes: "Disputes",
                activity: "Recent activity",
              }[section]
            }
          </h2>
          <label>
            <Search size={16} />
            <input
              type="search"
              aria-label={"Search " + section}
              placeholder={
                {
                  users: "Name, handle or email",
                  bets: "Title or host",
                  disputes: "Title, reporter or note",
                  activity: "Search events",
                }[section]
              }
              value={search}
              disabled={busy}
              onChange={(e) => {
                setSearch(e.target.value);
                clearSelection();
              }}
            />
          </label>
          {!!filters[section].length && (
            <select
              aria-label={"Filter " + section}
              value={filter}
              disabled={busy}
              onChange={(e) => {
                setFilter(+e.target.value);
                clearSelection();
              }}
            >
              {filters[section].map((option, i) => (
                <option key={option} value={i}>
                  {option}
                </option>
              ))}
            </select>
          )}
        </div>
        {error && !pending && (
          <div role="alert" className="form-error">
            {error}
          </div>
        )}
        {message && (
          <p role="status">
            <CheckCircle2 size={16} />
            {message}
          </p>
        )}
        {rows.length ? (
          <ul>{rows}</ul>
        ) : (
          <p className="admin-empty">
            {query
              ? "No matches. Try another search."
              : section === "disputes" && !filter
                ? "No disputes need review."
                : "Nothing to show here yet."}
          </p>
        )}
        {rowCount > limit && (
          <button
            className="secondary-btn"
            onClick={() => setLimit(limit + pageSize)}
          >
            Show more ({rowCount - limit} left)
          </button>
        )}
      </section>
    </section>
  );
}
