/**
 * The .ics feed against RFC 5545: every VEVENT carries a DTSTAMP, and no
 * content line is longer than 75 octets (longer ones are folded).
 */
import { describe, it, expect } from "vitest";
import { foldIcsLine, generateIcs } from "../src/features/calendar/calendar-sync.ts";

const bytes = (s: string) => new TextEncoder().encode(s).length;
const EVENT = {
  id: 7,
  name: "Conférence : " + "très longue présentation sur les systèmes distribués ".repeat(3) + "🎉",
  kind: "event",
  begin_at: "2026-10-01T14:00:00.000Z",
  end_at: "2026-10-01T16:00:00.000Z",
  location: "Amphithéâtre",
};

describe("the .ics feed", () => {
  it("stamps every event with the generation time", () => {
    const ics = generateIcs([EVENT, { ...EVENT, id: 8 }], new Date("2026-09-24T12:34:56.789Z"));
    expect(ics.match(/^DTSTAMP:20260924T123456Z$/gm)).toHaveLength(2);
  });

  it("gives an event without a usable end one hour, and leaves out one without a start", () => {
    // the Intra sends a null end_at for some events: it used to throw, and
    // the whole feed stopped being updated
    const ics = generateIcs([
      { ...EVENT, id: 1, end_at: null as unknown as string },
      { ...EVENT, id: 2, end_at: "soon" },
      { ...EVENT, id: 3, begin_at: "" },
      { ...EVENT, id: 4 },
    ]);
    expect(ics.match(/^UID:/gm)).toHaveLength(3);
    expect(ics).not.toContain("UID:3@better-intra");
    expect(ics.match(/^DTEND:20261001T150000Z$/gm)).toHaveLength(2);
    expect(ics.match(/^DTEND:20261001T160000Z$/gm)).toHaveLength(1);
  });

  it("writes the event's description, shortened, and escapes its line breaks", () => {
    const long = "Bring your laptop.\r\nRoom: B2; floor 1, " + "x".repeat(700) + "🎉";
    const unfold = (ics: string) => ics.replace(/\r\n /g, "");
    const ics = unfold(generateIcs([{ ...EVENT, description: long }, { ...EVENT, id: 8, description: "  " }]));
    const lines = ics.split("\r\n").filter((l) => l.startsWith("DESCRIPTION:Bring"));
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain(String.raw`Bring your laptop.\nRoom: B2\; floor 1\, x`);
    expect(lines[0].endsWith("x…")).toBe(true);
    // 600 characters kept, one more for each of the two escapes, and the ellipsis
    expect([...lines[0]].length).toBe("DESCRIPTION:".length + 600 + 2 + 1);
    // an empty description writes nothing, and a feed asked without them has none
    expect(ics.match(/^DESCRIPTION:Bring/gm)).toHaveLength(1);
    expect(generateIcs([{ ...EVENT, description: long }], new Date(), false)).not.toContain("DESCRIPTION:Bring");
  });

  it("puts the description after the note of an event you are not registered for", () => {
    const ics = generateIcs([{ ...EVENT, is_subscribed: false, description: "Open to all." }]).replace(/\r\n /g, "");
    expect(ics).toContain("DESCRIPTION:Not registered (campus event)\\n\\nOpen to all.");
  });

  it("folds long lines at 75 octets, and unfolding gives the text back", () => {
    const ics = generateIcs([EVENT]);
    for (const line of ics.split("\r\n")) expect(bytes(line)).toBeLessThanOrEqual(75);
    const unfolded = ics.replace(/\r\n /g, "");
    expect(unfolded).toContain("SUMMARY:Conférence : très longue");
    expect(unfolded).toContain("🎉");
  });

  it("never cuts a character in two, and leaves short lines alone", () => {
    const folded = foldIcsLine("X:" + "é".repeat(80));
    for (const part of folded.split("\r\n")) expect(bytes(part)).toBeLessThanOrEqual(75);
    expect(folded.replace(/\r\n /g, "")).toBe("X:" + "é".repeat(80));
    expect(foldIcsLine("SUMMARY:short")).toBe("SUMMARY:short");
  });
});
