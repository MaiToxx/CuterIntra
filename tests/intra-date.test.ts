import { describe, it, expect } from "vitest";
import { parseIntraDate } from "../src/core/intra/intra-date";

describe("parseIntraDate", () => {
  it("reads a time without a zone as UTC", () => {
    expect(parseIntraDate("2026-12-15T23:30:00").toISOString()).toBe("2026-12-15T23:30:00.000Z");
    expect(parseIntraDate("2026-12-15T23:30:00.123").toISOString()).toBe("2026-12-15T23:30:00.123Z");
  });

  it("keeps a Z or an offset as given", () => {
    expect(parseIntraDate("2026-12-15T23:30:00Z").toISOString()).toBe("2026-12-15T23:30:00.000Z");
    expect(parseIntraDate("2026-12-15T23:30:00+01:00").toISOString()).toBe("2026-12-15T22:30:00.000Z");
    expect(parseIntraDate("2026-12-15T23:30:00-0200").toISOString()).toBe("2026-12-16T01:30:00.000Z");
  });

  it("leaves a date without a time alone (UTC by the date format)", () => {
    expect(parseIntraDate("2026-12-15").toISOString()).toBe("2026-12-15T00:00:00.000Z");
  });
});
