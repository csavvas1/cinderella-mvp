# Promo strip (Wolt-style) — design

Date: 2026-12-09
Status: approved

## Goal

Replace the inline `PromoBanner` card on the Book screen with a Wolt-style promo strip: a teal band at the very top of the app, behind the OS status bar, with the app pushed down as a cream sheet with rounded top corners. Cleaning-themed animation (soap bubbles rising) instead of Wolt's fire.

## Decisions

- Animation: soap bubbles rising (option A in mockups).
- Height: "Slim" — status-bar inset + ~44px of strip; the sheet overlaps the strip bottom by 22px.
- Dismiss (X): hides the strip for the current app session only. In-memory state; any reload or relaunch shows it again. Nothing persisted.
- Screens: customer Book tab only.
- Countdown: live, to 23:59:59 Europe/Nicosia on the promo's `endsOn` date. Format `2d 14:22:05`, days omitted when 0.
- Approach: fixed strip, rendered by the app shell above the AppBar. It does not collapse on scroll.

## Layout

```
┌──────────────────────────────┐
│ 09:57          (status bar)  │  teal gradient strip, bubbles behind content
│ (X)  20% off your next… [2d 14:22:05 >] │
│╭────────────────────────────╮│  sheet overlaps strip by 22px
││ profile        bell        ││  AppBar (top padding reduced while strip shows)
││ [Customer | Agent]         ││
││ … Book screen …            ││  .screen scrolls inside the sheet
```

- Strip background: same teal gradient as the current banner (`#14a3a0 → #0e7c7b → #0a5f5e`), identical in light and dark theme.
- Strip height: `env(safe-area-inset-top) + 4px + 44px + 22px` on real phones (≤460px); `48px + 44px + 22px` in the desktop mock frame (clears the mock dynamic island, which ends at 45px).
- Content row sits in the 44px band directly under the status-bar inset:
  - X: 26px round button, `rgba(0,0,0,.22)` fill, white line-icon X.
  - Title: 14px, weight 800, white, single line with ellipsis.
  - Countdown pill: white, dark text, 12px weight 800, tabular numbers, chevron line icon.
- Sheet: no wrapper element. CSS rule `.promostrip:not(.is-hidden) + .appbar` gives the existing sticky AppBar `margin-top: -22px`, `border-radius: 22px 22px 0 0`, a soft upward shadow and 14px top padding (the strip already clears the status bar). `.screen` below shares the same background, so the pair reads as one sheet.
- When there is no strip (no active promo, dismissed, other tab, agent role, sub-pages), layout is exactly as today.
- Tab change: strip collapses (height → 0, ~250ms ease) when leaving Book and expands when returning. Reduced motion: instant.

## Content and data

- Source: `activeFeePromo("customers")` from `src/data/platform.ts`. No schema change.
- Title text: `promo.alertTitle` → fallback to the existing auto headline (`"{pct} service fee"` / `"No service fee"`).
- Tap strip or pill: opens the existing promo details modal (kept as-is, portaled to `.phone`). Its "Book now" keeps the current behaviour (opens property sheet when the user has no property).
- Countdown ticks via a 1s interval while the strip is mounted; cleared on unmount. At 0 the strip hides.

## Animation

- 10–12 bubbles, absolutely positioned inside the strip, behind the content row.
- Random size 8–24px, left position, horizontal drift, duration 4–7s, negative delay so they are mid-flight on first paint. Randomised once on mount.
- Bubble look: iridescent radial gradient + inset shadows (as in mockup A).
- Keyframes animate `transform` and `opacity` only (compositor-friendly).
- `prefers-reduced-motion: reduce`: no bubble animation.

## Code changes

- `src/components/PromoBanner.tsx`: rewrite in place. The inline `.promob` button becomes the strip (X, title, countdown, bubbles); the modal stays. Accepts `onBook`.
- `src/App.tsx`: render `<PromoBanner hidden={pathname !== "/book"} />` directly before `<AppBar />` when `onTab && role === "customer"`. Dismissed flag is a module-level variable in PromoBanner (session only). "Book now" in the modal opens the property sheet itself when the user has no property (same behaviour as before).
- `src/screens/customer/Book.tsx`: remove the `<PromoBanner>` render and its import.
- `src/theme.css`: add strip/sheet/bubble styles; remove the now-unused `.promob*` rules.
- `src/data/i18n-el.ts`: add `"{n}d"` (days unit in the countdown).

## Out of scope (optional follow-ups, separate specs)

1. Address picker centred in the sheet header.
2. Service tiles row (Standard, Deep clean, Airbnb turnover, Move-out).
3. "Your cleaners" row with Book again.
4. Swipeable promo carousel when several promos are active.

## Testing

- `npx tsc --noEmit -p .`
- Dev server, check:
  - desktop mock frame (430×932) and 390px mobile viewport;
  - light and dark theme;
  - reduced motion;
  - no active promo → layout unchanged;
  - X → strip gone; reload → strip back;
  - swipe Book ↔ other tabs → strip collapses/expands, no layout jump;
  - tap strip → modal; "Book now" → property sheet when no property;
  - agent role → no strip.
