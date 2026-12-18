# Engagement Phase 2 (Feel) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make the app feel physical: buttons press in, "You're booked" gets a full celebration, cleaner Earnings numbers count up, and key moments get a buzz and/or chime that users can switch off in Settings.

**Architecture:** One small feedback module (`src/lib/feel.ts`) owns the Sounds/Vibration prefs (localStorage, like `cind-lang`), the moment table from spec 2D, a synthesized Web Audio chime and `navigator.vibrate` patterns. Screens call `feel(moment)`. Motion is CSS-only (transform/opacity, compositor-friendly) in `src/theme.css`. No data or server changes.

**Tech Stack:** React 18 + Vite 5 + TypeScript, HashRouter, plain CSS (`src/theme.css`), lucide-react icons, Playwright e2e (`npm run e2e`, Pixel 7 profile).

**Spec:** `docs/superpowers/specs/2026-12-16-engagement-design.md` § Phase 2. Mockup: `.superpowers/brainstorm/273-1797415278/content/phase2-now-vs-new.html`.

---

## New files (need approval before Task 1)

| File | Why |
|---|---|
| `src/lib/feel.ts` | Prefs + moment table + chime + vibrate + `reducedMotion()`. Called from 5 places (Confirmed, Bookings, PullToRefresh, AppStore, Referrals), so it can't live inside one screen. |
| `e2e/feel.spec.ts` | Settings Feel switches + Earnings count-up checks. Celebration checks go into the existing `e2e/booking.spec.ts` because they need its booking. |

Not created (decided):
- **No audio asset.** The chime is two short sine notes made with Web Audio in `feel.ts`. Ships in the JS bundle, works offline. Web Audio, with `navigator.audioSession.type = "ambient"` on iOS 17+, follows the phone's silent switch (spec 2D).
- **No confetti component.** Confetti stays inline in `Confirmed.tsx` (single user).
- **No `useCountUp` file.** The hook is local to `Referrals.tsx` (single user). Move it to `src/lib` later if Phase 3 needs it.

## Files touched

| File | Change |
|---|---|
| `src/lib/feel.ts` | new (above) |
| `src/screens/customer/Account.tsx` | Settings modal: "Feel" label + card with Sounds and Vibration switches |
| `src/data/i18n-el.ts` | Greek for 5 new strings |
| `src/theme.css` | `.btn` press (2A); celebration block rewrite (2B) |
| `src/screens/customer/Confirmed.tsx` | ring pulse, full-screen confetti, mascot jump/spin, `feel("booked")` |
| `src/screens/customer/Bookings.tsx` | star tap → `feel("star")` |
| `src/components/PullToRefresh.tsx` | refresh done → `feel("refreshed")` |
| `src/context/AppStore.tsx` | realtime notification insert → `feel("accepted")` / `feel("done")` |
| `src/screens/agent/Referrals.tsx` | count-up on Earnings numbers |
| `e2e/feel.spec.ts` | new |
| `e2e/booking.spec.ts` | celebration + reduced-motion checks |

## Project rules (apply to every task)

- Never stage: `dev-dist/`, `tsconfig.tsbuildinfo`, `src/screens/customer/CleanerDetail.tsx`, `src/components/LinkedCardPicker.tsx`, `src/components/PaymentPicker.tsx`, `src/components/AddCardSheet.tsx`, `src/types.ts`, `src/data/seed.ts`, `src/lib/profile.ts`, `supabase/cards_display.sql`, `.gitignore`, `_t.mjs`. Stage files **by name** only.
- Commit and push to `main` after every task (no asking). Never `--no-verify`.
- No emojis anywhere. Minimal UI: only what the mockup shows.
- Every new string through `t()`, Greek in `src/data/i18n-el.ts` (keys sorted case-insensitively).
- Delete any temp/scratch files you create.

## How to run things

- Type check + build: `npm run build` (runs `tsc -b && vite build`). Expected: exits 0, no TS errors.
- E2E (bash): `E2E_ENV_FILE=~/.claude/secrets/cinderella_e2e.env npx playwright test <files>`
  - The config starts `npx vite` on port 5199 itself. `globalSetup` resets the two `is_test` fixture accounts on the live Supabase project. That is the normal, existing setup.
  - Files run alphabetically, one worker: `booking` → `business` → `feel`. Never print the env file's contents.
- Moments the test stubs can't prove (real buzz/sound) are checked by hand on an Android phone in Task 7.

---

### Task 1: Feedback module `src/lib/feel.ts`

**Files:**
- Create: `src/lib/feel.ts`

- [ ] **Step 1: Create the module**

```ts
// Sounds + vibration for key moments (spec Phase 2 · 2D). Best-effort: never throws.
export type Moment = "booked" | "sparkling" | "star" | "accepted" | "done" | "refreshed";
export type FeelPrefs = { sound: boolean; vibrate: boolean };

const KEY = "cind-feel";
const TABLE: Record<Moment, { buzz: "buzz" | "tick" | null; chime: boolean }> = {
  booked:    { buzz: "buzz", chime: true },
  sparkling: { buzz: "buzz", chime: true },
  star:      { buzz: "tick", chime: false },
  accepted:  { buzz: "buzz", chime: false },
  done:      { buzz: "buzz", chime: true },
  refreshed: { buzz: "tick", chime: false },
};
const PATTERN: Record<"buzz" | "tick", number | number[]> = { buzz: [18, 60, 32], tick: 8 };
// A realtime echo can land right after the screen already celebrated: don't double up.
const GAP_MS = 1500;
let lastBuzz = 0;
let lastChime = 0;

export const canVibrate = typeof navigator !== "undefined" && "vibrate" in navigator;

export function reducedMotion(): boolean {
  return typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
}

export function getFeelPrefs(): FeelPrefs {
  try {
    const p = JSON.parse(localStorage.getItem(KEY) || "{}") as Partial<FeelPrefs>;
    return { sound: p.sound !== false, vibrate: p.vibrate !== false };
  } catch {
    return { sound: true, vibrate: true };
  }
}

export function setFeelPrefs(p: FeelPrefs) {
  localStorage.setItem(KEY, JSON.stringify(p));
}

type AudioWin = Window & { webkitAudioContext?: typeof AudioContext };
type AudioNav = Navigator & { audioSession?: { type: string } };
let ctx: AudioContext | null = null;

function audio(): AudioContext | null {
  if (!ctx) {
    const AC = window.AudioContext ?? (window as AudioWin).webkitAudioContext;
    if (!AC) return null;
    // iOS 17+: "ambient" keeps web audio silent when the ringer switch is off.
    const nav = navigator as AudioNav;
    if (nav.audioSession) nav.audioSession.type = "ambient";
    ctx = new AC();
  }
  if (ctx.state === "suspended") void ctx.resume();
  return ctx;
}

// iOS only starts audio inside a tap: warm the context on taps until it runs.
if (typeof window !== "undefined") {
  const unlock = () => {
    if (!getFeelPrefs().sound) return;
    if (audio()?.state === "running") window.removeEventListener("pointerdown", unlock, true);
  };
  window.addEventListener("pointerdown", unlock, true);
}

function chime() {
  const c = audio();
  if (!c) return;
  const t0 = c.currentTime + 0.01;
  const out = c.createGain();
  out.gain.value = 0.16;
  out.connect(c.destination);
  for (const [freq, at] of [[1318.5, 0], [1760, 0.09]] as const) {
    const o = c.createOscillator();
    const g = c.createGain();
    o.type = "sine";
    o.frequency.value = freq;
    g.gain.setValueAtTime(0, t0 + at);
    g.gain.linearRampToValueAtTime(1, t0 + at + 0.008);
    g.gain.exponentialRampToValueAtTime(0.001, t0 + at + 0.45);
    o.connect(g).connect(out);
    o.start(t0 + at);
    o.stop(t0 + at + 0.5);
  }
}

export function feel(m: Moment) {
  const { buzz, chime: ring } = TABLE[m];
  const p = getFeelPrefs();
  const now = Date.now();
  try {
    if (buzz && p.vibrate && canVibrate && now - lastBuzz > GAP_MS) {
      lastBuzz = now;
      navigator.vibrate(PATTERN[buzz]);
    }
    if (ring && p.sound && now - lastChime > GAP_MS) {
      lastChime = now;
      chime();
    }
  } catch {
    /* feedback is optional */
  }
}
```

Notes for the implementer:
- Errors never call `feel()` (spec table: Errors = never). Don't add an "error" moment.
- `sparkling` is defined now but first called in Phase 1 (1A pop-up). Keep it.

- [ ] **Step 2: Type check**

Run: `npm run build`
Expected: exit 0. (`feel.ts` is not imported yet. tsc still checks it because `src/` is in the project.)

- [ ] **Step 3: Commit and push**

```bash
git add src/lib/feel.ts
git commit -m "Feel: feedback module (sound/vibration prefs, moment table, chime)"
git push
```

---

### Task 2: Settings "Feel" group (2D)

**Files:**
- Create: `e2e/feel.spec.ts`
- Modify: `src/screens/customer/Account.tsx` (imports line 3; state near line 243; Settings modal after line 1473)
- Modify: `src/data/i18n-el.ts`

- [ ] **Step 1: Write the failing e2e test**

Create `e2e/feel.spec.ts`:

```ts
import { expect, test } from "@playwright/test";
import { env } from "./db";
import { acceptConsents, signIn } from "./helpers";

async function openSettings(page: import("@playwright/test").Page) {
  await page.getByRole("button", { name: "Account", exact: true }).click();
  await page.locator(".setrow", { hasText: "Settings" }).click();
  await expect(page.locator(".modal", { hasText: "Settings" })).toBeVisible();
}

test("Settings Feel switches default on and persist on this device", async ({ page }) => {
  await signIn(page, env.customer);
  if (await page.locator("button.legalrow").first().isVisible({ timeout: 5_000 }).catch(() => false)) {
    await acceptConsents(page);
  }
  await openSettings(page);

  const sounds = page.locator(".setrow", { hasText: "Sounds" });
  const vibration = page.locator(".setrow", { hasText: "Vibration" });
  await expect(page.locator(".modal .label", { hasText: "Feel" })).toBeVisible();
  await expect(sounds.locator(".switch")).toHaveClass(/\bon\b/);
  // Pixel 7 profile is Chromium: navigator.vibrate exists, so the row shows.
  await expect(vibration.locator(".switch")).toHaveClass(/\bon\b/);

  await sounds.click();
  await expect(sounds.locator(".switch")).not.toHaveClass(/\bon\b/);
  expect(await page.evaluate(() => localStorage.getItem("cind-feel"))).toBe('{"sound":false,"vibrate":true}');

  await page.reload();
  await openSettings(page);
  await expect(page.locator(".setrow", { hasText: "Sounds" }).locator(".switch")).not.toHaveClass(/\bon\b/);
});

test("Vibration row is hidden where vibrate does not exist", async ({ page }) => {
  await page.addInitScript(() => { delete (Navigator.prototype as { vibrate?: unknown }).vibrate; });
  await signIn(page, env.customer);
  await openSettings(page);
  await expect(page.locator(".setrow", { hasText: "Sounds" })).toBeVisible();
  await expect(page.locator(".setrow", { hasText: "Vibration" })).toHaveCount(0);
});
```

- [ ] **Step 2: Run it, confirm it fails**

Run: `E2E_ENV_FILE=~/.claude/secrets/cinderella_e2e.env npx playwright test e2e/feel.spec.ts`
Expected: FAIL. The "Feel" label is not found.

- [ ] **Step 3: Add icons + import in `Account.tsx`**

In the lucide import on line 3, add `Vibrate` and `Volume2` (keep alphabetical): `... Trash2, Vibrate, Volume2, Wallet, X } from "lucide-react";`

After line 25 (`import { lang, t, ... } from "../../lib/i18n";`), add:

```ts
import { canVibrate, getFeelPrefs, setFeelPrefs, type FeelPrefs } from "../../lib/feel";
```

- [ ] **Step 4: Add state next to `showSettings` (line 243)**

```ts
  const [showSettings, setShowSettings] = useState(false);
  const [feelPrefs, setFeelPrefsState] = useState<FeelPrefs>(getFeelPrefs);
  function toggleFeel(k: keyof FeelPrefs) {
    const next = { ...feelPrefs, [k]: !feelPrefs[k] };
    setFeelPrefs(next);
    setFeelPrefsState(next);
  }
```

- [ ] **Step 5: Add the group to the Settings modal**

In the Settings modal, the first `.card setgroup` closes at line 1473 (right after the Language row). Insert directly after that closing `</div>` and before `{bioErr && ...}`:

```tsx
            <div className="label">{t("Feel")}</div>
            <div className="card setgroup">
              <div className="setrow setrow--tap" onClick={() => toggleFeel("sound")}>
                <div className="setrow__main">
                  <span className="setrow__ic"><Volume2 size={17} /></span>
                  <div style={{ minWidth: 0 }}>
                    <div className="setrow__label">{t("Sounds")}</div>
                    <div className="setrow__sub">{t("Soft chime when a booking is confirmed or a cleaning is done")}</div>
                  </div>
                </div>
                <div className={"switch" + (feelPrefs.sound ? " on" : "")}><div className="switch__dot" /></div>
              </div>
              {canVibrate && (
                <div className="setrow setrow--tap" onClick={() => toggleFeel("vibrate")}>
                  <div className="setrow__main">
                    <span className="setrow__ic"><Vibrate size={17} /></span>
                    <div style={{ minWidth: 0 }}>
                      <div className="setrow__label">{t("Vibration")}</div>
                      <div className="setrow__sub">{t("Short buzz on important moments")}</div>
                    </div>
                  </div>
                  <div className={"switch" + (feelPrefs.vibrate ? " on" : "")}><div className="switch__dot" /></div>
                </div>
              )}
            </div>
```

The two sub-lines come from the approved mockup (section D). Add nothing else.

- [ ] **Step 6: Greek strings in `src/data/i18n-el.ts`**

Insert each key at its case-insensitive alphabetical position:

```ts
  "Feel": "Αίσθηση",
  "Short buzz on important moments": "Σύντομη δόνηση στις σημαντικές στιγμές",
  "Soft chime when a booking is confirmed or a cleaning is done": "Απαλός ήχος όταν επιβεβαιώνεται μια κράτηση ή ολοκληρώνεται ένας καθαρισμός",
  "Sounds": "Ήχοι",
  "Vibration": "Δόνηση",
```

- [ ] **Step 7: Build, then run the test again**

Run: `npm run build`, then `E2E_ENV_FILE=~/.claude/secrets/cinderella_e2e.env npx playwright test e2e/feel.spec.ts`
Expected: build exit 0; both tests PASS.

- [ ] **Step 8: Commit and push**

```bash
git add e2e/feel.spec.ts src/screens/customer/Account.tsx src/data/i18n-el.ts
git commit -m "Feel: Sounds and Vibration switches in Settings"
git push
```

---

### Task 3: Button press (2A)

**Files:**
- Modify: `src/theme.css:993-998`

- [ ] **Step 1: Replace the `.btn` rule and `.btn:active`**

Current (lines 993–998):

```css
.btn {
  width: 100%; border: none; border-radius: 16px; padding: 15px; font-size: 16px;
  font-weight: 800; cursor: pointer; background: var(--indigo); color: #fff;
  transition: transform .3s var(--ease-spring), background .15s;
}
.btn:active { transform: scale(.97); }
```

New:

```css
.btn {
  width: 100%; border: none; border-radius: 16px; padding: 15px; font-size: 16px;
  font-weight: 800; cursor: pointer; background: var(--indigo); color: #fff;
  box-shadow: 0 6px 16px -10px rgba(7, 20, 24, .45);
  transition: transform .18s var(--ease-spring), box-shadow .18s ease-out, background .15s;
}
.btn:active {
  transform: translateY(1.5px) scale(.97);
  box-shadow: 0 2px 6px -4px rgba(7, 20, 24, .35);
  transition-duration: .06s;
}
```

Why this shape: the press goes in fast (60ms), and on release the base transition (180ms spring) brings it back with a slight overshoot and the shadow returns. `.btn:disabled` (line 4413, same specificity, later in the file) already sets `transform: none`, so disabled buttons don't move. The global reduced-motion rule (line ~4417) already zeroes transition durations. No extra media query needed.

- [ ] **Step 2: Build**

Run: `npm run build`
Expected: exit 0.

- [ ] **Step 3: Visual check (press state)**

Run the screenshot probe from Task 7 Step 3, `press` section only. The pressed `.btn` box should sit ~1.5px lower and ~3% smaller than at rest. The shadow should be visible at rest in light mode.

- [ ] **Step 4: Commit and push**

```bash
git add src/theme.css
git commit -m "Feel: buttons sink and spring back with a soft shadow"
git push
```

---

### Task 4: "You're booked" celebration (2B)

**Files:**
- Modify: `e2e/booking.spec.ts`
- Modify: `src/screens/customer/Confirmed.tsx`
- Modify: `src/theme.css:268-283` (celebration block)

- [ ] **Step 1: Write the failing e2e checks**

In `e2e/booking.spec.ts`:

(a) Add a describe-level variable under `const message = ...` (line 7):

```ts
  let bookingId = "";
```

(b) In test 1, before `await signIn(page, env.customer);`, stub vibrate so the buzz is observable:

```ts
    await page.addInitScript(() => {
      const w = window as unknown as { __buzz: unknown[] };
      w.__buzz = [];
      Object.defineProperty(Navigator.prototype, "vibrate", {
        configurable: true,
        value: (p: unknown) => { w.__buzz.push(p); return true; },
      });
    });
```

(c) In test 1, directly after `await expect(page.getByRole("heading", { name: /You're booked|Request sent/ })).toBeVisible();`, add:

```ts
    bookingId = page.url().match(/#\/confirmed\/([\w-]+)/)?.[1] ?? "";
    expect(bookingId).not.toBe("");
    if (await page.getByRole("heading", { name: "You're booked" }).isVisible()) {
      await expect(page.locator(".celebrate__ring").first()).toBeAttached();
      await expect(page.locator(".confetti__bit").first()).toBeAttached();
      await expect.poll(() => page.evaluate(() => (window as unknown as { __buzz: unknown[] }).__buzz.length)).toBeGreaterThan(0);
    } else {
      await expect(page.locator(".celebrate .msc--wave")).toBeVisible();
      await expect(page.locator(".confetti")).toHaveCount(0);
      expect(await page.evaluate(() => (window as unknown as { __buzz: unknown[] }).__buzz.length)).toBe(0);
    }
```

(d) Add a new last test inside the `describe.serial` block (after "customer receives the message"). By now the cleaner has accepted, so the booking is not `awaiting` and the booked branch renders:

```ts
  test("celebration keeps only the end state under reduced motion", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await signIn(page, env.customer);
    await go(page, `/confirmed/${bookingId}`);
    await expect(page.getByRole("heading", { name: "You're booked" })).toBeVisible();
    await expect(page.locator(".confetti")).toHaveCount(0);
    await expect(page.locator(".celebrate__ring")).toHaveCount(0);
    await expect(page.locator(".celebrate .msc")).toBeVisible();
  });
```

- [ ] **Step 2: Run, confirm failure**

Run: `E2E_ENV_FILE=~/.claude/secrets/cinderella_e2e.env npx playwright test e2e/booking.spec.ts`
Expected:
- Instant-book fixture cleaner: test 1 FAILS on `.celebrate__ring` (not rendered yet).
- Request-approval fixture cleaner: test 1 passes (the wave already renders today). The reduced-motion test also passes, because nothing is rendered yet. In that case the booked branch is proven only by the reduced-motion test after Step 3 and by the Task 7 probe.
- Note which branch the fixture cleaner takes and report it.

- [ ] **Step 3: Rewrite `Confirmed.tsx` celebration**

Replace lines 1–19 (imports + old `CONFETTI`) with:

```tsx
import { useNavigate, useParams } from "react-router-dom";
import { useEffect, useState, type CSSProperties } from "react";
import { useStore } from "../../context/AppStore";
import { priceJob, monetisationEnabled } from "../../data/platform";
import Mascot from "../../components/Mascot";
import { t, fmtDate } from "../../lib/i18n";
import { feel, reducedMotion } from "../../lib/feel";

// Brand teal, sun, coral. Positions are fixed per index so re-renders don't reshuffle.
const BRAND = ["#0e7c7b", "#ffc94d", "#e8603c"];
const FALL = Array.from({ length: 42 }, (_, i) => {
  const r = (n: number) => (((Math.sin(i * 12.9898 + n * 78.233) * 43758.5453) % 1) + 1) % 1;
  return {
    left: `${(r(1) * 100).toFixed(1)}%`,
    background: BRAND[i % 3],
    "--drift": `${Math.round((r(2) - 0.5) * 120)}px`,
    "--spin": `${Math.round(360 + r(3) * 540) * (i % 2 ? 1 : -1)}deg`,
    animationDuration: `${(1.5 + r(4) * 0.7).toFixed(2)}s`,
    animationDelay: `${Math.round(r(5) * 350)}ms`,
  } as CSSProperties;
});
```

In the component, replace:

```tsx
  const awaiting = b?.status === "awaiting";

  if (!b) {
```

with:

```tsx
  const awaiting = b?.status === "awaiting";
  const booked = !!b && !awaiting;
  const [still] = useState(reducedMotion);
  const [party, setParty] = useState(true);
  useEffect(() => {
    if (!booked) return;
    feel("booked");
    const id = setTimeout(() => setParty(false), 2600);
    return () => clearTimeout(id);
  }, [booked]);

  if (!b) {
```

Replace the celebrate block (old lines 44–47):

```tsx
      <div className="celebrate">
        {!awaiting && CONFETTI.map((s, i) => <span key={i} className={"celebrate__bit" + (i % 3 === 0 ? " celebrate__bit--dot" : "")} style={s} />)}
        <Mascot mood={awaiting ? "wave" : "happy"} size={110} />
      </div>
```

with:

```tsx
      {awaiting ? (
        <div className="celebrate celebrate--wait">
          <Mascot mood="wave" size={110} />
        </div>
      ) : (
        <div className="celebrate">
          {!still && <><span className="celebrate__ring" /><span className="celebrate__ring celebrate__ring--2" /></>}
          <span className="celebrate__shadow" />
          <span className="celebrate__fly">
            <Mascot mood="happy" size={110} shadow={false} className="celebrate__msc" />
          </span>
        </div>
      )}
      {booked && party && !still && (
        <div className="confetti" aria-hidden="true">
          {FALL.map((s, i) => <span key={i} className={"confetti__bit" + (i % 4 === 0 ? " confetti__bit--dot" : "")} style={s} />)}
        </div>
      )}
```

Hooks sit before the `if (!b)` early return, so hook order is stable. If the status flips from `awaiting` to accepted while the page is open, `booked` turns true and the celebration plays then. That's intended.

- [ ] **Step 4: Rewrite the CSS celebration block (`src/theme.css` lines 268–283)**

Replace everything from `/* ---------- booking confirmed: sponge pops in, confetti bursts once ---------- */` through the line-283 media query with:

```css
/* ---------- booking confirmed: ring pulse, jump + spin, full-screen confetti ---------- */
/* Every transform keyframe lists the same functions so the 360deg spin interpolates (no matrix fallback). */
.celebrate { position: relative; width: 110px; height: 118px; margin: 0 auto; }
.celebrate--wait .msc { animation: cel-pop .55s cubic-bezier(.3,1.5,.5,1) both; }
.celebrate__ring {
  position: absolute; left: 50%; top: 46%; width: 120px; height: 120px; margin: -60px 0 0 -60px;
  border-radius: 50%; border: 3px solid var(--sun-ring); opacity: 0; pointer-events: none;
  animation: cel-ring .9s cubic-bezier(.2,.7,.3,1) .05s both;
}
.celebrate__ring--2 { animation-delay: .32s; }
.celebrate__shadow {
  position: absolute; left: 27px; top: 97px; width: 56px; height: 8px; border-radius: 50%;
  background: rgba(7, 20, 24, .16); animation: cel-shadow 1.3s both;
}
.celebrate__fly {
  position: absolute; left: 0; top: 0; width: 110px; height: 110px; line-height: 0;
  transform-origin: 50% 55%; will-change: transform; animation: cel-jump 1.3s both;
}
.celebrate .celebrate__msc .msc__body {
  animation: cel-squash 1.3s both, cel-sway 2.8s ease-in-out 1.3s infinite;
}
@keyframes cel-pop { 0% { transform: scale(.4) translateY(20%); opacity: 0; } 100% { transform: none; opacity: 1; } }
@keyframes cel-ring { 0% { transform: scale(.55); opacity: .9; } 100% { transform: scale(1.7); opacity: 0; } }
@keyframes cel-jump {
  0%   { transform: translateY(0) rotate(0deg) scale(.6); opacity: 0; animation-timing-function: cubic-bezier(.3,1.4,.5,1); }
  12%  { transform: translateY(0) rotate(0deg) scale(1); opacity: 1; }
  24%  { transform: translateY(0) rotate(0deg) scale(1); animation-timing-function: cubic-bezier(.2,.7,.35,1); }
  48%  { transform: translateY(-48%) rotate(200deg) scale(1); animation-timing-function: cubic-bezier(.6,0,.8,.4); }
  68%  { transform: translateY(0) rotate(360deg) scale(1); }
  80%  { transform: translateY(-9%) rotate(360deg) scale(1); animation-timing-function: cubic-bezier(.6,0,.8,.4); }
  90%, 100% { transform: translateY(0) rotate(360deg) scale(1); opacity: 1; }
}
@keyframes cel-squash {
  0%, 12% { transform: scale(1, 1) rotate(0deg); }
  22%     { transform: scale(1.14, .84) rotate(0deg); }
  30%     { transform: scale(.92, 1.1) rotate(0deg); }
  44%, 64% { transform: scale(1, 1) rotate(0deg); }
  70%     { transform: scale(1.16, .84) rotate(0deg); }
  78%     { transform: scale(.95, 1.06) rotate(0deg); }
  90%     { transform: scale(1.05, .95) rotate(0deg); }
  100%    { transform: scale(1, 1) rotate(0deg); }
}
@keyframes cel-sway {
  0%, 100% { transform: scale(1, 1) rotate(0deg); }
  25%      { transform: scale(1, 1) rotate(-4deg); }
  75%      { transform: scale(1, 1) rotate(4deg); }
}
@keyframes cel-shadow {
  0%       { transform: scaleX(.6); opacity: 0; }
  12%      { transform: scaleX(1); opacity: 1; }
  22%      { transform: scaleX(1.12); opacity: 1; }
  48%      { transform: scaleX(.45); opacity: .35; }
  68%      { transform: scaleX(1.15); opacity: 1; }
  80%      { transform: scaleX(.85); opacity: .8; }
  90%, 100% { transform: scaleX(1); opacity: 1; }
}
.confetti { position: fixed; inset: 0; z-index: 60; overflow: hidden; pointer-events: none; }
.confetti__bit {
  position: absolute; top: -16px; width: 7px; height: 12px; border-radius: 2px;
  will-change: transform; animation: cel-fall 2s cubic-bezier(.25,.6,.45,1) both;
}
.confetti__bit--dot { width: 8px; height: 8px; border-radius: 50%; }
@keyframes cel-fall {
  0%   { transform: translate3d(0, 0, 0) rotate(0deg); opacity: 1; }
  85%  { opacity: 1; }
  100% { transform: translate3d(var(--drift), 105vh, 0) rotate(var(--spin)); opacity: 0; }
}
```

How the parts fit:
- The ring and confetti aren't rendered under reduced motion (the `still` flag in the TSX). The global reduced-motion rule (theme.css ~4417) makes the remaining animations finish instantly with fill `both`, so the end state shows: mascot upright, shadow at rest.
- `.celebrate .celebrate__msc .msc__body` (specificity 0,3,0) beats `.msc--happy .msc__body` (0,2,0), so the default hop doesn't fight the jump.
- After 1.3s, `cel-sway` (listed second) takes over from the finished `cel-squash`.

- [ ] **Step 5: Confirm the old classes are gone**

Run: `grep -rn "celebrate__bit\|cel-burst" src`
Expected: no output.

- [ ] **Step 6: Build and run e2e**

Run: `npm run build`, then `E2E_ENV_FILE=~/.claude/secrets/cinderella_e2e.env npx playwright test e2e/booking.spec.ts`
Expected: build exit 0. All 4 tests PASS.

- [ ] **Step 7: Visual + frame-rate check**

Run the Task 7 Step 3 probe, `celebration` section. Look at the frames at 0.3s, 0.6s, 0.9s and 1.6s:
- 0.3s: crouched.
- 0.6s: in the air, rotated, shadow small.
- 0.9s: landed squish.
- 1.6s: swaying.
- Confetti covers the full 390px width.

With 4x CPU throttle, p95 frame gap should be under 20ms.

- [ ] **Step 8: Commit and push**

```bash
git add src/screens/customer/Confirmed.tsx src/theme.css e2e/booking.spec.ts
git commit -m "Feel: booking celebration (ring pulse, jump with spin, full-screen confetti, buzz + chime)"
git push
```

---

### Task 5: Moment hooks (2D table)

**Files:**
- Modify: `src/screens/customer/Bookings.tsx:644`
- Modify: `src/components/PullToRefresh.tsx:2,104-108`
- Modify: `src/context/AppStore.tsx:1957`

Moments already handled: booked (Task 4). Not wired here: sparkling (Phase 1) and errors (never).

- [ ] **Step 1: Star tap → tiny tick (`Bookings.tsx`)**

Add to the imports at the top of `src/screens/customer/Bookings.tsx`:

```ts
import { feel } from "../../lib/feel";
```

Change line 644:

```tsx
                onClick={() => { setRating(n); setHover(0); }}
```

to:

```tsx
                onClick={() => { setRating(n); setHover(0); feel("star"); }}
```

- [ ] **Step 2: Pull-to-refresh done → tiny tick (`PullToRefresh.tsx`)**

After line 2 (`import Mascot, { mascotReact } from "./Mascot";`), add:

```ts
import { feel } from "../lib/feel";
```

Change lines 104–108:

```tsx
      try { await onRefresh(); } finally {
        setSpin(false);
        setIndicator(0);
        setTransform(0, true);
      }
```

to:

```tsx
      try { await onRefresh(); feel("refreshed"); } finally {
        setSpin(false);
        setIndicator(0);
        setTransform(0, true);
      }
```

The tick only fires on a successful refresh. A throw skips it (errors never buzz).

- [ ] **Step 3: Cleaner accepts / job done → buzz (+ chime) (`AppStore.tsx`)**

Add near the other `../lib/*` imports at the top of `src/context/AppStore.tsx`:

```ts
import { feel } from "../lib/feel";
```

Change line 1957:

```ts
      .on("postgres_changes", { event: "*", schema: "public", table: "notifications" }, bump)
```

to:

```ts
      .on("postgres_changes", { event: "*", schema: "public", table: "notifications" }, (p) => {
        bump();
        if (p.eventType !== "INSERT") return;
        const n = p.new as { user_id?: string; audience?: string; kind?: string };
        if (n.user_id !== uid || n.audience !== "customer") return;
        // Instant bookings insert their own "accepted" row while Confirmed is already celebrating.
        if (n.kind === "booking_accepted" && !location.hash.startsWith("#/confirmed")) feel("accepted");
        else if (n.kind === "job_completed") feel("done");
      })
```

`uid` is the variable used by `.channel("live-" + uid)` in the same effect. Use that same name. If it differs in the surrounding code, match it.

- [ ] **Step 4: Build**

Run: `npm run build`
Expected: exit 0.

- [ ] **Step 5: Regression e2e**

Run: `E2E_ENV_FILE=~/.claude/secrets/cinderella_e2e.env npx playwright test e2e/booking.spec.ts`
Expected: all PASS. Test 2's accept creates a `booking_accepted` row, so this covers the new handler not breaking `bump`.

- [ ] **Step 6: Commit and push**

```bash
git add src/screens/customer/Bookings.tsx src/components/PullToRefresh.tsx src/context/AppStore.tsx
git commit -m "Feel: tick on star tap and refresh, buzz when a cleaner accepts or finishes"
git push
```

---

### Task 6: Earnings count-up (2C)

**Files:**
- Modify: `e2e/feel.spec.ts`
- Modify: `src/screens/agent/Referrals.tsx:1,34-35,97-123`

- [ ] **Step 1: Write the failing e2e test**

Append to `e2e/feel.spec.ts`:

```ts
test("Earnings numbers count up to their final values", async ({ page }) => {
  await signIn(page, env.cleaner);
  await go(page, "/agent/referrals");
  const amt = page.locator(".earncard__amt");
  await expect(amt).toBeVisible();
  await expect(amt).toHaveAttribute("data-final", /^€\d+$/);
  const final = await amt.getAttribute("data-final");
  await expect(amt).toHaveText(final!, { timeout: 3_000 });
});

test("Earnings shows final values at once under reduced motion", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await signIn(page, env.cleaner);
  await go(page, "/agent/referrals");
  const amt = page.locator(".earncard__amt");
  await expect(amt).toBeVisible();
  expect(await amt.textContent()).toBe(await amt.getAttribute("data-final"));
});
```

Update the import line at the top of `e2e/feel.spec.ts`:

```ts
import { acceptConsents, go, signIn } from "./helpers";
```

The fixture cleaner usually has €0 this month, so these are smoke checks: the final value is right and nothing crashes. The rolling motion itself is checked visually in Task 7.

- [ ] **Step 2: Run, confirm failure**

Run: `E2E_ENV_FILE=~/.claude/secrets/cinderella_e2e.env npx playwright test e2e/feel.spec.ts -g Earnings`
Expected: FAIL. `data-final` attribute missing.

- [ ] **Step 3: Add the hook to `Referrals.tsx`**

Line 1 becomes:

```ts
import { useEffect, useRef, useState } from "react";
```

Add with the other `../../lib` imports:

```ts
import { reducedMotion } from "../../lib/feel";
```

Above `export default function Referrals() {` (line 34), add:

```ts
// Rolls from the last shown value to `target` with ease-out. Starts from 0 on each visit.
function useCountUp(target: number, delay = 0, ms = 800) {
  const shown = useRef(reducedMotion() ? target : 0);
  const [v, setV] = useState(shown.current);
  useEffect(() => {
    if (reducedMotion()) { shown.current = target; setV(target); return; }
    const from = shown.current;
    let raf = 0;
    let start = 0;
    const step = (now: number) => {
      if (!start) start = now + delay;
      const p = Math.min(1, Math.max(0, (now - start) / ms));
      shown.current = from + (target - from) * (1 - Math.pow(1 - p, 3));
      setV(shown.current);
      if (p < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [target, delay, ms]);
  return v;
}
const fmtCount = (v: number, target: number) => (Number.isInteger(target) ? String(Math.round(v)) : v.toFixed(1));
```

- [ ] **Step 4: Use it in the component**

Directly after `const total = workEarn + referEarn;` (line 79), add:

```ts
  const perHour = tasks ? workEarn / Math.max(1, hoursWorked) : 0;
  const totalUp = useCountUp(total);
  const workUp = useCountUp(workEarn);
  const referUp = useCountUp(referEarn);
  const tasksUp = useCountUp(tasks, 250, 700);
  const hoursUp = useCountUp(hoursWorked, 250, 700);
  const perHourUp = useCountUp(perHour, 250, 700);
```

(All hooks run unconditionally. There's no early return above this point in `Referrals`.)

Replace the amounts in lines 100–105:

```tsx
          <span className="earncard__amt">€{total.toFixed(0)}</span>
        </div>
        <div className="earncard__stats">
          <div><b>€{workEarn.toFixed(0)}</b><span>{t("from work")}</span></div>
          <div className="earncard__div" />
          <div><b>€{referEarn.toFixed(0)}</b><span>{t("from referrals")}</span></div>
```

with:

```tsx
          <span className="earncard__amt" data-final={`€${total.toFixed(0)}`}>€{totalUp.toFixed(0)}</span>
        </div>
        <div className="earncard__stats">
          <div><b>€{workUp.toFixed(0)}</b><span>{t("from work")}</span></div>
          <div className="earncard__div" />
          <div><b>€{referUp.toFixed(0)}</b><span>{t("from referrals")}</span></div>
```

Replace the three stat values (lines 112, 116, 120):

```tsx
          <div className="statval">{tasks}</div>
...
          <div className="statval">{hoursWorked}</div>
...
          <div className="statval">{tasks ? (workEarn / Math.max(1, hoursWorked)).toFixed(1) : "0"}</div>
```

with:

```tsx
          <div className="statval">{fmtCount(tasksUp, tasks)}</div>
...
          <div className="statval">{fmtCount(hoursUp, hoursWorked)}</div>
...
          <div className="statval">{tasks ? perHourUp.toFixed(1) : "0"}</div>
```

Customer prices never use this hook (spec 2C).

- [ ] **Step 5: Build and run e2e**

Run: `npm run build`, then `E2E_ENV_FILE=~/.claude/secrets/cinderella_e2e.env npx playwright test e2e/feel.spec.ts`
Expected: build exit 0; all 4 tests PASS.

- [ ] **Step 6: Commit and push**

```bash
git add src/screens/agent/Referrals.tsx e2e/feel.spec.ts
git commit -m "Feel: Earnings numbers count up on each visit"
git push
```

---

### Task 7: Full verification + log

- [ ] **Step 1: Full build**

Run: `npm run build`
Expected: exit 0.

- [ ] **Step 2: Full e2e suite**

Run: `E2E_ENV_FILE=~/.claude/secrets/cinderella_e2e.env npx playwright test`
Expected: all tests in `booking`, `business` and `feel` PASS.

- [ ] **Step 3: Screenshot + frame probe (temp, inline, deleted after)**

With `npx vite --port 5199 --strictPort` running in the background, run an inline Node probe. Use `node -e` or a temp `.mjs` in `%TEMP%`; no file in the repo. It must:
- Launch Chromium at 390×780 and read creds from `~/.claude/secrets/cinderella_e2e.env` without printing them.
- Sign in as the e2e customer and accept the "Not now" / prefs modals the same way `e2e/helpers.ts` `signIn` does.
- `press`: on `/book`, `mouse.down()` on the first `.btn`, screenshot, `mouse.up()`, screenshot after 250ms.
- `celebration`: go to `/confirmed/<id>` of the fixture booking (`rest GET bookings?select=id&limit=1` with the service key, or read it from the URL after the e2e booking). Screenshot at 300/600/900/1600ms. Repeat with CDP `Emulation.setCPUThrottlingRate {rate: 4}`. Collect `requestAnimationFrame` deltas over 1.4s and print the p95.
- `settings`: open Account → Settings; screenshot in light and dark (`Appearance` → Dark).
- `earnings`: sign in as the e2e cleaner, `/agent/referrals`, screenshot at 100ms and 1200ms.
- Save screenshots to `%TEMP%\feel-*.png`. View each with the Read tool, then delete every `feel-*.png` and the temp script.

Expected: frames match Task 4 Step 7. Settings shows "Feel" label + two rows matching mockup D, readable in both themes. p95 frame gap < 20ms.

- [ ] **Step 4: Android hand check (user's phone, after Vercel deploys)**

Ask the user to check on their Android phone (the live PWA):
- Booking confirmed buzzes and chimes.
- A star tap ticks.
- A pull-to-refresh ticks.
- Sounds off → no chime. Vibration off → no buzz.
- Phone on silent → no chime.

On iPhone the Vibration row should be absent. Report results; don't mark done until the user confirms.

- [ ] **Step 5: Log in the vault**

Append a dated entry (2026-12-18 or the actual finish date) to `C:\Users\schrysostomou\Documents\Obsidian Vault\projects\Cinderella.md`:
- Phase 2 Feel shipped, with commit hashes.
- `src/lib/feel.ts` (localStorage key `cind-feel`).
- Synthesized chime (no asset).
- Celebration classes `.celebrate__*` / `.confetti`.
- Count-up hook local to `Referrals.tsx`.

In `projects/Cinderella - Engagement Design Handover.md`, mark Phase 2 done and set the next step: Phase 1 plan.

---

## Self-review (against spec § Phase 2)

| Spec item | Task |
|---|---|
| 2A sink 1–2px + 0.97, ~180ms spring back, soft shadow, CSS only | 3 |
| 2B golden ring pulse | 4 (`.celebrate__ring`, `--sun-ring`) |
| 2B ~2s full-screen confetti, teal/sun/coral | 4 (`.confetti`, 1.5–2.2s, 3 brand colours) |
| 2B buzz + chime per 2D | 4 (`feel("booked")`) |
| 2B crouch, jump with one 360° spin, squish, bounce, sway; shadow shrinks in air | 4 (`cel-jump`, `cel-squash`, `cel-sway`, `cel-shadow`) |
| 2B single GPU transform, 60fps mid-range Android | 4 (transform/opacity only, matched keyframe lists) + 7.3 throttled probe + 7.4 |
| 2B "Request sent": wave, no confetti, no chime | 4 (`celebrate--wait`, no `feel`) |
| 2C total + work/referral roll up < 1s ease-out, then jobs/hours/€/h; once per visit; customer prices never | 6 (800ms cubic ease-out, 250ms delay for stats, mount-based) |
| 2D Sounds on by default, bundled, silent on mute | 1 (synthesized Web Audio + `audioSession` ambient), 2 |
| 2D Vibration on by default, `navigator.vibrate`, hidden where absent | 1, 2 (`canVibrate`) |
| 2D stored locally like themePref | 1 (`cind-feel` localStorage) |
| Moment table: booked, star, accepted, done, refresh; errors never | 4, 5. Sparkling defined, wired in Phase 1 |
| Global: reduced motion keeps end state only | 4 (`still` skips ring/confetti; global rule ends animations), 6 |
| Global: `t()` + Greek, no emojis, minimal UI | 2 |
