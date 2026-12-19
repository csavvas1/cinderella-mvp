# Guest Polish Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Guests pick their town so the cleaner list only shows cleaners serving it; the guest Account looks like the member Account (shared Settings sheet); "Continue as guest" plays a hop-and-wave mascot animation.

**Architecture:** `GuestData` gains `city` (sanitised, persisted with guest data, cleared on sign-in/out). The `guest_agents` view exposes `agent_profile.serviceCities`, so CleanerList's existing `draft.city` filter works for guests. A new `SettingsSheet` component owns the Settings modal for both Account and GuestAccount. The animation is CSS keyframes driven by a `leaving` state in Login, with the hop target passed as CSS variables.

**Tech Stack:** React 18 + Vite + TS (strict, `allowImportingTsExtensions`), Supabase (Postgres view), Playwright e2e, `node --test` unit tests.

Spec: `docs/superpowers/specs/2026-12-19-guest-polish-design.md`.

---

## Rules for every task

- Repo: `C:\Users\schrysostomou\Desktop\App\cinderella-mvp`. Commit and push to `main` after each task. Stage files **by name** only.
- Never stage: `.gitignore`, `dev-dist/`, `tsconfig.tsbuildinfo`, `src/types.ts`, `src/data/seed.ts`, `src/lib/profile.ts`, `src/screens/customer/CleanerDetail.tsx`, `LinkedCardPicker.tsx`, `PaymentPicker.tsx`, `AddCardSheet.tsx`, `supabase/cards_display.sql`, `_t.mjs`. No `git add -A`, no `--no-verify`.
- No emojis anywhere. Minimal UI (no extra subtitles/badges). Greek is informal (σου).
- `noUnusedLocals` is OFF in tsconfig, so tsc will not flag dead imports. Remove them by hand where the plan says.
- Typecheck: `npx tsc -b`. Unit: `node --test --experimental-strip-types tests/guest.test.ts`.
- e2e: `E2E_ENV_FILE=~/.claude/secrets/cinderella_e2e.env NODE_OPTIONS=--use-system-ca npx playwright test e2e/<file>` (run from Bash tool).

## File map

| File | Change |
|---|---|
| `src/lib/guest.ts` | `GuestData.city`, sanitise against `CY_CITIES` |
| `tests/guest.test.ts` | city cases, existing deepEquals gain `city: ""` |
| `src/context/AppStore.tsx` | `guestCity`/`setGuestCity`, clear paths, keep `serviceCities` in guest fetch |
| `supabase/guest_mode.sql` | view adds `serviceCities` (deployed live) |
| `src/screens/customer/Book.tsx` | guest where-card button, town sheet, Search gate, draft city |
| `src/theme.css` | drop guest chip CSS; hop-and-wave keyframes |
| `src/data/i18n-el.ts` | 2 Greek keys |
| `src/components/SettingsSheet.tsx` | **new** (approved): Settings modal + `LANG_OPTS`/`THEME_OPTS` |
| `src/screens/customer/Account.tsx` | use `SettingsSheet`, remove inline modal + dead code |
| `src/screens/customer/GuestAccount.tsx` | rewrite to member layout |
| `src/screens/Login.tsx` | `leaving` state, hop trigger |
| `e2e/guest.spec.ts` | updated helpers + new tests |

---

### Task 1: `GuestData.city` + sanitise

**Files:**
- Modify: `src/lib/guest.ts`
- Test: `tests/guest.test.ts`

- [ ] **Step 1: Write the failing tests**

In `tests/guest.test.ts`, replace the whole `sanitizeGuestData: resets corrupt input` test with:

```ts
test("sanitizeGuestData: resets corrupt input", () => {
  assert.deepEqual(sanitizeGuestData(null), { favourites: [], pick: null, city: "" });
  assert.deepEqual(sanitizeGuestData("junk"), { favourites: [], pick: null, city: "" });
  assert.deepEqual(sanitizeGuestData({ favourites: ["a", 3, null], pick: { cleanerId: 1 } }), { favourites: ["a"], pick: null, city: "" });
  const pick = { cleanerId: "c1", date: "2026-12-20", time: "10:00", duration: 3 };
  assert.deepEqual(sanitizeGuestData({ favourites: [], pick }), { favourites: [], pick, city: "" });
});

test("sanitizeGuestData: keeps a known town, drops anything else", () => {
  assert.equal(sanitizeGuestData({ city: "Limassol" }).city, "Limassol");
  assert.equal(sanitizeGuestData({ city: "Ayia Napa" }).city, "Ayia Napa");
  assert.equal(sanitizeGuestData({ city: "Athens" }).city, "");
  assert.equal(sanitizeGuestData({ city: 5 }).city, "");
  assert.equal(sanitizeGuestData({}).city, "");
});
```

- [ ] **Step 2: Run to verify failure**

Run: `node --test --experimental-strip-types tests/guest.test.ts`
Expected: FAIL (deepEqual missing `city`, `.city` is `undefined`).

- [ ] **Step 3: Implement**

`src/lib/guest.ts`: add the import at the top (the `.ts` extension is required so `node --test` can resolve it; tsconfig allows it):

```ts
import { CY_CITIES } from "../data/addressPresets.ts";
```

Change the type and empty value:

```ts
export type GuestData = { favourites: string[]; pick: GuestPick | null; city: string };
```

```ts
export const emptyGuestData = (): GuestData => ({ favourites: [], pick: null, city: "" });
```

In `sanitizeGuestData`, replace the final `return { favourites, pick };` with:

```ts
  const city = typeof r.city === "string" && (CY_CITIES as readonly string[]).includes(r.city) ? r.city : "";
  return { favourites, pick, city };
```

- [ ] **Step 4: Run tests + typecheck**

Run: `node --test --experimental-strip-types tests/guest.test.ts` → all pass (5 tests).
Run: `npx tsc -b` → errors are expected ONLY in `AppStore.tsx` lines ~1467 and ~1522 (object literal missing `city`). Fixed in Task 2; do not commit yet if tsc fails anywhere else.

- [ ] **Step 5: Fold into Task 2's commit** (tsc must be green before committing).

---

### Task 2: Store `guestCity` + clear paths + keep `serviceCities`

**Files:**
- Modify: `src/context/AppStore.tsx` (~449, ~1467, ~1522, ~1649, ~2955)

- [ ] **Step 1: Interface.** After `guestPick: GuestPick | null;` (~line 450) add:

```ts
  guestCity: string;
  setGuestCity: (city: string) => void;
```

- [ ] **Step 2: Clear the town on sign-in / sign-up.** Lines ~1467 and ~1522 both read:

```ts
    setGuestData((g) => ({ favourites: [], pick: g.pick }));
```

Replace both with:

```ts
    setGuestData((g) => ({ ...emptyGuestData(), pick: g.pick }));
```

(Logout paths at ~1553 / ~1570 already call `setGuestData(emptyGuestData())`; leave them.)

- [ ] **Step 3: Keep serviceCities in the guest fetch.** Line ~1649:

```ts
          .map((c) => ({ ...c, city: "", serviceCities: [] }));
```

becomes:

```ts
          .map((c) => ({ ...c, city: "" }));
```

- [ ] **Step 4: Value object.** After `guestPick: guestData.pick,` (~2955) add:

```ts
    guestCity: guestData.city,
    setGuestCity: (city) => setGuestData((g) => ({ ...g, city })),
```

- [ ] **Step 5: Verify**

Run: `npx tsc -b` → clean.
Run: `node --test --experimental-strip-types tests/guest.test.ts` → pass.

- [ ] **Step 6: Commit**

```bash
git add src/lib/guest.ts tests/guest.test.ts src/context/AppStore.tsx
git commit -m "feat(guest): store the guest's town and keep cleaner service areas"
git push
```

---

### Task 3: Expose `serviceCities` in `guest_agents` (live)

**Files:**
- Modify: `supabase/guest_mode.sql` (view, line ~24)

- [ ] **Step 1: Edit the view.** In the `jsonb_build_object(` list, change

```sql
    'instantBook', u.agent_profile->'instantBook'
```

to

```sql
    'instantBook', u.agent_profile->'instantBook',
    'serviceCities', u.agent_profile->'serviceCities'
```

Also update the file's header comment if it lists `serviceCities` as never exposed (search the file for `serviceCities` in comments and change the wording to say it is exposed because values are public town names; `city` stays hidden).

- [ ] **Step 2: Deploy only the view statement** (the rest of the file holds the rate-limit trigger etc.; do not re-run it). Print the extracted statement first and confirm it starts at `create or replace view public.guest_agents` and ends at that view's closing `;`:

```bash
node -e "const s=require('fs').readFileSync('supabase/guest_mode.sql','utf8');const m=s.match(/create or replace view public\.guest_agents[\s\S]*?;/i);console.log(m[0].slice(0,80));console.log('...');console.log(m[0].slice(-120))"
```

Then deploy:

```bash
node -e "const s=require('fs').readFileSync('supabase/guest_mode.sql','utf8');const m=s.match(/create or replace view public\.guest_agents[\s\S]*?;/i);process.stdout.write(JSON.stringify({query:m[0]}))" | curl -s --ssl-no-revoke -X POST https://api.supabase.com/v1/projects/cpudfwfepexswgmqdbnm/database/query -H "Authorization: Bearer $(cat ~/.claude/secrets/supabase_token.txt)" -H "Content-Type: application/json" --data-binary @-
```

Expected: `[]`.

- [ ] **Step 3: Verify live**

```bash
printf '%s' '{"query":"select agent_profile->'\''serviceCities'\'' as sc, has_table_privilege('\''anon'\'','\''public.guest_agents'\'','\''select'\'') as anon_ok, has_table_privilege('\''anon'\'','\''public.public_agents'\'','\''select'\'') as anon_public from public.guest_agents limit 3"}' | curl -s --ssl-no-revoke -X POST https://api.supabase.com/v1/projects/cpudfwfepexswgmqdbnm/database/query -H "Authorization: Bearer $(cat ~/.claude/secrets/supabase_token.txt)" -H "Content-Type: application/json" --data-binary @-
```

Expected: `sc` arrays of town names, `anon_ok: true`, `anon_public: false`.

- [ ] **Step 4: Commit**

```bash
git add supabase/guest_mode.sql
git commit -m "feat(guest): expose cleaner service towns in guest_agents"
git push
```

---

### Task 4: Book town card, town sheet, Search gate

**Files:**
- Modify: `src/screens/customer/Book.tsx`
- Modify: `src/theme.css` (~5138-5142)
- Modify: `src/data/i18n-el.ts`

- [ ] **Step 1: Imports and store.** Line 6:

```ts
import { CY_CITIES, cityFromAddress } from "../../data/addressPresets";
```

Line 47:

```ts
  const { addresses, userPhone, setUserPhone, userEmail, guest, guestCity, setGuestCity } = useStore();
```

After `const [locOpen, setLocOpen] = useState(false);` (~219) add:

```ts
  const [townOpen, setTownOpen] = useState(false);
```

- [ ] **Step 2: Search gate + draft city.** In `findCleaners()` (~177), make the first statement:

```ts
    if (guest && !guestCity) { setTownOpen(true); return; }
```

and change the draft's city line to:

```ts
      city: guest ? guestCity : cityFromAddress(addr?.address ?? ""),
```

- [ ] **Step 3: Guest where-card.** Replace the guest branch (the `<div data-tour="add-property" className="bk-where bk-where--empty bk-where--guest">…</div>`, ~324-331) with:

```tsx
          <button type="button" data-tour="add-property"
            className={"bk-where bk-where--guest" + (guestCity ? "" : " bk-where--empty")}
            onClick={() => setTownOpen(true)}>
            <span className="bk-loc__ic"><LocIcon size={17} strokeWidth={2} /></span>
            <span className="bk-loc__txt">
              <small>{t("Cleaning at")}</small>
              <b><span>{guestCity ? t(guestCity) : t("Choose your town")}</span></b>
            </span>
            <span className="bk-where__chg">
              {guestCity ? <>{t("Change")} <ChevronDown size={14} strokeWidth={2.6} /></> : <ChevronDown size={16} strokeWidth={2.6} />}
            </span>
          </button>
```

- [ ] **Step 4: Town sheet.** Directly after the `{locOpen && createPortal(…)}` block (ends ~495), add:

```tsx
      {townOpen && createPortal(
        <div className="modal__backdrop" onClick={() => setTownOpen(false)}>
          <div className="modal bk-sheet" onClick={(e) => e.stopPropagation()}>
            <div className="between" style={{ marginBottom: 10 }}>
              <b style={{ fontSize: 16 }}>{t("Where do you need cleaning?")}</b>
              <button className="iconbtn" onClick={() => setTownOpen(false)} aria-label={t("Close")}><X size={16} /></button>
            </div>
            <div className="citychips">
              {CY_CITIES.map((c) => (
                <button key={c} type="button" className={"citychip" + (guestCity === c ? " active" : "")} aria-pressed={guestCity === c}
                  onClick={() => { setGuestCity(c); setTownOpen(false); }}>
                  {t(c)}
                </button>
              ))}
            </div>
          </div>
        </div>,
        sheetHost,
      )}
```

- [ ] **Step 5: CSS cleanup.** In `src/theme.css` delete these four lines under `/* Guest mode */` (~5139-5142); the card now uses the normal `.bk-where` button styles:

```css
.bk-where--guest { cursor: default; }
.bk-where--guest:active { transform: none; }
.bk-where--guest .bk-where__chg { padding: 5px 10px; background: var(--surface); color: var(--muted); font-size: 11.5px; flex-shrink: 1; text-align: center; line-height: 1.2; }
.bk-where--guest .bk-loc__txt { flex: 1 0 auto; }
```

Then grep `src` for `"Added at booking"`; if no `.tsx` uses it any more, leave the Greek key in place (harmless) but confirm nothing else renders it.

- [ ] **Step 6: Greek keys.** In `src/data/i18n-el.ts`, after `"Where should we clean?": "Πού να καθαρίσουμε;",` (~417) add:

```ts
  "Choose your town": "Διάλεξε την πόλη σου",
  "Where do you need cleaning?": "Πού χρειάζεσαι καθαρισμό;",
```

Verify Greek keys exist for all six towns and for `"Change"`: grep `i18n-el.ts` for `"Limassol":`, `"Nicosia":`, `"Larnaca":`, `"Paphos":`, `"Paralimni":`, `"Ayia Napa":`, `"Change":`. Add any missing one (Λεμεσός, Λευκωσία, Λάρνακα, Πάφος, Παραλίμνι, Αγία Νάπα, Αλλαγή).

- [ ] **Step 7: Verify**

Run: `npx tsc -b` → clean.

- [ ] **Step 8: Commit**

```bash
git add src/screens/customer/Book.tsx src/theme.css src/data/i18n-el.ts
git commit -m "feat(guest): town picker on the Book where-card"
git push
```

(e2e for this lands in Task 8, together with the helper changes, because the old `enterGuest` helper waits for "Added at booking", which no longer exists.)

---

### Task 5: Shared `SettingsSheet`, used by Account

**Files:**
- Create: `src/components/SettingsSheet.tsx`
- Modify: `src/screens/customer/Account.tsx`

- [ ] **Step 1: Create `src/components/SettingsSheet.tsx`**

```tsx
import { useState, type ReactNode } from "react";
import { Globe, Palette, Vibrate, Volume2, X } from "lucide-react";
import { useStore } from "../context/AppStore";
import { lang, localized, t, type Lang } from "../lib/i18n";
import { canVibrate, getFeelPrefs, setFeelPrefs, type FeelPrefs } from "../lib/feel";

// Each option names itself in its own language so it is findable from either side.
export const LANG_OPTS: { v: Lang; t: string }[] = [
  { v: "el", t: "Ελληνικά" },
  { v: "en", t: "English" },
];

export const THEME_OPTS = localized(() => [
  { v: "system", t: t("System") },
  { v: "light", t: t("Light") },
  { v: "dark", t: t("Dark") },
] as const);

export default function SettingsSheet({ onClose, extraRows, footer }: { onClose: () => void; extraRows?: ReactNode; footer?: ReactNode }) {
  const { themePref, setThemePref, setLanguage } = useStore();
  const [feel, setFeel] = useState<FeelPrefs>(getFeelPrefs);

  function toggleFeel(k: keyof FeelPrefs) {
    const next = { ...feel, [k]: !feel[k] };
    setFeelPrefs(next);
    setFeel(next);
  }

  return (
    <div className="modal__backdrop" onClick={onClose}>
      <div className="modal tall" onClick={(e) => e.stopPropagation()}>
        <div className="between" style={{ marginBottom: 14 }}>
          <b style={{ fontSize: 16 }}>{t("Settings")}</b>
          <button className="iconbtn" onClick={onClose} aria-label={t("Close")}><X size={16} /></button>
        </div>
        <div className="card setgroup">
          {extraRows}
          <div className="setrow">
            <div className="setrow__main">
              <span className="setrow__ic"><Palette size={17} /></span>
              <span className="setrow__label">{t("Appearance")}</span>
            </div>
            <div className="segmini">
              {THEME_OPTS.map((o) => (
                <button key={o.v} className={themePref === o.v ? "active" : ""} onClick={() => setThemePref(o.v)}>{o.t}</button>
              ))}
            </div>
          </div>
          <div className="setrow">
            <div className="setrow__main">
              <span className="setrow__ic"><Globe size={17} /></span>
              <span className="setrow__label">{t("Language")}</span>
            </div>
            <div className="segmini">
              {LANG_OPTS.map((o) => (
                <button key={o.v} className={lang === o.v ? "active" : ""} onClick={() => { if (o.v !== lang) setLanguage(o.v); }}>{o.t}</button>
              ))}
            </div>
          </div>
        </div>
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
            <div role="switch" aria-checked={feel.sound} aria-label={t("Sounds")} className={"switch" + (feel.sound ? " on" : "")}><div className="switch__dot" /></div>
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
              <div role="switch" aria-checked={feel.vibrate} aria-label={t("Vibration")} className={"switch" + (feel.vibrate ? " on" : "")}><div className="switch__dot" /></div>
            </div>
          )}
        </div>
        {footer}
      </div>
    </div>
  );
}
```

- [ ] **Step 2: Account uses it.** In `src/screens/customer/Account.tsx`, replace the whole `{showSettings && ( … )}` block (~1415-1509) with:

```tsx
      {showSettings && (
        <SettingsSheet
          onClose={() => setShowSettings(false)}
          extraRows={<>
            {(agentActivated || companyUnlocked) && (
              <div className="setrow">
                <div className="setrow__main">
                  <span className="setrow__ic"><Smartphone size={17} /></span>
                  <span className="setrow__label">{t("Open on launch")}</span>
                </div>
                <div className="segmini">
                  {([
                    { v: "customer", t: t("Customer") },
                    agentActivated ? { v: "agent" as const, t: t("Cleaner") } : { v: "business" as const, t: t("Business") },
                  ] as const).map((o) => (
                    <button key={o.v} className={launchSide === o.v ? "active" : ""} onClick={() => setLaunchSide(o.v)}>{o.t}</button>
                  ))}
                </div>
              </div>
            )}
            {agentActivated && (
              <div className="setrow setrow--tap" onClick={() => setShowOff(true)}>
                <div className="setrow__main">
                  <span className="setrow__ic"><Sparkles size={17} /></span>
                  <span className="setrow__label">{t("Deactivate cleaner mode")}</span>
                </div>
                <span className="dayrow__chev"><ChevronRight size={16} /></span>
              </div>
            )}
            {bioAvail && (
              <div className="setrow setrow--tap" style={{ cursor: bioBusy ? "default" : "pointer", opacity: bioBusy ? 0.6 : 1 }}
                onClick={() => { if (!bioBusy) toggleBio(); }}>
                <div className="setrow__main">
                  <span className="setrow__ic"><ScanFace size={17} /></span>
                  <span className="setrow__label">{bioBusy ? t("Waiting for Face ID…") : biometricLabel()}</span>
                </div>
                <div className={"switch" + (bioOn ? " on" : "")}><div className="switch__dot" /></div>
              </div>
            )}
          </>}
          footer={bioErr && <div className="loginerr" style={{ marginTop: 8 }}>{bioErr}</div>}
        />
      )}
```

These three rows are copied verbatim from the old modal; diff them against the deleted block to be sure nothing changed.

- [ ] **Step 3: Remove dead code in Account.tsx**
  - Add import: `import SettingsSheet from "../../components/SettingsSheet";`
  - Delete `export const LANG_OPTS …` and `export const THEME_OPTS …` (~80-89) and the comment line above `LANG_OPTS`.
  - Delete line 26 (`import { canVibrate, getFeelPrefs, setFeelPrefs, type FeelPrefs } from "../../lib/feel";`).
  - Delete the `feelPrefs` state and `toggleFeel` function (~245-250).
  - Line 25: change to `import { t, tn, LOCALE, fmtDate, localized } from "../../lib/i18n";` (`lang` and `Lang` are no longer used at module scope; the `lang` at ~456 and ~1600 are local parameters). Confirm with a grep that no other bare `lang` reference remains before removing.
  - Line 3 lucide import: remove `Palette`, `Vibrate`, `Volume2` (keep `Globe`, still used at ~604).
  - In the `useStore()` destructure (~189, ~196) remove `themePref, setThemePref` and `setLanguage` if grep shows no other use.

- [ ] **Step 4: Verify**

Run: `npx tsc -b`. It will fail in `GuestAccount.tsx` (imports `LANG_OPTS`/`THEME_OPTS` from `./Account`). Temporarily change GuestAccount line 11 to `import { LANG_OPTS, THEME_OPTS } from "../../components/SettingsSheet";` so this task commits green; Task 6 rewrites the file anyway.
Run: `npx tsc -b` → clean.
Run: `E2E_ENV_FILE=~/.claude/secrets/cinderella_e2e.env NODE_OPTIONS=--use-system-ca npx playwright test e2e/feel.spec.ts` → pass (covers the member Settings Feel switches).

- [ ] **Step 5: Commit**

```bash
git add src/components/SettingsSheet.tsx src/screens/customer/Account.tsx src/screens/customer/GuestAccount.tsx
git commit -m "refactor(account): shared SettingsSheet component"
git push
```

---

### Task 6: GuestAccount mirrors member Account

**Files:**
- Modify (rewrite): `src/screens/customer/GuestAccount.tsx`

- [ ] **Step 1: Replace the file with:**

```tsx
import { useState, type ReactNode } from "react";
import { Bell, ChevronRight, ClipboardList, CreditCard, Home, Mail, MessageCircle, Scale, Settings, ShieldCheck, X } from "lucide-react";
import { useStore } from "../../context/AppStore";
import { t } from "../../lib/i18n";
import { supabase } from "../../lib/supabase";
import { monetisationEnabled } from "../../data/platform";
import Mascot from "../../components/Mascot";
import SettingsSheet from "../../components/SettingsSheet";
import LegalDocModal from "../../components/LegalDocModal";
import { LEGAL_DOCS } from "../../data/legal";

export default function GuestAccount() {
  const { requireAccount } = useStore();
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [supportOpen, setSupportOpen] = useState(false);
  const [privacyOpen, setPrivacyOpen] = useState(false);
  const [legalOpen, setLegalOpen] = useState(false);
  const [doc, setDoc] = useState<string | null>(null);
  const [email, setEmail] = useState("");
  const [body, setBody] = useState("");
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);
  const [err, setErr] = useState("");

  async function send() {
    setErr("");
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email.trim()) || !body.trim()) { setErr(t("Add your email and a message")); return; }
    setSending(true);
    const { error } = await supabase.from("guest_support").insert({ email: email.trim(), body: body.trim().slice(0, 2000) });
    setSending(false);
    if (error) { setErr(t("Couldn't send. Please try again.")); return; }
    setSent(true);
    setBody("");
  }

  const chev = <span className="dayrow__chev"><ChevronRight size={16} /></span>;
  const row = (Icon: typeof Home, label: string, onClick: () => void) => (
    <div className="setrow setrow--tap" onClick={onClick}>
      <div className="setrow__main"><span className="setrow__ic"><Icon size={17} /></span><span className="setrow__label">{label}</span></div>
      {chev}
    </div>
  );
  const sheet = (title: string, onClose: () => void, children: ReactNode) => (
    <div className="modal__backdrop" onClick={onClose}>
      <div className="modal tall" onClick={(e) => e.stopPropagation()}>
        <div className="between" style={{ marginBottom: 14 }}>
          <b style={{ fontSize: 16 }}>{title}</b>
          <button className="iconbtn" onClick={onClose} aria-label={t("Close")}><X size={16} /></button>
        </div>
        {children}
      </div>
    </div>
  );

  return (
    <div className="pad gacc">
      <div className="acct-hero">
        <Mascot mood="wave" size={72} />
        <div className="acct-hero__name">{t("Hi there")}</div>
        <div className="acct-hero__email">{t("You're looking around as a guest")}</div>
        <div className="gacc__btns">
          <button className="btn" onClick={() => requireAccount("properties")}>{t("Create account")}</button>
          <button className="btn secondary" onClick={() => requireAccount("signin")}>{t("Sign in")}</button>
        </div>
      </div>

      <div className="card setgroup acct-grp" data-tour="account-menu">
        {row(Home, t("My properties"), () => requireAccount("properties"))}
        {monetisationEnabled() && row(CreditCard, t("Cards"), () => requireAccount("cards"))}
        {row(ClipboardList, t("Booking history"), () => requireAccount("properties"))}
        {row(Bell, t("Notifications"), () => requireAccount("properties"))}
        {row(Settings, t("Settings"), () => setSettingsOpen(true))}
        {row(MessageCircle, t("Chat with support"), () => setSupportOpen(true))}
        {row(ShieldCheck, t("Privacy"), () => setPrivacyOpen(true))}
      </div>

      {settingsOpen && <SettingsSheet onClose={() => setSettingsOpen(false)} />}

      {supportOpen && sheet(t("Chat with support"), () => setSupportOpen(false), (
        <div className="gacc__support">
          {sent ? (
            <div className="gacc__sent"><Mail size={16} />{t("We'll reply by email")}</div>
          ) : (
            <>
              <input className="input" type="email" inputMode="email" autoComplete="email" placeholder={t("Your email")} value={email} maxLength={200} onChange={(e) => setEmail(e.target.value)} />
              <textarea className="input" rows={3} maxLength={2000} placeholder={t("Message")} value={body} onChange={(e) => setBody(e.target.value)} />
              {err && <div className="loginerr">{err}</div>}
              <button className="btn" disabled={sending} onClick={send}>{t("Send")}</button>
            </>
          )}
        </div>
      ))}

      {privacyOpen && sheet(t("Privacy"), () => setPrivacyOpen(false), (
        <div className="card setgroup">
          {row(Scale, t("Legal & policies"), () => setLegalOpen(true))}
        </div>
      ))}

      {legalOpen && sheet(t("Legal & policies"), () => setLegalOpen(false), (
        <div className="card" style={{ padding: 0, overflow: "hidden" }}>
          {LEGAL_DOCS.map((d, i) => (
            <button key={d.id} className="legalrow" onClick={() => setDoc(d.id)}
              style={{ borderTop: i === 0 ? "none" : "1px solid var(--border)" }}>
              <span className="legalrow__txt"><b>{t(d.title)}</b></span>
              <span className="tiny muted">{t("View")} <ChevronRight size={12} style={{ verticalAlign: "-2px" }} /></span>
            </button>
          ))}
        </div>
      ))}

      {doc && <LegalDocModal docId={doc} onClose={() => setDoc(null)} />}
    </div>
  );
}
```

Notes:
- Check `.gacc__support` CSS in `theme.css`: it was styled as an inline block inside a setgroup (likely padding / border-top). Inside the modal it should be a plain column with `gap`. If it has a `border-top` or setrow-specific padding, adjust that one rule so the form looks right in the sheet. Remove `.setrow--sub` CSS only if grep shows no other user.
- `LegalDocModal` stacks on top of the Legal sheet; confirm its z-order is above `.modal__backdrop` (it is used the same way from member Account at ~2085, so it should be).

- [ ] **Step 2: Verify**

Run: `npx tsc -b` → clean.
Grep `i18n-el.ts` for `"View":`, `"Notifications":`, `"Booking history":`, `"Chat with support":`, `"Privacy":`, `"Settings":`, `"Legal & policies":` — all must exist (they are used by member Account). Add any missing.

- [ ] **Step 3: Commit**

```bash
git add src/screens/customer/GuestAccount.tsx
git commit -m "feat(guest): account sheet mirrors the member account"
git push
```

(Add `src/theme.css` / `src/data/i18n-el.ts` to `git add` only if Step 1/2 touched them.)

---

### Task 7: Hop-and-wave on "Continue as guest"

**Files:**
- Modify: `src/screens/Login.tsx`
- Modify: `src/theme.css` (sx section, ~5124)

Timing note (deviation from spec, same feel): when `continueAsGuest()` runs, App swaps `<Login>` for the Shell, so Login unmounts at that instant. The whole animation therefore finishes at 1000 ms and the call happens at 1000 ms (spec said 1.2 s with the call at 1.0 s; the last 200 ms would never render).

- [ ] **Step 1: Login state + handler.** Line 1:

```ts
import { useEffect, useRef, useState, type ReactNode } from "react";
```

Inside the component, next to the other `useState`s:

```ts
  const [leaving, setLeaving] = useState(false);
  const buddyRef = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!leaving) return;
    const id = setTimeout(continueAsGuest, 1000);
    return () => clearTimeout(id);
  }, [leaving]); // eslint-disable-line react-hooks/exhaustive-deps

  function enterAsGuest() {
    if (leaving) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) { continueAsGuest(); return; }
    const el = buddyRef.current;
    if (el) {
      const b = el.getBoundingClientRect();
      const phone = document.querySelector(".phone")?.getBoundingClientRect();
      const box = phone ?? { left: 0, top: 0, width: window.innerWidth, height: window.innerHeight };
      el.style.setProperty("--hop-x", `${box.left + box.width / 2 - (b.left + b.width / 2)}px`);
      el.style.setProperty("--hop-y", `${box.top + box.height / 2 - (b.top + b.height / 2)}px`);
    }
    setLeaving(true);
  }
```

- [ ] **Step 2: Wire it up.**

Guest button (~328):

```tsx
          <button type="button" className="btn secondary sx__guest" disabled={leaving} onClick={enterAsGuest}>{t("Continue as guest")}</button>
```

Root (~417):

```tsx
    <div className={"screen sx sx--" + view + (authing ? " sx--out" : "") + (leaving ? " sx--leaving" : "")}>
```

Buddy (~429):

```tsx
        <span ref={buddyRef} className={"sx__buddy" + (leaving ? " sx__buddy--hop" : "")} aria-hidden="true"><Mascot mood={leaving ? "happy" : view === "reset" ? "worried" : "wave"} size={78} shadow={false} /></span>
```

- [ ] **Step 3: CSS.** In `src/theme.css`, directly after the `@keyframes sxReveal …` line (~5123) and before the reduced-motion `@media` line, add:

```css
/* guest entry: the sheet fades, the buddy hops to the centre, waves twice and shrinks away */
.sx--leaving .sx__swap, .sx--leaving .sx__hero { opacity: 0; transition: opacity .35s ease; pointer-events: none; }
.sx__buddy--hop { transform-origin: 50% 100%; animation: sxHop 1s linear both; }
.sx__buddy--hop .msc__arm { animation: splashWave .4s ease-in-out .44s 2 both; }
@keyframes sxHop {
  0%   { transform: none; opacity: 1; animation-timing-function: ease-out; }
  8%   { transform: scale(1.14, .84); animation-timing-function: cubic-bezier(.3, .6, .5, 1); }
  26%  { transform: translate(calc(var(--hop-x) * .6), calc(var(--hop-y) * .6 - 60px)) scale(.9, 1.12); animation-timing-function: cubic-bezier(.5, 0, .8, .6); }
  40%  { transform: translate(var(--hop-x), var(--hop-y)) scale(1.5, 1.05); animation-timing-function: var(--ease-spring); }
  48%  { transform: translate(var(--hop-x), var(--hop-y)) scale(1.35); }
  84%  { transform: translate(var(--hop-x), var(--hop-y)) scale(1.35); opacity: 1; animation-timing-function: ease-in; }
  100% { transform: translate(var(--hop-x), calc(var(--hop-y) + 36px)) scale(.6); opacity: 0; }
}
```

`.sx__buddy--hop` must come after `.sx__buddy` (~5045) so its `animation` wins (equal specificity). The buddy lives in `.sx__wrap`, which is NOT faded (only `.sx__swap` and `.sx__hero` are), so it stays visible on the dark background.

Extend the reduced-motion rule (~5124) selector list with `.sx__buddy--hop, .sx__buddy--hop .msc__arm`:

```css
@media (prefers-reduced-motion: reduce) { .sx__wrap, .sx__buddy, .sx__hero, .sx__reveal, .sx__swap > .sx__sheet > *, .sx__buddy--hop, .sx__buddy--hop .msc__arm { animation: none; } .sx__lang-track i { transition: none; } }
```

- [ ] **Step 4: Verify**

Run: `npx tsc -b` → clean.
Visual check with system Chrome (playwright-core, `executablePath: "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe"`, viewport 360x780) against `npm run dev` on localhost:5173: click "Continue as guest", screenshot at ~150 ms, ~450 ms, ~700 ms, ~950 ms, then after 1.3 s confirm Book is shown. Check the buddy lands near the centre, waves, and fades; the form is gone by ~350 ms. Use a temp script outside the repo and delete it afterwards.

- [ ] **Step 5: Commit**

```bash
git add src/screens/Login.tsx src/theme.css
git commit -m "feat(guest): hop-and-wave mascot when continuing as guest"
git push
```

---

### Task 8: e2e

**Files:**
- Modify: `e2e/guest.spec.ts`

- [ ] **Step 1: Helpers.** Replace `enterGuest` and `openCleanerList` with:

```ts
async function enterGuest(page: Page) {
  await page.getByRole("button", { name: "Continue as guest" }).click();
  // allows for the ~1s hop-and-wave before the Book screen mounts
  await expect(page.locator(".bk-where--guest")).toBeVisible();
}

async function pickTown(page: Page, town: string) {
  await page.locator(".bk-where--guest").click();
  const sheet = page.locator(".modal", { hasText: "Where do you need cleaning?" });
  await sheet.getByRole("button", { name: town, exact: true }).click();
  await expect(sheet).toHaveCount(0);
}

async function openCleanerList(page: Page, town = "Limassol") {
  await pickTown(page, town);
  await page.getByRole("button", { name: "Browse cleaners & rates" }).click();
  await expect(page.locator(".clcard").first()).toBeVisible();
}
```

If live data has no Limassol cleaners, change the default to a town that has some (see the counts printed by the filter test below).

- [ ] **Step 2: Update existing tests.**
  - "guest lands on Book…": rename to `"guest lands on Book with the town card"`; body:
    ```ts
    await enterGuest(page);
    await expect(page.locator(".bk-where--guest").getByText("Choose your town")).toBeVisible();
    ```
  - "guest mode survives reload": replace `page.getByText("Added at booking")` with `page.locator(".bk-where--guest")`.
  - "guest account sheet hides member-only rows": replace the `Saved cleaners` line with
    ```ts
    await expect(page.getByText("Saved cleaners")).toHaveCount(0);
    await expect(page.locator(".acct-grp .setrow", { hasText: "Booking history" })).toBeVisible();
    ```
  - "My properties opens the sign-up overlay": last line → `await expect(page.locator(".bk-where--guest")).toBeVisible();`
  - "guest favourite…": after `page.reload()` replace the "Added at booking" wait with `await expect(page.locator(".bk-where--guest")).toBeVisible();`, and the second `openCleanerList(page)` becomes:
    ```ts
    await page.getByRole("button", { name: "Browse cleaners & rates" }).click();
    await expect(page.locator(".clcard").first()).toBeVisible();
    ```
    (the town already persisted, so the sheet does not open).
  - "guest browsing never requests member-only tables": after the existing top-level key loop add:
    ```ts
    const profileKeys = ["photoUrl", "rateWeekday", "rateWeekend", "bio", "languages", "daySchedule", "workDays", "workStart", "workEnd", "timeOff", "instantBook", "serviceCities"];
    for (const row of rows) expect(Object.keys((row.agent_profile ?? {}) as object).filter((k) => !profileKeys.includes(k))).toEqual([]);
    ```
  - "signing in from a held pick…": the seeded `s.guestData` gains `city: ""`.

- [ ] **Step 3: New tests** (append):

```ts
test("Search with no town opens the town sheet; the pick survives reload", async ({ page }) => {
  await enterGuest(page);
  await page.getByRole("button", { name: "Browse cleaners & rates" }).click();
  const sheet = page.locator(".modal", { hasText: "Where do you need cleaning?" });
  await expect(sheet).toBeVisible();
  await expect(page).not.toHaveURL(/#\/cleaners/);
  await sheet.getByRole("button", { name: "Paphos", exact: true }).click();
  await expect(sheet).toHaveCount(0);
  await expect(page.locator(".bk-where--guest")).toContainText("Paphos");
  await page.reload();
  await expect(page.locator(".bk-where--guest")).toContainText("Paphos");
});

test("the list only shows cleaners serving the picked town", async ({ page }) => {
  const agents = page.waitForResponse((r) => /\/rest\/v1\/guest_agents\b/.test(r.url()) && r.request().method() === "GET");
  await enterGuest(page);
  const rows = (await (await agents).json()) as { name: string; agent_profile: { serviceCities?: string[] } }[];
  const counts = new Map<string, number>();
  for (const r of rows) for (const c of r.agent_profile?.serviceCities ?? []) counts.set(c, (counts.get(c) ?? 0) + 1);
  // the town with the fewest cleaners is the one most likely to prove the filter hides someone
  const town = [...counts.entries()].sort((a, b) => a[1] - b[1])[0][0];
  const expected = rows.filter((r) => r.agent_profile?.serviceCities?.includes(town)).map((r) => r.name.trim()).sort();
  await openCleanerList(page, town);
  await expect(page.locator(".clcard")).toHaveCount(expected.length);
  const shown = (await page.locator(".clcard__nm").allInnerTexts()).map((s) => s.trim()).sort();
  expect(shown).toEqual(expected);
});

test("guest Settings sheet switches language", async ({ page }) => {
  await enterGuest(page);
  await page.getByRole("button", { name: "Account", exact: true }).click();
  await page.locator(".setrow", { hasText: "Settings" }).click();
  const settings = page.locator(".modal", { hasText: "Appearance" });
  await expect(settings.locator(".label", { hasText: "Feel" })).toBeVisible();
  await settings.getByRole("button", { name: "Ελληνικά" }).click();
  await expect(page.getByText(/Εμφάνιση|Ρυθμίσεις/).first()).toBeVisible();
});

test("guest account rows open support, privacy and the gate", async ({ page }) => {
  await enterGuest(page);
  const account = page.getByRole("button", { name: "Account", exact: true });
  await account.click();
  await page.locator(".acct-grp .setrow", { hasText: "Chat with support" }).click();
  await expect(page.locator(".modal").getByPlaceholder("Your email")).toBeVisible();

  await page.reload();
  await account.click();
  await page.locator(".acct-grp .setrow", { hasText: "Privacy" }).click();
  const privacy = page.locator(".modal").filter({ has: page.locator("b", { hasText: /^Privacy$/ }) });
  await expect(privacy.getByText("Delete account")).toHaveCount(0);
  await privacy.locator(".setrow", { hasText: "Legal & policies" }).click();
  await expect(page.locator(".legalrow").first()).toBeVisible();

  await page.reload();
  await account.click();
  await page.locator(".acct-grp .setrow", { hasText: "Booking history" }).click();
  await expect(page.locator(".guestgate").getByRole("heading", { name: "Create your account" })).toBeVisible();
});
```

If the filter test finds `expected.length === rows.length` (every cleaner serves that town), it still passes but proves nothing; note that in the report.

- [ ] **Step 4: Run guest e2e**

Run: `E2E_ENV_FILE=~/.claude/secrets/cinderella_e2e.env NODE_OPTIONS=--use-system-ca npx playwright test e2e/guest.spec.ts`
Expected: all pass (11 tests).

- [ ] **Step 5: Member regression**

Run: `E2E_ENV_FILE=~/.claude/secrets/cinderella_e2e.env NODE_OPTIONS=--use-system-ca npx playwright test e2e/booking.spec.ts e2e/engagement.spec.ts e2e/feel.spec.ts`
Expected: all pass.

- [ ] **Step 6: Commit**

```bash
git add e2e/guest.spec.ts
git commit -m "test(guest): town picker, account rows, service-area filter"
git push
```

---

### Task 9: Visual check + docs

- [ ] **Step 1: Screenshots** at 360x780 with system Chrome (playwright-core), EN and EL (`localStorage cind-lang`), dev server on localhost:5173:
  1. guest Book, no town;
  2. town sheet open;
  3. guest Book with "Limassol";
  4. guest Account;
  5. guest Settings sheet;
  6. member Settings sheet (demo login "Continue with Google"), to confirm it is unchanged.
  Check: no truncation, Greek fits, chevron chip aligns, no emojis. Temp script outside the repo; delete it and the screenshots after.

- [ ] **Step 2: Live check** after Vercel deploys (https://cinderella-mvp.vercel.app): guest flow, town pick, filtered list, account rows, no requests to `public_agents|reviews|users`, no console errors.

- [ ] **Step 3: Docs.** Update the Obsidian vault `projects/Cinderella.md` (what shipped, commits, the view change), the handoff `docs/handoffs/2026-12-19-guest-mode-finish.md` (short "Polish shipped" note) and memory `project_cinderella_app.md` (one line). Commit and push the handoff.
