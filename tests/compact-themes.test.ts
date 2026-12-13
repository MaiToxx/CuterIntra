import { describe, expect, it } from "vitest";
import { compactArgs, compactThemes } from "../scripts/compact-themes.ts";
import themes from "../src/core/theme/themes.json";

/** Runs the emitted module text and returns its default export. */
function run(code: string): unknown {
  return new Function(code.replace("export default", "return"))();
}

describe("compact colour table", () => {
  it("rebuilds the exact table, key order included", () => {
    const rebuilt = run(compactThemes(themes as never));
    expect(JSON.stringify(rebuilt)).toBe(JSON.stringify(themes));
  });

  it("is compact for nearly every preset", () => {
    const whole = Object.values(themes).filter((t) => !compactArgs(t as never));
    expect(whole.length).toBeLessThan(3);
  });

  it("emits a preset of another shape whole", () => {
    const odd = { a: { primary: "1", primaryForeground: "2", ring: "3", dark: { background: "4" } } };
    expect(run(compactThemes(odd as never))).toEqual(odd);
  });
});
