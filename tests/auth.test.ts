import { describe, expect, it } from "vitest";
import {
  authErrorMessage,
  resendWaitSeconds,
  validateAuthInput,
  authLinkKind,
  withoutAuthError,
} from "../src/auth";

const authError = (code: string, message: string) =>
  Object.assign(new Error(message), { code });

describe("confirmation recovery", () => {
  it("explains invalid credentials without claiming the account does not exist", () => {
    const message = authErrorMessage(
      authError("invalid_credentials", "Invalid login credentials"),
    );
    expect(message).toContain("Forgot password");
    expect(message).not.toContain("does not exist");
  });
  it("directs an existing account to login instead of promising another email", () => {
    const message = authErrorMessage(
      authError("user_already_exists", "User already registered"),
    );
    expect(message).toContain("logging in");
    expect(message).toContain("original password");
    expect(message).not.toContain("Check your email");
  });
  it("provides a resend path for an unconfirmed login", () => {
    expect(
      authErrorMessage(authError("email_not_confirmed", "Email not confirmed")),
    ).toContain("request another link");
  });
  it("uses the server cooldown instead of immediately retrying", () => {
    expect(
      resendWaitSeconds(
        authError(
          "over_request_rate_limit",
          "For security purposes, you can only request this after 37 seconds.",
        ),
      ),
    ).toBe(37);
  });
  it("backs off rate limits even when the server omits a duration", () => {
    expect(
      resendWaitSeconds(
        authError("over_request_rate_limit", "Too many requests"),
      ),
    ).toBe(60);
    expect(
      resendWaitSeconds(
        authError("over_email_send_rate_limit", "Email rate limit exceeded"),
      ),
    ).toBe(60);
  });
  it("does not say SMTP failure means the recipient received an email", () => {
    expect(
      authErrorMessage(new Error("Error sending confirmation email")),
    ).toContain("couldn’t send");
  });
  it("preserves other server errors without treating them as email rate limits", () => {
    const error = new Error("Invalid login credentials");
    expect(authErrorMessage(error)).toBe("Invalid login credentials");
    expect(resendWaitSeconds(error)).toBe(0);
  });
});

describe("signup and callbacks", () => {
  it("requires a usable display name and full email address, but allows older passwords on login", () => {
    const signup = {
      email: "avery+club@example.edu",
      password: "TestA1",
      name: "A",
    };
    expect(validateAuthInput("signup", signup)).toBe("");
    expect(validateAuthInput("signup", { ...signup, name: "    " })).toMatch(
      /name/,
    );
    expect(
      validateAuthInput("signup", { ...signup, email: "avery@gmail" }),
    ).toMatch(/email/);
    expect(
      validateAuthInput("signup", { ...signup, password: "short" }),
    ).toMatch(/characters/);
    expect(validateAuthInput("login", { ...signup, password: "short" })).toBe(
      "",
    );
  });
  it.each(["signup", "recovery"] as const)(
    "requires six characters with uppercase and a digit during %s",
    (mode) => {
      const fields = { email: "avery@example.test", name: "Avery" };
      for (const password of ["Abc12", "abc123", "ABCdef", "Ab2😀😀"]) {
        expect(validateAuthInput(mode, { ...fields, password })).toMatch(
          /6 characters.*uppercase.*number/,
        );
      }
      for (const password of ["Abcde1", "12345Z", "A123!#"]) {
        expect(validateAuthInput(mode, { ...fields, password })).toBe("");
      }
    },
  );
  it("removes error details without losing the private invite or Pages path", () => {
    const url = new URL(
      "https://example.test/SideBet/?error_code=otp_expired&error_description=expired#invite/SB-123",
    );
    expect(authLinkKind(url.hash, url.search)).toBe("error");
    expect(withoutAuthError(url)).toBe("/SideBet/#invite/SB-123");
    expect(authLinkKind("#invite/SB-123", "")).toBeNull();
  });
});
