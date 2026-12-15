/**
 * The avatar editor's preview writes the URL and background colour being
 * edited into a style attribute: a value that ends the url("...") string or
 * the declaration must not add declarations of its own.
 */
import { describe, it, expect } from "vitest";
import { render } from "lit-html";
import { renderAvatarEditor } from "../src/features/profile/header/avatar-editor";

function preview(url: string, bgColor: string): HTMLElement {
  const host = document.createElement("div");
  render(
    renderAvatarEditor(
      { url, bgColor, posX: 50, posY: 50, scale: 100, decoration: "none" },
      () => {},
    ),
    host,
  );
  return host.querySelector<HTMLElement>("#ft-avatar-preview")!;
}

describe("avatar editor preview", () => {
  it("keeps a hostile URL inside one quoted url()", () => {
    const el = preview('https://x.test/a.png");position:fixed;z-index:99;x:url("', "#123456");
    expect(el.style.position).toBe("");
    expect(el.style.zIndex).toBe("");
    expect(el.style.backgroundImage.startsWith('url("https://x.test/')).toBe(true);
  });

  it("drops a URL that is not http(s)", () => {
    expect(preview("javascript:alert(1)", "#123456").style.backgroundImage).toBe("none");
  });

  it("keeps real URLs with parentheses", () => {
    const url = "https://upload.wikimedia.org/a/b/Cat_(cropped).jpg";
    expect(preview(url, "transparent").style.backgroundImage).toBe(`url("${url}")`);
  });

  it("refuses a colour that carries declarations", () => {
    const el = preview("", "red;position:fixed");
    expect(el.style.position).toBe("");
    expect(el.style.backgroundColor).toBe("transparent");
    expect(preview("", "#00babc").style.backgroundColor).toBe("rgb(0, 186, 188)");
  });
});

describe("avatar editor from the keyboard", () => {
  const setup = (scale = 100) => {
    const changes: Record<string, number>[] = [];
    const host = document.createElement("div");
    render(
      renderAvatarEditor(
        { url: "https://x.test/a.png", bgColor: "#123456", posX: 50, posY: 50, scale, decoration: "none" },
        (c) => changes.push(c as Record<string, number>),
      ),
      host,
    );
    const el = host.querySelector<HTMLElement>("#ft-avatar-preview")!;
    const press = (key: string, shiftKey = false) =>
      el.dispatchEvent(new KeyboardEvent("keydown", { key, shiftKey, bubbles: true, cancelable: true }));
    return { host, el, changes, press };
  };

  it("is a named tab stop, and the zoom buttons have names", () => {
    const { host, el } = setup();
    expect(el.tabIndex).toBe(0);
    expect(el.getAttribute("aria-label")).toMatch(/arrow keys/);
    const names = [...host.querySelectorAll("button")].map((b) => b.getAttribute("aria-label"));
    expect(names).toEqual(["Zoom out", "Zoom in"]);
  });

  it("moves the picture like a drag in the same direction, Shift for larger steps", () => {
    const { changes, press } = setup(150);
    press("ArrowRight");
    press("ArrowUp", true);
    expect(changes).toEqual([
      { posX: 48, posY: 50 },
      { posX: 50, posY: 60 },
    ]);
  });

  it("zooms with + and -, and ignores other keys", () => {
    const { changes, press } = setup();
    press("+");
    press("-");
    press("a");
    expect(changes).toEqual([{ scale: 105 }, { scale: 95 }]);
  });
});

describe("avatar editor and the browser's zoom", () => {
  it("leaves Ctrl/Cmd with + or - to the browser", () => {
    const changes: unknown[] = [];
    const host = document.createElement("div");
    render(
      renderAvatarEditor(
        { url: "https://x.test/a.png", bgColor: "#123456", posX: 50, posY: 50, scale: 100, decoration: "none" },
        (c) => changes.push(c),
      ),
      host,
    );
    const el = host.querySelector<HTMLElement>("#ft-avatar-preview")!;
    const ev = new KeyboardEvent("keydown", { key: "+", ctrlKey: true, bubbles: true, cancelable: true });
    el.dispatchEvent(ev);
    el.dispatchEvent(new KeyboardEvent("keydown", { key: "-", metaKey: true, bubbles: true, cancelable: true }));
    expect(changes).toEqual([]);
    expect(ev.defaultPrevented).toBe(false);
  });
});
