import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { ArrowRight, Eye, EyeOff, Mail, Users } from "lucide-react";
import {
  authErrorCode,
  authErrorMessage,
  passwordLength,
  passwordGuidance,
  resendWaitSeconds,
  savePreference,
  validateAuthInput,
  type AuthMode,
} from "./auth";
import { supabase } from "./data";
import "./auth.css";

export const authTitles = {
  signup: "Create your account",
  login: "Log in to SideBet",
  reset: "Reset your password",
  recovery: "Choose a new password",
  confirm: "Confirm your email",
};

export const authSubtitles = {
  signup: "Use an email you can open to confirm your account.",
  login: "Use the email and password you signed up with.",
  reset: "We’ll send a link to the email on your account.",
  recovery: "Save a new password for your SideBet account.",
  confirm: "Open the latest SideBet link in your inbox to finish signing up.",
};

interface Props {
  mode: AuthMode;
  changeMode: (mode: AuthMode) => void;
  inviteCode: string;
  onRecovered: () => void;
  linkError: boolean;
  recoveryUserId?: string | null;
}

export function AuthForm({
  mode,
  changeMode,
  inviteCode,
  onRecovered,
  linkError,
  recoveryUserId,
}: Props) {
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(
    linkError
      ? "That link expired or was already used. For a new reset link, select Forgot password? For a new signup link, select Resend confirmation email."
      : "",
  );
  const [info, setInfo] = useState("");
  const [until, setUntil] = useState<Record<string, number>>({});
  const [now, setNow] = useState(Date.now());
  const submitting = useRef(false);

  const emailKey = email.trim().toLowerCase();
  const wait = Math.max(0, Math.ceil(((until[emailKey] ?? 0) - now) / 1000));
  const waiting =
    wait > 0 && (mode === "confirm" || mode === "reset" || mode === "signup");
  useEffect(() => {
    if (!waiting) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [waiting]);

  function pause(address: string, seconds = 60) {
    const time = Date.now();
    setNow(time);
    setUntil((prev) => ({
      ...prev,
      [address.toLowerCase()]: time + seconds * 1000,
    }));
  }

  function go(next: AuthMode) {
    setNow(Date.now());
    setShowPassword(false);
    setError("");
    setInfo("");
    changeMode(next);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting.current || waiting) return;
    const values = new FormData(event.currentTarget);
    const address = String(values.get("email") || "").trim();
    const displayName = String(values.get("display_name") || "")
      .trim()
      .replace(/\s+/g, " ");
    const password = String(values.get("password") || "");
    const redirect = location.origin + location.pathname;
    const invalid = validateAuthInput(mode, {
      email: address,
      name: displayName,
      password,
    });
    setInfo("");
    setError(invalid);
    if (invalid) return;
    if (mode === "recovery" && password !== values.get("confirm_password")) {
      setError(
        "The two passwords don’t match. Enter the same new password twice.",
      );
      return;
    }
    submitting.current = true;
    setBusy(true);
    if (mode !== "recovery") setEmail(address);
    try {
      if (mode === "signup") {
        const { data: available, error: nameError } = await supabase.rpc(
          "sb_name_available",
          { candidate: displayName },
        );
        if (nameError || typeof available !== "boolean") {
          setError(
            "We couldn’t check the display name. Try again in a moment.",
          );
          return;
        }
        if (!available) {
          setError(
            "That display name is taken. Try another name or add a number.",
          );
          return;
        }
        if (inviteCode) savePreference("sidebet_pending_invite", inviteCode);
        const { data, error } = await supabase.auth.signUp({
          email: address,
          password,
          options: {
            data: { display_name: displayName },
            emailRedirectTo: redirect,
          },
        });
        if (error) throw error;
        if (!data.session) {
          pause(address);
          go("confirm");
        }
      } else if (mode === "login") {
        const { error } = await supabase.auth.signInWithPassword({
          email: address,
          password,
        });
        if (error) throw error;
      } else if (mode === "confirm") {
        const { error } = await supabase.auth.resend({
          type: "signup",
          email: address,
          options: { emailRedirectTo: redirect },
        });
        if (error) throw error;
        pause(address);
        setInfo(
          "If this account is waiting for confirmation, check your inbox for a new link. Use the latest one.",
        );
      } else if (mode === "reset") {
        const { error } = await supabase.auth.resetPasswordForEmail(address, {
          redirectTo: redirect,
        });
        if (error) throw error;
        pause(address);
        setInfo(
          "If that email has a SideBet account, we’ve sent a reset link. Check your inbox and spam folder. Open the newest link to choose your new password.",
        );
      } else if (mode === "recovery") {
        const { data, error: sessionError } = await supabase.auth.getSession();
        if (
          sessionError ||
          !recoveryUserId ||
          data.session?.user.id !== recoveryUserId ||
          data.session.user.is_anonymous
        ) {
          setError(
            "The reset session ended. Close this window and use Forgot password? on the login screen to request a new link.",
          );
          return;
        }
        const { error } = await supabase.auth.updateUser({ password });
        if (error) throw error;
        onRecovered();
      }
    } catch (exception) {
      const code = authErrorCode(exception);
      if (mode === "login" && code === "email_not_confirmed") go("confirm");
      if (
        mode === "signup" &&
        (code === "user_already_exists" || code === "email_exists")
      )
        go("login");
      const seconds = resendWaitSeconds(exception);
      if (seconds) pause(address, seconds);
      setError(authErrorMessage(exception));
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }

  const submitLabel = {
    signup: "Create account",
    login: "Log in",
    confirm: "Resend confirmation",
    reset: "Send reset link",
    recovery: "Save new password",
  }[mode];

  return (
    <form key={mode} className="form-stack auth-panel" onSubmit={submit}>
      {inviteCode && mode === "signup" && (
        <div className="invite-reminder">
          <Users size={16} /> You can connect with your friend after you
          confirm.
        </div>
      )}
      {mode === "signup" && (
        <label>
          Display name
          <input
            name="display_name"
            placeholder="Choose a unique name"
            required
            maxLength={60}
            autoComplete="name"
            value={name}
            onChange={(e) => {
              setName(e.target.value);
              setError("");
            }}
            disabled={busy}
          />
        </label>
      )}
      {mode !== "recovery" && (
        <label>
          Email
          <input
            name="email"
            type="email"
            placeholder="you@example.com"
            autoComplete={mode === "login" ? "username" : "email"}
            inputMode="email"
            autoCapitalize="none"
            spellCheck={false}
            value={email}
            required
            maxLength={254}
            disabled={busy}
            onChange={(e) => {
              setEmail(e.target.value);
              setError("");
              setInfo("");
              setNow(Date.now());
            }}
          />
        </label>
      )}
      {mode !== "reset" && mode !== "confirm" && (
        <div className="auth-password">
          <div className="auth-row">
            <label htmlFor="sidebet-password">
              {mode === "recovery" ? "New password" : "Password"}
            </label>
            {mode === "login" && (
              <button type="button" disabled={busy} onClick={() => go("reset")}>
                Forgot password?
              </button>
            )}
          </div>
          <div className="auth-input">
            <input
              name="password"
              id="sidebet-password"
              type={showPassword ? "text" : "password"}
              required
              minLength={mode === "login" ? 1 : passwordLength}
              autoComplete={
                mode === "login" ? "current-password" : "new-password"
              }
              disabled={busy}
              aria-describedby={
                mode === "login" ? undefined : "password-guidance"
              }
            />
            <button
              type="button"
              onClick={() => setShowPassword(!showPassword)}
              aria-label={
                mode === "recovery"
                  ? showPassword
                    ? "Hide passwords"
                    : "Show passwords"
                  : showPassword
                    ? "Hide password"
                    : "Show password"
              }
            >
              {showPassword ? <EyeOff size={19} /> : <Eye size={19} />}
            </button>
          </div>
          {mode !== "login" && (
            <small id="password-guidance">{passwordGuidance}</small>
          )}
        </div>
      )}
      {mode === "recovery" && (
        <label>
          Confirm new password
          <input
            name="confirm_password"
            type={showPassword ? "text" : "password"}
            required
            minLength={passwordLength}
            autoComplete="new-password"
            disabled={busy}
          />
        </label>
      )}
      {mode === "confirm" && (
        <div className="auth-next">
          <Mail size={18} />
          <div>
            <p>
              Check spam or junk. If you’ve already confirmed, log in with your
              original password.
            </p>
            {inviteCode && (
              <p>
                On a different device, reopen your friend’s invite after signing
                in.
              </p>
            )}
          </div>
        </div>
      )}
      {error && (
        <div className="form-error" role="alert">
          {error}
        </div>
      )}
      {info && (
        <div className="info-box" role="status">
          {info}
        </div>
      )}
      {mode === "confirm" && (
        <button
          type="button"
          disabled={busy}
          className="primary-btn full-width"
          onClick={() => go("login")}
        >
          I’ve confirmed my email · Log in <ArrowRight size={17} />
        </button>
      )}
      <button
        type="submit"
        className={
          mode === "confirm"
            ? "secondary-btn full-width"
            : "primary-btn full-width"
        }
        disabled={busy || waiting}
      >
        {busy ? "One moment…" : waiting ? `Try again in ${wait}s` : submitLabel}
        {!busy && !waiting && mode !== "confirm" && <ArrowRight size={17} />}
      </button>
      {mode === "login" && (
        <button
          type="button"
          className="text-btn centered"
          disabled={busy}
          onClick={() => go("confirm")}
        >
          Resend confirmation email
        </button>
      )}
      {mode !== "recovery" && (
        <p className="auth-switch">
          {mode === "signup"
            ? "Already have an account? "
            : mode === "login"
              ? "New to SideBet? "
              : mode === "confirm"
                ? "Wrong address? "
                : ""}
          <button
            type="button"
            disabled={busy}
            onClick={() =>
              go(mode === "login" || mode === "confirm" ? "signup" : "login")
            }
          >
            {mode === "login"
              ? "Create an account"
              : mode === "confirm"
                ? "Sign up with another email"
                : mode === "signup"
                  ? "Log in"
                  : "Back to login"}
          </button>
        </p>
      )}
    </form>
  );
}
