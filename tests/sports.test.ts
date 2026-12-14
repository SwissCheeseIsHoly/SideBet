import { afterEach, beforeEach, expect, it, vi } from "vitest";

const store = new Map<string, string>();
beforeEach(() => {
  vi.resetModules();
  store.clear();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => store.set(key, value),
  });
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it("pairs each sport with a short question and accessible description", async () => {
  const { sports } = await import("../src/sports");
  expect(new Set(sports.map((s) => s.id)).size).toBe(7);
  for (const sport of sports) {
    expect(sport.alt).toBeTruthy();
    expect(sport.question).toMatch(/^.{1,38}\?$/);
  }
});

it("shuffles the whole set on reloads without a repeat across rounds", async () => {
  const { sports, chooseSport } = await import("../src/sports");
  vi.spyOn(Math, "random").mockReturnValue(0.99);
  const first = chooseSport(null);
  expect(first).toBe(sports.at(-1));
  vi.resetModules();
  const reloaded = await import("../src/sports");
  const rest = sports.slice(1).map(() => reloaded.chooseSport(null));
  expect(rest[0].id).toBe(sports.at(-2)!.id);
  expect(new Set([first, ...rest].map((s) => s.id)).size).toBe(sports.length);
  vi.spyOn(Math, "random").mockReturnValue(0);
  expect(reloaded.chooseSport(null).id).not.toBe(rest.at(-1)!.id);
});

it("keeps independent rounds for different players on one device", async () => {
  const { chooseSport, sports } = await import("../src/sports");
  vi.spyOn(Math, "random").mockReturnValue(0);
  expect(chooseSport("a")).toBe(sports[0]);
  expect(chooseSport("b")).toBe(sports[1]);
  expect(chooseSport("a")).toBe(sports[2]);
  expect(chooseSport("b")).toBe(sports[0]);
});

it("keeps an unseen visitor cover through sign-in and skips previously seen ones", async () => {
  const { chooseSport, sports } = await import("../src/sports");
  const publicShot = sports[3];
  expect(chooseSport("player", publicShot)).toBe(publicShot);
  expect(chooseSport("player", publicShot)).not.toBe(publicShot);
});

it("avoids repeating the old homepage after an update", async () => {
  const { chooseSport, sports } = await import("../src/sports");
  store.set("sidebet_home_sport", sports[0].id);
  vi.spyOn(Math, "random").mockReturnValue(0);
  expect(chooseSport(null)).toBe(sports[1]);
});

it.each(["getItem", "setItem"] as const)(
  "shuffles in memory when %s is blocked",
  async (method) => {
    const { chooseSport, sports } = await import("../src/sports");
    localStorage[method] = () => {
      throw new Error("Storage unavailable");
    };
    const round = sports.map(() => chooseSport(null));
    expect(new Set(round).size).toBe(sports.length);
  },
);
