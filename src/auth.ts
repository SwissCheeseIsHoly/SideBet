/** Auth errors are public messages; never inspect identities to enumerate accounts. */
export function authErrorCode(error: unknown): string {
  return typeof error === "object" && error !== null && "code" in error
    ? String(error.code)
    : "";
}

export function authErrorMessage(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  const code = authErrorCode(error);
  if (code === "invalid_credentials")
    return "The email or password didn’t match. Use your original SideBet password, or choose Forgot password to reset it.";
  if (code === "email_not_confirmed")
    return "Confirm your email before logging in. You can request another link below.";
  if (
    code === "user_already_exists" ||
    code === "email_exists" ||
    /already registered/i.test(message)
  )
    return "Try logging in with your original password, or use Forgot password to reset it.";
  if (code === "over_email_send_rate_limit")
    return "Email requests are temporarily at their limit. Wait a while before trying again. If you already confirmed your email, you can log in now.";
  if (
    code === "over_request_rate_limit" ||
    /only request this after/i.test(message)
  )
    return "Please wait before requesting another email. Use the most recent confirmation link, or log in if you already confirmed.";
  if (/error sending (confirmation|recovery) email/i.test(message))
    return "We couldn’t send the email right now. Please try again later. If your account is already confirmed, you can log in.";
  if (
    code === "email_address_invalid" ||
    /invalid email|email address .*invalid/i.test(message)
  )
    return "Check the spelling of your email address and try again.";
  if (
    code === "email_address_not_authorized" ||
    code === "email_provider_disabled" ||
    code === "signup_disabled"
  )
    return "New signups are unavailable right now. Please try later or let the SideBet host know.";
  if (code === "otp_expired")
    return "This email link has expired or was already used. Request a new link or log in.";
  if (code === "same_password")
    return "Choose a new password that’s different from your current one.";
  if (code === "weak_password")
    return "Choose a stronger password. " + passwordGuidance;
  if (code === "session_not_found" || code === "session_expired")
    return "Your session expired. Return to Log in and choose Forgot password? for a new link.";
  if (
    /failed to fetch|load failed|networkerror|network request failed/i.test(
      message,
    )
  )
    return "Couldn’t reach SideBet. Check your connection, then try again.";
  if (/database error saving new user/i.test(message))
    return "SideBet couldn’t save your new profile. Please try again later.";
  return message;
}

export function resendWaitSeconds(error: unknown): number {
  const code = authErrorCode(error);
  const message = error instanceof Error ? error.message : String(error);
  if (code === "over_email_send_rate_limit") return 60;
  const seconds = message.match(/only request this after (\d+) seconds?/i);
  if (seconds) return Math.max(1, Number(seconds[1]));
  return code === "over_request_rate_limit" ? 60 : 0;
}

export type AuthMode = "signup" | "login" | "confirm" | "reset" | "recovery";

export const passwordLength = 6;
export const passwordGuidance = `Use at least ${passwordLength} characters, including an uppercase letter and a number.`;

export function validateAuthInput(
  mode: AuthMode,
  { email, password, name }: { email: string; password: string; name: string },
): string {
  if (
    mode === "signup" &&
    (!name.trim() || Array.from(name.trim()).length > 60)
  )
    return "Enter a display name of 1 to 60 characters.";
  if (mode !== "recovery" && !/^[^\s@]+@[^\s@]+\.[^\s@.]+$/.test(email.trim()))
    return "Check your email address, including the part after @.";
  if (
    (mode === "signup" || mode === "recovery") &&
    (Array.from(password).length < passwordLength ||
      !/[A-Z]/.test(password) ||
      !/[0-9]/.test(password))
  )
    return passwordGuidance;
  return "";
}

// Read only the callback markers. The SDK receives and verifies any session.
export function authLinkKind(hash: string, search: string) {
  for (const part of [hash, search]) {
    const params = new URLSearchParams(part.slice(1));
    if (
      params.has("error") ||
      params.has("error_code") ||
      params.has("error_description")
    )
      return "error";
    if (params.has("access_token"))
      return params.get("type") === "recovery" ? "recovery" : "signin";
  }
  return null;
}

// Capture the callback before the Supabase client starts initialization. It can
// consume the URL before the rest of the application has finished importing.
export const initialAuthLink =
  typeof window === "undefined"
    ? null
    : authLinkKind(location.hash, location.search);

export function withoutAuthError(url: URL): string {
  for (const key of [
    "error",
    "error_code",
    "error_description",
    "access_token",
    "refresh_token",
  ])
    url.searchParams.delete(key);
  if (authLinkKind(url.hash, "") === "error") url.hash = "";
  return url.pathname + url.search + url.hash;
}

// Private browsing can block both storage areas. A failed preference write
// must never block the sign-up request or prevent a new session from loading.
type Preference = "sidebet_demo" | "sidebet_pending_invite";
const fallback = new Map<Preference, string>();
function preferenceStore(key: Preference) {
  return key === "sidebet_demo" ? window.sessionStorage : window.localStorage;
}
export function savePreference(key: Preference, value: string | null) {
  try {
    const storage = preferenceStore(key);
    if (value === null) storage.removeItem(key);
    else storage.setItem(key, value);
    fallback.delete(key);
  } catch {
    if (value === null) fallback.delete(key);
    else fallback.set(key, value);
  }
}
export function readPreference(key: Preference) {
  if (fallback.has(key)) return fallback.get(key);
  try {
    return preferenceStore(key).getItem(key);
  } catch {
    return null;
  }
}
