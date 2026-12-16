import { useEffect, useLayoutEffect, useRef, type ReactNode } from "react";

// Instagram-style horizontal pager. Renders the previous / current / next tab
// side by side in a track and lets the user drag the track WITH their thumb in
// real time (direct DOM transform — no per-frame React state, so it tracks 1:1
// with no lag). On release it snaps to whichever page is more than ~1/3 dragged
// and reports the new index; a short drag springs back to the current page.
//
// Direction (matches Instagram): drag LEFT -> advance to the next tab; drag
// RIGHT -> go back to the previous tab.
//
// Vertical drags are ignored (axis is locked on first move) so this never fights
// the vertical scroll or pull-to-refresh.
export default function SwipePager({
  index,
  count,
  onIndexChange,
  renderPage,
  onProgress,
}: {
  index: number;                              // current page index within the side
  count: number;                             // number of tabs on this side
  onIndexChange: (next: number) => void;      // fired once a swipe commits
  renderPage: (i: number) => ReactNode;       // render the page at tab index i
  // live drag fraction: negative = dragging toward NEXT tab, positive = toward
  // PREV, 0 = at rest. Used to flow the tab-bar colour with the finger.
  onProgress?: (fraction: number) => void;
}) {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const startX = useRef<number | null>(null);
  const startY = useRef(0);
  const axis = useRef<"h" | "v" | null>(null);
  const width = useRef(0);
  const dragging = useRef(false);

  // The current page is in normal flow at the track origin; prev/next are
  // absolutely parked at ∓100%. So the track rests at translateX(0) and a drag
  // just offsets from 0 — no per-slot base offset needed.
  const hasPrev = index > 0;
  const hasNext = index < count - 1;

  function baseX() { return 0; }

  // Park the track on the current page whenever index changes. Layout effect so
  // it lands before paint: otherwise one frame shows the new slot layout with
  // the old -width offset (the page after next flashes in, then snaps back).
  useLayoutEffect(() => {
    const el = trackRef.current;
    if (!el) return;
    width.current = viewportRef.current?.clientWidth ?? window.innerWidth;
    el.style.transition = "none";
    el.style.transform = `translateX(${baseX()}px)`;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [index, count]);

  // React's touchmove is passive, so preventDefault there is ignored; block the
  // native scroll from a real non-passive listener once the gesture is horizontal
  useEffect(() => {
    const el = viewportRef.current;
    if (!el) return;
    const block = (e: TouchEvent) => { if (axis.current === "h" && startX.current != null && e.cancelable) e.preventDefault(); };
    el.addEventListener("touchmove", block, { passive: false });
    return () => el.removeEventListener("touchmove", block);
  }, []);

  function onStart(e: React.TouchEvent) {
    // Disable swipe when a sub-view/modal is on screen (e.g. booking detail,
    // manual booking, edit). Only the bare tab view is swipeable.
    if (document.querySelector(".modal__backdrop:not(.modal__backdrop--out), .acctsheet, .tour")) { startX.current = null; return; }
    // horizontal scrollers inside a page (e.g. Book's duration row) own their swipes
    if ((e.target as HTMLElement).closest("[data-noswipe]")) { startX.current = null; return; }
    startX.current = e.touches[0].clientX;
    startY.current = e.touches[0].clientY;
    axis.current = null;
    dragging.current = false;
    width.current = viewportRef.current?.clientWidth ?? window.innerWidth;
  }

  function onMove(e: React.TouchEvent) {
    if (startX.current == null) return;
    const dx = e.touches[0].clientX - startX.current;
    const dy = e.touches[0].clientY - startY.current;
    if (axis.current == null) {
      const ax = Math.abs(dx), ay = Math.abs(dy);
      // Wait until the finger has clearly moved before committing to an axis, so
      // a tap or tiny jitter never arms a swipe.
      if (ax < 10 && ay < 10) return;
      // Instagram behaviour: a swipe only starts on a CLEARLY horizontal move.
      // Require the horizontal component to dominate the vertical one; anything
      // diagonal or vertical is handed to the scroll view (axis = "v") and the
      // pager never touches the transform. This kills the "buggy" feeling where
      // a right-down drag both scrolled and slid the pages.
      axis.current = ax > ay * 1.5 ? "h" : "v";
      if (axis.current === "h") dragging.current = true;
    }
    // Once the gesture is vertical (or undecided), do nothing — let the page
    // scroll / pull-to-refresh handle it. The pager is horizontal-only.
    if (axis.current !== "h") return;
    // Hard-lock the edges: on the last (right-most) page a further left-drag has
    // no next page, and on the first (left-most) page a right-drag has no prev —
    // in both cases pin the track so it doesn't rubber-band into empty space.
    let eff = dx;
    if (dx > 0 && !hasPrev) eff = 0;   // left-most: block right-drag (back)
    if (dx < 0 && !hasNext) eff = 0;   // right-most: block left-drag (forward)
    const el = trackRef.current;
    if (el) {
      el.style.transition = "none";
      el.style.transform = `translateX(${baseX() + eff}px)`;
    }
    // report live drag fraction so the tab bar can flow its colour with the finger
    if (onProgress && width.current) {
      const f = Math.max(-1, Math.min(1, eff / width.current)); // + = toward prev, - = toward next
      onProgress(f);
    }
  }

  // commitDir: -1 = committing to NEXT, +1 = committing to PREV, 0 = cancel.
  // targetX is the track's final translateX: -width slides the NEXT page in from
  // the right, +width slides the PREV page in from the left, 0 cancels.
  function settle(targetX: number, commitIndex: number | null, commitDir: number) {
    const el = trackRef.current;
    if (!el) return;
    // Instagram-style settle: a touch slower with a soft ease-out so the page
    // glides into place rather than snapping.
    el.style.transition = "transform .25s cubic-bezier(.25,.46,.2,1)";
    el.style.transform = `translateX(${targetX}px)`;
    if (commitIndex != null) {
      // Drive the colour ALL the way to the target in sync with the page slide
      // (not back to 0), so the tab colour completes together with the swipe.
      onProgress?.(commitDir); // -1 or +1 => target pill reaches full fill
      let fired = false;
      const finish = () => {
        if (fired) return;
        fired = true;
        el.removeEventListener("transitionend", done);
        onIndexChange(commitIndex);   // route swaps; new pill is now .active
        onProgress?.(0);              // clear drag var (new active already full)
      };
      // child transitions bubble transitionend too; only the track's own counts
      const done = (ev: TransitionEvent) => { if (ev.target === el) finish(); };
      el.addEventListener("transitionend", done);
      setTimeout(finish, 400);
    } else {
      onProgress?.(0); // cancel: colour returns to the current pill with the page
    }
  }

  function onEnd(e: React.TouchEvent) {
    if (startX.current == null || axis.current !== "h") { startX.current = null; return; }
    const dx = e.changedTouches[0].clientX - startX.current;
    startX.current = null;
    dragging.current = false;
    const threshold = width.current * 0.2; // easier to commit a swipe (was 0.3)
    if (dx <= -threshold && hasNext) {
      settle(-width.current, index + 1, -1);   // -> NEXT (slide in from right)
    } else if (dx >= threshold && hasPrev) {
      settle(width.current, index - 1, 1);     // -> PREV (slide in from left)
    } else {
      settle(0, null, 0);                      // cancel
    }
  }

  // slots to render, in visual order, with their tab index
  const slots: number[] = [];
  if (hasPrev) slots.push(index - 1);
  slots.push(index);
  if (hasNext) slots.push(index + 1);

  return (
    <div className="swipe" ref={viewportRef}
      onTouchStart={onStart} onTouchMove={onMove} onTouchEnd={onEnd} onTouchCancel={onEnd}>
      <div className="swipe__track" ref={trackRef}>
        {slots.map((i) => {
          // Only the CURRENT page sits in normal flow, so the track's height
          // follows it. Neighbours are absolutely positioned just off-screen
          // (left/right of the current page) so they still slide in on a drag
          // without inflating the track to the tallest page's height — which was
          // making short pages (e.g. Book) scroll to match the taller calendar.
          const rel = i - index; // -1 prev, 0 current, +1 next
          const cls = "swipe__page" + (rel === 0 ? "" : rel < 0 ? " swipe__page--prev" : " swipe__page--next");
          return <div className={cls} key={i}>{renderPage(i)}</div>;
        })}
      </div>
    </div>
  );
}
