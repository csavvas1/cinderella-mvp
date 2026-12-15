# Handoff — Interactive guided tour (customer onboarding) (2026-12-15)

## Why this exists
The current "Take a quick tour" (step 3 of the Setup Guide on the customer home) is a
**passive slideshow**: it dims the screen, spotlights an icon, and the user presses
**Next** 6 times. The user clicks nothing real and learns nothing hands-on.

**User feedback (verbatim, 2026-12-15):**
> "it is not what i wanted it is not what i envisioned. i wanted it in a more smooth way,
> making the user click and understand the platform and navigate with guidance. if i click
> on start tour it is what i wanted and through that popup way make the user click on
> profile and guide them to add a property at least since that is required. Maybe card no"

## What the user wants
1. **The entry point is fine.** The Setup Guide card and the "Start tour" button stay.
   The popup look (dimmed backdrop, spotlight hole, mascot bubble) is also fine; reuse it.
2. **Interactive, not Next-Next-Next.** The tour points at a **real** element and waits for
   the user to **tap it themselves**. When they do, the real UI opens and the tour moves
   on to the next element inside that UI. It should feel like a guided walk through the
   real app.
3. **The goal is adding a property** (required to book). The guided path:
   1. Spotlight the **profile button** (top-right avatar, `.profilebtn`). Bubble: "Tap your profile". User taps → Account sheet opens.
   2. Spotlight **My properties** row in the Account sheet. User taps → properties modal opens.
   3. Spotlight **Add** / "Add your first property" → the add-choice popup opens.
   4. Spotlight **Add manually** → PropertySheet (the add-property form) opens.
   5. Light inline hints inside the form, no hard spotlight. The form has real input and must stay fully usable: address → pin on map → apartment number if apartment → rooms → Save.
   6. On save → close sheets back to home, celebrate ("Your home is saved — you're ready to book"), mark guide steps done.
4. **Card: NO.** Don't put card in the guided flow ("Maybe card no"). The Setup Guide can keep its own optional card step, or drop it. Keep it as is unless told otherwise.
5. Smooth: animated spotlight moving between targets, no jumps, no flicker while sheets animate in.

## Open questions to confirm with user before/while building
- Should the Setup Guide shrink to **2 steps** (Add home, then Tour), or should the tour
  **replace** the "Add your home" step, so that starting the tour *is* how you add a home?
  Suggested: **merge them.** Step 1 "Add your home" → "Show me how" starts the guided flow,
  with a plain "Add home" shortcut for people who don't want guidance. Drop the separate
  tour step, or leave it as a short optional "Where things live" mini-tour after the home is added.
- After the property is saved, should the tour continue to "Book a clean" (spotlight the
  date pill `.wolt__pill`), or stop?
- If the user already has a property and taps Start tour → skip straight to the "where
  things live" stops (bookings / messages / notifications) in interactive form?

## Current code map
| What | Where |
|---|---|
| Setup Guide card (3 steps: home / card / tour), localStorage `cind-guide:<email>` (`hidden`, `cardSkipped`, `tourDone`, `min`) | `src/components/SetupGuide.tsx` |
| Setup Guide mounted | `src/screens/customer/Book.tsx:312` (`onAddHome={() => setPropOpen(true)}`), `PropertySheet` portal at `Book.tsx:444` |
| Current tour (passive). `STOPS[]` with `target()` selectors, spotlight hole measured relative to `.phone` (handles CSS scale `k`), portal into `.phone`, Esc closes, auto-skips missing targets | `src/components/AppTour.tsx` (95 lines) |
| Tour CSS (`.tour`, `.tour__dim`, `.tour__hole`, `.tour__catch`, `.tour__bubble--above/below/center`, `.tour__arrow`, dots) | `src/theme.css:4967+` |
| Profile button → `openAccount()` | `src/components/AppBar.tsx:29-30` |
| Account sheet render (`accountOpen`), slide animation, focus trap `useModalBehaviour` | `src/App.tsx:511-530`, `App.tsx:628+` |
| "My properties" row → `setShowProps(true)` | `src/screens/customer/Account.tsx:1203` |
| Properties modal (`showProps`), "Add" button / empty-state `.propempty` → `setAddChoice(true)` | `Account.tsx:518-535` |
| Add-choice popup → "Add manually" → `setPropSheet({ editing: null })` | `Account.tsx:629-660` (`.addchoice__opt`) |
| PropertySheet (form). Validation `missing` = address / map pin / apartment no. Save button `disabled={blocked}` | `Account.tsx:2178`, validation `2284-2288`, save `2433` |
| PropertySheet in Account | `Account.tsx:753` |
| Addresses in store (`addresses.length > 0` = home step done) | `src/context/AppStore.tsx` |

## Implementation notes / gotchas
- **Main change: the hole must be clickable.** `.tour__catch` currently swallows every
  click. For interactive steps, the catch layer must block everything *except* the
  spotlight rect. Use 4 blocker rects around the hole, or `pointer-events:none` on the hole
  region with the dim built from a huge `box-shadow` on `.tour__hole` (already the case).
  The real element underneath then gets the real click, so no fake navigation is needed.
- **Advance on real state, not on the click.** Each stop defines `done: () => boolean`
  (e.g. `accountOpen`, `!!document.querySelector('.modal .propempty, .acct-h__add')`,
  `addresses.length > before`). Poll with rAF or a MutationObserver on `.phone` and advance
  when it becomes true. This survives the user tapping a slightly different but equivalent
  button.
- **Wait for targets that animate in.** The Account sheet slides up and the modals fade in.
  Re-measure on `transitionend`/`animationend` + a rAF loop for ~600ms after each advance,
  otherwise the hole lands mid-animation. The current code only measures once + on resize.
- **Stable selectors.** Add `data-tour="profile" | "my-properties" | "add-property" |
  "add-manually" | "prop-address" | "prop-pin" | "prop-save"` attributes. Today's tour uses
  fragile class/index selectors (`.wolt .wolt__round[0]`).
- **Z-index / portals.** The tour portals into `.phone` at z 300. The Account sheet and modals
  must sit *below* the tour overlay but stay clickable through the hole. Check the PropertySheet
  `portal` variant (Book.tsx uses `portal`; Account.tsx doesn't). There may be stacking
  contexts that put a modal above the tour.
- **Focus trap.** `useModalBehaviour` (App.tsx) traps focus in the Account dialog. The tour bubble
  buttons (Skip) must still be reachable. Keyboard is low priority on mobile, but don't break Esc.
- **Inside the form:** don't block. Show a small floating hint near the first missing field
  (reuse `missing` text: "Enter the address" → "Pin the property on the map" → …). Collapse
  to a mini bubble so the keyboard/map aren't covered.
- **Exit paths:** user closes a sheet mid-tour → step back to the previous stop (re-spotlight),
  don't kill the tour. "Skip tour" (X) always available. Persist progress in the same
  `cind-guide:<email>` key so a reload resumes (optional).
- **Language:** all strings through `t()`, Greek in `src/data/i18n-el.ts`. Language switching
  is live now (`useLang()`), so the tour bubble re-renders fine.
- **Demo:** test with `/?demo=customer` (no bookings, so the guide shows). Clear `localStorage`
  key `cind-guide:*` to reset. Mock store, so addAddress works locally.
- Respect `prefers-reduced-motion` (no sliding spotlight; just jump).

## Acceptance
- From a fresh customer: Start tour → tap profile → tap My properties → tap Add → tap Add
  manually → fill address + pin + save. The user does every tap; the tour only guides.
- After save: back on home, guide shows home step done, celebration bubble, no stray overlays.
- Spotlight always lands exactly on the target (also on 375×667, dark mode, Greek).
- Closing a sheet mid-way or hitting Skip leaves the app in a clean state (no dim layer stuck).
- No card step inside the tour.
- `tsc -p .` clean, Playwright run of the full path with screenshots in
  `Downloads\cind-shots`, commit + push (auto-deploys to Vercel), give the user the live link.

## Status
Nothing built yet. The current passive `AppTour.tsx` is live (commit 6a83550 and earlier).
