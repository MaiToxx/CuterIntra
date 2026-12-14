import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Four icons are drawn from another icon's file with a text replaced
 * (tracker-card.ts, hubSettings.ts) instead of shipping the same path twice.
 * A replace that finds nothing fails silently, so the texts are checked here.
 */
const svg = (name: string) =>
  readFileSync(resolve(import.meta.dirname, "../src/assets/svg", name), "utf8");

describe("icons derived from a shared file", () => {
  it("check.svg has the viewBox and fill the tracker's tick replaces", () => {
    expect(svg("check.svg")).toContain('viewBox="0 14 640 640" fill="currentColor"');
  });

  it("x.svg has the fill the tracker's cross replaces", () => {
    expect(svg("x.svg")).toContain('fill="currentColor"');
  });

  it("globe-lucide.svg has the stroke width the sidebar's globe replaces", () => {
    expect(svg("globe-lucide.svg")).toContain('stroke-width="2"');
  });
});
