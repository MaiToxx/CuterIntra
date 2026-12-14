/**
 * @vitest-environment jsdom
 *
 * Event descriptions in the calendar feed: kept while the upload fits the
 * worker's 256 KB body limit, left out of a feed that would pass it (a
 * refused upload would leave the feed stale without a word).
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { syncCalendarIcs } from "../src/features/calendar/calendar-sync";

const bodies: string[] = [];
const bytes = (s: string) => new TextEncoder().encode(s).length;

const event = (id: number, description: string) => ({
  id,
  name: `Talk ${id}`,
  kind: "event",
  begin_at: "2026-09-25T10:00:00.000Z",
  end_at: "2026-09-25T11:00:00.000Z",
  location: "Room",
  description,
});

beforeEach(async () => {
  bodies.length = 0;
  await chrome.storage.local.clear();
  await chrome.storage.local.set({
    CLOUD_TOKEN: "sess",
    CLOUD_LOGIN: "alice",
    CALENDAR_SYNC_TOKEN: "abcdefgh1234",
  });
  (globalThis as { fetch: unknown }).fetch = vi.fn(async (url: string, init?: RequestInit) => {
    if (String(url).includes("/calendar/update")) bodies.push(String(init?.body));
    return new Response(JSON.stringify({ ok: true }), { status: 200 });
  });
});

describe("descriptions in the uploaded feed", () => {
  it("are sent while the upload fits", async () => {
    await syncCalendarIcs([event(1, "Bring a laptop."), event(2, "")]);
    expect(bodies).toHaveLength(1);
    const { ics } = JSON.parse(bodies[0]) as { ics: string };
    expect(ics.match(/^DESCRIPTION:Bring a laptop\.$/gm)).toHaveLength(1);
  });

  it("are left out of a feed the worker would refuse", async () => {
    const many = Array.from({ length: 500 }, (_, i) => event(i + 1, "Line one,\nline two; ".repeat(40)));
    await syncCalendarIcs(many);
    expect(bodies).toHaveLength(1);
    expect(bytes(bodies[0])).toBeLessThanOrEqual(256 * 1024);
    const { ics } = JSON.parse(bodies[0]) as { ics: string };
    expect(ics.match(/^BEGIN:VEVENT$/gm)).toHaveLength(500);
    expect(ics).not.toContain("DESCRIPTION:Line one");
  });

  it("change the hash, so a feed uploaded before them is uploaded once more", async () => {
    await syncCalendarIcs([event(1, "")]);
    await syncCalendarIcs([event(1, "")]);
    expect(bodies).toHaveLength(1);
    await syncCalendarIcs([event(1, "Now with a text.")]);
    expect(bodies).toHaveLength(2);
  });
});
