# Promo Strip Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the inline promo card on the Book screen with a Wolt-style teal strip above the app bar (soap bubbles rising, live countdown, session-dismiss X), the app pushed down as a rounded-top sheet.

**Architecture:** `PromoBanner` is rewritten in place to render the strip and keeps its details modal. `Shell` in `App.tsx` mounts it directly before `<AppBar />` on customer tab pages. The "sheet" needs no wrapper: CSS sibling rule `.promostrip:not(.is-hidden) + .appbar` gives the existing app bar a negative top margin, rounded top corners and an upward shadow, and the page below already shares its background. On non-Book tabs the strip collapses to height 0 with a transition.

**Tech Stack:** React 18 + TypeScript + Vite, plain CSS in `src/theme.css`, `lucide-react` icons. No DB change.

**Spec:** `docs/superpowers/specs/2026-12-09-promo-strip-design.md`

**Repo rules (must follow):**
- Repo root: `C:\Users\schrysostomou\Desktop\App\cinderella-mvp`. Push to `main` deploys to Vercel.
- Stage files by name only. Never stage `dev-dist/`, `tsconfig.tsbuildinfo`, `src/types.ts`, `src/data/seed.ts`, `src/lib/profile.ts`, `src/screens/customer/CleanerDetail.tsx`. No `--no-verify`.
- No emojis. Line icons only. No extra subtitles/badges.
- No unit-test runner exists (only Playwright e2e, whose credentials are stale). Verification = `npx tsc --noEmit -p .`, `npx vite build`, and a manual check on the dev server.

**Live data:** one active customer promo now: "XMAS Holiday", 2026-12-08 to 2026-12-14, rate 0, alert_title "0% service fee on all bookings!". The strip will be visible as soon as this ships.

---

## File map

| File | Change |
|---|---|
| `src/components/PromoBanner.tsx` | Rewrite: strip (bubbles, X, title, countdown) + existing modal + property sheet for "Book now" |
| `src/App.tsx` | Import `PromoBanner`, render it before `<AppBar />` for customer tab pages |
| `src/screens/customer/Book.tsx` | Remove `<PromoBanner>` render and import |
| `src/theme.css` | Replace `.promob*` rules (lines ~2052-2090) with `.promostrip*` rules + app-bar sheet rules |
| `src/data/i18n-el.ts` | Add `"{n}d"` key |

---

### Task 1: Rewrite `PromoBanner.tsx` as the strip

**Files:**
- Modify (full rewrite): `src/components/PromoBanner.tsx`

- [ ] **Step 1: Replace the whole file with:**

```tsx
import { useEffect, useMemo, useState, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import { BadgePercent, CalendarDays, ChevronRight, HandCoins, Sparkles, X } from "lucide-react";
import { activeFeePromo, getConfig, monetisationEnabled } from "../data/platform";
import { useStore } from "../context/AppStore";
import { PropertySheet } from "../screens/customer/Account";
import { t, LOCALE } from "../lib/i18n";

const TZ = "Europe/Nicosia";
const nicosiaToday = () => new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(new Date());
const dayMs = (iso: string) => Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10));
const fmt = (iso: string) =>
  new Date(dayMs(iso)).toLocaleDateString(LOCALE, { day: "numeric", month: "short", timeZone: "UTC" });
const pct = (r: number) => `${+(r * 100).toFixed(1)}%`;
const pad2 = (n: number) => String(n).padStart(2, "0");

// Cyprus wall-clock "now" as a UTC timestamp, so it can be compared with dayMs().
const WALL = new Intl.DateTimeFormat("en-GB", {
  timeZone: TZ, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit",
  hour: "2-digit", minute: "2-digit", second: "2-digit",
});
function nicosiaWallMs() {
  const p: Record<string, string> = {};
  for (const x of WALL.formatToParts(new Date())) p[x.type] = x.value;
  return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second);
}
function countdown(ms: number) {
  const s = Math.floor(ms / 1000);
  const d = Math.floor(s / 86400);
  const hms = `${pad2(Math.floor((s % 86400) / 3600))}:${pad2(Math.floor((s % 3600) / 60))}:${pad2(s % 60)}`;
  return d > 0 ? `${t("{n}d", { n: d })} ${hms}` : hms;
}

const BUBBLES = 11;
const rnd = (a: number, b: number) => a + Math.random() * (b - a);

// Session-only dismiss: survives tab/role switches, resets on reload.
let dismissedThisSession = false;

export default function PromoBanner({ hidden }: { hidden: boolean }) {
  const { addresses } = useStore();
  const [open, setOpen] = useState(false);
  const [propOpen, setPropOpen] = useState(false);
  const [closed, setClosed] = useState(dismissedThisSession);
  const [now, setNow] = useState(nicosiaWallMs);
  const promo = activeFeePromo("customers");
  const live = !!promo && !closed;

  useEffect(() => {
    if (!live || hidden) return;
    setNow(nicosiaWallMs());
    const id = window.setInterval(() => setNow(nicosiaWallMs()), 1000);
    return () => window.clearInterval(id);
  }, [live, hidden]);

  const bubbles = useMemo(() => Array.from({ length: BUBBLES }, () => ({
    "--s": `${rnd(8, 24).toFixed(1)}px`,
    "--x": `${rnd(0, 96).toFixed(1)}%`,
    "--dx": `${rnd(-14, 14).toFixed(1)}px`,
    "--ry": `${rnd(-90, -20).toFixed(0)}px`,
    "--d": `${rnd(4, 7).toFixed(2)}s`,
    "--delay": `-${rnd(0, 7).toFixed(2)}s`,
  }) as CSSProperties), []);

  if (!promo || closed) return null;
  const left = dayMs(promo.endsOn) + 86_400_000 - now;
  if (left <= 0) return null;

  const daysLeft = Math.round((dayMs(promo.endsOn) - dayMs(nicosiaToday())) / 86_400_000);
  const ends = daysLeft <= 0 ? t("Ends today") : daysLeft === 1 ? t("Ends tomorrow") : t("{n} days left", { n: daysLeft });
  const headline = promo.rate <= 0 ? t("No service fee") : t("{pct} service fee", { pct: pct(promo.rate) });
  const base = getConfig().commissionTiers.residential.find((x) => x.minMonthlyHours === 0)?.rate ?? 0;
  const usual = monetisationEnabled() && base > promo.rate ? t("Usually {pct}", { pct: pct(base) }) : "";
  const title = promo.label?.trim() || t("Limited-time offer");
  const alertTitle = promo.alertTitle?.trim() || headline;
  const host = document.querySelector(".phone") ?? document.body;

  function dismiss() {
    dismissedThisSession = true;
    setClosed(true);
  }

  return (
    <>
      <div className={"promostrip" + (hidden ? " is-hidden" : "")}>
        <div className="promostrip__bubbles" aria-hidden="true">
          {bubbles.map((style, i) => <span key={i} className="promostrip__bub" style={style} />)}
        </div>
        <div className="promostrip__row">
          <button type="button" className="promostrip__x" onClick={dismiss} aria-label={t("Close")}>
            <X size={13} strokeWidth={3} />
          </button>
          <button type="button" className="promostrip__main" onClick={() => setOpen(true)} aria-label={t("See offer details")}>
            <span className="promostrip__ttl">{alertTitle}</span>
            <span className="promostrip__cd">{countdown(left)}<ChevronRight size={12} strokeWidth={3} /></span>
          </button>
        </div>
      </div>

      {open && createPortal(
        <div className="modal__backdrop center" onClick={() => setOpen(false)}>
          <div className="modal promom" onClick={(e) => e.stopPropagation()} aria-labelledby="promo-title">
            <div className="promom__hero">
              <button type="button" className="promom__x" onClick={() => setOpen(false)} aria-label={t("Close")}>
                <X size={18} strokeWidth={2.4} />
              </button>
              <span className="promom__badge"><Sparkles size={14} strokeWidth={2.4} /> {ends}</span>
              <span className="promom__ic"><BadgePercent size={34} strokeWidth={1.8} /></span>
              <h2 id="promo-title">{alertTitle}</h2>
              <p>{alertTitle !== headline && <>{headline} · </>}{title}{usual && <> · <s>{usual}</s></>}</p>
            </div>
            <ul className="promom__list">
              <li>
                <span><CalendarDays size={18} strokeWidth={2} /></span>
                <div>
                  <b>{fmt(promo.startsOn)} – {fmt(promo.endsOn)}</b>
                  <small>{t("Book any time in this window. The cleaning itself can be on a later date.")}</small>
                </div>
              </li>
              <li>
                <span><Sparkles size={18} strokeWidth={2} /></span>
                <div>
                  <b>{t("Applied automatically")}</b>
                  <small>{t("No code needed. The reduced fee is already in the prices you see.")}</small>
                </div>
              </li>
              <li>
                <span><HandCoins size={18} strokeWidth={2} /></span>
                <div>
                  <b>{t("Cleaner rates stay the same")}</b>
                  <small>{t("Only the platform service fee is reduced. Your cleaner is paid in full.")}</small>
                </div>
              </li>
            </ul>
            <button type="button" className="btn" onClick={() => { setOpen(false); if (addresses.length === 0) setPropOpen(true); }}>{t("Book now")}</button>
          </div>
        </div>,
        host,
      )}
      {propOpen && <PropertySheet portal editing={null} onClose={() => setPropOpen(false)} />}
    </>
  );
}
```

Notes for the implementer:
- "Book now" behaviour is unchanged: Book.tsx used to do `if (!hasProperty) setPropOpen(true)`. The first saved property is auto-selected by Book's existing effect (`Book.tsx:88-93`, picks the only address), so no `onSaved` is needed.
- The strip `div` must be the DOM node directly before `.appbar`. The modal and property sheet are portals, so they add no sibling DOM nodes.
- `--ry` is the resting offset used only under reduced motion (Task 2).

- [ ] **Step 2: Type-check**

Run (repo root): `npx tsc --noEmit -p .`
Expected: errors only in `Book.tsx` (it still passes `onBook` to `PromoBanner`) — fixed in Task 3. No errors in `PromoBanner.tsx`.

---

### Task 2: Strip and sheet styles

**Files:**
- Modify: `src/theme.css` — replace the block from the comment `/* Book: active customer fee promo — banner + details modal */` through the line `@media (prefers-reduced-motion: reduce) { .promob, .promob::after, .promob__ic::before { animation: none; } }` (currently lines ~2052-2090). Keep everything from `.modal__backdrop.center .modal.promom` onward.

- [ ] **Step 1: Delete the old `.promob*` block and put this in its place:**

```css
/* Wolt-style promo strip above the app bar (customer Book tab). The app bar
   that follows becomes the top of a rounded sheet overlapping the strip. */
.promostrip {
  --strip-top: 48px; /* desktop mock: clear the dynamic island (ends at 45px) */
  position: relative; z-index: 1; flex: none; overflow: hidden;
  height: calc(var(--strip-top) + 66px); /* 44px row + 22px under the sheet */
  color: #fff;
  background: linear-gradient(160deg, #14a3a0 0%, #0e7c7b 55%, #0a5f5e 100%);
  transition: height .25s var(--ease-out), visibility 0s;
}
@media (max-width: 460px) { .promostrip { --strip-top: calc(env(safe-area-inset-top) + 4px); } }
.promostrip.is-hidden {
  height: 0; visibility: hidden;
  transition: height .25s var(--ease-out), visibility 0s .25s;
}
.promostrip__row {
  position: absolute; z-index: 1; left: 14px; right: 14px; top: var(--strip-top); height: 44px;
  display: flex; align-items: center; gap: 8px;
}
.promostrip__x {
  flex: none; display: inline-flex; align-items: center; justify-content: center;
  width: 26px; height: 26px; padding: 0; border: 0; border-radius: 50%; cursor: pointer;
  color: #fff; background: rgba(0, 0, 0, .22);
}
.promostrip__main {
  flex: 1; min-width: 0; display: flex; align-items: center; gap: 8px;
  padding: 0; border: 0; background: none; color: inherit; font: inherit; text-align: left; cursor: pointer;
}
.promostrip__ttl {
  flex: 1; min-width: 0; font-family: var(--font-display); font-size: 14px; font-weight: 800; letter-spacing: -.2px;
  white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
}
.promostrip__cd {
  flex: none; display: inline-flex; align-items: center; gap: 3px; padding: 5px 8px 5px 10px;
  border-radius: 999px; background: #fff; color: #0f1b24;
  font-size: 12px; font-weight: 800; font-variant-numeric: tabular-nums; white-space: nowrap;
  transition: transform .15s var(--ease-out);
}
.promostrip__main:active .promostrip__cd { transform: scale(.95); }
.promostrip__bubbles { position: absolute; inset: 0; pointer-events: none; }
.promostrip__bub {
  position: absolute; bottom: -30px; left: var(--x); width: var(--s); height: var(--s);
  border-radius: 50%; opacity: 0; will-change: transform, opacity;
  background: radial-gradient(circle at 30% 28%, rgba(255,255,255,.95) 0 7%, rgba(255,255,255,.18) 18%,
    rgba(255,255,255,.05) 55%, rgba(190,255,250,.35) 72%, rgba(255,255,255,.55) 100%);
  box-shadow: inset -2px -3px 6px rgba(255, 210, 255, .25), inset 2px 2px 5px rgba(160, 255, 240, .3);
  animation: promostrip-rise var(--d) linear var(--delay) infinite;
}
@keyframes promostrip-rise {
  0% { transform: translate(0, 0) scale(.6); opacity: 0; }
  10% { opacity: 1; }
  50% { transform: translate(var(--dx), -62px) scale(1); }
  90% { opacity: .9; }
  100% { transform: translate(calc(var(--dx) * -.6), -128px) scale(1.08); opacity: 0; }
}
.promostrip.is-hidden .promostrip__bub { animation-play-state: paused; }

.promostrip + .appbar {
  transition: margin-top .25s var(--ease-out), padding-top .25s var(--ease-out), border-radius .25s var(--ease-out);
}
.promostrip:not(.is-hidden) + .appbar {
  margin-top: -22px; padding-top: 14px; border-radius: 22px 22px 0 0;
  box-shadow: 0 -6px 18px rgba(0, 0, 0, .12);
}
@media (prefers-reduced-motion: reduce) {
  .promostrip__bub { animation: none; opacity: .55; transform: translateY(var(--ry)); }
  .promostrip, .promostrip.is-hidden, .promostrip + .appbar { transition: none; }
}
```

Why these numbers:
- `.appbar` is `position: sticky; z-index: 40` (theme.css:176-181), so it already paints above the strip (`z-index: 1`); the negative margin pulls it 22px over the strip and the rounded corners reveal the teal behind.
- `.promostrip:not(.is-hidden) + .appbar` has specificity (0,3,0), which beats the mobile `@media (max-width: 460px) { .appbar { padding-top: … } }` rule at theme.css:185-190.

- [ ] **Step 2: Confirm no leftover references**

Run: Grep for `promob[_ \.{:-]` (the old class, not `promom`) in `src/`.
Expected: no matches.

---

### Task 3: Mount in the shell, remove from Book, add i18n key

**Files:**
- Modify: `src/App.tsx:1-13` (imports) and `src/App.tsx:374`
- Modify: `src/screens/customer/Book.tsx:9` and `:308`
- Modify: `src/data/i18n-el.ts` (end of the object)

- [ ] **Step 1: App.tsx import** — after `import AppBar from "./components/AppBar";` add:

```tsx
import PromoBanner from "./components/PromoBanner";
```

- [ ] **Step 2: App.tsx render** — replace line 374

```tsx
      {onTab ? <AppBar /> : <div className="statusgap" />}
```

with

```tsx
      {onTab && role === "customer" && <PromoBanner hidden={pathname !== "/book"} />}
      {onTab ? <AppBar /> : <div className="statusgap" />}
```

(`role`, `onTab`, `pathname` already exist in `Shell`, lines 115-155.)

- [ ] **Step 3: Book.tsx** — delete line 9 `import PromoBanner from "../../components/PromoBanner";` and line 308 `<PromoBanner onBook={() => { if (!hasProperty) setPropOpen(true); }} />`. Leave `hasProperty` and `setPropOpen` (still used elsewhere in the file).

- [ ] **Step 4: i18n** — in `src/data/i18n-el.ts`, add before the closing `};`:

```ts
  "{n}d": "{n}η",
```

- [ ] **Step 5: Type-check and build**

Run: `npx tsc --noEmit -p .`
Expected: no errors.

Run: `npx vite build`
Expected: build succeeds. Then delete any generated output that is not tracked (check `git status --short`; `dist/` is ignored, `dev-dist/` must stay unstaged).

---

### Task 4: Manual verification on the dev server

- [ ] **Step 1: Start dev server** — `npx vite --host` in the repo root (background). Note the local URL.

- [ ] **Step 2: Check, signed in as a customer** (desktop mock frame, then DevTools device 390×844, light and dark theme):
  1. Book tab: teal strip on top, row sits below the dynamic island, title "0% service fee on all bookings!", pill counts down every second to 23:59:59 Cyprus on 2026-12-14 (shows `5d …` on 2026-12-09).
  2. App bar has rounded top corners overlapping the strip; bubbles rise from behind it and fade near the top.
  3. Swipe or tap to Bookings: strip collapses smoothly, app bar returns to its normal position, no jump in page content. Back to Book: strip expands.
  4. Tap the title or pill: details modal opens. "Book now" closes it (opens the property sheet only for an account with no property).
  5. Tap X: strip disappears and stays gone across tab switches and Customer/Agent toggle. Reload: strip is back.
  6. Agent role and detail pages (cleaner list/detail): no strip.
  7. DevTools "Emulate prefers-reduced-motion: reduce": bubbles static, no collapse animation.
- If something is off, fix it in the file it belongs to and re-run Task 3 Step 5.
- If signing in on the dev server is not possible, say so and ask the user to check on their phone after deploy instead of claiming it works.

- [ ] **Step 3: Stop the dev server.**

---

### Task 5: Commit and push

- [ ] **Step 1: Stage only touched files and commit**

```bash
git add src/components/PromoBanner.tsx src/App.tsx src/screens/customer/Book.tsx src/theme.css src/data/i18n-el.ts
git commit -m "Wolt-style promo strip with rising bubbles above the Book screen"
git push origin main
```

Expected: `git status --short` afterwards shows only the pre-existing `tsconfig.tsbuildinfo` and `dev-dist/`.

- [ ] **Step 2: Update the vault log** — add a section to `C:\Users\schrysostomou\Documents\Obsidian Vault\projects\Cinderella.md`: "Promo strip (2026-12-09, <hash>)" with: strip above app bar on customer Book tab, bubbles, slim height, session-only X, countdown to 23:59 Cyprus on `ends_on`, follow-up ideas (address picker header, service tiles, Your cleaners row, promo carousel) not started.
