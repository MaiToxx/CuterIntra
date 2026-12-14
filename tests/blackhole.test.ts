/**
 * @vitest-environment jsdom
 * @vitest-environment-options { "url": "https://profile-v3.intra.42.fr/" }
 *
 * The blackhole line under the Pace ring of your own dashboard
 * (cards/blackhole.ts): read from the worker when signed in, kept six hours
 * in this browser, never asked twice on a page.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";

const session = vi.fn(async (): Promise<{ login: string; token: string } | null> => ({
  login: "Me",
  token: "sess",
}));
const workerFetch = vi.fn();

vi.mock("../src/features/profile/cards/evaluations-api.ts", () => ({
  ownSession: (...args: unknown[]) => (session as (...a: unknown[]) => unknown)(...args),
}));
vi.mock("../src/core/worker.ts", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  workerFetch: (...args: unknown[]) => workerFetch(...args),
}));

const DAY = 24 * 60 * 60_000;
const inDays = (n: number) => new Date(Date.now() + n * DAY - 60_000).toISOString();
const answer = (blackholedAt: unknown, status = 200) => ({
  ok: status === 200,
  status,
  json: status === 200 ? { blackholedAt } : { error: "x" },
});

/** The Intra's pace card, as pace.ts finds it. */
function mountPaceCard(): HTMLElement {
  document.body.innerHTML = `
    <div class="flex flex-row items-center">
      <div class="w-2/5"><p>Elapsed time</p><svg></svg></div>
      <div><div class="flex flex-wrap-reverse"></div></div>
    </div>`;
  return document.querySelector<HTMLElement>(".w-2\\/5")!;
}
const line = () => document.getElementById("ft-blackhole");

async function load() {
  vi.resetModules();
  return await import("../src/features/profile/cards/blackhole");
}

beforeEach(async () => {
  await chrome.storage.local.clear();
  document.body.innerHTML = "";
  session.mockClear();
  workerFetch.mockReset();
});

describe("the blackhole line", () => {
  it("shows the days left under the ring, with the date as its title", async () => {
    const ring = mountPaceCard();
    workerFetch.mockResolvedValue(answer(inDays(42)));
    const { initBlackhole } = await load();
    await initBlackhole();
    expect(line()!.parentElement).toBe(ring);
    expect(line()!.textContent).toBe("Blackhole in 42 days");
    expect(line()!.title).toMatch(/^Blackhole on \d+ \w+ \d{4}$/);
    expect(workerFetch.mock.calls[0][0]).toBe("/api/v1/private/blackhole?user=me");
    expect(session).toHaveBeenCalledWith(undefined, "blackhole");
  });

  it("is asked once per page and comes back after a redraw", async () => {
    mountPaceCard();
    workerFetch.mockResolvedValue(answer(inDays(1)));
    const { initBlackhole } = await load();
    await Promise.all([initBlackhole(), initBlackhole()]);
    expect(document.querySelectorAll("#ft-blackhole")).toHaveLength(1);
    expect(line()!.textContent).toBe("Blackhole in 1 day");
    mountPaceCard();
    await initBlackhole();
    expect(line()).not.toBeNull();
    expect(workerFetch).toHaveBeenCalledTimes(1);
  });

  it("serves the stored answer for six hours, for the same login only", async () => {
    mountPaceCard();
    workerFetch.mockResolvedValue(answer(inDays(10)));
    await (await load()).initBlackhole();
    expect(workerFetch).toHaveBeenCalledTimes(1);

    mountPaceCard();
    await (await load()).initBlackhole();
    expect(line()!.textContent).toBe("Blackhole in 10 days");
    expect(workerFetch).toHaveBeenCalledTimes(1);

    session.mockResolvedValueOnce({ login: "other", token: "s" });
    mountPaceCard();
    await (await load()).initBlackhole();
    expect(workerFetch).toHaveBeenCalledTimes(2);
  });

  it("draws nothing without a date, signed out, on a failure or with the switch off", async () => {
    mountPaceCard();
    workerFetch.mockResolvedValue(answer(null));
    await (await load()).initBlackhole();
    expect(line()).toBeNull();

    await chrome.storage.local.clear();
    session.mockResolvedValueOnce(null);
    await (await load()).initBlackhole();
    expect(line()).toBeNull();

    workerFetch.mockResolvedValue(answer(null, 502));
    await (await load()).initBlackhole();
    expect(line()).toBeNull();
    expect((await chrome.storage.local.get("BLACKHOLE_CACHE")).BLACKHOLE_CACHE).toBeUndefined();

    workerFetch.mockClear();
    await chrome.storage.local.set({ PROFILE_SHOW_BLACKHOLE: false });
    await (await load()).initBlackhole();
    expect(workerFetch).not.toHaveBeenCalled();
  });

  it("draws nothing without a Pace card, and nothing for a date in the past", async () => {
    workerFetch.mockResolvedValue(answer(inDays(5)));
    await (await load()).initBlackhole();
    expect(workerFetch).not.toHaveBeenCalled();

    mountPaceCard();
    workerFetch.mockResolvedValue(answer(inDays(-3)));
    await (await load()).initBlackhole();
    expect(line()).toBeNull();
  });

  it("goes into the deadline card when that card has replaced the ring", async () => {
    const ring = mountPaceCard();
    const card = document.createElement("div");
    card.id = "ft-deadline";
    document.body.append(card);
    workerFetch.mockResolvedValue(answer(inDays(12)));
    const { initBlackhole } = await load();
    await initBlackhole();
    expect(line()!.parentElement).toBe(card);
    expect(ring.querySelector("#ft-blackhole")).toBeNull();
  });

  it("counts the last partial day", async () => {
    const { daysUntil } = await load();
    const now = Date.parse("2026-12-13T12:00:00Z");
    expect(daysUntil("2026-12-13T18:00:00Z", now)).toBe(1);
    expect(daysUntil("2026-12-15T12:00:00Z", now)).toBe(2);
    expect(daysUntil("2026-12-13T12:00:00Z", now)).toBe(0);
  });
});
