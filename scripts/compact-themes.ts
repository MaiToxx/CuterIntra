/**
 * The colour table (src/core/theme/themes.json) in a compact form, for the
 * content.js build.
 *
 * In a preset, `ring` repeats `primary`, `popover` repeats `card`, `accent`
 * repeats `muted`, and the two `…Foreground` of popover and accent repeat
 * `foreground`. Written out for every preset that is two thirds of the
 * table. Here each preset becomes one call that rebuilds the full object, so
 * theme-manager.ts gets the same value from a third of the bytes.
 *
 * A preset that does not follow the pattern is emitted whole: compactThemes
 * rebuilds every preset and compares it with the source, key order included.
 * Tests import themes.json directly (no plugin in vitest.config.ts).
 */
import fs from "node:fs";
import { resolve } from "node:path";
import type { Plugin } from "vite";

const SOURCE = resolve(import.meta.dirname, "../src/core/theme/themes.json");
const RESOLVED_ID = "\0bi-compact-themes";

type Mode = Record<string, string>;
type Preset = { primary: string; primaryForeground: string; ring: string } & Record<string, unknown>;

const expand = (
  p: string,
  f: string,
  m: string,
  b: string,
  c: string,
  g: string,
  u: string,
  v: string,
  r: string,
  i: string,
) => ({
  primary: p,
  primaryForeground: f,
  ring: p,
  [m]: {
    background: b,
    card: c,
    foreground: g,
    muted: u,
    mutedForeground: v,
    popover: c,
    popoverForeground: g,
    accent: u,
    accentForeground: g,
    border: r,
    input: i,
  },
});

/** The same function, as shipped (kept in step by tests/compact-themes.test.ts). */
const EXPAND_JS =
  "(p,f,m,b,c,g,u,v,r,i)=>({primary:p,primaryForeground:f,ring:p,[m]:{background:b,card:c,foreground:g,muted:u,mutedForeground:v,popover:c,popoverForeground:g,accent:u,accentForeground:g,border:r,input:i}})";

/** The arguments of `expand` for a preset, or null when it has another shape. */
export function compactArgs(preset: Preset): string[] | null {
  const modes = ["dark", "light"].filter((m) => preset[m]);
  if (modes.length !== 1) return null;
  const mode = modes[0];
  const v = preset[mode] as Mode;
  const args = [
    preset.primary,
    preset.primaryForeground,
    mode,
    v.background,
    v.card,
    v.foreground,
    v.muted,
    v.mutedForeground,
    v.border,
    v.input,
  ];
  if (args.some((a) => typeof a !== "string")) return null;
  const rebuilt = (expand as (...a: string[]) => unknown)(...args);
  return JSON.stringify(rebuilt) === JSON.stringify(preset) ? args : null;
}

/** A module whose default export equals the table. */
export function compactThemes(themes: Record<string, Preset>): string {
  const entries = Object.entries(themes).map(([id, preset]) => {
    const args = compactArgs(preset);
    const value = args ? `x(${args.map((a) => JSON.stringify(a)).join(",")})` : JSON.stringify(preset);
    return `${JSON.stringify(id)}:${value}`;
  });
  return `const x=${EXPAND_JS};\nexport default {${entries.join(",")}};\n`;
}

export function compactThemesPlugin(): Plugin {
  return {
    name: "bi-compact-themes",
    enforce: "pre",
    resolveId(source, importer) {
      if (!importer || !source.endsWith("themes.json")) return null;
      return resolve(importer, "..", source) === SOURCE ? RESOLVED_ID : null;
    },
    load(id) {
      if (id !== RESOLVED_ID) return null;
      this.addWatchFile(SOURCE);
      return compactThemes(JSON.parse(fs.readFileSync(SOURCE, "utf8")));
    },
  };
}
