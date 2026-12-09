import { useEffect } from "react";

/**
 * App-wide soft-keyboard handling for the Android standalone PWA (mounted once in App.tsx).
 *
 * The Galaxy WebAPK keeps the layout viewport (100dvh shell) full height when the keyboard opens
 * and only shrinks `window.visualViewport`, so a field in the lower half ends up under the
 * keyboard and a list's last rows cannot even scroll above it. This controller:
 *  - publishes the live keyboard height as `--kb-inset`, and the visible band as `--vv-top` /
 *    `--vv-height` (for `.vv-fixed` overlays), on <html>, plus `data-kb-open` while it is up;
 *  - on focus of any editable field, gives its scroll container extra bottom room
 *    (`.scroll-clear` reads `--kb-inset`; other scrollers get `.kb-pad`) and, after the keyboard
 *    animation (120 ms, 320 ms, and on every viewport resize while focused), scrolls the field to
 *    the middle of the space between the sticky top and the keyboard.
 * Where the browser does resize the layout (`interactive-widget=resizes-content` honoured),
 * `innerHeight - visualViewport.height` is ~0 and nothing extra happens.
 */

const TEXT_INPUT_TYPES = new Set(["", "text", "number", "search", "email", "url", "tel", "password"]);
/** Below this the difference is browser chrome / rounding, not a keyboard. */
const KEYBOARD_MIN_PX = 80;
const TOP_GAP_PX = 12;
const BOTTOM_GAP_PX = 24;
const ALIGN_DELAYS_MS = [120, 320] as const;

export function isEditableTarget(node: EventTarget | null): node is HTMLElement {
  if (!(node instanceof HTMLElement)) return false;
  if (node instanceof HTMLTextAreaElement) return !node.readOnly && !node.disabled;
  if (node instanceof HTMLInputElement) {
    return TEXT_INPUT_TYPES.has(node.type.toLowerCase()) && !node.readOnly && !node.disabled;
  }
  return node.isContentEditable;
}

/** Keyboard occlusion in px: how much of the layout viewport the visual viewport lost. */
export function keyboardInset(): number {
  const vv = window.visualViewport;
  if (!vv) return 0;
  const inset = Math.max(0, window.innerHeight - vv.height);
  return inset >= KEYBOARD_MIN_PX ? Math.round(inset) : 0;
}

function isScrollable(el: HTMLElement): boolean {
  const { overflowY } = window.getComputedStyle(el);
  return (overflowY === "auto" || overflowY === "scroll") && el.scrollHeight > el.clientHeight + 1;
}

/** Nearest ancestor that scrolls vertically (any overflow-y auto/scroll), or null. */
function scrollParent(el: HTMLElement): HTMLElement | null {
  for (let node = el.parentElement; node && node !== document.body; node = node.parentElement) {
    const { overflowY } = window.getComputedStyle(node);
    if (overflowY === "auto" || overflowY === "scroll") return node;
  }
  return null;
}

/** Bottom edge of any sticky element pinned at the top of the scroller (0 when none). */
function stickyBottom(scroller: HTMLElement, scrollerTop: number): number {
  let bottom = 0;
  for (const child of Array.from(scroller.children)) {
    if (!(child instanceof HTMLElement)) continue;
    if (window.getComputedStyle(child).position !== "sticky") continue;
    const rect = child.getBoundingClientRect();
    if (rect.top <= scrollerTop + 2 && rect.height > 0) bottom = Math.max(bottom, rect.bottom);
  }
  return bottom;
}

/** Scroll `el` into the visible band above the keyboard if any part of it is outside. */
function alignFocused(el: HTMLElement): void {
  if (!el.isConnected || document.activeElement !== el) return;
  const vv = window.visualViewport;
  const viewTop = vv?.offsetTop ?? 0;
  const viewHeight = vv?.height ?? window.innerHeight;
  const scroller = scrollParent(el);
  const scrollerRect = scroller?.getBoundingClientRect();
  const bandTop = Math.max(viewTop, scrollerRect?.top ?? viewTop);
  const safeTop = Math.max(bandTop, scroller ? stickyBottom(scroller, bandTop) : 0) + TOP_GAP_PX;
  const bandBottom = Math.min(viewTop + viewHeight, scrollerRect ? scrollerRect.bottom : Infinity);
  const safeBottom = Math.min(viewTop + viewHeight - BOTTOM_GAP_PX, bandBottom);
  const rect = el.getBoundingClientRect();
  if (rect.top >= safeTop && rect.bottom <= safeBottom) return;

  // Centre the field in the free band; a field taller than the band keeps its top (the caret
  // of a long textarea is usually near where the user tapped, and its start stays readable).
  const band = Math.max(0, safeBottom - safeTop);
  const target = rect.height >= band ? safeTop : safeTop + (band - rect.height) / 2;
  const delta = rect.top - target;
  if (scroller && isScrollable(scroller)) {
    scroller.scrollBy({ top: delta, behavior: "smooth" });
  } else {
    el.scrollIntoView({ behavior: "smooth", block: "center", inline: "nearest" });
  }
}

export function useMobileKeyboardScroll(): void {
  useEffect(() => {
    const root = document.documentElement;
    const vv = window.visualViewport;
    let focused: HTMLElement | null = null;
    let padded: HTMLElement | null = null;
    let frame = 0;
    const timers: number[] = [];

    const clearTimers = () => {
      while (timers.length) window.clearTimeout(timers.pop());
    };

    const unpad = () => {
      padded?.classList.remove("kb-pad");
      padded = null;
    };

    /** Extra bottom room for a scroller the keyboard overlaps (.scroll-clear has it built in). */
    const pad = (el: HTMLElement, inset: number) => {
      const scroller = scrollParent(el);
      if (!scroller || scroller.classList.contains("scroll-clear") || inset === 0) {
        if (padded !== scroller) unpad();
        return;
      }
      const visibleBottom = (vv?.offsetTop ?? 0) + (vv?.height ?? window.innerHeight);
      if (scroller.getBoundingClientRect().bottom <= visibleBottom + 1) {
        // The scroller already ends above the keyboard (a viewport-sized modal): no padding.
        if (padded === scroller) unpad();
        return;
      }
      if (padded !== scroller) {
        unpad();
        scroller.classList.add("kb-pad");
        padded = scroller;
      }
    };

    const publish = () => {
      const inset = keyboardInset();
      root.style.setProperty("--kb-inset", `${inset}px`);
      root.style.setProperty("--vv-top", `${Math.round(vv?.offsetTop ?? 0)}px`);
      root.style.setProperty("--vv-height", `${Math.round(vv?.height ?? window.innerHeight)}px`);
      if (inset > 0) root.dataset.kbOpen = "true";
      else delete root.dataset.kbOpen;
      return inset;
    };

    const schedule = (el: HTMLElement) => {
      clearTimers();
      for (const delay of ALIGN_DELAYS_MS) {
        timers.push(
          window.setTimeout(() => {
            pad(el, publish());
            alignFocused(el);
          }, delay),
        );
      }
    };

    const onViewport = () => {
      window.cancelAnimationFrame(frame);
      frame = window.requestAnimationFrame(() => {
        const inset = publish();
        if (focused && document.activeElement === focused) {
          pad(focused, inset);
          // Resize = the keyboard is still moving: re-align once it settles.
          clearTimers();
          const el = focused;
          timers.push(window.setTimeout(() => alignFocused(el), 60));
        } else if (inset === 0) {
          unpad();
        }
      });
    };

    const onFocusIn = (event: FocusEvent) => {
      if (!isEditableTarget(event.target)) return;
      focused = event.target;
      pad(focused, publish());
      schedule(focused);
    };

    const onFocusOut = (event: FocusEvent) => {
      if (event.target !== focused) return;
      // Focus may be moving to the next field; only tidy up if nothing editable took over.
      window.setTimeout(() => {
        if (isEditableTarget(document.activeElement)) return;
        focused = null;
        clearTimers();
        if (keyboardInset() === 0) unpad();
      }, 150);
    };

    publish();
    document.addEventListener("focusin", onFocusIn);
    document.addEventListener("focusout", onFocusOut);
    vv?.addEventListener("resize", onViewport);
    vv?.addEventListener("scroll", onViewport);
    window.addEventListener("resize", onViewport);
    return () => {
      window.cancelAnimationFrame(frame);
      clearTimers();
      unpad();
      document.removeEventListener("focusin", onFocusIn);
      document.removeEventListener("focusout", onFocusOut);
      vv?.removeEventListener("resize", onViewport);
      vv?.removeEventListener("scroll", onViewport);
      window.removeEventListener("resize", onViewport);
      root.style.removeProperty("--kb-inset");
      root.style.removeProperty("--vv-top");
      root.style.removeProperty("--vv-height");
      delete root.dataset.kbOpen;
    };
  }, []);
}
