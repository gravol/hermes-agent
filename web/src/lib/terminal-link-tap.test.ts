import { describe, expect, it, vi } from "vitest";

import {
  createDedupedOpener,
  findUrlAtColumn,
  installTerminalLinkTap,
  isTapCandidate,
  isTapMovement,
  shouldSuppressClickAfterTouch,
} from "./terminal-link-tap";

function line(text: string) {
  return { translateToString: () => text };
}

function term(text: string, cols = 80, viewportY = 0) {
  return {
    cols,
    rows: 24,
    buffer: { active: { viewportY, getLine: () => line(text) } },
  };
}

function host(rect = { left: 0, top: 0, width: 800, height: 480 }) {
  const listeners = new Map<string, EventListener[]>();
  const screen = { getBoundingClientRect: () => rect } as unknown as HTMLElement;
  const el = {
    querySelector: (sel: string) => (sel === ".xterm-screen" ? screen : null),
    addEventListener: (type: string, fn: EventListener) => {
      const arr = listeners.get(type) ?? [];
      arr.push(fn);
      listeners.set(type, arr);
    },
    removeEventListener: (type: string, fn: EventListener) => {
      listeners.set(type, (listeners.get(type) ?? []).filter((f) => f !== fn));
    },
  } as unknown as HTMLElement;

  return { el, listeners };
}

function fire(listeners: Map<string, EventListener[]>, type: string, ev: Record<string, unknown>) {
  const wrapped = { ...ev, preventDefault: vi.fn(), stopPropagation: vi.fn() };

  for (const fn of listeners.get(type) ?? []) {
    (fn as (e: unknown) => void)(wrapped);
  }

  return wrapped;
}

const URL_TEXT = "see http://100.80.204.66:8899/bin4_iso.png for the render";

describe("findUrlAtColumn", () => {
  it("returns the URL covering the tapped column", () => {
    const start = URL_TEXT.indexOf("http");
    const end = start + "http://100.80.204.66:8899/bin4_iso.png".length;

    expect(findUrlAtColumn(URL_TEXT, start + 1, 1)).toBe("http://100.80.204.66:8899/bin4_iso.png");
    expect(findUrlAtColumn(URL_TEXT, end, 1)).toBe("http://100.80.204.66:8899/bin4_iso.png");
  });

  it("returns null outside any URL", () => {
    expect(findUrlAtColumn(URL_TEXT, 1, 1)).toBeNull();
    expect(findUrlAtColumn("no urls here", 4, 1)).toBeNull();
  });

  it("excludes trailing punctuation from the match", () => {
    const text = "http://example.com/a.png, then more";

    expect(findUrlAtColumn(text, text.indexOf("h") + 1, 1)).toBe("http://example.com/a.png");
  });

  it("handles multiple URLs on one row", () => {
    const text = "a http://x.dev/1 b http://y.dev/2 c";

    expect(findUrlAtColumn(text, text.indexOf("http://x") + 2, 1)).toBe("http://x.dev/1");
    expect(findUrlAtColumn(text, text.indexOf("http://y") + 2, 1)).toBe("http://y.dev/2");
  });
});

describe("tap heuristics", () => {
  it("accepts a short press with no movement", () => {
    expect(isTapCandidate(100, { x: 0, y: 0, t: 50 })).toBe(true);
    expect(isTapCandidate(700, { x: 0, y: 0, t: 50 })).toBe(false);
    expect(isTapMovement(5, -8)).toBe(true);
    expect(isTapMovement(20, 0)).toBe(false);
  });

  it("suppresses the synthesized click after a handled touchend", () => {
    expect(shouldSuppressClickAfterTouch(500, 100)).toBe(true);
    expect(shouldSuppressClickAfterTouch(1500, 100)).toBe(false);
  });
});

describe("createDedupedOpener", () => {
  it("opens once per URL within the dedupe window", () => {
    const opened: string[] = [];
    let clock = 0;
    const open = createDedupedOpener({
      now: () => clock,
      open: (u) => opened.push(u),
    });

    open("http://a/1");
    open("http://a/1");
    expect(opened).toEqual(["http://a/1"]);

    clock += 3000;
    open("http://a/1");
    expect(opened).toEqual(["http://a/1", "http://a/1"]);
  });

  it("does not dedupe distinct URLs", () => {
    const opened: string[] = [];
    const open = createDedupedOpener({ now: () => 0, open: (u) => opened.push(u) });

    open("http://a/1");
    open("http://a/2");
    expect(opened).toEqual(["http://a/1", "http://a/2"]);
  });
});

describe("installTerminalLinkTap", () => {
  it("opens the URL under a tap", () => {
    const opened: string[] = [];
    const { el, listeners } = host();
    // URL starts at char index 4 → col 5; tap at col 10, row 3.
    // rect 800x480, cols 80 → 10px/col; rows 24 → 20px/row.
    installTerminalLinkTap(el, term(URL_TEXT), { open: (u) => opened.push(u), now: () => 0 });

    fire(listeners, "touchstart", { touches: [{ clientX: 95, clientY: 45 }] });
    const end = fire(listeners, "touchend", { changedTouches: [{ clientX: 95, clientY: 45 }] });

    expect(opened).toEqual(["http://100.80.204.66:8899/bin4_iso.png"]);
    expect(end.preventDefault).toHaveBeenCalled();
  });

  it("ignores drags past the movement threshold", () => {
    const opened: string[] = [];
    const { el, listeners } = host();
    installTerminalLinkTap(el, term(URL_TEXT), { open: (u) => opened.push(u), now: () => 0 });

    fire(listeners, "touchstart", { touches: [{ clientX: 95, clientY: 45 }] });
    fire(listeners, "touchmove", { touches: [{ clientX: 95, clientY: 120 }] });
    fire(listeners, "touchend", { changedTouches: [{ clientX: 95, clientY: 120 }] });

    expect(opened).toEqual([]);
  });

  it("does not double-open on the synthesized click after touchend", () => {
    const opened: string[] = [];
    const { el, listeners } = host();
    installTerminalLinkTap(el, term(URL_TEXT), { open: (u) => opened.push(u), now: () => 0 });

    fire(listeners, "touchstart", { touches: [{ clientX: 95, clientY: 45 }] });
    fire(listeners, "touchend", { changedTouches: [{ clientX: 95, clientY: 45 }] });
    fire(listeners, "click", { clientX: 95, clientY: 45 });

    expect(opened).toHaveLength(1);
  });

  it("opens on a plain desktop click when no touch happened", () => {
    const opened: string[] = [];
    const { el, listeners } = host();
    installTerminalLinkTap(el, term(URL_TEXT), { open: (u) => opened.push(u), now: () => 0 });

    fire(listeners, "click", { clientX: 95, clientY: 45 });

    expect(opened).toEqual(["http://100.80.204.66:8899/bin4_iso.png"]);
  });

  it("does nothing when the tap misses a URL", () => {
    const opened: string[] = [];
    const { el, listeners } = host();
    installTerminalLinkTap(el, term(URL_TEXT), { open: (u) => opened.push(u), now: () => 0 });

    fire(listeners, "touchstart", { touches: [{ clientX: 5, clientY: 45 }] });
    const end = fire(listeners, "touchend", { changedTouches: [{ clientX: 5, clientY: 45 }] });

    expect(opened).toEqual([]);
    expect(end.preventDefault).not.toHaveBeenCalled();
  });
});
