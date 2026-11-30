interface TapTerminal {
  cols: number;
  rows: number;
  buffer: {
    active: {
      viewportY: number;
      getLine: (index: number) => undefined | { translateToString: (trimRight?: boolean) => string };
    };
  };
}

interface TapTracker {
  x: number;
  y: number;
  t: number;
  pointerId?: number;
}

const TAP_MAX_MS = 500;
const TAP_MAX_PX = 12;
// Guards against a synthesized mouse click following a handled touchend.
const TOUCH_SUPPRESS_CLICK_MS = 800;
// Guards against the xterm WebLinksAddon activating the same URL right after
// our tap path opened it (mobile browsers sometimes synthesize the full mouse
// sequence, which xterm's linkifier can also act on).
const DEDUPE_MS = 1500;

// Same shape as @xterm/addon-web-links' default pattern: http(s) up to
// whitespace/markup, with trailing punctuation excluded from the match.
const URL_RE = /https?:[/]{2}[^\s"'!*(){}|\\\^<>`]*[^\s"':,.!?{}|\\\^~[\]`()<>]/g;

/**
 * Find a plain-text http(s) URL covering (col, row) in the given buffer line.
 * `row` is 1-based (xterm link-provider convention), `col` is 1-based.
 * Exported for testing.
 */
export function findUrlAtColumn(lineText: string, col: number, row: number): string | null {
  if (!lineText || row < 1 || col < 1) {
    return null;
  }

  URL_RE.lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = URL_RE.exec(lineText)) !== null) {
    const start = match.index + 1;
    const end = start + match[0].length - 1;

    if (col >= start && col <= end) {
      return match[0];
    }
  }

  return null;
}

export function isTapCandidate(now: number, down: TapTracker): boolean {
  return now - down.t <= TAP_MAX_MS;
}

export function isTapMovement(dx: number, dy: number): boolean {
  return Math.abs(dx) <= TAP_MAX_PX && Math.abs(dy) <= TAP_MAX_PX;
}

export function shouldSuppressClickAfterTouch(now: number, lastTouchEndAt: number): boolean {
  return now - lastTouchEndAt <= TOUCH_SUPPRESS_CLICK_MS;
}

export interface LinkOpenerDeps {
  now?: () => number;
  open?: (url: string) => void;
}

/**
 * Wraps a URL opener so the same URL can't open twice within DEDUPE_MS.
 * Both the tap path and the xterm WebLinksAddon handler should route through
 * one deduped opener, otherwise mobile browsers that synthesize a full mouse
 * sequence after a tap can end up opening two tabs.
 */
export function createDedupedOpener(deps: LinkOpenerDeps = {}): (url: string) => void {
  const now = deps.now ?? Date.now;
  const open =
    deps.open ??
    ((url: string) => {
      window.open(url, "_blank", "noopener,noreferrer");
    });
  let lastUrl = "";
  let lastAt = 0;

  return (url: string) => {
    const t = now();

    if (url === lastUrl && t - lastAt <= DEDUPE_MS) {
      return;
    }

    lastUrl = url;
    lastAt = t;
    open(url);
  };
}

/**
 * Tap/click-to-open for plain-text URLs in the dashboard's embedded TUI.
 *
 * @xterm/addon-web-links activates links from a mouseup that follows a hover
 * that followed a mousemove. Touch browsers never deliver the mousemove, so
 * taps on the bare http(s) URLs the TUI prints do nothing, and the only way to
 * follow a link is to select the text and paste it into the browser manually.
 *
 * This installs a tap detector that maps the tap to a buffer cell, scans that
 * transcript row for a URL covering the tapped column, and opens it directly.
 * It complements (does not replace) the addon, which keeps working for mouse
 * users. OSC 8 links keep using xterm's own activation path.
 *
 * Returns a cleanup function.
 */
export function installTerminalLinkTap(
  host: HTMLElement,
  term: TapTerminal,
  deps: LinkOpenerDeps = {},
): () => void {
  const now = deps.now ?? Date.now;
  const openUrl = createDedupedOpener(deps);

  let down: TapTracker | null = null;
  let lastTouchEndAt = Number.NEGATIVE_INFINITY;

  const tryOpenAt = (clientX: number, clientY: number): boolean => {
    const screen = host.querySelector(".xterm-screen");

    if (!screen) {
      return false;
    }

    const rect = screen.getBoundingClientRect();

    if (rect.width <= 0 || rect.height <= 0) {
      return false;
    }

    const col = Math.floor((clientX - rect.left) / (rect.width / term.cols)) + 1;
    const row = Math.floor((clientY - rect.top) / (rect.height / term.rows)) + 1;

    if (col < 1 || col > term.cols || row < 1 || row > term.rows) {
      return false;
    }

    const line = term.buffer.active.getLine(term.buffer.active.viewportY + row - 1);

    if (!line) {
      return false;
    }

    const url = findUrlAtColumn(line.translateToString(true), col, row);

    if (!url) {
      return false;
    }

    openUrl(url);

    return true;
  };

  const onTouchStart = (ev: TouchEvent) => {
    if (ev.touches.length !== 1) {
      down = null;
      return;
    }

    const touch = ev.touches[0];
    down = { x: touch.clientX, y: touch.clientY, t: now() };
  };

  const onTouchMove = (ev: TouchEvent) => {
    if (!down || ev.touches.length !== 1) {
      return;
    }

    const touch = ev.touches[0];

    if (!isTapMovement(touch.clientX - down.x, touch.clientY - down.y)) {
      down = null;
    }
  };

  const onTouchEnd = (ev: TouchEvent) => {
    const start = down;
    down = null;

    if (!start) {
      return;
    }

    lastTouchEndAt = now();

    const touch = ev.changedTouches[0];

    if (!touch || !isTapCandidate(now(), start) || !isTapMovement(touch.clientX - start.x, touch.clientY - start.y)) {
      return;
    }

    // A tap that hits a URL is a navigation, not terminal input; swallow the
    // synthesized mousedown/mouseup/click that would otherwise also reach
    // xterm (mouse-tracking bytes into the PTY, or a second activation path).
    if (tryOpenAt(touch.clientX, touch.clientY)) {
      ev.preventDefault();
      ev.stopPropagation();
    }
  };

  const onClick = (ev: MouseEvent) => {
    if (shouldSuppressClickAfterTouch(now(), lastTouchEndAt)) {
      return;
    }

    tryOpenAt(ev.clientX, ev.clientY);
  };

  host.addEventListener("touchstart", onTouchStart, { capture: true, passive: true });
  host.addEventListener("touchmove", onTouchMove, { capture: true, passive: true });
  host.addEventListener("touchend", onTouchEnd, { capture: true, passive: false });
  host.addEventListener("click", onClick, { capture: true });

  return () => {
    host.removeEventListener("touchstart", onTouchStart, { capture: true });
    host.removeEventListener("touchmove", onTouchMove, { capture: true });
    host.removeEventListener("touchend", onTouchEnd, { capture: true });
    host.removeEventListener("click", onClick, { capture: true });
  };
}
