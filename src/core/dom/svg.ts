/**
 * Turn one of our bundled SVG icons (imported with `?raw`) into a DOM node.
 *
 * The project never injects HTML strings into the page (no innerHTML,
 * insertAdjacentHTML or outerHTML), even for our own trusted assets: parsing
 * the markup as an SVG document and importing the resulting element gives the
 * same icon without an HTML-injection sink anywhere in the code base, so a
 * future change cannot quietly route other data through the same call.
 */

/**
 * Parse `markup` (a single <svg> element) and return it ready to insert, with
 * optional attributes applied (e.g. width/height). Returns null when the
 * markup is not a valid SVG document, so a broken asset shows no icon instead
 * of throwing.
 */
export function svgFromMarkup(
  markup: string,
  attributes: Record<string, string> = {},
): SVGSVGElement | null {
  const doc = new DOMParser().parseFromString(markup, "image/svg+xml");
  const root = doc.documentElement;
  if (!root || root.nodeName.toLowerCase() !== "svg" || doc.getElementsByTagName("parsererror").length) {
    return null;
  }
  const svg = document.importNode(root, true) as unknown as SVGSVGElement;
  for (const [name, value] of Object.entries(attributes)) svg.setAttribute(name, value);
  return svg;
}

/** Append a bundled icon to `parent`; a no-op when the markup is invalid. */
export function appendSvg(
  parent: Element,
  markup: string,
  attributes?: Record<string, string>,
): SVGSVGElement | null {
  const svg = svgFromMarkup(markup, attributes);
  if (svg) parent.appendChild(svg);
  return svg;
}

const SVG_NS = "http://www.w3.org/2000/svg";
// Elements that can embed active or remote content inside the Intra page once
// the SVG is imported into the document. Whatever is not in the SVG namespace
// goes too: an XHTML <img> loads as soon as it is imported.
const FORBIDDEN_TAGS = new Set([
  "script",
  "foreignobject",
  "iframe",
  "object",
  "embed",
  "link",
  "meta",
  "form",
  "handler",
  "listener",
]);
/** SMIL elements: they can write an attribute (an href, a handler) after the scrub. */
const ANIMATION_TAGS = new Set(["animate", "set", "animatetransform", "animatemotion"]);

/**
 * The CSS properties a drawing needs. An allow-list: with `position` or
 * `content`, a remote file could lay a fake page over the Intra.
 */
const DRAWING_PROPERTY =
  /^(fill|stroke|stop|flood|lighting|font|text|clip|mask|marker|color|opacity|visibility|display|paint-order|shape-rendering|image-rendering|vector-effect|transform|letter-spacing|word-spacing|dominant-baseline|alignment-baseline|baseline-shift|writing-mode|direction|isolation|mix-blend-mode|filter|overflow|line-height|white-space)(-[a-z-]+)?$/;

/**
 * True for a CSS value that could load something. An escape (`u\72l(`) hides
 * a function name from any pattern and no drawing needs one: it counts as one.
 */
const loadsRemote = (value: string): boolean =>
  /\\|\b(image|image-set|src|cross-fade|element|expression)\s*\(/i.test(value) ||
  /url\s*\(\s*(?!['"]?#)/i.test(value);

/** The declarations of `css` that only draw, or "" when there are none. */
function drawingDeclarations(css: string): string {
  return css
    .split(";")
    .map((declaration) => {
      const colon = declaration.indexOf(":");
      const property = declaration.slice(0, Math.max(colon, 0)).trim().toLowerCase();
      const value = declaration.slice(colon + 1).trim();
      return DRAWING_PROPERTY.test(property) && value && !loadsRemote(value) ? `${property}:${value}` : "";
    })
    .filter(Boolean)
    .join(";");
}

/** The plain rules of a style sheet; at-rules are left out. */
function drawingRules(css: string): { selector: string; declarations: string }[] {
  const rules = [];
  for (const [, prelude, body] of css.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/([^{}]*)\{([^{}]*)\}/g)) {
    // a statement before the rule (@import "x";) ends at its semicolon
    const selector = prelude.slice(prelude.lastIndexOf(";") + 1).trim();
    const declarations = drawingDeclarations(body);
    // :host is the element a shadow root hangs from, in the page itself
    if (selector && !/[@\\]|:host/i.test(selector) && declarations) rules.push({ selector, declarations });
  }
  return rules;
}

/** `x:href` -> `href`: a file picks its own prefixes, so only this part counts. */
const localPart = (name: string): string => name.slice(name.lastIndexOf(":") + 1).trim().toLowerCase();

/** True for hrefs that stay inside the document or the data itself. */
function isLocalHref(href: string): boolean {
  const v = href.trim();
  return v === "" || v.startsWith("#") || /^data:image\//i.test(v);
}

/**
 * Takes out of a parsed SVG that came from the network everything that could
 * run script, load a remote resource or cover the page once it is imported:
 * active elements and whatever is not SVG, event handler attributes, hrefs
 * that leave the document (links, <use>, <image>, and the SMIL elements that
 * could write one back), remote url() in any attribute, and every CSS
 * declaration that is not about drawing. Local references (#gradient,
 * data:image) are kept.
 */
export function scrubSvg(svgDoc: Document): void {
  for (const el of [...svgDoc.querySelectorAll("*")]) {
    const tag = el.localName.toLowerCase();
    if (el.namespaceURI !== SVG_NS || FORBIDDEN_TAGS.has(tag)) {
      el.remove();
      continue;
    }
    if (ANIMATION_TAGS.has(tag)) {
      const target = localPart(el.getAttribute("attributeName") ?? "");
      if (target === "href" || target.startsWith("on")) {
        el.remove();
        continue;
      }
    }
    if (tag === "style") {
      el.textContent = drawingRules(el.textContent || "")
        .map((rule) => `${rule.selector}{${rule.declarations}}`)
        .join("\n");
    }
    for (const attr of [...el.attributes]) {
      const name = localPart(attr.name);
      if (name.startsWith("on") || attr.name.toLowerCase() === "xml:base") {
        el.removeAttributeNode(attr);
      } else if (name === "href") {
        // <use> must point inside the document; a link or an <image> may
        // also carry inline image data. Nothing may leave the document:
        // that covers javascript: however it is spelled.
        const local = tag === "use" ? attr.value.trim().startsWith("#") : isLocalHref(attr.value);
        if (!local) {
          if (tag === "use") el.remove();
          else el.removeAttributeNode(attr);
        }
      } else if (name === "style") {
        const declarations = drawingDeclarations(attr.value);
        if (declarations) attr.value = declarations;
        else el.removeAttributeNode(attr);
      } else if (name !== "id" && name !== "class" && loadsRemote(attr.value)) {
        // mask="url(https://...)" loads like its CSS twin
        el.removeAttributeNode(attr);
      }
    }
  }
  containRoot(svgDoc.documentElement);
}

/**
 * The drawing stays inside the icon's box: an inline <svg> clips what it
 * draws (overflow hidden), so only its root can draw over the page, with
 * `overflow:visible` and a `transform:scale(80)` or a 4000px font. Last and
 * important, these win over any rule of the file's own sheets.
 */
function containRoot(root: Element | null): void {
  if (!root || root.namespaceURI !== SVG_NS) return;
  root.removeAttribute("overflow");
  root.removeAttribute("transform");
  const own = root.getAttribute("style");
  root.setAttribute("style", [own, "overflow:hidden!important;transform:none!important"].filter(Boolean).join(";"));
}

/**
 * Moves the style rules of a scrubbed icon onto the shapes they match, then
 * drops its sheets and classes: in the page's own document `body{...}` would
 * restyle the Intra, and `class="fixed inset-0"` would pick up the Intra's
 * own Tailwind rules. (The cluster maps live in a shadow root and keep theirs.)
 */
function inlineStyles(svg: Element): void {
  const fromSheet = new Map<Element, string[]>();
  for (const sheet of [...svg.querySelectorAll("style")]) {
    for (const { selector, declarations } of drawingRules(sheet.textContent || "")) {
      let matched: Iterable<Element> = [];
      try {
        matched = svg.querySelectorAll(selector);
      } catch {
        // a selector that does not parse: its rule would not apply either
      }
      for (const el of matched) fromSheet.set(el, [...(fromSheet.get(el) ?? []), declarations]);
    }
    sheet.remove();
  }
  for (const [el, declarations] of fromSheet) {
    el.setAttribute("style", [...declarations, el.getAttribute("style")].filter(Boolean).join(";"));
  }
  for (const el of [svg, ...svg.querySelectorAll("[class]")]) el.removeAttribute("class");
}

/**
 * An SVG fetched from the network, scrubbed and ready to insert in the page
 * itself; null when it is not a valid SVG document.
 */
export function svgFromUntrustedMarkup(markup: string): SVGSVGElement | null {
  const doc = new DOMParser().parseFromString(markup, "image/svg+xml");
  const root = doc.documentElement;
  if (
    !root ||
    root.namespaceURI !== SVG_NS ||
    root.localName !== "svg" ||
    doc.getElementsByTagName("parsererror").length
  ) {
    return null;
  }
  scrubSvg(doc);
  inlineStyles(root);
  return document.importNode(root, true) as unknown as SVGSVGElement;
}
