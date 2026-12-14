// @vitest-environment jsdom
import { it } from "vitest";
import { verifyCallback } from "./auth-callback";

it("exchanges a signup redirect for a session and uses it to load the SideBet profile", async () => {
  await verifyCallback("signup");
});
