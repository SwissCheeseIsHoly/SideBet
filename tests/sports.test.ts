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
    expect(sport.label).toBeTruthy();
    expect(sport.alt).toBeTruthy();
    expect(sport.question).toMatch(/^.{1,38}\?$/);
  }
});

it("starts randomly and cycles once through every sport across reloads", async () => {
  const { sports, nextSportIndex } = await import("../src/sports");
  expect(store.size).toBe(0);
  vi.spyOn(Math, "random").mockReturnValue(0.99);
  const first = nextSportIndex();
  expect(first).toBe(sports.length - 1);

  vi.resetModules();
  const reloaded = await import("../src/sports");
  const rest = sports.slice(1).map(() => reloaded.nextSportIndex());
  expect(rest[0]).toBe(0);
  expect(new Set([first, ...rest]).size).toBe(sports.length);
  expect(reloaded.nextSportIndex()).toBe(first);
});

it("continues after a manual pick and ignores invalid selections", async () => {
  const { rememberSport, nextSportIndex } = await import("../src/sports");
  rememberSport(3);
  rememberSport(-1);
  expect(nextSportIndex()).toBe(4);
});

it("falls back to a fresh start for an unknown stored sport", async () => {
  const { nextSportIndex } = await import("../src/sports");
  store.set("sidebet_home_sport", "retired");
  vi.spyOn(Math, "random").mockReturnValue(0);
  expect(nextSportIndex()).toBe(0);
  expect(nextSportIndex()).toBe(1);
});

it.each(["getItem", "setItem"] as const)(
  "keeps rotating in memory when %s is blocked",
  async (method) => {
    const { nextSportIndex, rememberSport } = await import("../src/sports");
    localStorage[method] = () => {
      throw new Error("Storage unavailable");
    };
    vi.spyOn(Math, "random").mockReturnValue(0);
    expect(nextSportIndex()).toBe(0);
    expect(nextSportIndex()).toBe(1);
    rememberSport(4);
    expect(nextSportIndex()).toBe(5);
  },
);
