/**
 * The icons imported as text (`import X from "...svg?raw"`), without what the
 * page never reads: comments and the whitespace between tags.
 *
 * Each Font Awesome file opens with a 150-byte licence comment, about 4 KB of
 * content.js in all. The attribution CC BY 4.0 asks for ships in every
 * package as THIRD_PARTY_NOTICES.txt (Font Awesome section), so the bundle
 * does not need a copy per icon. The files in src/assets/svg keep theirs.
 *
 * Nothing else is touched: attributes, `xmlns` (a data: URL needs it) and the
 * text inside elements stay as written.
 */
import fs from "node:fs";
import type { Plugin } from "vite";

const RAW_SVG = /\.svg\?raw$/;

/** `svg` without comments, nor whitespace between two tags. */
export function minifySvg(svg: string): string {
  return svg
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/>\s+</g, "><")
    .trim();
}

export function minifySvgRawPlugin(): Plugin {
  return {
    name: "minify-svg-raw",
    enforce: "pre",
    load(id) {
      if (!RAW_SVG.test(id)) return null;
      const file = id.replace(/\?raw$/, "");
      const text = fs.readFileSync(file, "utf8");
      return `export default ${JSON.stringify(minifySvg(text))};`;
    },
  };
}
