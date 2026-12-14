import { useRef, useState } from "react";
import { Trash2 } from "lucide-react";
import { supabase } from "./data";
import type { Snapshot } from "./types";

export async function verifyPassword(userId: string, password: string) {
  const { data, error } = await supabase.auth.getUser();
  if (
    error ||
    !data.user.email ||
    data.user.id !== userId ||
    data.user.is_anonymous
  ) {
    throw new Error("Please log in again before continuing.");
  }
  const result = await supabase.auth.signInWithPassword({
    email: data.user.email,
    password,
  });
  if (result.error || result.data.user?.id !== userId || !result.data.session) {
    if (result.error?.status === 429)
      throw new Error(
        "Too many attempts. Please wait a few minutes before trying again.",
      );
    throw new Error(
      "We couldn’t verify your SideBet password. Please try again.",
    );
  }
}

export function deletionBlocker(state: Snapshot) {
  if (state.is_admin)
    return "Transfer site ownership before deleting your account.";
  if (
    state.bets.some(
      (b) =>
        !["cancelled", "resolved"].includes(b.status) &&
        state.participants.some(
          (p) =>
            p.bet_id === b.id &&
            p.user_id === state.profile.id &&
            p.status === "joined",
        ),
    )
  )
    return "Finish your active bets first. You can cancel an open bet you host if no guest has traded.";
  if (
    state.obligations.some((o) => o.remaining > 0) ||
    state.settlements.some((s) => s.status === "pending")
  )
    return "Settle your outstanding credits and payment notes first.";
  return "";
}

export function AccountDeletion({
  state,
  onClose,
  onDeleted,
  onPending,
}: {
  state: Snapshot;
  onClose: () => void;
  onDeleted: () => void;
  onPending: (value: boolean) => void;
}) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirmation, setConfirmation] = useState("");
  const inFlight = useRef(false);
  const uid = state.profile.id;
  const blocker = deletionBlocker(state);
  return (
    <form
      className="form-stack delete-form"
      onSubmit={async (e) => {
        e.preventDefault();
        if (inFlight.current || blocker || confirmation !== "DELETE") return;
        const form = e.currentTarget;
        const password = String(new FormData(form).get("password") || "");
        if (!password) return;
        inFlight.current = true;
        setBusy(true);
        onPending(true);
        setError("");
        try {
          await verifyPassword(uid, password);
          const result = await supabase.rpc("sb_delete_account", {
            payload: { id: uid, confirmation },
          });
          if (result.error || result.data !== true)
            throw new Error(
              result.error?.message ||
                "Your account could not be deleted. Try again.",
            );
          // Deleting auth.users already invalidated every refresh session.
          // Clear this browser's copy even when the server reports a missing user.
          try {
            await supabase.auth.signOut({ scope: "local" });
          } finally {
            onDeleted();
          }
        } catch (err) {
          setError(
            err instanceof Error
              ? err.message
              : "Couldn’t reach SideBet. Please try again.",
          );
        } finally {
          inFlight.current = false;
          setBusy(false);
          onPending(false);
        }
      }}
    >
      <p className="delete-warning">
        This permanently removes your login, profile details, friendships and
        comments. Your friends keep shared bet and settlement history under a
        deleted-player label. You can’t undo this.
      </p>
      {blocker ? (
        <div role="alert" className="form-error">
          {blocker}
        </div>
      ) : (
        <>
          <label>
            Current SideBet password
            <input
              name="password"
              autoComplete="current-password"
              type="password"
              required
              disabled={busy}
            />
          </label>
          <label>
            Type DELETE to confirm
            <input
              name="confirmation"
              autoComplete="off"
              autoCapitalize="characters"
              spellCheck={false}
              value={confirmation}
              onChange={(e) => setConfirmation(e.target.value)}
              disabled={busy}
              required
            />
          </label>
        </>
      )}
      {error && (
        <p role="alert" className="form-error">
          {error}
        </p>
      )}
      <div className="inline-actions">
        <button
          type="button"
          className="secondary-btn"
          disabled={busy}
          onClick={onClose}
        >
          Keep my account
        </button>
        {!blocker && (
          <button
            type="submit"
            className="primary-btn"
            disabled={busy || confirmation !== "DELETE"}
          >
            <Trash2 size={15} />
            {busy ? "Deleting…" : "Permanently delete"}
          </button>
        )}
      </div>
    </form>
  );
}
