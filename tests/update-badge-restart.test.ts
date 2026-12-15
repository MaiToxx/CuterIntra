/**
 * @vitest-environment node
 *
 * The browser forgets an action's badge when it exits. An update found before
 * the restart stays in storage, but the start-up check only set the badge on a
 * fresh answer from GitHub: a 304 (same ETag, the usual case), a check still
 * fresh, or no network left it blank until the next new release.
 */
import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from "vitest";
import { UPDATE_CHECK_META_KEY, UPDATE_KEY } from "../src/core/update-check";

type Fn = (...args: any[]) => unknown;
const listeners: Record<string, Fn> = {};
const event = (name: string) => ({
  addListener: vi.fn((fn: Fn) => {
    listeners[name] = fn;
  }),
});
const action = { setBadgeText: vi.fn(async () => {}), setBadgeBackgroundColor: vi.fn(async () => {}) };
const fetchMock = vi.fn(async () => ({ ok: false, status: 304, headers: new Headers() }));

beforeAll(async () => {
  (globalThis as any).chrome = {
    ...(globalThis as any).chrome,
    runtime: {
      getManifest: () => ({ version: "1.0.0" }),
      onInstalled: event("onInstalled"),
      onStartup: event("onStartup"),
      onMessage: event("onMessage"),
    },
    alarms: { create: vi.fn(), get: vi.fn(async () => ({})), onAlarm: event("onAlarm") },
    action,
    tabs: { query: vi.fn(async () => []), reload: vi.fn() },
    storage: { ...(globalThis as any).chrome.storage, onChanged: event("onChanged") },
  };
  await import("../src/background.ts");
});

beforeEach(async () => {
  await chrome.storage.local.clear();
  action.setBadgeText.mockClear();
  action.setBadgeBackgroundColor.mockClear();
  fetchMock.mockClear();
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

const startUp = async () => {
  listeners.onStartup();
  await vi.waitFor(() => expect(action.setBadgeText).toHaveBeenCalled());
};

describe("the NEW badge after a browser restart", () => {
  it("comes back from storage when GitHub answers 304", async () => {
    await chrome.storage.local.set({
      [UPDATE_KEY]: { version: "9.9.9", url: "https://example.test", checkedAt: 1 },
      [UPDATE_CHECK_META_KEY]: { checkedAt: 1, etag: 'W/"abc"' },
    });
    await startUp();
    expect(action.setBadgeText).toHaveBeenCalledWith({ text: "NEW" });
    expect(action.setBadgeBackgroundColor).toHaveBeenCalledWith({ color: "#00babc" });
  });

  it("comes back without asking GitHub when the last check is still fresh", async () => {
    await chrome.storage.local.set({
      [UPDATE_KEY]: { version: "9.9.9", url: "https://example.test", checkedAt: Date.now() },
      [UPDATE_CHECK_META_KEY]: { checkedAt: Date.now() },
    });
    await startUp();
    expect(action.setBadgeText).toHaveBeenCalledWith({ text: "NEW" });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("stays blank when no update is stored", async () => {
    await chrome.storage.local.set({ [UPDATE_CHECK_META_KEY]: { checkedAt: Date.now() } });
    listeners.onStartup();
    await new Promise((r) => setTimeout(r, 20));
    expect(action.setBadgeText).not.toHaveBeenCalledWith({ text: "NEW" });
  });
});
