# Phase 5 · Increment 1 — Guest mode

Date: 2026-12-18
Mockup (approved): `.superpowers/brainstorm/1930-1797588774/content/phase5-inc1-guest-v6.html`

## Goal

A new user can look around the whole customer app without an account. Every tab, screen, tour and setting looks and works as it does for members. The only action that needs an account is **booking a clean**; at that point the user does the full onboarding (create account, confirm email, add their home) and lands back on the cleaner they picked, ready to confirm.

## Non-goals

- No change to the signed-out default: the Login page stays as is.
- No guest home/property question. No guest bookings, payments, messages or reviews.
- No guest Agent mode (the Agent switch leads to cleaner sign-up).
- Increments 2–4 of Phase 5 (smart defaults, checklist, chips, etc.) are separate specs.

## User flow

1. **Login** — unchanged, plus one ghost button under Sign in: **Continue as guest**.
2. Tap → app opens on **Book** as a guest. Guest mode is remembered on reopen until they sign in or sign up.
3. Guest uses the app freely (details below).
4. On a cleaner profile the CTA reads **Create account to book**, hint *Your pick is saved while you sign up*.
5. Tap → existing sign-up screen, with a "held pick" card at the top (cleaner avatar, name, date/time, Saved tag).
6. Normal onboarding: create account → confirm email → add home.
7. After the home is added, the app routes back to `/cleaner/:id` with the held date/time/hours and the new home pre-selected. Card, notifications and confirm work exactly as for members. If the cleaner doesn't cover the new home's city, the existing "not in your area" rule applies and offers **See cleaners near you**.

Signing in (instead of signing up) from any guest prompt also restores the held pick and favourites.

## Screen-by-screen behaviour

| Screen | Guest behaviour |
|---|---|
| Book | Identical layout: profile icon, Customer/Agent switch, bell, date/time/hours, Search, 4-stop tour. The property card shows **Your home · Added at booking** (no form, not tappable as an editor). Search works with no city filter (CleanerList already skips the city filter when `draft.city` is empty). |
| Customer/Agent switch | Tapping Agent opens cleaner sign-up (existing agent sign-up path). |
| Bell | Opens the normal notifications panel, empty state. |
| Calendar | Real calendar component. Property chips: **All** + dashed **+ Your home** (opens sign-up). Upcoming empty state *No cleanings yet* + **Book a cleaner** (→ Book). |
| Messages | Unchanged; existing empty state. |
| Account sheet | Top card: animated mascot, *Hi there* / *You're looking around as a guest*, **Create account** + **Sign in**. "Your stuff": My properties → sign-up, Cards → sign-up, Saved cleaners (count) works locally. Settings: Appearance, Language, Feel (Sounds, Vibration — device-only). Help: Chat with support (email form), Legal. **Hidden:** booking history, expense statements, ID verification, phone check, notification settings, Sign out, Delete account. |
| Cleaner list | Full list of approved cleaners, all sorts/filters. Names shortened to first name + surname initial ("Maria K."). Hearts work and show toast *Saved Maria K.*. |
| Cleaner profile / reviews | Full profile: photo, rating, reviews (with list page), level, rate, bio, availability, price breakdown for the chosen slot. CTA replaced as above. Notifications card, Pay with, and the "Add a property" warning are hidden for guests. |

## Architecture

### 1. Guest state (`AppStore`)

- New persisted flag `guest: boolean` in the `cinderella-state-v11` blob (default `false`).
- `continueAsGuest()` sets `guest = true`, `role = "customer"`. `loggedIn` stays `false`.
- New derived `inApp = loggedIn || guest` used where the app decides whether to show the Shell.
- Guest data held locally under the same blob, namespaced `guestData`:
  - `favourites: string[]`
  - `pick: { cleanerId, date, time, duration } | null`
  - `draft` (date/time/hours) — reuse the existing draft shape.
- `toggleFavourite` / draft setters write to `guestData` when `guest && !loggedIn`.
- On successful sign-in or sign-up: merge `guestData.favourites` into the account's favourites (union, de-duped), keep `pick`, set `guest = false`, clear `guestData` except `pick` until it's consumed (step 7).
- Logout never sets guest mode; a signed-out user returns to Login.

### 2. App gate (`App.tsx` ~721)

`content = !loggedIn && !guest ? <Login/> : ...`. Consent/prefs/biometric prompts are skipped for guests (they only apply to accounts). `branded`/splash logic uses `inApp` in place of `loggedIn`.

### 3. Data loading (`AppStore` ~1578)

The cleaner + review fetch effect currently returns early when `!loggedIn`. Change:

- If `loggedIn` → existing behaviour (`public_agents`, `reviews`).
- Else if `guest` → fetch `guest_agents` and `guest_reviews` (below), map through `agentRowToCleaner` (missing `serviceCities` → empty list; name already shortened), same `dataReady`/splash settling.
- Splash ready check: treat `guest` like `loggedIn` for the `dataReady` gate.
- Busy-slot RPC, notifications, messages, support realtime and all other per-user loaders stay `loggedIn`-only.

### 4. Database (new migration `guest_mode.sql`)

**`guest_agents` view** — same row filter as `public_agents` (copied from the live definition at build time via `pg_get_viewdef`, incl. the staff/ID/push rules and test-user hiding), but exposes only:

- `id`
- `name` → shortened server-side: first word + space + first letter of last word + `.`
- `agent_profile` reduced to an allow-list: `photoUrl, rateWeekday, rateWeekend, bio, languages, daySchedule, workDays, workStart, workEnd, timeOff, instantBook` (badges such as Top rated / New are derived client-side via `cleanerBadges`, as today)
- `customer_rating`, `customer_reviews_count`
- company `display_name`, `logo_url` (badge only)

Never exposed: surname, email, phone, payout fields, `displayName` (may contain full name), address, `city`, `serviceCities`. Guests don't filter by city; the "not in your area" check only runs after sign-up (step 7), when the full `public_agents` row is loaded.

`grant select on guest_agents to anon;` revoke all write privileges.

**`guest_reviews` view** — `cleaner_id, author (first name + initial), rating, text, date` for cleaners present in `guest_agents`. No `author_id`. `grant select to anon`.

Base tables' RLS unchanged.

**Guest support** — table `guest_support(id uuid pk, email text not null, body text not null, created_at timestamptz default now())` with checks `length(email) between 5 and 200`, `email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'`, `length(body) between 1 and 2000`. RLS: anon `insert` only, no select/update/delete. Admin dashboard (`admin-api`) gets a read endpoint and a "Guest support" list; admins reply by email.

### 5. Guest prompts (one component)

`GuestGate` — a small hook + sheet: `requireAccount(reason, onAfter?)`. Used by:

- Cleaner profile CTA (stores `pick` first)
- My properties, Cards, Calendar "+ Your home", Agent switch (opens agent sign-up variant)

It opens the existing sign-up screen (Login in signup mode) as an overlay on top of the Shell; Back returns to where the guest was. Sign-up carries the held-pick card when `pick` is set.

### 6. Return to pick

After onboarding finishes (account created, email confirmed, first home added), if `pick` exists: navigate to `/cleaner/:pick.cleanerId`, restore date/time/duration into the draft, select the new home, then clear `pick`. If the cleaner is no longer listed, go to `/cleaners` with the draft restored.

## Copy (all via `t()`, Greek in `src/data/i18n-el.ts`)

Continue as guest · Your home · Added at booking · Create account to book · Your pick is saved while you sign up · Saved · Saved {name} · Hi there · You're looking around as a guest · Create account · Sign in · Your stuff · My properties · Cards · Saved cleaners · No cleanings yet · Book a cleaner · + Your home · Your email · Send · We'll reply by email · See cleaners near you

## Error handling

- `guest_agents`/`guest_reviews` fetch error → log + settle, same 4 s safety net as today; empty states render.
- Guest support insert error → inline error under the form, keep the text.
- Held pick for a cleaner who disappears → fall back to `/cleaners`.
- Corrupt/unknown `guestData` → reset to empty.

## Security

- Anon can read only `guest_agents` and `guest_reviews` (narrow column lists) and insert into `guest_support`.
- `public_agents` stays as-is for signed-in users; it is **not** used in guest mode.
- Verify after migration with anon key: `select * from guest_agents` returns only allow-listed keys; `select` on `users`, `reviews`, `public_agents`-sensitive columns, and `guest_support` is denied/empty.

## Testing

- Unit: name shortening helper (client fallback mirrors SQL), favourites merge, pick restore.
- Migration verify SQL (anon role) in `.claude\scripts`.
- Manual on the live PWA (Playwright, 390×780):
  1. Fresh install → Login → Continue as guest → Book, tour runs.
  2. Every tab + account sheet renders; hidden rows absent.
  3. Heart a cleaner, reopen app → still guest, heart kept.
  4. Profile → Create account to book → sign up → confirm email → add home → back on profile with slot + home → confirm.
  5. Sign in instead of sign up → favourites merged, pick restored.
  6. Guest support form submits; row visible in admin dashboard.
  7. Signed-in flows unchanged (regression on Book, profile CTA, Account).
