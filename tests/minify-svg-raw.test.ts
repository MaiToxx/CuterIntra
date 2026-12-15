/**
 * @vitest-environment node
 */
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { minifySvg } from "../scripts/minify-svg-raw";

const SVG_DIR = path.resolve(__dirname, "../src/assets/svg");

describe("minifySvg", () => {
  it("drops comments and the whitespace between tags, nothing else", () => {
    const src = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10">
  <!--! a licence -->
  <path d="M0 0 L10 10"/>
  <text x="1"> a b </text>
</svg>
`;
    expect(minifySvg(src)).toBe(
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><path d="M0 0 L10 10"/><text x="1"> a b </text></svg>`,
    );
  });

  it("keeps every icon of the project a single parseable <svg> with the same paths", () => {
    const files = fs.readdirSync(SVG_DIR).filter((f) => f.endsWith(".svg"));
    expect(files.length).toBeGreaterThan(0);
    for (const f of files) {
      const src = fs.readFileSync(path.join(SVG_DIR, f), "utf8");
      const out = minifySvg(src);
      expect(out, f).toMatch(/^<svg[\s>][\s\S]*<\/svg>$/);
      expect(out, f).not.toContain("<!--");
      const paths = (s: string) => [...s.matchAll(/\bd="([^"]*)"/g)].map((m) => m[1]);
      expect(paths(out), f).toEqual(paths(src));
    }
  });
});
