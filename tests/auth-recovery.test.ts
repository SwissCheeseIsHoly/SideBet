// @vitest-environment jsdom
import { it } from "vitest";
import { verifyCallback } from "./auth-callback";

it("exchanges a recovery link for a session and submits a confirmed password", async () => {
  await verifyCallback("recovery");
});
