# Handover — Phase 5 · Increment 1 (Guest mode)

From: the "guest mode" chat. To: the "engagement" chat.
Date: 2026-12-18. Repo HEAD when written: `4f04f8f`.

The point of this note: show exactly what the guest-mode chat did, what it was going to build, and how. If you (the engagement chat) have already built any item below, skip it. If you haven't, either build it as described or leave it to the guest-mode chat. Don't build a second version.

---

## 1. Status

| Item | State |
|---|---|
| Brainstorm + mockups v1–v6 | Done. User approved **v6**: `.superpowers/brainstorm/1930-1797588774/content/phase5-inc1-guest-v6.html` (9 screens). Older versions deleted. |
| Spec | Done, committed `b21204b`: `docs/superpowers/specs/2026-12-18-growth-guest-mode-design.md`. **This is the source of truth.** |
| User review of spec | **Approved** 2026-12-18. |
| Implementation plan | **Done**, committed `f0c2f87`: `docs/superpowers/plans/2026-12-18-guest-mode.md` (11 tasks, full code, self-reviewed). It supersedes §5 below where they differ (see §7). |
| Execution mode | **Subagent-driven.** User decided 2026-12-18; don't ask again. |
| Code / SQL | **None written.** No migration run, no src changes. |

**Resume (guest-mode work):** `git pull` → read the plan → start Task 1 with `superpowers:subagent-driven-development` (fresh implementer subagent per task, full task text in the prompt, omit the model param, review each diff before the next task). Commit + push after each task.

The user already settled the overlap in your chat ("Keep committed v6"). Your engagement spec (`b37e05b`, line 14) correctly says guest mode follows the guest spec, and that sections A–D of `phase5.html` are superseded.

---

## 2. What guest mode is (short version)

- The Login page stays the default. One new ghost button under Sign in: **Continue as guest**.
- A guest gets the **full app**: every tab, screen, the 4-stop tour and settings look and work as for members. Nothing is cut off; the goal is to impress them.
- **Only booking needs an account.** On a cleaner profile the CTA becomes **Create account to book**. Tapping it saves the pick (cleaner + date/time/hours) and opens the normal sign-up. After create account → confirm email → add home, the app returns to that cleaner with the slot and new home pre-selected, ready to confirm.
- Signing in (instead of signing up) also restores the pick and merges favourites.

See the spec's screen-by-screen table for every screen's guest behaviour.

### Locked decisions (don't change without the user)
- Guests see a cleaner's **first name + surname initial** ("Maria K."), photo, rating, reviews, rate, bio and availability.
- Guests **never** see surname, phone, email, `displayName`, address, `city` or `serviceCities`. Guests don't filter by city.
- Guest data comes from **new narrow views** (`guest_agents`, `guest_reviews`), never `public_agents`.
- No guest home question, bookings, payments, messages, reviews or Agent mode. The Agent switch goes to cleaner sign-up.
- UI rules: compact, no emojis (line SVGs), minimal helper text, mascot always animated, no guilt messages. All strings go through `t()`, with Greek in `src/data/i18n-el.ts`. The shipped build must be more refined than the mockup.

---

## 3. Ownership split (proposed, to avoid double work)

| Area | Owner |
|---|---|
| `guest` flag, `guestData`, `continueAsGuest`, the App gate, guest data loading | Guest-mode chat |
| Migration `supabase/guest_mode.sql`: `guest_agents`, `guest_reviews`, `guest_support` + anon grants | Guest-mode chat |
| `GuestGate` (`requireAccount`), sign-up overlay with held-pick card, return-to-pick | Guest-mode chat |
| Guest screens (Book property card, Calendar chips, Account sheet guest card, short names, hidden rows) | Guest-mode chat |
| Admin "Guest support" list + `admin-api` read action | Guest-mode chat |
| `guest_metrics` table, `guest_metric(kind)` RPC, `users.from_guest`, the admin Guests funnel card | **Engagement chat** (your §5.3) |
| `level` column on `public_agents` and `guest_agents` | **Engagement chat** (your data model) |
| Everything else in the engagement spec (Feel, streaks, credits, referrals, pricing trigger, the Engagement admin page) | **Engagement chat** |

---

## 4. Interface contract between the two features

Follow these so both sides fit without rework.

1. **`guest_agents` column order.** The guest-mode chat creates the view. When you add `level`, use `create or replace view` and **append `level` as the last column** (Postgres rejects reordering existing columns). If you get there first and the view doesn't exist yet, add `level` in your migration only after `guest_mode.sql` has run, or tell the user to run guest mode first.
2. **Funnel hook points.** The guest-mode code will leave clearly named call sites so you only have to wire `guest_metric`:
   - `continueAsGuest()` in `AppStore` → "browsed" (you dedupe per device per day).
   - The **Create account to book** tap in `CleanerDetail` (inside `requireAccount("book", …)`) → "tapped book".
   - At sign-up, a `cameFromGuest` boolean will be available in `AppStore` (true when `guest` was set at the moment of sign-up). Use it to set `users.from_guest`.
   - The guest-mode chat will **not** create `guest_metrics`, `guest_metric()` or `from_guest`.
3. **Admin panel.** Both chats add a nav item in `admin/src/App.tsx`: you add `/engagement` after Overview; guest mode adds **Guest support** next to the existing support screens. Both add new `admin-api` actions (`engagement`, `guest_support_list`). Pull before editing these two files.
4. **`AppStore.tsx` is shared.** Guest mode touches state shape/persist, the fetch effect (~1578–1616), `toggleFavourite` (~2843) and the sign-in/sign-up success paths. Your pricing/credits work touches booking creation and pricing. Pull/rebase before each edit; keep diffs local to these regions.
5. **`feel.ts`** (your commit `4f04f8f`): guest mode will use it if useful (e.g. the heart tap), but won't change it.

---

## 5. Implementation plan (what the guest-mode chat was going to build, in order)

File anchors are as of `4f04f8f`. Re-check line numbers before editing.

### Task 1 — Migration `supabase/guest_mode.sql`
- Read the live `public_agents` definition (`select pg_get_viewdef('public_agents', true)` via the Management API). Latest source in the repo: `supabase/staff_id_policy.sql`.
- `create view guest_agents` with the **same row filter** (staff/ID/push rules, test-user hiding). Expose only:
  - `id`
  - `name`, shortened server-side: first word + space + first letter of last word + `.`
  - `agent_profile` reduced to an allow-list via `jsonb_build_object`: `photoUrl, rateWeekday, rateWeekend, bio, languages, daySchedule, workDays, workStart, workEnd, timeOff, instantBook`
  - `customer_rating`, `customer_reviews_count`
  - company `display_name`, `logo_url`
- `create view guest_reviews`: `cleaner_id, author` (first name + initial), `rating, text, date`, only for cleaners in `guest_agents`. No `author_id`.
- `create table guest_support (id uuid pk default gen_random_uuid(), email text not null, body text not null, created_at timestamptz default now())`:
  - checks: `length(email) between 5 and 200`, `email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'`, `length(body) between 1 and 2000`
  - RLS on; anon **insert only**; no select/update/delete policies.
- `grant select on guest_agents, guest_reviews to anon;` Revoke everything else on them.
- Base-table RLS unchanged. `public_agents` untouched.
- Run via the Management API. Verify with the anon key, using a script in `C:\Users\schrysostomou\.claude\scripts`:
  - `guest_agents` rows contain only allow-listed keys.
  - Anon gets denied/empty on `users`, `reviews`, `public_agents` and `guest_support` select.

### Task 2 — Guest state in `src/context/AppStore.tsx`
- Add persisted `guest: boolean` to the `cinderella-state-v11` blob (`KEY` at :572). Default `false`.
- Add `guestData: { favourites: string[]; pick: { cleanerId, date, time, duration } | null }`. Corrupt or unknown → reset to empty.
- Add `continueAsGuest()`: sets `guest = true`, `role = "customer"`. `loggedIn` stays false.
- Add derived `inApp = loggedIn || guest`.
- `toggleFavourite` (:2843) writes to `guestData.favourites` when `guest && !loggedIn`. `favourites` exposed to screens = guest list in guest mode.
- On sign-in/sign-up success: union-merge guest favourites into account favourites, set `cameFromGuest`, set `guest = false`, clear `guestData` except `pick`.
- Logout never sets guest. A signed-out user returns to Login.
- Also check `src/main.tsx:15`: it reads `loggedIn` from the blob directly (splash/boot), so it needs `|| guest`.

### Task 3 — Data loading (AppStore ~1578–1616, splash gate ~1568)
- `loggedIn` → existing `public_agents` + `reviews` fetch (:1590).
- `guest` → fetch `guest_agents` + `guest_reviews`, map through `agentRowToCleaner` (`src/data/cleaners.ts`). Missing `serviceCities` → `[]`. The name is already short.
- Splash `dataReady`: treat `guest` like `loggedIn`. Keep the same 4 s safety net and error → log + settle.
- Busy-slot RPC, notifications, messages, support realtime and other per-user loaders stay `loggedIn`-only.
- The re-fetch at ~2815 (`public_agents` after a review) stays logged-in only.

### Task 4 — App gate (`src/App.tsx` ~704/721)
- `content = !loggedIn && !guest ? <Login/> : …`
- Skip consent/prefs/biometric prompts for guests.
- Branded/splash logic uses `inApp` instead of `loggedIn`.

### Task 5 — Login button
- Ghost button **Continue as guest** under Sign in → `continueAsGuest()` → lands on Book; the tour runs as normal.

### Task 6 — `GuestGate` (new `src/components/GuestGate.tsx` + hook)
- `requireAccount(reason, onAfter?)` with reasons `book | properties | cards | addHome | agent`.
- Opens the existing sign-up (Login in signup mode) as an overlay over the Shell. Back returns to where the guest was.
- `agent` opens the existing cleaner sign-up path.
- When `pick` is set, sign-up shows the held-pick card at the top: cleaner avatar, name, date/time, "Saved" tag.

### Task 7 — Guest screens
- **Book:** property card shows **Your home · Added at booking** (not an editor). Search works with no city (CleanerList already skips the city filter when `draft.city` is empty).
- **Bell:** normal panel, empty state.
- **Calendar:** real component. Chips: **All** + dashed **+ Your home** (→ `requireAccount("addHome")`). Empty state *No cleanings yet* + **Book a cleaner**.
- **Messages:** unchanged empty state.
- **Account sheet** (`src/screens/customer/Account.tsx`):
  - Top card: animated mascot, *Hi there* / *You're looking around as a guest*, **Create account** + **Sign in**.
  - "Your stuff": My properties → gate, Cards → gate, Saved cleaners (count, works locally).
  - Settings: Appearance, Language, Feel (Sounds, Vibration — device-only). Help: Chat with support (guest email form → `guest_support` insert, inline error keeps text), Legal.
  - **Hidden:** booking history, expense statements, ID verification, phone check, notification settings, Sign out, Delete account.
- **CleanerList / CleanerDetail / reviews:** full list and profile. Hearts work with toast *Saved {name}*. CTA → **Create account to book** + hint *Your pick is saved while you sign up* (stores `pick`, then `requireAccount("book")`). Hide the Notifications card, Pay with, and the "Add a property" warning for guests.

### Task 8 — Return to pick
- After onboarding ends (account + email confirmed + first home added), if `pick` exists:
  - navigate to `/cleaner/:id`
  - restore date/time/duration into the draft
  - select the new home
  - clear `pick`
- If the cleaner is gone, go to `/cleaners` with the draft restored.
- If the cleaner doesn't cover the home's city, the existing "not in your area" rule applies, with **See cleaners near you**.

### Task 9 — Admin "Guest support"
- `admin-api`: `guest_support_list` (service role read). `admin/src`: a simple list (email, body, date). Admins reply by email.

### Task 10 — Copy
- All new strings via `t()` with Greek in `i18n-el.ts`. Full list is in the spec's "Copy" section.

### Task 11 — Tests and verification
- Unit: name shortener (client fallback mirrors SQL), favourites merge, pick restore.
- Migration verify SQL (anon role) in `.claude\scripts`.
- Live PWA via Playwright at 390×780:
  1. fresh install → guest → tour
  2. all tabs and the account sheet; hidden rows absent
  3. heart + reopen keeps guest and heart
  4. profile → sign up → confirm → add home → back on profile → confirm
  5. sign in path merges favourites and restores the pick
  6. guest support row visible in admin
  7. signed-in regression on Book, the profile CTA and Account
- Commit + push after each task (Vercel auto-deploys). Run migrations and deploy edge functions directly; never ask the user.

---

## 6. If you've already done any of this

Check before skipping, then tell the user which tasks are already done:

- `git grep -n "guest_agents\|guestData\|continueAsGuest\|GuestGate\|guest_support"`
- `supabase/` for `guest_mode.sql` or any guest view
- `admin/src/App.tsx` for a Guest support item

Anything not found stays with the guest-mode chat, per §3.

---

## 7. Plan vs this note (2026-12-18, plan `f0c2f87`)

The plan is the build source. Where it differs from §5:

- **Task order (plan):**
  1. `src/lib/guest.ts` + `tests/guest.test.ts` (TDD; run with `node --test --experimental-strip-types tests/guest.test.ts`; tests sit outside `src` because tsconfig only includes `src`). Types `GuestPick`, `GuestData`, `GateReason`; helpers `emptyGuestData`, `shortName`, `mergeFavourites`, `sanitizeGuestData`, `pickToDraft`.
  2. `supabase/guest_mode.sql` + anon verify script `~/.claude/scripts/cinderella_verify_guest_mode.mjs`.
  3. AppStore guest state.
  4. Guest fetch branch + splash `(!inApp || dataReady)`.
  5. `main.tsx` + App gate (`<Shell key="guest"/>`).
  6. Login: `initialMode`, `onBack`, `pick` props, Continue as guest, held-pick card.
  7. `GuestGate` component.
  8. Guest screens + new `src/screens/customer/GuestAccount.tsx` (Shell swaps it in for `Account` when `guest`).
  9. Return-to-pick effect in Shell.
  10. admin-api `guestSupport` action + `admin/src/screens/GuestSupport.tsx` + `/guest-support` route.
  11. Greek strings, `e2e/guest.spec.ts` (5 tests), live PWA check.
- **Security addition:** `revoke select on public.public_agents from anon;` (anon should never read it). The verify script checks this, the guest view key allow-lists, and that `users`/`reviews`/`guest_support` select is denied.
- **`guest_agents` columns** (order fixed): `id, name, agent_profile, customer_rating, customer_reviews_count, company_name, company_logo`. Engagement appends `level` last.
- **Guest favourites/pick persist** in the `cinderella-state-v11` blob as `guest` + `guestData`.
- **Agent switch** for guests calls `requireAccount("agent")`; intent survives sign-up via `sessionStorage["guest-intent"]="agent"`, and AppBar opens BecomeCleaner after login.
- **Return to pick:**
  - The pick is written into `sessionStorage["booking-draft"]` and the app navigates to `/cleaner/:id`.
  - If there's no home yet, `sessionStorage["pick-addhome"]` auto-opens the PropertySheet on CleanerDetail, and its existing `onSaved` selects the new home.
  - If the cleaner is gone, or doesn't cover the first home's city, the app goes to `/cleaners` (which already filters by `draft.city`).
  - **There is no existing "not in your area" banner** in CleanerDetail, so none is built now; the "See cleaners near you" string is added for increment 2.
- **Engagement hook comments** left in code: `// engagement: guest_metric('browsed')` in `continueAsGuest`, `// engagement: guest_metric('tapped_book')` in `requireAccount("book")`, and `cameFromGuest` in `doSignup` with `// engagement: users.from_guest`.
- **Admin-api action name** is `guestSupport` (not `guest_support_list`).
- **Feel** settings stay visible for guests (agreed with the engagement chat).

## 8. Phase 5 increments after this one

The user approved all 9 ideas, delivered in increments. Increment 1 is guest mode. Increments 2–4 each get their own mockup → spec → plan:
- smart defaults
- guest home builder
- setup checklist
- quick-pick chips
- price context
- loss-aversion reminders
- empty states
- cleaner profile polish
- gestures

The per-screen rule still applies: real screenshot vs new mockup, approval before code.
