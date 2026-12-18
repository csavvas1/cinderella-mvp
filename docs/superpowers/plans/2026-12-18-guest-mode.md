# Guest Mode Implementation Plan (Phase 5 · Increment 1)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let a new user browse the whole customer app without an account; only booking a clean needs sign-up, after which they land back on the cleaner they picked, ready to confirm.

**Architecture:** A persisted `guest` flag + `guestData` (favourites, held pick) in the existing `cinderella-state-v11` blob. The App gate shows the Shell when `loggedIn || guest`. Guests read cleaners/reviews only through two new narrow anon views (`guest_agents`, `guest_reviews`). A single `requireAccount(reason)` store action opens the existing Login screen (sign-up mode) as an overlay; a Shell effect restores the held pick after sign-up/sign-in.

**Tech Stack:** React 18 + TypeScript strict, Vite 5 PWA, HashRouter, Supabase (Postgres views + RLS, edge function `admin-api`), Playwright e2e, Node test runner for pure helpers.

**Spec:** `docs/superpowers/specs/2026-12-18-growth-guest-mode-design.md` (source of truth)
**Approved mockup:** `.superpowers/brainstorm/1930-1797588774/content/phase5-inc1-guest-v6.html`

---

## Ground rules for the implementer

- Repo: `C:\Users\schrysostomou\Desktop\App\cinderella-mvp`. Run `git pull` **before every task**. Another chat edits `src/context/AppStore.tsx`, `admin/src/App.tsx`, `supabase/functions/admin-api/index.ts` in parallel. Line numbers below are anchors from 2026-12-18 and will drift. Re-grep the quoted code before editing.
- Do **not** stage or touch: `.gitignore`, `src/screens/customer/Bookings.tsx` changes you didn't make, `e2e/engagement.spec.ts`. Stage files by name.
- After each task: `npm run build` must pass, then commit + `git push` (Vercel auto-deploys).
- All user-facing strings go through `t()`; add Greek in `src/data/i18n-el.ts` (Task 11 collects them, but add as you go if easier).
- No emojis. Icons: lucide line icons or inline SVG. Mascot is always animated (`<Mascot mood=… />`).
- **Security invariant:** guests must never receive surname, phone, email, `displayName`, address, `city`, `serviceCities`, `account_no`. Guest code must never query `public_agents`, `reviews`, or `users`.
- **Engagement-chat hook points** (the other chat fills these; leave the comments exactly):
  - `// engagement: guest_metric('browsed')` inside `continueAsGuest()`
  - `// engagement: guest_metric('tapped_book')` inside `requireAccount` when `reason === "book"`
  - `cameFromGuest` boolean computed in `doSignup` with comment `// engagement: users.from_guest`

## File map

| File | Change |
|---|---|
| `src/lib/guest.ts` (new) | Pure helpers + types: `GuestPick`, `GuestData`, `GateReason`, `shortName`, `mergeFavourites`, `sanitizeGuestData`, `pickToDraft` |
| `tests/guest.test.ts` (new) | Node unit tests for the helpers (outside `src` so `tsc` ignores `node:test`) |
| `supabase/guest_mode.sql` (new) | `guest_agents`, `guest_reviews` views, `guest_support` table, grants, revoke anon on `public_agents` |
| `~/.claude/scripts/cinderella_verify_guest_mode.mjs` (new, not in repo) | Anon REST verification |
| `src/context/AppStore.tsx` | guest state, persistence, `continueAsGuest`, `inApp`, guest favourites, merge on sign-in/up, guest data loading, splash gate, `requireAccount`/gate state, `clearPick` |
| `src/main.tsx` | `signedOut()` treats guest as in-app |
| `src/App.tsx` | gate uses guest; `branded` uses `inApp`; Shell renders `GuestGate`, `GuestAccount`, return-to-pick effect |
| `src/screens/Login.tsx` | props `initialMode`, `onBack`, `pick`; "Continue as guest" button; held-pick card |
| `src/components/GuestGate.tsx` (new) | Overlay hosting Login in sign-up mode |
| `src/screens/customer/GuestAccount.tsx` (new) | Guest account sheet + guest support form |
| `src/screens/customer/Account.tsx` | export `LANG_OPTS`, `THEME_OPTS` |
| `src/screens/customer/Book.tsx` | guest where-card |
| `src/components/AppBar.tsx` | Agent switch → `requireAccount("agent")`; post-signup agent intent |
| `src/components/AppTour.tsx` | no property handoff for guests |
| `src/screens/customer/Bookings.tsx` | guest property chips + empty state |
| `src/screens/customer/CleanerDetail.tsx` | guest CTA, hide push/pay/property warning; auto-open property sheet after pick restore |
| `src/screens/customer/CleanerList.tsx` | guest heart toast |
| `src/theme.css` | new classes appended at end |
| `supabase/functions/admin-api/index.ts` | `guestSupport` action |
| `admin/src/screens/GuestSupport.tsx` (new), `admin/src/App.tsx` | Guest support list page + nav |
| `src/data/i18n-el.ts` | Greek strings |
| `e2e/guest.spec.ts` (new) | Guest e2e |

---

### Task 1: Pure guest helpers (TDD)

**Files:**
- Create: `src/lib/guest.ts`
- Test: `tests/guest.test.ts`

- [ ] **Step 1: Write the failing test**

`tests/guest.test.ts`:

```ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { shortName, mergeFavourites, sanitizeGuestData, pickToDraft } from "../src/lib/guest.ts";

test("shortName: first name + last-word initial", () => {
  assert.equal(shortName("Maria Konstantinou"), "Maria K.");
  assert.equal(shortName("  Anna  Maria   Papadopoulou "), "Anna P.");
  assert.equal(shortName("Cher"), "Cher");
  assert.equal(shortName(""), "");
  assert.equal(shortName(null), "");
  assert.equal(shortName("élise ömer"), "élise ö.");
});

test("mergeFavourites: union, de-duped, account order first", () => {
  assert.deepEqual(mergeFavourites(["a", "b"], ["b", "c"]), ["a", "b", "c"]);
  assert.deepEqual(mergeFavourites(undefined, ["x"]), ["x"]);
  assert.deepEqual(mergeFavourites(["x"], null), ["x"]);
});

test("sanitizeGuestData: resets corrupt input", () => {
  assert.deepEqual(sanitizeGuestData(null), { favourites: [], pick: null });
  assert.deepEqual(sanitizeGuestData("junk"), { favourites: [], pick: null });
  assert.deepEqual(sanitizeGuestData({ favourites: ["a", 3, null], pick: { cleanerId: 1 } }), { favourites: ["a"], pick: null });
  const pick = { cleanerId: "c1", date: "2026-12-20", time: "10:00", duration: 3 };
  assert.deepEqual(sanitizeGuestData({ favourites: [], pick }), { favourites: [], pick });
});

test("pickToDraft: restores slot and selects home", () => {
  const pick = { cleanerId: "c1", date: "2026-12-20", time: "10:00", duration: 3 };
  const base = { scope: "whole", recurrence: "none", date: "2026-01-01" };
  const home = { id: "h1", nickname: "Flat", address: "1 Main St, Limassol" };
  assert.deepEqual(pickToDraft(pick, base, home, "Limassol"), {
    scope: "whole", recurrence: "none",
    date: "2026-12-20", time: "10:00", duration: 3,
    addrId: "h1", addressNickname: "Flat", address: "1 Main St, Limassol", city: "Limassol",
  });
  const noHome = pickToDraft(pick, {}, null, "");
  assert.equal(noHome.addrId, undefined);
  assert.equal(noHome.scope, "whole");
  assert.equal(noHome.recurrence, "none");
  assert.equal(noHome.time, "10:00");
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test --experimental-strip-types tests/guest.test.ts`
Expected: FAIL — `Cannot find module '.../src/lib/guest.ts'`.

- [ ] **Step 3: Write minimal implementation**

`src/lib/guest.ts` (no imports — must run under plain Node):

```ts
export type GuestPick = { cleanerId: string; date: string; time: string; duration: number };
export type GuestData = { favourites: string[]; pick: GuestPick | null };
export type GateReason = "book" | "properties" | "cards" | "addHome" | "agent";

export const emptyGuestData = (): GuestData => ({ favourites: [], pick: null });

// Mirrors the SQL in supabase/guest_mode.sql: first word + initial of last word.
export function shortName(full: string | null | undefined): string {
  const parts = (full ?? "").trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "";
  if (parts.length === 1) return parts[0];
  return `${parts[0]} ${parts[parts.length - 1][0]}.`;
}

export function mergeFavourites(account: string[] | null | undefined, guest: string[] | null | undefined): string[] {
  return [...new Set([...(account ?? []), ...(guest ?? [])])];
}

export function sanitizeGuestData(raw: unknown): GuestData {
  if (!raw || typeof raw !== "object") return emptyGuestData();
  const r = raw as Record<string, unknown>;
  const favourites = Array.isArray(r.favourites) ? r.favourites.filter((x): x is string => typeof x === "string") : [];
  const p = r.pick as Record<string, unknown> | null | undefined;
  const pick = p && typeof p.cleanerId === "string" && typeof p.date === "string"
    && typeof p.time === "string" && typeof p.duration === "number"
    ? { cleanerId: p.cleanerId, date: p.date, time: p.time, duration: p.duration }
    : null;
  return { favourites, pick };
}

export function pickToDraft(
  pick: GuestPick,
  base: Record<string, unknown>,
  home: { id: string; nickname?: string; address?: string } | null,
  homeCity: string,
): Record<string, unknown> {
  const out: Record<string, unknown> = {
    scope: "whole", recurrence: "none", ...base,
    date: pick.date, time: pick.time, duration: pick.duration,
  };
  if (home) Object.assign(out, { addrId: home.id, addressNickname: home.nickname ?? "", address: home.address ?? "", city: homeCity });
  return out;
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test --experimental-strip-types tests/guest.test.ts`
Expected: `# pass 4`, `# fail 0`.

- [ ] **Step 5: Build + commit**

```bash
npm run build
git add src/lib/guest.ts tests/guest.test.ts
git commit -m "Guest mode: pure helpers (shortName, favourites merge, pick restore)"
git push
```

---

### Task 2: Database — guest views, guest support, revoke anon on public_agents

**Files:**
- Create: `supabase/guest_mode.sql`
- Create (outside repo): `C:\Users\schrysostomou\.claude\scripts\cinderella_verify_guest_mode.mjs`

- [ ] **Step 1: Capture the live `public_agents` filter**

Run:
```bash
NODE_TLS_REJECT_UNAUTHORIZED=0 node ~/.claude/scripts/sb_sql.mjs -e "select pg_get_viewdef('public_agents', true)"
```
Copy the full `FROM … WHERE …` part. Expected shape (as of 2026-12-18):
`FROM users u LEFT JOIN LATERAL (SELECT c.id, c.display_name, c.logo_url FROM company_members m JOIN companies c ON … WHERE m.user_id = u.id AND m.status='active' AND c.status='approved' LIMIT 1) co ON true WHERE u.is_agent AND u.agent_status='approved' AND <rates > 0> AND <serviceCities non-empty> AND <daySchedule non-empty> AND <staff → co.id not null + no rejected identity_verifications | else payoutType + verified identity_verification> AND (NOT u.is_test OR EXISTS (… me.is_test … auth.uid())) AND EXISTS (push_subscriptions …)`.

- [ ] **Step 2: Write the migration**

`supabase/guest_mode.sql` — paste the live `FROM`/`WHERE` verbatim where marked. Keep the column list exactly as below (the engagement chat later appends `level` as the LAST column via `create or replace`, so don't reorder).

```sql
-- Phase 5 inc 1 — guest mode. Anon can read two narrow views and insert guest support.

create or replace view public.guest_agents as
select
  u.id,
  split_part(trim(u.name), ' ', 1)
    || case when position(' ' in trim(u.name)) > 0
            then ' ' || left(regexp_replace(trim(u.name), '^.*\s', ''), 1) || '.'
            else '' end                                   as name,
  jsonb_strip_nulls(jsonb_build_object(
    'photoUrl',    u.agent_profile->'photoUrl',
    'rateWeekday', u.agent_profile->'rateWeekday',
    'rateWeekend', u.agent_profile->'rateWeekend',
    'bio',         u.agent_profile->'bio',
    'languages',   u.agent_profile->'languages',
    'daySchedule', u.agent_profile->'daySchedule',
    'workDays',    u.agent_profile->'workDays',
    'workStart',   u.agent_profile->'workStart',
    'workEnd',     u.agent_profile->'workEnd',
    'timeOff',     u.agent_profile->'timeOff',
    'instantBook', u.agent_profile->'instantBook'
  ))                                                      as agent_profile,
  u.customer_rating,
  u.customer_reviews_count,
  co.display_name                                         as company_name,
  co.logo_url                                             as company_logo
-- >>> paste FROM … WHERE … from pg_get_viewdef('public_agents') here, unchanged <<<
;

create or replace view public.guest_reviews as
select
  r.id,
  r.cleaner_id,
  split_part(trim(r.author), ' ', 1)
    || case when position(' ' in trim(r.author)) > 0
            then ' ' || left(regexp_replace(trim(r.author), '^.*\s', ''), 1) || '.'
            else '' end                                   as author,
  r.rating,
  r.text,
  r.date
from public.reviews r
where r.cleaner_id in (select g.id::text from public.guest_agents g);

revoke all on public.guest_agents, public.guest_reviews from anon, authenticated;
grant select on public.guest_agents, public.guest_reviews to anon;

create table if not exists public.guest_support (
  id         uuid primary key default gen_random_uuid(),
  email      text not null check (length(email) between 5 and 200 and email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  body       text not null check (length(body) between 1 and 2000),
  created_at timestamptz not null default now()
);
alter table public.guest_support enable row level security;
revoke all on public.guest_support from anon, authenticated;
grant insert (email, body) on public.guest_support to anon;
drop policy if exists guest_support_anon_insert on public.guest_support;
create policy guest_support_anon_insert on public.guest_support for insert to anon with check (true);

-- public_agents exposes full names + account_no; signed-in users only.
revoke select on public.public_agents from anon;
```

Notes:
- If the views are owned by `postgres` (default), they bypass base-table RLS. That is intended: the column list is the security boundary.
- The `auth.uid()` test-user clause in the copied filter evaluates to NULL for anon, so test users stay hidden from guests.
- If `reviews.cleaner_id` and `users.id` are both uuid in the live schema, drop the `::text` cast (check with `\d reviews` via `select data_type from information_schema.columns where table_name='reviews' and column_name='cleaner_id'`).

- [ ] **Step 3: Apply**

```bash
NODE_TLS_REJECT_UNAUTHORIZED=0 node ~/.claude/scripts/sb_sql.mjs supabase/guest_mode.sql
```
Expected: no error.

- [ ] **Step 4: Write the anon verification script**

`C:\Users\schrysostomou\.claude\scripts\cinderella_verify_guest_mode.mjs`:

```js
// Run from the repo root: set -a && . ./.env && set +a && NODE_TLS_REJECT_UNAUTHORIZED=0 node ~/.claude/scripts/cinderella_verify_guest_mode.mjs
const url = process.env.VITE_SUPABASE_URL, k = process.env.VITE_SUPABASE_ANON_KEY;
const h = { apikey: k, Authorization: "Bearer " + k, "Content-Type": "application/json" };
const get = async (p) => { const r = await fetch(`${url}/rest/v1/${p}`, { headers: h }); return { status: r.status, body: await r.json().catch(() => null) }; };
const ALLOWED_TOP = ["id", "name", "agent_profile", "customer_rating", "customer_reviews_count", "company_name", "company_logo", "level"];
const ALLOWED_PROFILE = ["photoUrl", "rateWeekday", "rateWeekend", "bio", "languages", "daySchedule", "workDays", "workStart", "workEnd", "timeOff", "instantBook"];
let fail = 0; const bad = (m) => { fail++; console.log("FAIL", m); };

const ga = await get("guest_agents?select=*");
if (ga.status !== 200) bad("guest_agents status " + ga.status);
for (const row of ga.body ?? []) {
  for (const key of Object.keys(row)) if (!ALLOWED_TOP.includes(key)) bad("guest_agents leaks " + key);
  for (const key of Object.keys(row.agent_profile ?? {})) if (!ALLOWED_PROFILE.includes(key)) bad("agent_profile leaks " + key);
  if (row.name && row.name.split(" ").length > 2) bad("name not shortened: " + row.name);
  if (row.name && row.name.includes(" ") && !/ \S\.$/.test(row.name)) bad("name not shortened: " + row.name);
}
console.log("guest_agents rows:", (ga.body ?? []).length);

const gr = await get("guest_reviews?select=*");
if (gr.status !== 200) bad("guest_reviews status " + gr.status);
for (const row of gr.body ?? []) for (const key of Object.keys(row)) if (!["id", "cleaner_id", "author", "rating", "text", "date"].includes(key)) bad("guest_reviews leaks " + key);
console.log("guest_reviews rows:", (gr.body ?? []).length);

for (const t of ["public_agents", "users", "reviews", "guest_support"]) {
  const r = await get(`${t}?select=*&limit=1`);
  if (r.status === 200 && Array.isArray(r.body) && r.body.length > 0) bad(`anon can read ${t}`);
  else console.log(`ok: anon ${t} ->`, r.status, Array.isArray(r.body) ? r.body.length + " rows" : "");
}

const ins = await fetch(`${url}/rest/v1/guest_support`, { method: "POST", headers: { ...h, Prefer: "return=minimal" }, body: JSON.stringify({ email: "verify@example.com", body: "guest-mode verify" }) });
if (ins.status !== 201) bad("guest_support insert " + ins.status + " " + (await ins.text()));
const insBad = await fetch(`${url}/rest/v1/guest_support`, { method: "POST", headers: { ...h, Prefer: "return=minimal" }, body: JSON.stringify({ email: "nope", body: "x" }) });
if (insBad.status === 201) bad("guest_support accepted invalid email");

console.log(fail ? `${fail} FAILURES` : "ALL OK");
process.exit(fail ? 1 : 0);
```

- [ ] **Step 5: Run the verification**

```bash
set -a && . ./.env && set +a && NODE_TLS_REJECT_UNAUTHORIZED=0 node ~/.claude/scripts/cinderella_verify_guest_mode.mjs
```
Expected: `ALL OK`, `guest_agents rows: N` where N equals the number of cleaners a signed-in user sees. Then delete the verify row:
```bash
NODE_TLS_REJECT_UNAUTHORIZED=0 node ~/.claude/scripts/sb_sql.mjs -e "delete from guest_support where email='verify@example.com'"
```

- [ ] **Step 6: Regression — signed-in cleaners still load**

`npm run e2e -- --grep "book"` (or open the live app signed in) and confirm the cleaner list is non-empty. `public_agents` is still granted to `authenticated`.

- [ ] **Step 7: Commit**

```bash
git add supabase/guest_mode.sql
git commit -m "Guest mode: narrow anon views, guest_support table, revoke anon on public_agents"
git push
```

---

### Task 3: AppStore — guest state, persistence, favourites, merge on sign-in/up, gate state

**Files:**
- Modify: `src/context/AppStore.tsx`

- [ ] **Step 1: Pull and re-anchor**

```bash
git pull
grep -n "interface Persisted\|function loadPersisted\|localStorage.setItem(KEY\|favourites: profile?.favourites\|setLoggedIn(true)\|async function doSignup\|async function doLogout\|toggleFavourite\|AppCtx = createContext" src/context/AppStore.tsx
```

- [ ] **Step 2: Imports**

Add near the other `../lib` imports:

```ts
import { emptyGuestData, mergeFavourites, sanitizeGuestData, type GateReason, type GuestData, type GuestPick } from "../lib/guest";
```

- [ ] **Step 3: Persisted shape**

In `interface Persisted` add:
```ts
  guest: boolean;
  guestData: GuestData;
```
In `loadPersisted()` fallback add `guest: false, guestData: emptyGuestData(),`. In the returned object (after `themePref,`) add:
```ts
      guest: obj.guest === true,
      guestData: sanitizeGuestData(obj.guestData),
```

- [ ] **Step 4: State + refs**

Right after `const [loggedIn, setLoggedIn] = useState(...)`:

```ts
  const [guest, setGuest] = useState<boolean>(init.current.guest);
  const [guestData, setGuestData] = useState<GuestData>(init.current.guestData);
  const guestDataRef = useRef(guestData);
  guestDataRef.current = guestData;
  const [gateReason, setGateReason] = useState<GateReason | null>(null);
  const inApp = loggedIn || guest;
```

- [ ] **Step 5: Persist**

In the persist effect (`const snapshot: Persisted = { … }`) add `guest, guestData` to the object and to the dependency array.

- [ ] **Step 6: Merge on sign-in (hydrateProfile)**

Replace
```ts
          favourites: profile?.favourites ?? base.favourites,
```
with
```ts
          favourites: mergeFavourites(profile?.favourites ?? base.favourites, guestDataRef.current.favourites),
```
At the hydrate tail, directly after `setLoggedIn(true);` add:

```ts
    const gFav = guestDataRef.current.favourites;
    if (gFav.length) {
      const merged = mergeFavourites(profile?.favourites, gFav);
      void supabase.from("users").update(profileToRow({ favourites: merged })).eq("id", uid)
        .then(({ error }) => { if (error) console.error("guest favourites merge failed:", error.message); });
    }
    // keep the held pick until the Shell consumes it; drop everything else
    setGuest(false);
    setGuestData((g) => ({ favourites: [], pick: g.pick }));
```
(`profileToRow` is already imported from `../lib/profile`; if not, add it to that import.)

- [ ] **Step 7: Merge on sign-up (doSignup)**

At the top of `doSignup`, before `supabase.auth.signUp`:
```ts
    const cameFromGuest = guest; // engagement: users.from_guest
    void cameFromGuest;
```
Replace the seed line
```ts
    setAccounts((p) => ({ ...p, [uid]: { ...emptyAccount(name || "New user", code, false, phone?.trim() || ""), businessCustomer: biz } }));
```
with
```ts
    const seedFav = guestDataRef.current.favourites;
    setAccounts((p) => ({ ...p, [uid]: { ...emptyAccount(name || "New user", code, false, phone?.trim() || ""), businessCustomer: biz, favourites: seedFav } }));
```
After `setLoggedIn(true);` in `doSignup` add:
```ts
    setGuest(false);
    setGuestData((g) => ({ favourites: [], pick: g.pick }));
    setGateReason(null);
```
In the `users.update({...})` object add `favourites: seedFav.length ? seedFav : undefined,` only if `users.favourites` is the column name used by `profileToRow` (check `grep -n "favourites" src/lib/profile.ts`); otherwise spread `...profileToRow({ favourites: seedFav })` when `seedFav.length`.

- [ ] **Step 8: Logout never enters guest mode**

In `doLogout`, next to `setLoggedIn(false)` (both branches), add `setGuest(false); setGuestData(emptyGuestData());`.

- [ ] **Step 9: Context type**

In the `AppState` interface (near `toggleFavourite: (cleanerId: string) => void;`) add:

```ts
  guest: boolean;
  inApp: boolean;
  continueAsGuest: () => void;
  guestPick: GuestPick | null;
  clearPick: () => void;
  gateReason: GateReason | null;
  requireAccount: (reason: GateReason, pick?: GuestPick) => void;
  closeGate: () => void;
```

- [ ] **Step 10: Context values**

Replace the favourites block in the provider value:

```ts
    favourites: guest && !loggedIn ? guestData.favourites : acct.favourites ?? [],
    toggleFavourite: (cleanerId) => {
      if (guest && !loggedIn) {
        setGuestData((g) => ({ ...g, favourites: g.favourites.includes(cleanerId) ? g.favourites.filter((x) => x !== cleanerId) : [...g.favourites, cleanerId] }));
        return;
      }
      const cur = acct.favourites ?? [];
      const next = cur.includes(cleanerId) ? cur.filter((x) => x !== cleanerId) : [...cur, cleanerId];
      patchAcct({ favourites: next });
      writeProfile({ favourites: next }); // persist to users.favourites
    },
```

Add next to it:

```ts
    guest,
    inApp,
    continueAsGuest: () => {
      setGuest(true);
      setRole("customer");
      // engagement: guest_metric('browsed')
    },
    guestPick: guestData.pick,
    clearPick: () => setGuestData((g) => ({ ...g, pick: null })),
    gateReason,
    requireAccount: (reason, pick) => {
      if (pick) setGuestData((g) => ({ ...g, pick }));
      if (reason === "book") {
        // engagement: guest_metric('tapped_book')
      }
      if (reason === "agent") sessionStorage.setItem("guest-intent", "agent");
      setAccountOpen(false);
      setGateReason(reason);
    },
    closeGate: () => setGateReason(null),
```

- [ ] **Step 11: Build + commit**

```bash
npm run build
git add src/context/AppStore.tsx
git commit -m "Guest mode: store state, guest favourites, merge on sign-in/up, account gate"
git push
```

---

### Task 4: AppStore — guest data loading + splash

**Files:**
- Modify: `src/context/AppStore.tsx`

- [ ] **Step 1: Re-anchor**

```bash
git pull
grep -n 'from("public_agents")\|if (!loggedIn) { setRealCleaners\|const ready = !authLoading' src/context/AppStore.tsx
```

- [ ] **Step 2: Guest branch in the cleaner/review fetch effect**

Replace the effect's first line
```ts
    if (!loggedIn) { setRealCleaners([]); setDataReady(false); return; }
```
with

```ts
    if (!loggedIn && !guest) { setRealCleaners([]); setDataReady(false); return; }
    if (!loggedIn && guest) {
      let active = true; let settled = 0;
      const markSettled = () => { if (active && ++settled >= 2) setDataReady(true); };
      const settleTimer = setTimeout(() => { if (active) setDataReady(true); }, 4000);
      supabase.from("guest_agents").select("*").then(({ data, error }) => {
        if (!active) return;
        if (error) console.error("guest_agents fetch failed:", error.message);
        const list = ((data ?? []) as PublicAgentRow[]).map((r) => ({
          ...agentRowToCleaner({ ...r, account_no: null }),
          city: "",
          serviceCities: [],
        }));
        setRealCleaners(list);
        markSettled();
      });
      supabase.from("guest_reviews").select("*").then(({ data, error }) => {
        if (!active) return;
        if (error) console.error("guest_reviews fetch failed:", error.message);
        const grouped: Record<string, Review[]> = {};
        for (const r of (data ?? []) as Omit<ReviewRow, "author_id">[]) {
          (grouped[r.cleaner_id] ??= []).push(rowToReview({ ...r, author_id: null }));
        }
        for (const k of Object.keys(grouped)) grouped[k].sort((a, b) => (a.date < b.date ? 1 : -1));
        setDbReviews(grouped);
        markSettled();
      });
      return () => { active = false; clearTimeout(settleTimer); };
    }
```

Match the review sort and the `Review`/`ReviewRow`/`PublicAgentRow` type names to what the signed-in branch directly below already uses (copy its sort comparator exactly). Add `guest` to the effect's dependency array: `[loggedIn, guest, currentKey]`.

- [ ] **Step 3: Splash gate**

Replace
```ts
  const ready = !authLoading && (authPending.current ? loggedIn && dataReady : (!loggedIn || dataReady));
```
with
```ts
  const ready = !authLoading && (authPending.current ? loggedIn && dataReady : (!inApp || dataReady));
```

- [ ] **Step 4: Confirm other per-user loaders stay loggedIn-only**

```bash
grep -n "if (!loggedIn" src/context/AppStore.tsx
```
None of those (busy slots, notifications, messages, support realtime) should be changed.

- [ ] **Step 5: Build + commit**

```bash
npm run build
git add src/context/AppStore.tsx
git commit -m "Guest mode: load cleaners and reviews from guest views"
git push
```

---

### Task 5: App gate + main.tsx

**Files:**
- Modify: `src/App.tsx`, `src/main.tsx`

- [ ] **Step 1: main.tsx**

Find `signedOut()` (`grep -n "signedOut" src/main.tsx`). Replace its body's check
```ts
!JSON.parse(localStorage.getItem("cinderella-state-v11") ?? "{}").loggedIn
```
with
```ts
(() => { const s = JSON.parse(localStorage.getItem("cinderella-state-v11") ?? "{}"); return !(s.loggedIn || s.guest); })()
```
(keep the surrounding try/catch as it is).

- [ ] **Step 2: App() destructure + branded**

In `function App()` add `guest, inApp` to the `useStore()` destructure. Replace
```ts
  const branded = (splashUp || !loggedIn) && !recovering;
```
with
```ts
  const branded = (splashUp || !inApp) && !recovering;
```

- [ ] **Step 3: Gate**

Replace
```tsx
  const content = !loggedIn
    ? invite ? <InviteAccept token={invite} onDone={doneInvite} /> : <Login key={demoSignup ? "demo" : "real"} demoSignup={demoSignup} />
    : needsCustomerConsent ? <ConsentScreen /> : <><Shell key={myUid ?? ""} />{needsPrefs ? <PrefsModal /> : <BiometricOffer />}</>;
```
with
```tsx
  const content = !loggedIn && !guest
    ? invite ? <InviteAccept token={invite} onDone={doneInvite} /> : <Login key={demoSignup ? "demo" : "real"} demoSignup={demoSignup} />
    : !loggedIn
      ? <Shell key="guest" />
      : needsCustomerConsent ? <ConsentScreen /> : <><Shell key={myUid ?? ""} />{needsPrefs ? <PrefsModal /> : <BiometricOffer />}</>;
```
(An invite link always wins over guest mode only when not in guest mode; that's fine — invites target signed-out users who tap an email link.)

- [ ] **Step 4: Build + commit**

```bash
npm run build
git add src/App.tsx src/main.tsx
git commit -m "Guest mode: show the Shell for guests"
git push
```

---

### Task 6: Login — Continue as guest, overlay props, held-pick card

**Files:**
- Modify: `src/screens/Login.tsx`, `src/theme.css`

- [ ] **Step 1: Props**

Replace
```tsx
export default function Login({ demoSignup = false }: { demoSignup?: boolean } = {}) {
```
with
```tsx
type LoginProps = { demoSignup?: boolean; initialMode?: "in" | "up"; onBack?: () => void; pick?: GuestPick | null };
export default function Login({ demoSignup = false, initialMode, onBack, pick = null }: LoginProps = {}) {
```
Add imports:
```tsx
import type { GuestPick } from "../lib/guest";
import Avatar from "../components/Avatar"; // use whatever avatar component CleanerCard uses: grep -n "import .*Avatar" src/screens/customer/CleanerList.tsx
```
Add `continueAsGuest, cleaners` to the `useStore()` destructure.

Replace the mode initialiser
```tsx
  const [mode, setMode] = useState<"in" | "up">(() => (demoSignup || captureReferral() ? "up" : "in"));
```
with
```tsx
  const [mode, setMode] = useState<"in" | "up">(() => initialMode ?? (demoSignup || captureReferral() ? "up" : "in"));
```

- [ ] **Step 2: Continue as guest (sign-in form, standalone only)**

Directly after the sign-in submit button (the `<button … className="btn sx__go" …>` inside the sign-in form, before `<p className="sx__alt">`), insert:

```tsx
            {!onBack && (
              <button type="button" className="btn secondary sx__guest" onClick={continueAsGuest}>{t("Continue as guest")}</button>
            )}
```

- [ ] **Step 3: Back button when shown as overlay**

At the top of `sx__wrap` content (first child, before the Mascot buddy), insert:

```tsx
        {onBack && (
          <button type="button" className="sx__back sx__back--overlay" onClick={onBack}>
            <ArrowLeft size={16} strokeWidth={2.4} />{t("Back")}
          </button>
        )}
```
(`ArrowLeft` is already imported for the reset view.)

- [ ] **Step 4: Held-pick card (sign-up and sign-in forms)**

Add above the `return`:

```tsx
  const picked = pick ? cleaners.find((c) => c.id === pick.cleanerId) : undefined;
  const pickCard = pick && picked ? (
    <div className="sx__pick">
      <Avatar src={picked.photoUrl} name={picked.name} size={40} />
      <div className="sx__pick-main">
        <div className="sx__pick-name">{picked.name}</div>
        <div className="sx__pick-sub">{[pick.date && fmtDate(pick.date, false), pick.time].filter(Boolean).join(" · ")}</div>
      </div>
      <span className="sx__pick-tag">{t("Saved")}</span>
    </div>
  ) : null;
```
Use the same Avatar props CleanerCard uses (adjust `src/name/size` names to the real component). Import `fmtDate` from `../lib/i18n` if not already.

Insert `{pickCard}` directly above `<h2>{t("Create your account")}</h2>` in the sign-up form, and above the sign-in form's heading too (signing in from a guest prompt also restores the pick).

- [ ] **Step 5: CSS (append to end of `src/theme.css`)**

```css
/* ---- guest mode ---- */
.sx__guest { width: 100%; margin-top: 10px; }
.sx__back--overlay { position: absolute; top: calc(env(safe-area-inset-top) + 12px); left: 14px; z-index: 2; }
.sx__pick { display: flex; align-items: center; gap: 10px; padding: 10px 12px; margin: 0 0 14px; border-radius: 14px; background: var(--surface); border: 1px solid var(--line); }
.sx__pick-main { flex: 1; min-width: 0; }
.sx__pick-name { font-weight: 700; font-size: 14px; }
.sx__pick-sub { font-size: 12px; color: var(--muted); }
.sx__pick-tag { font-size: 11px; font-weight: 700; padding: 3px 8px; border-radius: 999px; background: var(--brand-soft, rgba(124, 92, 255, .12)); color: var(--brand); }
```
Match the CSS variable names to those used by `.btn.secondary` and `.propchip` in `theme.css` (`grep -n "^\s*--" src/theme.css | head -40`).

- [ ] **Step 6: Visual check**

`npm run dev`, open at 390×780, signed out. Login shows the ghost "Continue as guest" button under Sign in, matching mockup v6. Tap it → Book screen.

- [ ] **Step 7: Build + commit**

```bash
npm run build
git add src/screens/Login.tsx src/theme.css
git commit -m "Guest mode: Continue as guest + held-pick card on sign-up"
git push
```

---

### Task 7: GuestGate overlay

**Files:**
- Create: `src/components/GuestGate.tsx`
- Modify: `src/App.tsx` (Shell), `src/theme.css`

- [ ] **Step 1: Component**

`src/components/GuestGate.tsx`:

```tsx
import { useStore } from "../context/AppStore";
import Login from "../screens/Login";

export default function GuestGate() {
  const { gateReason, closeGate, guestPick } = useStore();
  if (!gateReason) return null;
  return (
    <div className="modal__backdrop guestgate" role="dialog" aria-modal="true">
      <div className="modal guestgate__sheet">
        <Login initialMode="up" onBack={closeGate} pick={gateReason === "book" ? guestPick : null} />
      </div>
    </div>
  );
}
```

- [ ] **Step 2: Mount in Shell**

In `src/App.tsx` Shell, next to `{supportOpen && <SupportChat onClose={closeSupport} />}` add:
```tsx
      {guest && <GuestGate />}
```
Add `guest` to the Shell `useStore()` destructure and `import GuestGate from "./components/GuestGate";`.

When sign-up/sign-in succeeds, `loggedIn` flips, App swaps `<Shell key="guest">` for `<Shell key={uid}>` (or ConsentScreen first), so the overlay disappears on its own.

- [ ] **Step 3: CSS (append)**

```css
.guestgate { padding: 0; align-items: stretch; }
.guestgate__sheet { width: 100%; max-width: none; height: 100%; max-height: none; border-radius: 0; padding: 0; overflow-y: auto; }
.guestgate__sheet > .screen { min-height: 100%; }
```

- [ ] **Step 4: Build + commit**

```bash
npm run build
git add src/components/GuestGate.tsx src/App.tsx src/theme.css
git commit -m "Guest mode: account gate overlay"
git push
```

---

### Task 8: Guest screens

Per the handover rule, before coding each screen take a real screenshot of the current screen and compare to mockup v6. The mockup is already approved, so no new approval round is needed unless the build has to deviate from it.

**Files:**
- Modify: `src/screens/customer/Book.tsx`, `src/components/AppBar.tsx`, `src/components/AppTour.tsx`, `src/screens/customer/Bookings.tsx`, `src/screens/customer/CleanerDetail.tsx`, `src/screens/customer/CleanerList.tsx`, `src/screens/customer/Account.tsx`, `src/App.tsx`, `src/theme.css`
- Create: `src/screens/customer/GuestAccount.tsx`

- [ ] **Step 1: Book — where-card**

`grep -n 'data-tour="add-property"' src/screens/customer/Book.tsx`. Add `guest` to the store destructure. Wrap the existing where-card element:

```tsx
{guest ? (
  <div className="bk-where bk-where--guest" data-tour="add-property">
    {/* keep the same leading icon markup the member card uses */}
    <div className="bk-where__main">
      <div className="bk-where__title">{t("Your home")}</div>
      <div className="bk-where__sub">{t("Added at booking")}</div>
    </div>
  </div>
) : (
  /* existing where-card, unchanged */
)}
```
Use the real inner class names of the existing card (copy its markup, drop `onClick`, chevron and form). CSS append: `.bk-where--guest { cursor: default; }`.

- [ ] **Step 2: AppBar — Agent switch**

Add `guest, requireAccount, loggedIn` to the destructure. Change the agent button `onClick` to:
```tsx
onClick={() => (guest ? requireAccount("agent") : !agentActivated ? setBecoming(true) : agentUnlocked ? setRole("agent") : setSetupOpen(true))}
```
Add (import `useEffect`):
```tsx
  useEffect(() => {
    if (loggedIn && sessionStorage.getItem("guest-intent") === "agent") {
      sessionStorage.removeItem("guest-intent");
      setBecoming(true);
    }
  }, [loggedIn]);
```

- [ ] **Step 3: AppTour — no property handoff for guests**

In `TourHost`, add `guest` to its store destructure and change
```tsx
<AppTour onClose={endTour} handoff={addresses.length === 0} />
```
to
```tsx
<AppTour onClose={endTour} handoff={addresses.length === 0 && !guest} />
```

- [ ] **Step 4: Bookings (Calendar) — chips + empty state**

`git pull` first; this file had uncommitted edits from the other chat. `grep -n "propchip\|No cleanings\|empty" src/screens/customer/Bookings.tsx`. Add `guest, requireAccount` to the destructure.

In the property chip row, when `guest`, render only:
```tsx
<button className="propchip active">{t("All")}</button>
<button className="propchip propchip--add" onClick={() => requireAccount("addHome")}>
  <Plus size={13} strokeWidth={2.4} />{t("Your home")}
</button>
```
In the upcoming empty state, when `guest`, render:
```tsx
<div className="empty">
  <Mascot mood="sleepy" size={72} />
  <div className="empty__title">{t("No cleanings yet")}</div>
  <button className="btn" onClick={() => nav("/book")}>{t("Book a cleaner")}</button>
</div>
```
Reuse the existing empty-state classes in this file instead of `empty`/`empty__title` if they differ.

CSS append:
```css
.propchip--add { border-style: dashed; background: transparent; display: inline-flex; align-items: center; gap: 4px; }
```

- [ ] **Step 5: CleanerDetail — guest CTA and hidden cards**

Add `guest, requireAccount` to the destructure. Then:
- Wrap the push-notifications prompt, the "Pay with" card and the amber "Add a property" warning each in `{!guest && (...)}`.
- In the CTA block, before the existing `canBook ? … : …` branch, add:

```tsx
{guest ? (
  <>
    <button className="btn" onClick={() => requireAccount("book", {
      cleanerId: c.id,
      date: draft.date ?? "",
      time: draft.time ?? "",
      duration: Number(draft.duration) || 0,
    })}>{t("Create account to book")}</button>
    <div className="cta__hint">{t("Your pick is saved while you sign up")}</div>
  </>
) : (
  /* existing CTA branch, unchanged */
)}
```
Use the cleaner variable name this file actually uses (`c`, `cleaner`, …) and an existing small hint class if one exists (`grep -n "hint" src/screens/customer/CleanerDetail.tsx`); otherwise append `.cta__hint { font-size: 12px; color: var(--muted); text-align: center; margin-top: 6px; }`.

- Auto-open the property sheet after pick restore. Replace the `propOpen` state:
```tsx
  const [propOpen, setPropOpen] = useState(() => {
    if (sessionStorage.getItem("pick-addhome") !== "1") return false;
    sessionStorage.removeItem("pick-addhome");
    return true;
  });
```

- [ ] **Step 6: CleanerList — heart toast**

Add `guest` to the destructure and a local toast:
```tsx
  const [savedMsg, setSavedMsg] = useState("");
  useEffect(() => { if (!savedMsg) return; const id = setTimeout(() => setSavedMsg(""), 1800); return () => clearTimeout(id); }, [savedMsg]);
```
Where `onFav` calls `toggleFavourite(c.id)`, change to:
```tsx
onFav={() => { if (guest && !favourites.includes(c.id)) setSavedMsg(t("Saved {name}").replace("{name}", c.name)); toggleFavourite(c.id); }}
```
(Use the project's interpolation helper if `t` supports params — `grep -n "export function t" src/lib/i18n.ts`.) Render at the end of the screen root:
```tsx
{savedMsg && <div className="toast" role="status">{savedMsg}</div>}
```
Reuse the existing toast class (`grep -n "toast" src/theme.css | head`).

- [ ] **Step 7: Export settings options from Account.tsx**

Change `const LANG_OPTS` → `export const LANG_OPTS` and `const THEME_OPTS` → `export const THEME_OPTS`.

- [ ] **Step 8: GuestAccount screen**

`src/screens/customer/GuestAccount.tsx`:

```tsx
import { useState } from "react";
import { ChevronRight, CreditCard, Globe, Heart, Home, Mail, MessageCircle, Palette, Scale, Vibrate, Volume2 } from "lucide-react";
import { useStore } from "../../context/AppStore";
import { lang, t } from "../../lib/i18n";
import { canVibrate, getFeelPrefs, setFeelPrefs, type FeelPrefs } from "../../lib/feel";
import { supabase } from "../../lib/supabase";
import Mascot from "../../components/Mascot";
import LegalDocModal from "../../components/LegalDocModal";
import { LEGAL_DOCS } from "../../data/legal";
import { LANG_OPTS, THEME_OPTS } from "./Account";

export default function GuestAccount() {
  const { requireAccount, favourites, themePref, setThemePref, setLanguage } = useStore();
  const [feel, setFeel] = useState<FeelPrefs>(getFeelPrefs);
  const [supportOpen, setSupportOpen] = useState(false);
  const [legalOpen, setLegalOpen] = useState(false);
  const [doc, setDoc] = useState<string | null>(null);
  const [email, setEmail] = useState("");
  const [body, setBody] = useState("");
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);
  const [err, setErr] = useState("");

  function toggleFeel(k: keyof FeelPrefs) {
    const next = { ...feel, [k]: !feel[k] };
    setFeelPrefs(next);
    setFeel(next);
  }

  async function send() {
    setErr("");
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email.trim()) || !body.trim()) { setErr(t("Add your email and a message")); return; }
    setSending(true);
    const { error } = await supabase.from("guest_support").insert({ email: email.trim(), body: body.trim().slice(0, 2000) });
    setSending(false);
    if (error) { setErr(t("Couldn't send. Try again.")); return; }
    setSent(true);
    setBody("");
  }

  return (
    <div className="gacc">
      <div className="card gacc__hero">
        <Mascot mood="wave" size={64} />
        <div className="gacc__hi">{t("Hi there")}</div>
        <div className="gacc__sub">{t("You're looking around as a guest")}</div>
        <div className="gacc__btns">
          <button className="btn" onClick={() => requireAccount("properties")}>{t("Create account")}</button>
          <button className="btn secondary" onClick={() => requireAccount("properties")}>{t("Sign in")}</button>
        </div>
      </div>

      <div className="label">{t("Your stuff")}</div>
      <div className="card setgroup">
        <div className="setrow setrow--tap" onClick={() => requireAccount("properties")}>
          <div className="setrow__main"><span className="setrow__ic"><Home size={17} /></span><span className="setrow__label">{t("My properties")}</span></div>
          <ChevronRight size={16} />
        </div>
        <div className="setrow setrow--tap" onClick={() => requireAccount("cards")}>
          <div className="setrow__main"><span className="setrow__ic"><CreditCard size={17} /></span><span className="setrow__label">{t("Cards")}</span></div>
          <ChevronRight size={16} />
        </div>
        <div className="setrow">
          <div className="setrow__main"><span className="setrow__ic"><Heart size={17} /></span><span className="setrow__label">{t("Saved cleaners")}</span></div>
          <span className="setrow__val">{favourites.length}</span>
        </div>
      </div>

      <div className="label">{t("Settings")}</div>
      <div className="card setgroup">
        <div className="setrow">
          <div className="setrow__main"><span className="setrow__ic"><Palette size={17} /></span><span className="setrow__label">{t("Appearance")}</span></div>
          <div className="segmini">
            {THEME_OPTS.map((o) => <button key={o.v} className={themePref === o.v ? "active" : ""} onClick={() => setThemePref(o.v)}>{o.t}</button>)}
          </div>
        </div>
        <div className="setrow">
          <div className="setrow__main"><span className="setrow__ic"><Globe size={17} /></span><span className="setrow__label">{t("Language")}</span></div>
          <div className="segmini">
            {LANG_OPTS.map((o) => <button key={o.v} className={lang === o.v ? "active" : ""} onClick={() => { if (o.v !== lang) setLanguage(o.v); }}>{o.t}</button>)}
          </div>
        </div>
      </div>

      <div className="label">{t("Feel")}</div>
      <div className="card setgroup">
        <div className="setrow setrow--tap" onClick={() => toggleFeel("sound")}>
          <div className="setrow__main"><span className="setrow__ic"><Volume2 size={17} /></span><span className="setrow__label">{t("Sounds")}</span></div>
          <div role="switch" aria-checked={feel.sound} aria-label={t("Sounds")} className={"switch" + (feel.sound ? " on" : "")}><div className="switch__dot" /></div>
        </div>
        {canVibrate && (
          <div className="setrow setrow--tap" onClick={() => toggleFeel("vibrate")}>
            <div className="setrow__main"><span className="setrow__ic"><Vibrate size={17} /></span><span className="setrow__label">{t("Vibration")}</span></div>
            <div role="switch" aria-checked={feel.vibrate} aria-label={t("Vibration")} className={"switch" + (feel.vibrate ? " on" : "")}><div className="switch__dot" /></div>
          </div>
        )}
      </div>

      <div className="label">{t("Help")}</div>
      <div className="card setgroup">
        <div className="setrow setrow--tap" onClick={() => setSupportOpen((v) => !v)}>
          <div className="setrow__main"><span className="setrow__ic"><MessageCircle size={17} /></span><span className="setrow__label">{t("Chat with support")}</span></div>
          <ChevronRight size={16} />
        </div>
        {supportOpen && (
          <div className="gacc__support">
            {sent ? (
              <div className="gacc__sent"><Mail size={16} />{t("We'll reply by email")}</div>
            ) : (
              <>
                <input className="input" type="email" inputMode="email" autoComplete="email" placeholder={t("Your email")} value={email} maxLength={200} onChange={(e) => setEmail(e.target.value)} />
                <textarea className="input" rows={3} maxLength={2000} value={body} onChange={(e) => setBody(e.target.value)} />
                {err && <div className="err">{err}</div>}
                <button className="btn" disabled={sending} onClick={send}>{t("Send")}</button>
              </>
            )}
          </div>
        )}
        <div className="setrow setrow--tap" onClick={() => setLegalOpen((v) => !v)}>
          <div className="setrow__main"><span className="setrow__ic"><Scale size={17} /></span><span className="setrow__label">{t("Legal")}</span></div>
          <ChevronRight size={16} />
        </div>
        {legalOpen && LEGAL_DOCS.map((d) => (
          <div key={d.id} className="setrow setrow--tap setrow--sub" onClick={() => setDoc(d.id)}>
            <span className="setrow__label">{t(d.title)}</span><ChevronRight size={16} />
          </div>
        ))}
      </div>
      {doc && <LegalDocModal docId={doc} onClose={() => setDoc(null)} />}
    </div>
  );
}
```
Check and adapt before building:
- `LEGAL_DOCS` shape (`grep -n "export const LEGAL_DOCS" -A6 src/data/legal.ts`) — use its real id/title fields, and the same mapping Account.tsx uses at its legal list modal.
- Supabase client import path (`grep -rn "export const supabase" src/lib`).
- Input/error classes used elsewhere in Account.tsx (`input`, `err`) — reuse the real ones.
- Hidden for guests (do not render): booking history, expense statements, ID verification, phone check, notification settings, Sign out, Delete account. GuestAccount simply never renders them.

CSS append:
```css
.gacc__hero { display: flex; flex-direction: column; align-items: center; text-align: center; gap: 4px; padding: 18px 16px; }
.gacc__hi { font-weight: 800; font-size: 18px; margin-top: 6px; }
.gacc__sub { font-size: 13px; color: var(--muted); }
.gacc__btns { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; width: 100%; margin-top: 12px; }
.gacc__support { display: grid; gap: 8px; padding: 4px 14px 14px; }
.gacc__sent { display: flex; align-items: center; gap: 8px; font-size: 13px; color: var(--muted); padding: 6px 0; }
.setrow--sub { padding-left: 46px; }
```

- [ ] **Step 9: Swap Account for GuestAccount in the sheet**

In `src/App.tsx` Shell, inside `.acctsheet__scroll`, replace `<Account />` with `{guest ? <GuestAccount /> : <Account />}`; `import GuestAccount from "./screens/customer/GuestAccount";`.

- [ ] **Step 10: Visual check at 390×780**

As guest: Book (tour runs, 4 stops, no property handoff), bell (empty), Calendar (All + dashed Your home; empty state), Messages (empty), account sheet (mascot animates, rows as spec), cleaner list (short names, heart toast), profile (CTA + hint; no push/pay/warning). Compare each against mockup v6 and tighten spacing where the build looks looser than the mockup.

- [ ] **Step 11: Build + commit**

```bash
npm run build
git add src/screens/customer/Book.tsx src/components/AppBar.tsx src/components/AppTour.tsx src/screens/customer/CleanerDetail.tsx src/screens/customer/CleanerList.tsx src/screens/customer/Account.tsx src/screens/customer/GuestAccount.tsx src/App.tsx src/theme.css
git add -p src/screens/customer/Bookings.tsx   # stage ONLY the guest hunks
git commit -m "Guest mode: guest variants of Book, Calendar, profile, list, account sheet"
git push
```

---

### Task 9: Return to the held pick

**Files:**
- Modify: `src/App.tsx` (Shell)

- [ ] **Step 1: Effect**

In Shell add `guestPick, clearPick, cleaners, addresses, dataReady` to the destructure (expose `dataReady` from the store context if it isn't already: add `dataReady: boolean;` to `AppState` and `dataReady,` to the value). Imports: `import { pickToDraft } from "./lib/guest"; import { cityFromAddress } from "./data/addressPresets";`.

Add after the mount-nav effect:

```tsx
  useEffect(() => {
    if (!loggedIn || !guestPick || !dataReady) return;
    const base = JSON.parse(sessionStorage.getItem("booking-draft") || "{}");
    const home = addresses[0] ?? null;
    sessionStorage.setItem("booking-draft", JSON.stringify(
      pickToDraft(guestPick, base, home, home ? cityFromAddress(home.address) : ""),
    ));
    const c = cleaners.find((x) => x.id === guestPick.cleanerId);
    const city = home ? cityFromAddress(home.address) : "";
    const covers = !c || !city || !c.serviceCities?.length || c.serviceCities.includes(city);
    if (c && !home) sessionStorage.setItem("pick-addhome", "1");
    clearPick();
    nav(c && covers ? "/cleaner/" + guestPick.cleanerId : "/cleaners");
  }, [loggedIn, guestPick, dataReady]); // eslint-disable-line react-hooks/exhaustive-deps
```

Flow this produces:
- New sign-up: no homes → `/cleaner/:id` with the slot restored and the property sheet auto-open (Task 8 Step 5). Saving the home writes it into the draft (existing PropertySheet `onSaved`), so the home is pre-selected and the normal confirm/card/notification flow follows.
- Sign-in with existing homes: first home pre-selected, straight to confirm.
- Sign-in where the cleaner doesn't cover the first home's city: `/cleaners`, which already filters by `draft.city` (CleanerList.tsx:124) — this is the "see cleaners near you" outcome. There is no existing out-of-area banner in CleanerDetail, so none is added in this increment; the "See cleaners near you" string is added to i18n for increment 2.
- Cleaner no longer listed: `/cleaners` with the draft restored.

The mount effect that navigates to `/book` runs first; this effect runs after data is ready and wins.

- [ ] **Step 2: Build + commit**

```bash
npm run build
git add src/App.tsx src/context/AppStore.tsx
git commit -m "Guest mode: restore the held pick after sign-up or sign-in"
git push
```

---

### Task 10: Admin — Guest support list

**Files:**
- Modify: `supabase/functions/admin-api/index.ts`, `admin/src/App.tsx`
- Create: `admin/src/screens/GuestSupport.tsx`

- [ ] **Step 1: admin-api action**

`git pull`, then `grep -n "async function supportList\|case \"support\"" supabase/functions/admin-api/index.ts`. Next to `supportList` add:

```ts
async function guestSupportList() {
  return { rows: await q(admin.from("guest_support").select("id,email,body,created_at").order("created_at", { ascending: false }).limit(500)) };
}
```
Next to `case "support":` add:
```ts
      case "guestSupport": return json(await guestSupportList());
```

- [ ] **Step 2: Deploy**

```bash
SUPABASE_ACCESS_TOKEN=$(cat ~/.claude/secrets/supabase_token.txt) NODE_TLS_REJECT_UNAUTHORIZED=0 npx supabase functions deploy admin-api --project-ref cpudfwfepexswgmqdbnm --yes
```
Expected: `Deployed Functions on project cpudfwfepexswgmqdbnm: admin-api`.

- [ ] **Step 3: Screen**

`admin/src/screens/GuestSupport.tsx`:

```tsx
import { Row, useApi } from "../api";
import { Card, Loading, fmtTime } from "../ui";

export default function GuestSupport() {
  const { data, error, loading } = useApi<{ rows: Row[] }>("guestSupport", {}, 30_000);
  const rows = data?.rows ?? [];
  return (
    <>
      <h1>Guest support</h1>
      <Card>
        <Loading error={error} loading={loading && !data} />
        {data && rows.length === 0 && <p className="muted">No messages yet.</p>}
        {rows.length > 0 && (
          <div className="tablewrap">
            <table>
              <thead><tr><th>When</th><th>Email</th><th>Message</th><th /></tr></thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={String(r.id)}>
                    <td>{fmtTime(String(r.created_at))}</td>
                    <td>{String(r.email)}</td>
                    <td style={{ whiteSpace: "pre-wrap", maxWidth: 520 }}>{String(r.body)}</td>
                    <td><a className="btn" href={`mailto:${String(r.email)}?subject=${encodeURIComponent("Cinderella support")}`}>Reply</a></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </>
  );
}
```
Match `useApi`'s generic/return shape to `admin/src/screens/Support.tsx` (it may return `Row` directly rather than `{ rows }`) and the `Loading` props it uses.

- [ ] **Step 4: Nav + route**

In `admin/src/App.tsx`: add `Mail` to the lucide import, `import GuestSupport from "./screens/GuestSupport";`, a nav item next to Support (`{ to: "/guest-support", label: "Guest support", icon: Mail }` — copy the exact shape of the Support nav entry), and a route next to the Support route (`<Route path="/guest-support" element={<GuestSupport />} />`).

- [ ] **Step 5: Build admin + verify**

```bash
cd admin && npm run build && cd ..
```
Insert a test row with the verify script (Task 2 Step 4) and confirm it appears at `https://cinderella-admin-amber.vercel.app/#/guest-support` after deploy; then delete it (`delete from guest_support where email='verify@example.com'`).

- [ ] **Step 6: Commit**

```bash
git add supabase/functions/admin-api/index.ts admin/src/App.tsx admin/src/screens/GuestSupport.tsx
git commit -m "Admin: guest support inbox"
git push
```

---

### Task 11: Greek strings, e2e, final checks

**Files:**
- Modify: `src/data/i18n-el.ts`
- Create: `e2e/guest.spec.ts`

- [ ] **Step 1: Greek strings**

Check which already exist: `grep -n '"Book a cleaner"\|"Create account"\|"My properties"\|"Cards"\|"Send"\|"Sign in"\|"Saved"\|"Back"\|"Settings"\|"Help"\|"Legal"\|"Chat with support"\|"All"' src/data/i18n-el.ts`. Add the missing ones in the file's existing format:

```ts
  "Continue as guest": "Συνέχεια ως επισκέπτης",
  "Your home": "Το σπίτι σας",
  "Added at booking": "Προστίθεται στην κράτηση",
  "Create account to book": "Δημιουργήστε λογαριασμό για κράτηση",
  "Your pick is saved while you sign up": "Η επιλογή σας κρατιέται όσο εγγράφεστε",
  "Saved {name}": "Αποθηκεύτηκε: {name}",
  "Hi there": "Γεια σας",
  "You're looking around as a guest": "Περιηγείστε ως επισκέπτης",
  "Your stuff": "Τα δικά σας",
  "Saved cleaners": "Αποθηκευμένοι καθαριστές",
  "No cleanings yet": "Δεν υπάρχουν ακόμη καθαρισμοί",
  "Your email": "Το email σας",
  "We'll reply by email": "Θα απαντήσουμε με email",
  "Add your email and a message": "Προσθέστε email και μήνυμα",
  "Couldn't send. Try again.": "Δεν στάλθηκε. Δοκιμάστε ξανά.",
  "See cleaners near you": "Δείτε καθαριστές κοντά σας",
```

- [ ] **Step 2: e2e**

`e2e/guest.spec.ts` (copy helper imports from an existing spec, e.g. `e2e/feel.spec.ts`):

```ts
import { test, expect } from "@playwright/test";

test.use({ viewport: { width: 390, height: 780 } });

test.beforeEach(async ({ page }) => {
  page.on("dialog", (d) => d.dismiss());
  await page.goto("/");
  await page.evaluate(() => localStorage.clear());
  await page.goto("/");
});

async function enterGuest(page: import("@playwright/test").Page) {
  await page.getByRole("button", { name: "Continue as guest" }).click();
  const skip = page.getByRole("button", { name: /skip/i });
  if (await skip.isVisible({ timeout: 3000 }).catch(() => false)) await skip.click();
}

test("guest lands on Book with the guest where-card", async ({ page }) => {
  await enterGuest(page);
  await expect(page.getByText("Your home")).toBeVisible();
  await expect(page.getByText("Added at booking")).toBeVisible();
});

test("guest mode survives reload", async ({ page }) => {
  await enterGuest(page);
  await page.reload();
  await expect(page.getByText("Added at booking")).toBeVisible();
});

test("guest account sheet hides member-only rows", async ({ page }) => {
  await enterGuest(page);
  await page.getByRole("button", { name: "Account", exact: true }).click();
  await expect(page.getByText("You're looking around as a guest")).toBeVisible();
  await expect(page.getByText("Saved cleaners")).toBeVisible();
  await expect(page.getByText("Sign out")).toHaveCount(0);
  await expect(page.getByText("Delete account")).toHaveCount(0);
});

test("My properties opens sign-up overlay; Back returns", async ({ page }) => {
  await enterGuest(page);
  await page.getByRole("button", { name: "Account", exact: true }).click();
  await page.getByText("My properties").click();
  await expect(page.getByRole("heading", { name: "Create your account" })).toBeVisible();
  await page.getByRole("button", { name: "Back" }).click();
  await expect(page.getByRole("heading", { name: "Create your account" })).toHaveCount(0);
});

test("guest never requests public_agents", async ({ page }) => {
  const hits: string[] = [];
  page.on("request", (r) => { if (/\/rest\/v1\/(public_agents|reviews|users)\b/.test(r.url())) hits.push(r.url()); });
  await enterGuest(page);
  await page.waitForTimeout(2000);
  expect(hits).toEqual([]);
});
```

Run: `npm run e2e -- e2e/guest.spec.ts`
Expected: 5 passed.

- [ ] **Step 3: Full checks**

```bash
node --test --experimental-strip-types tests/guest.test.ts
npm run build
npm run e2e
set -a && . ./.env && set +a && NODE_TLS_REJECT_UNAUTHORIZED=0 node ~/.claude/scripts/cinderella_verify_guest_mode.mjs
```
Expected: all pass, `ALL OK`. Existing e2e (signed-in flows) must stay green.

- [ ] **Step 4: Commit**

```bash
git add src/data/i18n-el.ts e2e/guest.spec.ts
git commit -m "Guest mode: Greek strings + e2e"
git push
```

- [ ] **Step 5: Manual check on the live PWA (Playwright, 390×780) after Vercel deploys**

1. Fresh storage → Login → Continue as guest → Book, tour runs.
2. Every tab + account sheet renders; hidden rows absent.
3. Heart a cleaner, reload → still guest, heart kept, toast shown on heart.
4. Profile → Create account to book → held-pick card visible → sign up → back on `/cleaner/:id` with slot restored and property sheet open → add home → home selected → confirm works.
5. New session: guest → heart + pick → Sign in with an existing test account → favourites merged, pick restored with first home.
6. Guest support form sends; row visible in admin Guest support; delete the test row.
7. Signed-in regression: Book, profile CTA, Account unchanged.

Delete any test accounts created in step 4 afterwards — ask the user before deleting.
