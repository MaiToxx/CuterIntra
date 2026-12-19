/**
 * @vitest-environment jsdom
 *
 * scrubSvg (core/dom/svg.ts): what is taken out of an SVG that came from the
 * network before it is imported into the Intra page. Used for the cluster
 * maps (map-dialog/seats.ts) and the achievement icons.
 */
import { describe, it, expect } from "vitest";
import { scrubSvg, svgFromUntrustedMarkup } from "../src/core/dom/svg";
import { sanitizeAndParseSeats } from "../src/features/clusters/map-dialog/seats";

const NS = 'xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" xmlns:svg="http://www.w3.org/2000/svg"';
const parse = (inner: string) =>
  new DOMParser().parseFromString(`<svg ${NS}>${inner}</svg>`, "image/svg+xml");
const scrubbed = (inner: string) => {
  const doc = parse(inner);
  scrubSvg(doc);
  return doc.documentElement;
};

describe("scrubSvg", () => {
  it("removes active elements, prefixed ones included", () => {
    const svg = scrubbed(
      '<script>alert(1)</script><svg:script>alert(2)</svg:script><foreignObject><p>x</p></foreignObject><rect id="kept"/>',
    );
    expect(svg.querySelectorAll("*")).toHaveLength(1);
    expect(svg.querySelector("#kept")).not.toBeNull();
  });

  it("removes event handlers whatever their case", () => {
    const svg = scrubbed('<rect id="r" onclick="x()" ONLOAD="y()" fill="red"/>');
    const rect = svg.querySelector("#r")!;
    expect(rect.getAttributeNames()).toEqual(["id", "fill"]);
  });

  it("keeps local hrefs and drops every href that leaves the document", () => {
    const svg = scrubbed(
      [
        '<a id="js" href="java&#9;script:alert(1)"><rect/></a>',
        '<a id="out" xlink:href="https://evil.example/"><rect/></a>',
        '<a id="local" href="#top"><rect/></a>',
        '<image id="remote" href="https://evil.example/x.png"/>',
        '<image id="inline" href="data:image/png;base64,AAAA"/>',
        '<use id="far" href="https://evil.example/s.svg#a"/>',
        '<use id="near" href="#a"/>',
      ].join(""),
    );
    expect(svg.querySelector("#js")!.hasAttribute("href")).toBe(false);
    expect(svg.querySelector("#out")!.hasAttribute("xlink:href")).toBe(false);
    expect(svg.querySelector("#local")!.getAttribute("href")).toBe("#top");
    expect(svg.querySelector("#remote")!.hasAttribute("href")).toBe(false);
    expect(svg.querySelector("#inline")!.getAttribute("href")).toContain("data:image/png");
    expect(svg.querySelector("#far")).toBeNull();
    expect(svg.querySelector("#near")).not.toBeNull();
  });

  it("removes the animations that could write an href or a handler back", () => {
    const svg = scrubbed(
      '<a href="#x"><animate id="bad" attributeName="href" to="javascript:alert(1)"/><set id="bad2" attributeName="onclick" to="x()"/><animate id="fine" attributeName="opacity" to="0"/></a>',
    );
    expect(svg.querySelector("#bad")).toBeNull();
    expect(svg.querySelector("#bad2")).toBeNull();
    expect(svg.querySelector("#fine")).not.toBeNull();
  });

  it("strips remote url() and @import from styles, every time, and keeps local references", () => {
    const svg = scrubbed(
      [
        '<style>@import "https://evil.example/a.css"; .a{fill:url(#g)} .b{background:url(https://evil.example/b.png)}</style>',
        '<rect id="one" style="fill:url(https://evil.example/1.png)"/>',
        '<rect id="two" style="fill:url(https://evil.example/2.png)"/>',
        '<rect id="three" style="fill:url(#g)"/>',
      ].join(""),
    );
    const css = svg.querySelector("style")!.textContent!;
    expect(css).not.toContain("evil.example");
    expect(css).toContain("url(#g)");
    // a shared /g regex used with .test() skipped every other element
    expect(svg.querySelector("#one")!.hasAttribute("style")).toBe(false);
    expect(svg.querySelector("#two")!.hasAttribute("style")).toBe(false);
    expect(svg.querySelector("#three")!.getAttribute("style")).toBe("fill:url(#g)");
  });
});

/** Everything left in the tree: names and values of attributes, and the CSS. */
const leftovers = (root: Element): string =>
  [root, ...root.querySelectorAll("*")]
    .map((el) => `${[...el.attributes].map((x) => `${x.name}=${x.value}`).join(" ")} ${el.localName === "style" ? el.textContent : ""}`)
    .join("\n");

describe("scrubSvg, spellings a list of literal names misses", () => {
  const XL = 'xmlns:x="http://www.w3.org/1999/xlink" xmlns:h="http://www.w3.org/1999/xhtml"';

  it("an href under another xlink prefix", () => {
    const svg = scrubbed(
      `<g ${XL}><a id="a" x:href="javascript:alert(1)"/><image id="i" x:href="https://evil.example/p.png"/><use id="u" x:href="https://evil.example/a.svg#b"/><set id="s" attributeName="x:href" to="javascript:alert(1)"/></g>`,
    );
    expect(leftovers(svg)).not.toMatch(/evil\.example|javascript/);
    expect(svg.querySelector("#u")).toBeNull();
    expect(svg.querySelector("#s")).toBeNull();
  });

  it("elements that are not SVG: an <img> loads as soon as it is imported", () => {
    const svg = scrubbed(
      `<g ${XL}><h:img src="https://evil.example/1"/><h:video poster="https://evil.example/2"/><h:input type="image" src="https://evil.example/3"/><rect id="kept"/></g>`,
    );
    expect(leftovers(svg)).not.toContain("evil.example");
    expect(svg.querySelector("#kept")).not.toBeNull();
  });

  it("CSS that loads without a plain url(): escapes, image-set(), an escaped @import", () => {
    const svg = scrubbed(
      [
        '<rect style="fill:u\\72l(https://evil.example/1.png)"/>',
        "<rect style=\"mask:image-set('https://evil.example/2.png' 1x)\"/>",
        '<style>@\\69mport "https://evil.example/3.css"; .a{fill:red}</style>',
        '<style>.b{mask:url(/* x */"https://evil.example/4.png")}</style>',
      ].join(""),
    );
    expect(leftovers(svg)).not.toContain("evil.example");
  });

  it("a remote url() in a presentation attribute", () => {
    const svg = scrubbed(
      '<rect id="m" mask="url(https://evil.example/m.png)" fill="url(#g)"/><rect id="e" cursor="u\\72l(https://evil.example/c.cur)"/><animate attributeName="mask" to="url(https://evil.example/t.png)"/>',
    );
    expect(leftovers(svg)).not.toContain("evil.example");
    expect(svg.querySelector("#m")!.getAttribute("fill")).toBe("url(#g)");
  });

  it("keeps only drawing properties: nothing that could lay an overlay over the page", () => {
    const svg = scrubbed(
      '<style>/* c */ .cls-1, .cls-2{fill:#0ff;stroke-width:2px;position:fixed;inset:0;z-index:99999;background:#fff;content:"Session expired"}</style><rect id="r" class="cls-1" style="fill:red;position:fixed;inset:0"/>',
    );
    expect(svg.querySelector("style")!.textContent!.replace(/\s/g, "")).toBe(".cls-1,.cls-2{fill:#0ff;stroke-width:2px}");
    expect(svg.querySelector("#r")!.getAttribute("style")).toBe("fill:red");
  });

  it("keeps the drawing inside its box: the root can neither overflow nor scale, :host rules are dropped", () => {
    const svg = scrubbed(
      '<style>svg{fill:red} :host{transform:scale(80)} svg:not(:host) rect{fill:blue}</style><text style="font-size:4000px">x</text>',
    );
    const doc = parse(
      '<style>svg{overflow:visible;transform:scale(80)}</style>',
    );
    doc.documentElement.setAttribute("style", "overflow:visible;transform:scale(80)");
    doc.documentElement.setAttribute("overflow", "visible");
    doc.documentElement.setAttribute("transform", "scale(80)");
    scrubSvg(doc);
    const root = doc.documentElement;
    expect(root.getAttribute("style")).toMatch(/overflow:hidden!important;transform:none!important$/);
    expect(root.hasAttribute("overflow")).toBe(false);
    expect(root.hasAttribute("transform")).toBe(false);
    expect(svg.querySelector("style")!.textContent!.replace(/\s/g, "")).toBe("svg{fill:red}");
  });
});

describe("svgFromUntrustedMarkup, drawn in the page's own document", () => {
  it("puts its style rules on its own shapes, so none of them reaches the page", () => {
    const svg = svgFromUntrustedMarkup(
      `<svg ${NS} class="fixed inset-0"><style>.cls-1{fill:#0ff} rect{stroke:red} body{display:none}</style><rect class="cls-1 fixed"/><rect class="cls-1" style="fill:blue"/></svg>`,
    )!;
    expect(svg.querySelector("style")).toBeNull();
    expect(leftovers(svg)).not.toContain("class=");
    const [one, two] = svg.querySelectorAll("rect");
    expect(one.getAttribute("style")).toBe("fill:#0ff;stroke:red");
    // the shape's own style still wins over the sheet
    expect(two.getAttribute("style")).toBe("fill:#0ff;stroke:red;fill:blue");
  });

  it("an invalid selector costs its rule, not the icon", () => {
    const svg = svgFromUntrustedMarkup(`<svg ${NS}><style>..x{fill:red} .a{fill:red}</style><rect class="a"/></svg>`)!;
    expect(svg.querySelector("rect")!.getAttribute("style")).toBe("fill:red");
  });
});

describe("svgFromUntrustedMarkup", () => {
  it("answers a scrubbed element, or null for what is not an SVG", () => {
    const svg = svgFromUntrustedMarkup(`<svg ${NS} onload="x()"><script>1</script><path d="M0 0"/></svg>`);
    expect(svg?.localName).toBe("svg");
    expect(svg!.hasAttribute("onload")).toBe(false);
    expect(svg!.querySelector("script")).toBeNull();
    expect(svg!.querySelector("path")).not.toBeNull();
    expect(svgFromUntrustedMarkup("<html><body>no</body></html>")).toBeNull();
    expect(svgFromUntrustedMarkup("<svg")).toBeNull();
  });
});

describe("sanitizeAndParseSeats", () => {
  it("scrubs the map and still finds its seats", () => {
    const doc = parse(
      '<script>1</script><image id="k0r1p2" x="10" y="20" width="5" height="5" href="https://evil.example/t.png" onclick="x()"/>',
    );
    const seats = sanitizeAndParseSeats(doc);
    expect(doc.querySelector("script")).toBeNull();
    const seat = doc.querySelector("image")!;
    expect(seat.hasAttribute("href")).toBe(false);
    expect(seat.hasAttribute("onclick")).toBe(false);
    expect(seats.size).toBeGreaterThan(0);
  });
});
