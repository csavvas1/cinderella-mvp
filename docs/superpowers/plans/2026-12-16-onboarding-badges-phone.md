# Onboarding: auto tour, profile badges, real phone check — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** New customers go from sign-up to "ready to book" without the Getting started card. The tour opens once by itself and hands off to the Book screen "Add a property" row. Anything outstanding shows as a red count on the profile icon, with matching row badges in the profile sheet. Phones are checked with real numbering rules everywhere.

**Architecture:** A pure helper, `src/lib/phone.ts` (libphonenumber-js mobile metadata), is the only place phone rules live. A small UI module, `src/components/PhoneInput.tsx`, adds the country button, the searchable country sheet and translated error text. The store derives `todoProperty`, `todoPhone` and `accountTodo`. AppBar and Account only read them. `Book.tsx` owns the tour auto-start (localStorage flag plus DOM overlay check) and the row needs-action state. `AppTour` gets an optional `onAddHome` prop that swaps the last stop for the hand-off stop.

**Tech Stack:** React 18 + TypeScript + Vite, libphonenumber-js, Playwright (system Chrome) for verification. No unit-test runner in the repo: `phone.ts` is checked with Node 22 type stripping.

**Spec:** `docs/superpowers/specs/2026-12-16-onboarding-badges-phone-design.md`

**Repo:** `C:\Users\schrysostomou\Desktop\App\cinderella-mvp`. Push to `main` auto-deploys to Vercel. Vercel installs with **pnpm frozen-lockfile**, so `pnpm-lock.yaml` must contain every new dependency.

**Repo rules (must follow):**
- Stage only files you touched, by name. Never `git add -A` / `git add .`.
- Never stage: `dev-dist/`, `tsconfig.tsbuildinfo`, `LinkedCardPicker.tsx`, `PaymentPicker.tsx`, `AddCardSheet.tsx`, `src/types.ts`, `src/data/seed.ts`, `src/lib/profile.ts`, `supabase/cards_display.sql`, `_t.mjs`.
- `src/screens/customer/CleanerDetail.tsx` is normally never-stage. Task 4c edits it; stage it only if the user has confirmed (see the hand-off note at the end).
- `src/App.tsx` is not touched by this plan.
- No emojis anywhere. Icons come from `lucide-react`.
- All user-facing strings go through `t()`. Greek goes in `src/data/i18n-el.ts`, added just before the final `};`. Never add a key that already exists (TS errors on duplicate keys). `"Later"`, `"Search"`, `"Country"`, `"Edit"`, `"Save"` and `"Close"` already exist.
- No `--no-verify`. Delete temp files when done.
- Type-check after every task: `npx tsc --noEmit -p .` must print nothing.

---

## File map

| File | Change |
|---|---|
| `package.json`, `package-lock.json`, `pnpm-lock.yaml` | add `libphonenumber-js` |
| `src/lib/phone.ts` | **new**: `validatePhone`, `formatPhone`, `callingCode`, `COUNTRIES`, `CountryCode` |
| `src/components/PhoneInput.tsx` | **new**: `PhoneInput` (default), `CountrySheet`, `phoneError`, `countryName` |
| `src/theme.css` | phone input + country sheet CSS, sign-up country button, Book row needs-action, hero badge; delete SetupGuide CSS |
| `src/screens/Login.tsx` | country button + validation + E.164 save |
| `src/screens/customer/Book.tsx` | phone sheet, remove SetupGuide, tour auto-start, row needs-action + `data-tour` |
| `src/components/DetailsModal.tsx` | PhoneInput + validation, formatted display |
| `src/components/StaffOnboarding.tsx` | PhoneInput + validation |
| `src/lib/team.ts`, `src/screens/business/Team.tsx` | validation (demo) + PhoneInput in the invite sheet |
| `src/components/BecomeCleaner.tsx` | PhoneInput + validation |
| `src/screens/customer/CleanerDetail.tsx` | phone gate + sheet (needs user OK to stage) |
| `src/context/AppStore.tsx` | `todoProperty`, `todoPhone`, `accountTodo` |
| `src/components/AppBar.tsx` | badge uses `accountTodo` |
| `src/screens/customer/Account.tsx` | properties badge, phonebanner condition/text, Edit profile badge |
| `src/components/AppTour.tsx` | `onAddHome` prop, hand-off stop, new account body |
| `src/components/SetupGuide.tsx` | **delete** |
| `src/data/i18n-el.ts` | add new strings, remove SetupGuide-only strings |

---

### Task 1: libphonenumber-js + `src/lib/phone.ts`

**Files:**
- Modify: `package.json`, `package-lock.json`, `pnpm-lock.yaml`
- Create: `src/lib/phone.ts`

- [ ] **Step 1: Install the dependency and sync the pnpm lockfile**

Run (bash, repo root):
```bash
npm install libphonenumber-js
npx -y pnpm@9 install --lockfile-only
grep -c "libphonenumber-js" pnpm-lock.yaml package.json
```
Expected: both counts ≥ 1. If either install fails on the network, **stop and report to the user**. Do not hand-roll phone rules.

- [ ] **Step 2: Write the check command first (it fails because the file does not exist)**

Run:
```bash
node --experimental-strip-types --no-warnings -e "
import('./src/lib/phone.ts').then(({ validatePhone: v, formatPhone, COUNTRIES }) => {
  const cases = [
    ['99654321', 'CY', true],
    ['22123456', 'CY', 'invalid'],
    ['11111111', 'CY', 'fake'],
    ['12345678', 'CY', 'fake'],
    ['98765432', 'CY', 'fake'],
    ['+447700900123', 'CY', 'fake'],
    ['+306912345678', 'CY', true],
    ['99123456', 'CY', true],
    ['+357 99 000000', 'CY', true],
    ['0035799123456', 'CY', true],
    ['6912345678', 'GR', true],
    ['', 'CY', 'invalid'],
  ];
  let bad = 0;
  for (const [raw, cc, want] of cases) {
    const r = v(raw, cc);
    const got = r.ok ? true : r.reason;
    if (got !== want) { bad++; console.log('FAIL', JSON.stringify(raw), cc, 'want', want, 'got', got); }
  }
  console.log('e164', v('99123456').e164, 'fmt', formatPhone('+35799123456'));
  console.log('top3', COUNTRIES.slice(0, 3).map((c) => c.code + '+' + c.dial).join(' '), 'total', COUNTRIES.length);
  console.log(bad ? bad + ' failed' : 'ALL OK');
});
"
```
Expected now: an error like `Cannot find module ... src/lib/phone.ts`.

- [ ] **Step 3: Create `src/lib/phone.ts`**

```ts
import { getCountries, getCountryCallingCode, parsePhoneNumberFromString, type CountryCode } from "libphonenumber-js/mobile";

export type { CountryCode };
export type PhoneCheck = { ok: true; e164: string } | { ok: false; reason: "invalid" | "fake" };
export type Country = { code: CountryCode; dial: string; name: string };

function looksFake(nn: string, dial: string): boolean {
  if (/^(\d)\1+$/.test(nn)) return true;
  if (nn.length >= 6) {
    let up = true, down = true;
    for (let i = 1; i < nn.length; i++) {
      const step = (Number(nn[i]) - Number(nn[i - 1]) + 10) % 10;
      if (step !== 1) up = false;
      if (step !== 9) down = false;
    }
    if (up || down) return true;
  }
  // Ofcom's range reserved for TV and film
  return dial === "44" && /^7700900\d{3}$/.test(nn);
}

export function validatePhone(raw: string, country: CountryCode = "CY"): PhoneCheck {
  const s = raw.trim().replace(/^00/, "+");
  const digits = s.replace(/\D/g, "");
  if (!digits) return { ok: false, reason: "invalid" };
  const p = parsePhoneNumberFromString(s, country);
  const nn = p ? String(p.nationalNumber) : digits;
  if (looksFake(nn, p ? String(p.countryCallingCode) : getCountryCallingCode(country))) return { ok: false, reason: "fake" };
  if (!p || !p.isValid()) return { ok: false, reason: "invalid" };
  const type = p.getType();
  if (type !== "MOBILE" && type !== "FIXED_LINE_OR_MOBILE") return { ok: false, reason: "invalid" };
  return { ok: true, e164: p.number };
}

export function formatPhone(e164: string): string {
  return parsePhoneNumberFromString(e164, "CY")?.formatInternational() ?? e164;
}

export const callingCode = (c: CountryCode): string => getCountryCallingCode(c);

const regionName = (() => {
  try {
    const dn = new Intl.DisplayNames(["en"], { type: "region" });
    return (c: string) => dn.of(c) ?? c;
  } catch {
    return (c: string) => c;
  }
})();

const TOP: CountryCode[] = ["CY", "GR", "GB"];
const ALL: Country[] = getCountries().map((code) => ({ code, dial: getCountryCallingCode(code), name: regionName(code) }));

export const COUNTRIES: Country[] = [
  ...TOP.map((c) => ALL.find((x) => x.code === c)!),
  ...ALL.filter((x) => !TOP.includes(x.code)).sort((a, b) => a.name.localeCompare(b.name)),
];
```

- [ ] **Step 4: Run the check from Step 2 again**

Expected output ends with:
```
e164 +35799123456 fmt +357 99 123456
top3 CY+357 GR+30 GB+44 total <about 240>
ALL OK
```
If a case fails, fix `phone.ts` (not the test table). One exception: `+447700900123` must be `fake`. If libphonenumber parses it with no calling code, check that `p` is non-null for `+44` input before you change any logic.

- [ ] **Step 5: Type-check**

Run: `npx tsc --noEmit -p .`
Expected: no output.

- [ ] **Step 6: Commit + push**

```bash
git add package.json package-lock.json pnpm-lock.yaml src/lib/phone.ts
git commit -m "feat: phone validation helper (libphonenumber-js mobile rules + fake-number check)"
git push
```

---

### Task 2: `PhoneInput` + country sheet + CSS + i18n

**Files:**
- Create: `src/components/PhoneInput.tsx`
- Modify: `src/theme.css` (after `.phonefield .input` at ~line 4419)
- Modify: `src/data/i18n-el.ts` (before the final `};`)

- [ ] **Step 1: Create `src/components/PhoneInput.tsx`**

```tsx
import { useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { ChevronDown, Search, X } from "lucide-react";
import { COUNTRIES, callingCode, validatePhone, type CountryCode } from "../lib/phone";
import { t } from "../lib/i18n";

export function countryName(code: CountryCode): string {
  const c = COUNTRIES.find((x) => x.code === code);
  return c ? t(c.name) : code;
}

export function phoneError(raw: string, country: CountryCode): string {
  const r = validatePhone(raw, country);
  if (r.ok) return "";
  return r.reason === "fake"
    ? t("This number doesn't look real. Enter your own mobile.")
    : t("Enter a valid mobile number for {country}.", { country: countryName(country) });
}

export function CountrySheet({ value, onPick, onClose }: { value: CountryCode; onPick: (c: CountryCode) => void; onClose: () => void }) {
  const [q, setQ] = useState("");
  const list = useMemo(() => {
    const s = q.trim().toLowerCase().replace(/^\+/, "");
    if (!s) return COUNTRIES;
    return COUNTRIES.filter((c) =>
      t(c.name).toLowerCase().includes(s) || c.name.toLowerCase().includes(s) || c.code.toLowerCase() === s || c.dial.startsWith(s));
  }, [q]);
  return createPortal(
    <div className="modal__backdrop" onClick={(e) => { e.stopPropagation(); onClose(); }}>
      <div className="modal ccsheet" role="dialog" aria-label={t("Country code")} onClick={(e) => e.stopPropagation()}>
        <div className="between" style={{ marginBottom: 10 }}>
          <b style={{ fontSize: 16 }}>{t("Country code")}</b>
          <button type="button" className="iconbtn" onClick={onClose} aria-label={t("Close")}><X size={16} /></button>
        </div>
        <div className="phonefield">
          <Search size={16} className="phonefield__ic" />
          <input className="input" autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("Search country")} />
        </div>
        <div className="ccsheet__list">
          {list.map((c) => (
            <button key={c.code} type="button" className={"ccsheet__row" + (c.code === value ? " on" : "")}
              onClick={() => { onPick(c.code); onClose(); }}>
              <span>{t(c.name)}</span><b>+{c.dial}</b>
            </button>
          ))}
        </div>
      </div>
    </div>,
    document.querySelector(".phone") ?? document.body,
  );
}

export default function PhoneInput({ id, value, onChange, country, onCountry, autoFocus, bad }: {
  id?: string;
  value: string;
  onChange: (v: string) => void;
  country: CountryCode;
  onCountry: (c: CountryCode) => void;
  autoFocus?: boolean;
  bad?: boolean;
}) {
  const [picking, setPicking] = useState(false);
  return (
    <div className={"phonein" + (bad ? " bad" : "")}>
      <button type="button" className="phonein__cc" onClick={() => setPicking(true)} aria-label={t("Country code")}>
        {country} +{callingCode(country)} <ChevronDown size={13} strokeWidth={2.4} />
      </button>
      <input id={id} className="input" type="tel" inputMode="tel" autoComplete="tel" autoFocus={autoFocus}
        value={value} onChange={(e) => onChange(e.target.value)} />
      {picking && <CountrySheet value={country} onPick={onCountry} onClose={() => setPicking(false)} />}
    </div>
  );
}
```

- [ ] **Step 2: Add CSS** right after the `.phonefield .input { padding-left: 38px; }` line in `src/theme.css`:

```css
.phonein { display: flex; gap: 8px; align-items: stretch; }
.phonein .input { flex: 1; min-width: 0; }
.phonein__cc {
  flex: none; display: inline-flex; align-items: center; gap: 4px; padding: 0 10px; border-radius: 12px;
  border: 1.5px solid var(--border); background: var(--card); color: var(--text);
  font: inherit; font-size: 14px; font-weight: 700; cursor: pointer; white-space: nowrap;
}
.phonein.bad .input, .phonein.bad .phonein__cc { border-color: var(--red); }
.ccsheet__list { margin-top: 10px; max-height: 50vh; overflow-y: auto; }
.ccsheet__row {
  display: flex; justify-content: space-between; gap: 10px; width: 100%; padding: 11px 4px;
  border: 0; border-bottom: 1px solid var(--border); background: none; color: inherit;
  font: inherit; font-size: 14.5px; text-align: left; cursor: pointer;
}
.ccsheet__row b { color: var(--muted); font-weight: 700; }
.ccsheet__row.on, .ccsheet__row.on b { color: var(--indigo-ink); font-weight: 800; }
```

- [ ] **Step 3: Add Greek strings** before the final `};` of `src/data/i18n-el.ts`:

```ts
  "Country code": "Κωδικός χώρας",
  "Search country": "Αναζήτηση χώρας",
  "Cyprus": "Κύπρος",
  "Greece": "Ελλάδα",
  "United Kingdom": "Ηνωμένο Βασίλειο",
  "Enter a valid mobile number for {country}.": "Εισαγάγετε έναν έγκυρο αριθμό κινητού για {country}.",
  "This number doesn't look real. Enter your own mobile.": "Αυτός ο αριθμός δεν φαίνεται πραγματικός. Εισαγάγετε το δικό σας κινητό.",
```
First check that none already exist: `grep -nE '"(Country code|Search country|Cyprus|Greece|United Kingdom)"' src/data/i18n-el.ts`. Skip any that print.

- [ ] **Step 4: Type-check**

Run: `npx tsc --noEmit -p .`. Expected: no output. Unused exports are fine.

- [ ] **Step 5: Commit + push**

```bash
git add src/components/PhoneInput.tsx src/theme.css src/data/i18n-el.ts
git commit -m "feat: phone input with country picker and shared error text"
git push
```

---

### Task 3: Sign-up uses country + real phone check

**Files:**
- Modify: `src/screens/Login.tsx` (imports line 1-7, state ~87, validation ~169, submit ~183/187, `toSignUp` ~232, phone field ~344-346)
- Modify: `src/theme.css` (after `.sx__f small` at ~5056)

- [ ] **Step 1: Imports.** After line 7 (`import { lang, setLang, t, useLang, type Lang } from "../lib/i18n";`) add:

```tsx
import { callingCode, validatePhone, type CountryCode } from "../lib/phone";
import { CountrySheet, phoneError } from "../components/PhoneInput";
```

- [ ] **Step 2: State.** Below `const [phone, setPhone] = useState("");` add:

```tsx
  const [country, setCountry] = useState<CountryCode>("CY");
  const [ccOpen, setCcOpen] = useState(false);
```

- [ ] **Step 3: Validation.** Replace:

```tsx
    if (phone.replace(/\D/g, "").length < 8) fieldErr.phone = t("Enter a valid mobile number.");
```
with:
```tsx
    const pe = phoneError(phone, country);
    if (pe) fieldErr.phone = pe;
```

- [ ] **Step 4: Save E.164.** In `submit()`, immediately after the `if (mode === "up") { setTried(true); ... }` block, add:

```tsx
    const pv = validatePhone(phone, country);
    const e164 = pv.ok ? pv.e164 : phone.trim();
```
Then replace `phone.trim()` with `e164` in both calls:
```tsx
    if (demoSignup && mode === "up") { loginDemo("signup", fullName, isBiz ? { companyName: bizName.trim() } : null, e164); return; }
```
```tsx
      ? await signup(email, password, fullName, e164, refCode || undefined, isBiz ? { companyName: bizName } : null)
```

- [ ] **Step 5: Reset.** In `toSignUp`, after `setPhone("");` add `setCountry("CY");`.

- [ ] **Step 6: Field.** Replace the phone `<Fl>` block (lines ~344-346) with:

```tsx
        <div className="sx__phone">
          <button type="button" className={"sx__cc" + (bad("phone") ? " bad" : "")} onClick={() => setCcOpen(true)} aria-label={t("Country code")}>
            {country} +{callingCode(country)}
          </button>
          <Fl id="su-phone" label={t("Mobile number")} bad={bad("phone")} msg={fieldErr.phone}>
            <input id="su-phone" type="tel" inputMode="tel" placeholder=" " autoComplete="tel-national" value={phone} onChange={(e) => setPhone(e.target.value)} />
          </Fl>
        </div>
        {ccOpen && <CountrySheet value={country} onPick={setCountry} onClose={() => setCcOpen(false)} />}
```

- [ ] **Step 7: CSS.** After the `.sx__f small { ... }` line add:

```css
.sx__phone { display: grid; grid-template-columns: auto 1fr; gap: 8px; align-items: start; }
.sx__cc {
  height: 52px; padding: 0 12px; border: 1.5px solid var(--border); border-radius: 14px;
  background: var(--card); color: var(--text); font: inherit; font-size: 15px; font-weight: 700;
  cursor: pointer; white-space: nowrap;
}
.sx__cc.bad { border-color: var(--red); background: rgba(220,38,38,.05); }
```
The button height must match `.sx__box`. In Task 9's screenshot, measure both elements (`el.getBoundingClientRect().height`) and set `.sx__cc` height to the box height if they differ.

- [ ] **Step 8: Type-check.** `npx tsc --noEmit -p .` → no output.

- [ ] **Step 9: Commit + push**

```bash
git add src/screens/Login.tsx src/theme.css
git commit -m "feat: sign-up checks the mobile number against real numbering rules"
git push
```

---

### Task 4a: Book phone sheet + DetailsModal

**Files:**
- Modify: `src/screens/customer/Book.tsx` (imports, state ~48-49, phone sheet ~521-540)
- Modify: `src/components/DetailsModal.tsx`

- [ ] **Step 1: Book imports.** Add after the `PropertySheet` import:

```tsx
import PhoneInput, { phoneError } from "../../components/PhoneInput";
import { validatePhone, type CountryCode } from "../../lib/phone";
```
In the lucide import, remove `Phone` only if nothing else in Book.tsx uses it (`grep -n "<Phone" src/screens/customer/Book.tsx`).

- [ ] **Step 2: Book state.** Below `const [phoneDraft, setPhoneDraft] = useState("");` add:

```tsx
  const [phoneCc, setPhoneCc] = useState<CountryCode>("CY");
  const [phoneErr, setPhoneErr] = useState("");
```

- [ ] **Step 3: Book phone sheet.** Replace the `<div className="phonefield">...</div>` block plus the Save button (lines ~529-536) with:

```tsx
            <PhoneInput value={phoneDraft} onChange={(v) => { setPhoneDraft(v); setPhoneErr(""); }}
              country={phoneCc} onCountry={setPhoneCc} autoFocus bad={!!phoneErr} />
            {phoneErr && <div className="loginerr" style={{ marginTop: 8 }}>{phoneErr}</div>}
            <div style={{ height: 14 }} />
            <button className="btn" disabled={!phoneDraft.trim()}
              onClick={() => {
                const v = validatePhone(phoneDraft, phoneCc);
                if (!v.ok) { setPhoneErr(phoneError(phoneDraft, phoneCc)); return; }
                setUserPhone(v.e164); setPhoneOpen(false);
              }}>{t("Save")}</button>
```
Also clear the error on both existing `setPhoneDraft(""); setPhoneOpen(true);` calls by appending `setPhoneErr("");`.

- [ ] **Step 4: DetailsModal imports + state.** Add:

```tsx
import PhoneInput, { phoneError } from "./PhoneInput";
import { formatPhone, validatePhone, type CountryCode } from "../lib/phone";
```
Below `const [phoneDraft, setPhoneDraft] = useState(phone);` add:
```tsx
  const [phoneCc, setPhoneCc] = useState<CountryCode>("CY");
  const [phoneErr, setPhoneErr] = useState("");
```

- [ ] **Step 5: DetailsModal editor.** Replace lines ~97-103 (the `<input>` plus the button row) with:

```tsx
            <PhoneInput value={phoneDraft} onChange={(v) => { setPhoneDraft(v); setPhoneErr(""); }}
              country={phoneCc} onCountry={setPhoneCc} autoFocus bad={!!phoneErr} />
            {phoneErr && <div className="loginerr" style={{ marginTop: 8 }}>{phoneErr}</div>}
            <div className="row" style={{ gap: 8, marginTop: 10 }}>
              <button className="btn sm secondary grow" onClick={() => { setPhoneDraft(phone); setPhoneErr(""); setEditing(null); }}>{t("Cancel")}</button>
              <button className="btn sm grow" disabled={!phoneDraft || phoneDraft === phone}
                style={{ opacity: (!phoneDraft || phoneDraft === phone) ? 0.5 : 1 }}
                onClick={() => {
                  const v = validatePhone(phoneDraft, phoneCc);
                  if (!v.ok) { setPhoneErr(phoneError(phoneDraft, phoneCc)); return; }
                  onSavePhone(v.e164); setEditing(null);
                }}>{t("Save")}</button>
            </div>
```
Replace the display row:
```tsx
          <DetailRow label={t("Phone")} value={phone ? formatPhone(phone) : t("Not set")} onEdit={() => { setPhoneDraft(phone); setPhoneErr(""); setEditing("phone"); }} />
```

- [ ] **Step 6: Type-check.** `npx tsc --noEmit -p .` → no output.

- [ ] **Step 7: Commit + push**

```bash
git add src/screens/customer/Book.tsx src/components/DetailsModal.tsx
git commit -m "feat: country picker and real phone check on Book and My details"
git push
```

### Task 4b: StaffOnboarding, team invite, BecomeCleaner

**Files:**
- Modify: `src/components/StaffOnboarding.tsx` (line 33, 46, 72-85, 109-111)
- Modify: `src/lib/team.ts` (line 84)
- Modify: `src/screens/business/Team.tsx` (`AddStaffSheet`, lines 73-122)
- Modify: `src/components/BecomeCleaner.tsx`

- [ ] **Step 1: StaffOnboarding.** Add imports:

```tsx
import PhoneInput, { phoneError } from "./PhoneInput";
import { validatePhone, type CountryCode } from "../lib/phone";
```
Replace line 33 with:
```tsx
const phoneOk = (p: string, cc: CountryCode = "CY") => validatePhone(p, cc).ok;
```
Below `const [phone, setPhone] = useState(userPhone);` add `const [phoneCc, setPhoneCc] = useState<CountryCode>("CY");`.
In `missing`, change `!phoneOk(phone) &&` to `!phoneOk(phone, phoneCc) &&`.
In `finish()`, replace `setUserPhone(phone.trim());` with:
```tsx
    const v = validatePhone(phone, phoneCc);
    if (!v.ok) return;
    setUserPhone(v.e164);
```
Replace the `<input id="sob-phone" ... />` (lines 110-111) with:
```tsx
          <PhoneInput id="sob-phone" value={phone} onChange={setPhone} country={phoneCc} onCountry={setPhoneCc}
            bad={phone.replace(/\D/g, "").length >= 8 && !phoneOk(phone, phoneCc)} />
          {phone.replace(/\D/g, "").length >= 8 && !phoneOk(phone, phoneCc) && (
            <div className="loginerr" style={{ marginTop: 8 }}>{phoneError(phone, phoneCc)}</div>
          )}
```

- [ ] **Step 2: team.ts.** Add `import { validatePhone } from "./phone";` with the other imports. Replace line 84 with:

```ts
    if (!validatePhone(v.phone).ok) return fail("Enter a valid phone number.");
```

- [ ] **Step 3: Team.tsx `AddStaffSheet`.** Add imports:

```tsx
import PhoneInput, { phoneError } from "../../components/PhoneInput";
import { validatePhone, type CountryCode } from "../../lib/phone";
```
Below `const [phone, setPhone] = useState("");` add `const [phoneCc, setPhoneCc] = useState<CountryCode>("CY");`.
In `send`, replace its first two lines (`setBusy(true); setErr("");` and the `inviteStaff` call) with:
```tsx
    const pv = validatePhone(phone, phoneCc);
    if (!pv.ok) { setErr(phoneError(phone, phoneCc)); return; }
    setBusy(true); setErr("");
    try {
      const r = await inviteStaff(isDemo, { firstName: first, lastName: last, email, phone: pv.e164, role });
```
Keep the rest of the `try/catch`. Replace the phone `<input ... type="tel" ... />` (line 115) with:
```tsx
      <PhoneInput value={phone} onChange={setPhone} country={phoneCc} onCountry={setPhoneCc} />
```

- [ ] **Step 4: BecomeCleaner.** Add imports:

```tsx
import PhoneInput, { phoneError } from "./PhoneInput";
import { validatePhone, type CountryCode } from "../lib/phone";
```
Below `const [phone, setPhone] = useState(userPhone);` add:
```tsx
  const [phoneCc, setPhoneCc] = useState<CountryCode>("CY");
  const [phoneErr, setPhoneErr] = useState("");
```
Change `canContinue` to `const canContinue = !needPhone || !!phone.trim();`.
Replace `if (needPhone) setUserPhone(phone.trim());` in `next()` with:
```tsx
    if (needPhone) {
      const v = validatePhone(phone, phoneCc);
      if (!v.ok) { setPhoneErr(phoneError(phone, phoneCc)); return; }
      setUserPhone(v.e164);
    }
```
Replace the `<input className="input" type="tel" ... placeholder="+357" />` (lines 63-64) with:
```tsx
              <PhoneInput value={phone} onChange={(v) => { setPhone(v); setPhoneErr(""); }} country={phoneCc} onCountry={setPhoneCc} bad={!!phoneErr} />
              {phoneErr && <div className="loginerr" style={{ marginTop: 8 }}>{phoneErr}</div>}
```

- [ ] **Step 5: Type-check.** `npx tsc --noEmit -p .` → no output.

- [ ] **Step 6: Commit + push**

```bash
git add src/components/StaffOnboarding.tsx src/lib/team.ts src/screens/business/Team.tsx src/components/BecomeCleaner.tsx
git commit -m "feat: real phone check for staff onboarding, team invites and cleaner sign-up"
git push
```

### Task 4c: CleanerDetail phone gate + sheet (stage only with user OK)

**Files:**
- Modify: `src/screens/customer/CleanerDetail.tsx` (line 145, sheet 515-534)

- [ ] **Step 1: Imports.** Add:

```tsx
import PhoneInput, { phoneError } from "../../components/PhoneInput";
import { validatePhone, type CountryCode } from "../../lib/phone";
```
Below `const [phoneDraft, setPhoneDraft] = useState("");` (line 53) add:
```tsx
  const [phoneCc, setPhoneCc] = useState<CountryCode>("CY");
  const [phoneErr, setPhoneErr] = useState("");
```

- [ ] **Step 2: Gate.** Line 145 becomes:

```tsx
    if (!validatePhone(userPhone).ok) { setReviewOpen(false); setPhoneDraft(userPhone); setPhoneErr(""); setPhoneOpen(true); return; }
```

- [ ] **Step 3: Sheet.** Replace the `<div className="phonefield">...</div>` plus the Save button (lines 523-530) with:

```tsx
            <PhoneInput value={phoneDraft} onChange={(v) => { setPhoneDraft(v); setPhoneErr(""); }}
              country={phoneCc} onCountry={setPhoneCc} autoFocus bad={!!phoneErr} />
            {phoneErr && <div className="loginerr" style={{ marginTop: 8 }}>{phoneErr}</div>}
            <div style={{ height: 14 }} />
            <button className="btn" disabled={!phoneDraft.trim()}
              onClick={() => {
                const v = validatePhone(phoneDraft, phoneCc);
                if (!v.ok) { setPhoneErr(phoneError(phoneDraft, phoneCc)); return; }
                setUserPhone(v.e164); setPhoneOpen(false); setReviewOpen(true);
              }}>{t("Save")}</button>
```
Remove `Phone` from the lucide import only if `grep -n "<Phone" src/screens/customer/CleanerDetail.tsx` finds nothing else.

- [ ] **Step 4: Type-check.** `npx tsc --noEmit -p .` → no output.

- [ ] **Step 5: Commit + push (only if the user confirmed staging this file)**

```bash
git diff --stat -- src/screens/customer/CleanerDetail.tsx
git add src/screens/customer/CleanerDetail.tsx
git commit -m "feat: real phone check in the booking phone gate"
git push
```
If not confirmed: leave the change uncommitted and report it.

---

### Task 5: Store `accountTodo` + profile icon badge

**Files:**
- Modify: `src/context/AppStore.tsx` (imports ~line 22, type ~546, before `const value` ~2017, value ~3303)
- Modify: `src/components/AppBar.tsx` (line 12, 42)

- [ ] **Step 1: Import.** After `import { resetDemoTeam } from "../lib/team";` add:

```ts
import { validatePhone } from "../lib/phone";
```

- [ ] **Step 2: Type.** Below `supportUnread: number;` (~546) add:

```ts
  todoProperty: number;                 // 1 while a customer has no property
  todoPhone: number;                    // 1 while the phone is missing or fails validatePhone
  accountTodo: number;                  // profile icon count: todoProperty + todoPhone + supportUnread
```

- [ ] **Step 3: Derive.** Immediately above `const value: AppState = {` (~2017) add:

```ts
  const staffAcct = (acct.accountKind ?? "customer") === "staff";
  const supportUnreadN = supportMessages.filter((m) => m.fromAdmin && !m.read).length;
  const todoProperty = !staffAcct && acct.addresses.length === 0 ? 1 : 0;
  const todoPhone = !staffAcct && !validatePhone(acct.phone ?? "").ok ? 1 : 0;
```
Check that `supportMessages` is declared above this point: `grep -n "const \[supportMessages" src/context/AppStore.tsx` should show a line number below 2017.

- [ ] **Step 4: Value.** Replace `supportUnread: supportMessages.filter((m) => m.fromAdmin && !m.read).length,` (~3303) with:

```ts
    supportUnread: supportUnreadN,
    todoProperty,
    todoPhone,
    accountTodo: todoProperty + todoPhone + supportUnreadN,
```

- [ ] **Step 5: AppBar.** In the `useStore()` destructure on line 12, replace `supportUnread,` with `accountTodo,`. Replace line 42 with:

```tsx
          {accountTodo > 0 && !accountOpen && <span className="notifbadge notifbadge--ondark">{accountTodo > 9 ? "9+" : accountTodo}</span>}
```

- [ ] **Step 6: Type-check.** `npx tsc --noEmit -p .` → no output.

- [ ] **Step 7: Commit + push**

```bash
git add src/context/AppStore.tsx src/components/AppBar.tsx
git commit -m "feat: profile icon counts outstanding account actions"
git push
```

---

### Task 6: Badges inside the profile sheet

**Files:**
- Modify: `src/screens/customer/Account.tsx` (destructure ~198, hero chip ~1148, phonebanner ~1154, My properties ~1202)
- Modify: `src/theme.css` (after `.acct-hero__edit:active` ~722)
- Modify: `src/data/i18n-el.ts`

- [ ] **Step 1: Destructure.** On line 198, change `supportUnread, openSupport,` to `supportUnread, todoProperty, todoPhone, openSupport,`.

- [ ] **Step 2: Edit profile chip.** Replace lines 1148-1150 with:

```tsx
          <button type="button" className="acct-hero__edit" onClick={() => setEditProfile(true)}>
            <Pencil size={13} strokeWidth={2.4} /> {t("Edit profile")}
            {todoPhone > 0 && <span className="setrow__badge acct-hero__badge">1</span>}
          </button>
```

- [ ] **Step 3: Phone banner.** Replace lines 1154-1163 with:

```tsx
      {todoPhone > 0 && (
        <div className="phonebanner" onClick={() => setEditProfile(true)}>
          <span className="phonebanner__ic">!</span>
          <span className="phonebanner__t">
            <b>{userPhone.trim() ? t("Check your phone number") : t("Add your phone number")}</b>
            <span>{t("Cleaners need it to reach you on the day of the cleaning.")}</span>
          </span>
          <button type="button" className="phonebanner__btn">{userPhone.trim() ? t("Edit") : t("Add")}</button>
        </div>
      )}
```

- [ ] **Step 4: My properties row.** Inside the row (lines 1203-1209), insert before `<span className="dayrow__chev">`:

```tsx
          {todoProperty > 0 && <span className="setrow__badge">1</span>}
```

- [ ] **Step 5: CSS.** After `.acct-hero__edit:active { opacity: .7; }` add:

```css
.acct-hero__badge { margin-left: 2px; min-width: 18px; height: 18px; padding: 0 5px; font-size: 11px; }
```

- [ ] **Step 6: i18n.** Add before the final `};` (check first with `grep -nF '"Check your phone number"' src/data/i18n-el.ts`):

```ts
  "Check your phone number": "Ελέγξτε τον αριθμό τηλεφώνου σας",
```

- [ ] **Step 7: Type-check.** `npx tsc --noEmit -p .` → no output.

- [ ] **Step 8: Commit + push**

```bash
git add src/screens/customer/Account.tsx src/theme.css src/data/i18n-el.ts
git commit -m "feat: profile sheet badges for missing property and phone"
git push
```

---

### Task 7: Remove the Getting started card (commit, push together with Task 8)

**Files:**
- Modify: `src/screens/customer/Book.tsx` (line 10, lines 312-313)
- Delete: `src/components/SetupGuide.tsx`
- Modify: `src/theme.css` (SetupGuide block ~4885-4964)
- Modify: `src/data/i18n-el.ts`

- [ ] **Step 1: Book.** Delete line 10 (`import SetupGuide from "../../components/SetupGuide";`) and the `<SetupGuide ... />` element (lines 312-313 plus the blank line after it). Keep `whenRef`. It is still the `ref` of the When section.

- [ ] **Step 2: Delete the component.**

```bash
git rm src/components/SetupGuide.tsx
```

- [ ] **Step 3: CSS.** In `src/theme.css`, delete from the line `/* ---------- customer first-run setup guide ---------- */` down to (not including) `/* ---------- app tour (spotlight coach marks) ---------- */`. Then verify:

```bash
grep -nE "\.sg[-_ {.]|\.sg$|sgIn|sg-" src/theme.css
grep -rnE "\"sg[- ]|className=\"sg|sg-" src --include=*.tsx
```
Expected: no output from either. If a `@keyframes` in the deleted range is used elsewhere (grep its name across `src/theme.css`), restore just that keyframe.

- [ ] **Step 4: i18n.** Delete these lines from `src/data/i18n-el.ts` (each key is one line). They were used only by SetupGuide:

```
"20 sec"
"Add home"
"Add your home"
"All set"
"Book your first clean"
"Finish setting up"
"Getting started"
"Hide guide"
"Let's get you ready to book"
"Minimise"
"Optional"
"Pick a date and time below and we'll show you the cleaners who are free."
"Save a card for one-tap booking. The price is only charged after the clean."
"See where your bookings, chats and settings live."
"Skip for now"
"Skip"
"Skipped. You can add one when you book."
"Start tour"
"Step {n}"
"Take a quick tour"
"Welcome, {name}! Let's get you ready"
"Where should we clean? Add the address and a few details so cleaners know the size of the job."
"You're ready to book!"
```
Do NOT remove `"Next"`, `"Add a card"`, `"Add card"`, `"Added"`, `"Done"`. Before deleting each key, confirm it is unused: `grep -rnF '"<key>"' src --include=*.tsx --include=*.ts | grep -v i18n-el.ts` must print nothing.

- [ ] **Step 5: Type-check.** `npx tsc --noEmit -p .` → no output.

- [ ] **Step 6: Commit (no push yet)**

```bash
git add src/screens/customer/Book.tsx src/theme.css src/data/i18n-el.ts
git commit -m "refactor: remove the Getting started card"
```
(`git rm` already staged the deletion.)

---

### Task 8: Tour auto-start, hand-off stop, row needs-action

**Files:**
- Modify: `src/components/AppTour.tsx`
- Modify: `src/screens/customer/Book.tsx`
- Modify: `src/theme.css` (after `.bk-browse` ~2290)
- Modify: `src/data/i18n-el.ts`

- [ ] **Step 1: AppTour stops.** Change the `"Your account"` stop body (line 15) to:

```ts
  { target: () => document.querySelector(".profilebtn"), title: "Your account", body: "Your homes, language and settings live here. A red number means something needs your attention.", mood: "happy", round: true },
```
Below the `STOPS` array add:
```ts
const HANDOFF: Stop = { target: () => document.querySelector('[data-tour="add-property"]'), title: "Last step: add your home", body: "So cleaners know where to come and how big the job is.", mood: "wave" };
```

- [ ] **Step 2: AppTour props + stop list.** Change line 1 to import `useMemo`:

```ts
import { useCallback, useEffect, useLayoutEffect, useMemo, useState } from "react";
```
Replace the component signature and the first lines through `const last = ...` with:
```tsx
export default function AppTour({ onClose, onAddHome }: { onClose: (finished: boolean) => void; onAddHome?: () => void }) {
  const handoff = !!onAddHome;
  const stops = useMemo(() => (handoff ? [...STOPS.slice(0, -1), HANDOFF] : STOPS), [handoff]);
  const [i, setI] = useState(0);
  const [hole, setHole] = useState<Hole | null>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const host = document.querySelector(".phone") as HTMLElement | null;
  const stop = stops[i];
  const last = i === stops.length - 1;
```
Then replace every remaining `STOPS` inside the component with `stops`: the auto-skip effect (`Math.min(n + 1, stops.length - 1)`, add `stops` to its deps), `const steps = stops.length - 2;`, and the dots `stops.map(...)`.

- [ ] **Step 3: AppTour footer.** Replace the `<button type="button" className="tour__next" ...>...</button>` (lines 87-89) with:

```tsx
          {last && handoff ? (
            <>
              <button type="button" className="tour__back" data-testid="tour-later" onClick={() => onClose(true)}>{t("Later")}</button>
              <button type="button" className="tour__next" data-testid="tour-add-home" onClick={() => { onClose(true); onAddHome?.(); }}>{t("Add my home")}</button>
            </>
          ) : (
            <button type="button" className="tour__next" data-testid="tour-next" onClick={next}>
              {i === 0 ? t("Show me") : last ? t("Done") : t("Next")} {!last && <ArrowRight size={15} strokeWidth={2.6} />}
            </button>
          )}
```

- [ ] **Step 4: Book imports + store.** Add `import AppTour from "../../components/AppTour";`. Change the `useStore()` line (46) to:

```tsx
  const { addresses, userPhone, setUserPhone, userEmail, bookings, accountKind } = useStore();
```

- [ ] **Step 5: Book tour auto-start.** Below `const hasProperty = addresses.length > 0;` (~137) add:

```tsx
  // The tour opens once per account, after any first-run overlay (consent, prefs, Face ID offer, sheets) is gone.
  const guideKey = "cind-guide:" + (userEmail || "guest");
  const [touring, setTouring] = useState(false);
  useEffect(() => {
    if (accountKind === "staff" || bookings.length > 0) return;
    try { if (JSON.parse(localStorage.getItem(guideKey) || "{}").tourDone) return; } catch { return; }
    const id = window.setInterval(() => {
      if (document.querySelector(".modal__backdrop, .acctsheet__backdrop, .setupscreen, .consentscreen, .tour")) return;
      window.clearInterval(id);
      setTouring(true);
    }, 400);
    return () => window.clearInterval(id);
  }, [guideKey]); // eslint-disable-line react-hooks/exhaustive-deps
  function endTour() {
    setTouring(false);
    try {
      const g = JSON.parse(localStorage.getItem(guideKey) || "{}");
      localStorage.setItem(guideKey, JSON.stringify({ ...g, tourDone: true }));
    } catch { /* ignore */ }
  }
  const [pulse] = useState(() => { try { return !sessionStorage.getItem("bk-where-pulse"); } catch { return false; } });
  useEffect(() => { try { sessionStorage.setItem("bk-where-pulse", "1"); } catch { /* ignore */ } }, []);
```

- [ ] **Step 6: Book row.** Replace the opening `<button type="button" className={"bk-where" ...}` (lines 316-317) with:

```tsx
        <button type="button" data-tour="add-property"
          className={"bk-where" + (addr ? "" : " bk-where--empty") + (hasProperty ? "" : " bk-where--todo" + (pulse ? " bk-where--pulse" : ""))}
          onClick={() => (hasProperty ? setLocOpen(true) : setPropOpen(true))}>
```
Replace the `<span className="bk-where__chg">...</span>` block (lines 323-325) with:
```tsx
          <span className="bk-where__chg">
            {hasProperty ? <>{t("Change")} <ChevronDown size={14} strokeWidth={2.6} /></> : <Plus size={16} strokeWidth={2.6} />}
          </span>
          {!hasProperty && <span className="bk-where__dot" aria-hidden="true" />}
```

- [ ] **Step 7: Book mount.** Directly above `{propOpen && <PropertySheet portal ...`, add:

```tsx
      {touring && <AppTour onClose={endTour} onAddHome={hasProperty ? undefined : () => setPropOpen(true)} />}
```

- [ ] **Step 8: CSS.** After the `.bk-browse { ... }` line add:

```css
.bk-where--todo { padding: 8px 10px; border: 1.5px solid var(--indigo); border-radius: 16px; }
.bk-where__dot { flex: none; width: 9px; height: 9px; border-radius: 50%; background: var(--red); margin-left: -2px; }
.bk-where--pulse { animation: bkWherePulse 1.2s ease-out .6s 1; }
@keyframes bkWherePulse {
  0% { box-shadow: 0 0 0 0 rgba(14,124,123,.38); }
  100% { box-shadow: 0 0 0 12px rgba(14,124,123,0); }
}
@media (prefers-reduced-motion: reduce) { .bk-where--pulse { animation: none; } }
```

- [ ] **Step 9: i18n.** Add before the final `};` (check each first with `grep -nF`):

```ts
  "Your homes, language and settings live here. A red number means something needs your attention.": "Τα σπίτια σας, η γλώσσα και οι ρυθμίσεις βρίσκονται εδώ. Ένας κόκκινος αριθμός σημαίνει ότι κάτι χρειάζεται την προσοχή σας.",
  "Last step: add your home": "Τελευταίο βήμα: προσθέστε το σπίτι σας",
  "So cleaners know where to come and how big the job is.": "Ώστε οι καθαριστές να ξέρουν πού να έρθουν και πόσο μεγάλη είναι η δουλειά.",
  "Add my home": "Προσθήκη σπιτιού",
```
Delete the now-unused line `"Your homes, saved cards, language and settings are all in here.": ...`. Confirm it is unused first with `grep -rnF "Your homes, saved cards" src | grep -v i18n-el.ts`.

- [ ] **Step 10: Type-check.** `npx tsc --noEmit -p .` → no output.

- [ ] **Step 11: Commit + push (also pushes Task 7)**

```bash
git add src/components/AppTour.tsx src/screens/customer/Book.tsx src/theme.css src/data/i18n-el.ts
git commit -m "feat: tour opens once for new customers and hands off to Add a property"
git push
```

---

### Task 9: Browser verification

**Files:**
- Temp only: `_pw_onb.mjs` in the repo root (delete at the end, never commit)

- [ ] **Step 1: Start the dev server** (background): `npx vite --port 5199 --strictPort`. Wait for `Local:` in its output.

- [ ] **Step 2: Write `_pw_onb.mjs`**. Cover every check below and save screenshots to `C:\Users\schrysostomou\Downloads\cind-shots\onb-*.png`. Launch with:

```js
import { chromium } from "playwright";
const browser = await chromium.launch({ executablePath: "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe", headless: true });
```
Use a fresh context per scenario (`browser.newContext({ viewport, colorScheme, locale })`) so localStorage starts empty. Run sizes 375x667 and 430x932, light and dark. Switch EN/EL with the sign-in language switch (`.sx__lang`).

Checks:
1. **Sign-up phone** (`http://localhost:5199/?demo=signup`): fill name, surname, email and password. Phone `12345678` + submit: the `#su-phone` field shows "This number doesn't look real. Enter your own mobile." Phone `22123456`: "Enter a valid mobile number for Cyprus." Open the country button: the sheet lists Cyprus, Greece, United Kingdom first, and typing `gre` filters to Greece. Pick Cyprus again, enter `99654321` and submit. The app loads. Read back the saved phone: open the profile, then Edit profile, and expect the row to show `+357 99 654321`.
2. **Fresh customer tour** (same session, right after sign-up): if `.consentscreen` shows, open each `.legalrow` and close the doc, tick the consent checkbox, and confirm. `[data-testid=app-tour]` must appear only once no `.modal__backdrop` is open. Step with `[data-testid=tour-next]` to the last stop. The spotlight `.tour__hole` must overlap `[data-tour=add-property]` (compare bounding boxes). The bubble shows "Last step: add your home". The profile button `.profilebtn .notifbadge` reads `1`. Open the profile: the My properties row has `.setrow__badge` `1`. Close it.
3. **Add my home**: click `[data-testid=tour-add-home]`. The tour is gone and the PropertySheet is open. Save a property (fill address, pin, rooms). The row shows the property name, `.bk-where__dot` is gone, and `.profilebtn .notifbadge` is gone.
4. **Reload**: the tour does not reappear within 3 s.
5. **Later path** (new context, new sign-up): reach the last stop and click `[data-testid=tour-later]`. No `.tour` remains, the row has `.bk-where--todo` + `.bk-where__dot`, and the icon badge is `1`. Reload: still no tour.
6. **Exit paths** (new context each): close with `.tour__x` and with `Escape` on stop 2. After each, `document.querySelector('.tour')` is null and a click on the date pill works.
7. **Other phone inputs**: in Profile → Edit profile → Phone, `11111111` shows the fake error and `+306912345678` saves.
8. **Reduced motion**: a context with `reducedMotion: "reduce"` shows no `animation-name` on `.bk-where--pulse` (`getComputedStyle(el).animationName === "none"`).
9. **Sign-up button height**: `.sx__cc` height equals the `#su-phone` `.sx__box` height. Fix the CSS if not.

Run: `node _pw_onb.mjs`. Look at each screenshot with the Read tool (layout, dark mode, Greek text fits, no overlap of the country button and the label).

- [ ] **Step 3: Fix any failures** in the relevant task's files, re-run `npx tsc --noEmit -p .` and the script, then commit + push the fixes, staging the touched files by name.

- [ ] **Step 4: Clean up.** Stop the dev server. Run `rm _pw_onb.mjs` and confirm with `git status --short` that no temp file remains. Keep the screenshots.

- [ ] **Step 5: Final push check.** `git status --short` shows only files that were already dirty before this plan (see the never-stage list) and `git log origin/main..HEAD` is empty. Give the user the live Vercel link once the deploy is green.

---

## Self-review notes

- Spec §1 → Task 7. §2 → Task 8 (auto-start gating, `tourDone`, new body, hand-off, `onAddHome`). §3 → Task 8 steps 6/8. §4 → Task 5. §5 → Task 6. §6 → Tasks 1-4c. §7 → Tasks 2, 6, 8. Testing → Task 1 step 2/4 and Task 9.
- The spec says "Esc or Later sets tourDone". All exits call `onClose` → `endTour`, which writes `tourDone: true`.
- The server trigger `bookings_require_phone` is unchanged on purpose. Book's `findCleaners` gate (`!userPhone.trim()`) is not in the spec's list and stays as is.
- Name check: `validatePhone`, `formatPhone`, `callingCode`, `COUNTRIES`, `CountryCode` (phone.ts); `PhoneInput`, `CountrySheet`, `phoneError`, `countryName` (PhoneInput.tsx); `todoProperty`, `todoPhone`, `accountTodo` (store). The same names are used in every task.
