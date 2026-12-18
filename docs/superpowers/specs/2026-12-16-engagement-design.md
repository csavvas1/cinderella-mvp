# Engagement features (Duolingo-style) — design

Date: 2026-12-18 (brainstorm started 2026-12-16)
Approved mockups (in `.superpowers/brainstorm/`, git-ignored):

| Phase | Mockup |
|---|---|
| 1 Customers | `273-1797415278/content/phase1-now-vs-new.html` (A, B, C, E, F) |
| 2 Feel | `273-1797415278/content/phase2-now-vs-new.html` (all) |
| 3 Cleaners | `273-1797415278/content/phase3-cleaners-v3.html` + `phase3-round2.html` (round 2 overrides A, E, H) |
| 4 Hosts | `2429-1797591030/content/phase4-v2.html` (A, B, E, F, G, H) |
| 5 Admin | `2429-1797591030/content/phase5.html` section E only |

Guest mode (Phase 5 growth) is **not** in this spec. It follows the committed
`2026-12-18-growth-guest-mode-design.md` (v6, "Continue as guest"). Sections A–D of
`phase5.html` are superseded by it. This spec only adds guest funnel counting (§5.3).

## Goal

Give hosts and cleaners reasons to come back that are tied to real work: rebooking,
reliable weekly cleans and good reviews. The platform must stay profitable on every
booking.

## Global rules

- No emojis in UI, push text or emails. Use line-icon SVGs only.
- Keep the UI minimal. Don't add helper text, badges or summaries beyond what the mockups show.
- Every new string goes through `t()`, with Greek in `src/data/i18n-el.ts`.
  - Push text is sent in the user's app language.
- Motion respects `prefers-reduced-motion`. Under reduced motion, keep only the end state (no spin, no confetti).
- The mascot is always animated, never a static picture.
- The shipped UI must be more refined and smooth than the mockups. The mockups fix layout and content, not pixel values.
- Money is always shown in euros, never as a percentage ("€2.76 off").
- Only completed bookings count.
  - "Completed" means `status = 'completed'` and no approved full refund (`refund->>'status' = 'approved'` with the full amount).
  - Payments aren't live yet, so "paid" means completed and not fully refunded.
  - Cancelled and declined bookings never count.
- Weeks run Monday to Sunday, `Europe/Nicosia`.

## Build order

Each phase gets its own implementation plan, built and shipped in this order:

1. **Phase 2 (Feel).** No data changes.
2. **Phase 1 (Customers).** Uses Phase 2 motion.
3. **Phase 3 (Cleaners).** Adds the stats rollup used by later phases.
4. **Phase 4 (Hosts).** Adds pricing changes and the admin Rewards tab.
5. **Phase 5 (Admin Engagement page).** Reads data from phases 3–4.

---

## Phase 1 — Customers

### 1A. "Sparkling!" pop-up
- **When it shows:**
  - The first app open after a booking moves to `completed`, if that booking has no rating yet.
  - Once per booking. "Seen" is stored locally per booking id.
  - It never shows over checkout, chat or an active sheet. It waits for Book or Calendar.
- **Content:**
  - Proud mascot (1E) and a one-tap 1–5 star row.
  - 4–5 stars: thank-you, then a **Book {cleaner} again** button. This prefills cleaner, property and 4h, then opens the cleaner profile with the day and time empty.
  - 1–3 stars: the existing review flow, no rebook prompt.
- **Closing:** "Not now", X or tapping outside closes it for good for that booking.
- **Rating:** the star tap writes the rating through the existing review save path.

### 1B. Calendar finished card
Add a **Book {cleaner} again** button, with the same prefill as 1A. Review and Request refund stay.

### 1C. Review "Thank you" step (4–5 stars only)
- Add a "Book again" box: mascot, plus a choice of **Every week / Every 2 weeks / Just once**.
- Picking an option opens the cleaner profile prefilled. Weekly and every-2-weeks set the existing recurrence on the draft.
- The step no longer auto-closes. "Maybe later", X or tapping outside closes it.

### 1E. Mascot "proud" pose
- New `MascotMood` value `"proud"` in `src/components/Mascot.tsx`: arms up, closed happy eyes, gold sparkles.
- Motion: one bounce, then a looping happy sway.
- Optional speech bubble, rotating every 3s through: "{property} is sparkling!", "{cleaner} nailed it!".

### 1F. Notification wording (push + bell, Greek too)

| Event | Source | New text |
|---|---|---|
| Job done | `agent-job-update` | "{property} is sparkling! {cleaner} just finished. Tap to rate her, it takes one second." |
| Review reminder 1 | `review-reminders` | "How did {cleaner} do? One tap is all it takes. Your stars help {cleaner} get more work." |
| Review reminder 2 | `review-reminders` | "Got a second? {cleaner} would love to hear how {property} turned out." |
| 2h before | `booking-reminders` | "{cleaner} is on her way soon. She arrives around {time} at {property}. Anything to tell her? Message her in the app." |

- Cleaners have no gender field, so "her" and "she" are replaced by the cleaner's first name (e.g. "Tap to rate Elena", "Elena is on the way soon").
- No new notification types, no guilt wording. Emails stay unchanged.

---

## Phase 2 — Feel

### 2A. Buttons
- Pressing a `.btn` sinks it 1–2px and shrinks it to 0.97, then it springs back (~180ms) with a soft shadow.
- CSS only, in `src/theme.css`.

### 2B. "You're booked" celebration (`Confirmed.tsx`)
- **Instant booking:**
  - Golden ring pulse.
  - About 2s of full-screen confetti in brand colours (teal, sun, coral).
  - Success buzz and chime, following 2D.
- **Mascot sequence:**
  - Crouch, jump with one smooth 360° spin, land with a squish, bounce, then keep swaying.
  - The shadow shrinks while the mascot is in the air.
  - The spin is a single transform animation on the GPU (no layout thrash) and must hold 60fps on a mid-range Android.
- **"Request sent"** (needs approval): the mascot waves, no confetti, no chime.

### 2C. Earnings count-up (cleaner Earnings)
- The total and the work/referral amounts roll up in under 1s with ease-out, then jobs, hours and €/h.
- Runs once per visit to the screen.
- Customer prices never animate.

### 2D. Settings "Feel" group
- **Sounds:** on by default. Uses short bundled audio, so it stays quiet when the phone is on silent (the OS rule for web audio).
- **Vibration:** on by default. Uses `navigator.vibrate`. The row only shows where vibrate exists, so it's hidden on iPhone.
- Both preferences are stored locally, like `themePref`.

| Moment | Buzz | Chime |
|---|---|---|
| Booking confirmed | yes | yes |
| Sparkling pop-up | yes | yes |
| Star tap | tiny tick | no |
| Cleaner accepts | yes | no |
| Job done | yes | yes |
| Pull-to-refresh done | tiny tick | no |
| Errors | never | never |

---

## Phase 3 — Cleaners

### 3.1 Levels
Levels never drop. Moving up needs **both** the job count and the rating.

| Level | Completed jobs | Rating | Other | Tag colour |
|---|---|---|---|---|
| 1 Starter | 0+ | – | – | shows "New" (today's tag) |
| 2 Rising | 10+ | 4.5+ | – | teal |
| 3 Pro | 25+ | 4.6+ | – | soft gold |
| 4 Expert | 40+ | 4.7+ | – | soft coral |
| 5 Royal | 100+ | 4.8+ | cleaner cancellations < 3% of jobs | dark |

- **Jobs:** completed bookings where `cleaner_id` is the cleaner.
- **Rating:** the same average shown on the profile today.
- **Perks:**
  - Level tag.
  - Search boost (3.6).
  - Priority support (Expert+). Their support threads are flagged in the admin Support list.
  - **Expert:** bigger invite bonus. `referral.referrerShare` rises from 0.025 to **0.035** for Expert+ inviters.
  - **Royal:** lower Cinderella fee. Cleaner commission is cut by **1 percentage point** (5% to 4% at today's rate) in `enforce_booking_price`.
  - Both paid-perk values are stored in `platform_settings.rewards.cleanerPerks` and can be edited in the admin Rewards tab. The amounts above are proposed defaults; the mockups approved the perks, not the amounts.

### 3.2 Cleaner week streak
Weekly, Monday to Sunday.

| This week | Streak |
|---|---|
| First completed job, and no cleaner cancel this week | +1, applied right away |
| No jobs, or time off | paused |
| Cleaner cancels or doesn't show | back to 0, right away |

A cancel after the +1 in the same week still resets to 0.

### 3.3 Badges (14)
| Badges | How to earn |
|---|---|
| First clean | first completed job |
| 10 / 50 / 100 / 250 cleans | 4 job-count badges |
| 4 / 12 / 26-week streak | 3 streak badges |
| 5-star run | 10 five-star reviews in a row |
| Rock solid | 25 jobs in a row with no cancel by them |
| Weekend hero | 10 jobs on a Saturday or Sunday |
| Turnover pro | 25 cleans of properties connected to Airbnb or Booking |
| Regulars | 5 different hosts booked them again |
| Team builder | a cleaner they invited unlocked a referral month (`referral.ts` rules) |

### 3.4 Screens
- **A. Jobs header (compact):**
  - Level chip (mark, name, tiny progress bar). Tapping it opens Levels (H).
  - Streak chip (flame and weeks). Tapping it opens Achievements (C).
  - Instant booking becomes a small switch on the "pending / accepted" line, with a tooltip the first time.
  - The job list starts about 80px higher than today.
  - A new cleaner sees "Starter" and no flame.
- **B. Earnings level card:**
  - A progress ring and exactly what's missing ("12 more jobs", rating check).
  - One line on what the next level gives.
  - Latest badges, with "See all" opening C.
- **C. Achievements sheet:**
  - Earned badges in colour, with the month earned.
  - "Next up" shows locked badges in grey with progress ("18 of 25"), closest first.
  - Includes a streak rules link.
- **D. Level-up overlay and badge toast:**
  - **Level up:** full screen, shown once, on the next app open on Jobs or Earnings. Phase 2 jump and spin, confetti, slowly turning golden rays, what it unlocked and what's next, then "Keep going". **No share button** (social sharing was dropped).
  - **New badge:** a 3s toast from the top. Tapping it opens C. Several badges queue one after another.
  - Neither ever shows over a live job, chat or payment screen.
- **E. Customer list and profile:**
  - The level tag sits where "New" is today, one tag per cleaner.
  - The level tag replaces "Top rated" and "100+ jobs" (removed from `cleanerBadges`, `src/data/cleaners.ts:546`).
  - The list summary has only two tiles: average €/h and average ★ rating.
  - On the profile, the tag sits on the rating line. Tapping it opens the customer explainer (H).
  - Customers never see cleaner streaks or badges.
- **F. Search boost:** in the "Recommended" sort only, `score += 0.1 × (level − 1)` star-equivalents (max 0.4 at Royal). Card height doesn't change.
- **G. Sunday recap push:**
  - Sundays at 19:00 Cyprus time, to cleaners with at least 1 completed job that week.
  - Content: jobs, € earned, average rating, streak, distance to the next level, jobs already booked next week. Tapping it opens Earnings.
  - No message for weeks with 0 jobs. Maximum one per week.
  - New Settings switch "Sunday recap", on by default.
- **H. Levels page and customer explainer:**
  - The page shows the 5-level path, exact progress, and links to the streak rules and badges.
  - Entry points: Jobs chip, Earnings card, Settings → "How levels work".
  - The customer explainer is a sheet with the 5 levels, one line each.

---

## Phase 4 — Hosts (customers)

### 4.1 Host week streak
| This week | Streak |
|---|---|
| First completed clean of 2h+ (any property) | +1, applied right away |
| Cleaner cancelled and nothing else completed | week is safe (no change) |
| Empty week, monthly skip unused | skip used automatically, streak unchanged |
| Empty week, skip already used this calendar month | back to 0 |

- **Business accounts:** one streak per company (`company_id`), counting cleans across all of its properties.
- **Weekly only:** hosts who clean every 2 weeks get no streak rewards.
- **Search chip:** a flame and the week count at the right of the title.
  - At risk (Friday–Sunday, nothing booked this week): grey flame with a coral dot.
  - There is no paused state.

### 4.2 Streak rewards (12-week cycle, repeats)
| Cycle week | Reward (standard host) |
|---|---|
| 1–3 | nothing |
| 4–7 | **4%** off each clean |
| 8–12 | **8%** off each clean |
| after 12 | **free clean** for the host's average hours, valid **8 weeks** |

- **Discount per booking:** `pct × margin × (1 + feeStd) / marginRateStd`.
  - `feeStd` is the live Standard service fee rate (0.15).
  - `marginRateStd` is `feeStd` + cleaner commission rate (0.20).
  - For a standard host this equals `pct ×` the customer total (cleaner pay + service fee). Other tiers get the same share of their own margin back (23% at 4%, 46% at 8%). This reproduces the mockup numbers: €2.76 / €2.07 / €1.66 / €1.38 on a €60 clean.
- **Margin per booking:** `commission + cleaner_commission − payment cost`. It is saved on the booking at creation as `margin`.
  - Payment cost = `rewards.paymentCost.pct × total + rewards.paymentCost.fixed` (0 today).
- **Step pricing for a booking:**
  - A booking dated this week uses the host's current cycle week.
  - A later-dated booking uses the week it would reach if every week in between counts.
  - The price is fixed at creation. If the streak breaks first, the discount is still honoured (it's capped by the per-booking floor, so it's never a loss).
- **Free clean:**
  - Issued as a credit when the host finishes cycle week 12.
  - Value cap = average hours of the cycle's counted cleans (rounded to 0.5h) × average hourly rate × (1 + the host's service fee rate).
  - Extra hours or a pricier cleaner: the host pays the difference.
  - Expires 8 weeks after it's issued.
  - The cycle then restarts at week 1 while the streak number keeps growing.
  - If the streak breaks, the discounts restart, but an issued free clean is never taken back.
- **Cleaner pay:** always the full normal amount. Rewards only reduce what the customer pays.
- **Monetisation off** (margin 0): rewards are 0 automatically.

### 4.3 Never-a-loss floor
Both rules are enforced in `enforce_booking_price` (server, authoritative). `keep` = `rewards.minKeep`, default 0.20, hard minimum 0.10.

1. **Per booking:** streak discount + credits used ≤ `(1 − keep) × margin`. Any credit that doesn't fit stays for the next booking.
2. **Per cycle:** the free-clean cost to the platform (the cleaner's net pay for the covered hours) must be ≤ `(1 − keep) × cycle margin − discounts given in the cycle`.
   - If it isn't, the host gets a **streak credit** for the amount that fits ("€46 off your next clean"). The credit uses the same 8-week validity and the per-booking floor.
  - A credit costs the platform its face value. A free clean costs the cleaner's net pay for the covered hours: standard 3h at €20 = €57 cost, shown to the host as €69 off.

Check on the live fees, for a €60 clean over 12 weeks:

| Tier | Margin | Weeks 4–7 | Weeks 8–12 | After week 12 | Platform keeps |
|---|---|---|---|---|---|
| Standard | 20% | €2.76 | €5.52 | free clean | €48 |
| High volume | 15% | €2.07 | €4.14 | free clean | €22 |
| Pro | 12% | €1.66 | €3.31 | €46 credit | €17 |
| Business | 10% | €1.38 | €2.76 | €38 credit | €14 |

### 4.4 Host referral: give €10, get €10
- **Codes:** uses the existing `users.referral_code` / `referred_by_code`, plus the `?ref=CODE` capture in `Login.tsx:66`.
  - It applies when the inviter has a customer account and the friend signs up as a customer.
  - The cleaner→cleaner referral is unchanged.
- **Friend:** gets €10 off their first booking, as a `referral_friend` credit (no expiry). The per-booking floor applies and any remainder rolls to the next clean.
- **Inviter:** gets a €10 `referral_host` credit when the friend's first booking is completed. Same floor.
- **Guards** (checked when the friend's first booking completes; the friend's €10 is still honoured if a guard fails):
  - One reward per phone number, ever. `referral_rewards.friend_phone` is unique, using the E.164 number already collected at sign-up.
  - No self-invite. Blocked if the friend's phone equals the inviter's, or if the friend paid with a card matching one of the inviter's cards (same brand + last4 + exp month/year).
  - At most 10 inviter rewards per inviter per calendar year.
  - Blocked rows are kept with a `block_reason`, for the admin.
- **UI:**
  - Account menu row "Refer a friend", with "Get €10" on the right, under My properties.
  - Sheet: code, Copy, "Share invite link" (`navigator.share`, falling back to copy), a "{n} friends cleaned · €{x} credit earned" line, and 3 rules.
  - The friend's booking card shows an "Invite from {first name} −€10.00" line.

### 4.5 Host screens
- **A. Streak sheet** (tap the chip):
  - "N-week clean streak" and "Your best".
  - An 8-week row: ticks, yellow skip weeks, dashed "This wk".
  - A line for this week's booking ("Clean booked Thu 18 Dec, €2.76 off. Then: 7 weeks.").
  - Reward track in euros (Week 1 / 4 / 8 / 12), "You've saved so far €X" (this streak), rules, Got it.
  - Euro amounts come from the host's usual clean (average of the last cycle, or 3h at their last cleaner's rate).
- **F. Checkout line:**
  - One teal line in the "Your booking" card, where the "You save" promo line sits: "Streak reward, week 7 −€2.76", "Free clean, 3h −€69.00", "Streak credit −€46.00" or "Invite from Savvas −€10.00".
  - The total and the "Before you book" sheet show the same discounted amount.
- **B. Account "My cleans" card**, after the profile hero:
  - Cleans this year, week streak (tap opens A), hours of time back.
  - Badges row "N of 10" (tap opens the badges sheet).
  - Shown only after the first completed clean. Business accounts count all company properties.
- **E. Host badges (10):**
  - First sparkle.
  - Regular (10 cleans) and Super host (50).
  - Loyal (5 cleans with the same cleaner).
  - Kind words (10 reviews written).
  - Planner (5 cleans booked 7+ days ahead).
  - Portfolio (3+ properties).
  - Streak 4 / 12 / 26 / 52.

### 4.6 Admin: Fees card → "Rewards" tab
A third tab next to Standard and Promos in `CommissionSettings` (`admin/src/screens/Overview.tsx`).

- **Streak:**
  - Weeks 4–7 % and weeks 8–12 %.
  - Cycle length. Default 12, range 9–26. The steps always start at week 4 and week 8.
  - Minimum keep. Default 20%, range 10–90%.
  - Free-clean validity in weeks. Default 8.
  - On/off switch.
- **Referral:** friend €, host €, maximum per host per year, on/off.
- **Cleaner perks:** Expert inviter share; Royal commission cut in percentage points.
- **Payment cost:** % + € per booking.
- **Live preview table:** per tier, using the live fees and a €60 clean. Recalculates as the admin types, including fee edits on the Standard tab.
- **Blocking:**
  - Save is blocked with a red reason and the highest allowed value if any tier breaks the floor. The check runs on the €60 reference clean and on the smallest allowed booking (2h at the lowest live cleaner rate).
  - Example message: "Weeks 8–12 at 15% leaves only 14% of each booking's margin. Minimum keep is 20%. Highest allowed: 13.9%."
  - Lowering a fee on the Standard tab is re-checked against the current rewards and blocked the same way.
- **Server:**
  - New `admin-api` action `saveRewards`. It runs the same validation, and `saveSettings` also runs the rewards check.
  - Both log `before`/`after` to `admin_actions`.
- **Mid-cycle hosts** keep the rule snapshot from when their cycle started.

---

## Phase 5 — Admin "Engagement" page

A new nav item after Overview in `admin/src/App.tsx`, route `/engagement`. Read-only. It uses a new `admin-api` action `engagement { range: "30d" | "90d" | "12m" }`.

### 5.1 Contents (as `phase5.html` E)
- **Range tabs:** 30 days / 90 days / 12 months. Each stat shows its change vs the previous period.
- **Stats:**
  - **Rebook rate:** % of hosts with a completed clean in the range who booked again within 30 days of it.
  - **Hosts still active:** % of hosts whose first completed clean was 90+ days ago and who had a completed clean in the last 30 days.
  - **Push open rate:** opened ÷ sent over the range (5.2).
  - **Active streaks:** hosts with a streak ≥ 1.
- **Streak rewards card:**
  - Stage bar: hosts in weeks 1–3, 4–7, 8–12, and with a free clean ready.
  - Margin from streak hosts, discounts given (with clean count), free cleans used, credits instead, and "You kept €X (Y%)".
- **Referral card:** codes used, friends who finished a clean, paid out (friends + hosts), blocked by the abuse guard (by reason), profit after rewards.
- **Guests card:** funnel browsed → tapped book → signed up → booked, with step %.

### 5.2 Push open tracking
- `_shared/push.ts` inserts a `push_log` row per send and adds its `id` to the payload.
- `src/sw.ts` `notificationclick` calls the RPC `push_opened(id uuid)`.
  - The RPC is anon-callable and security definer. It only sets `opened_at` if it's null.
  - The id is an unguessable uuid.

### 5.3 Guest funnel counting
- **Browsed** (first guest session per device per day) and **tapped book** come from the guest app through the anon RPC `guest_metric(kind)`. It increments `guest_metrics(day, kind, count)`.
- **Signed up** and **booked** are counted on the server from a new `users.from_guest boolean`, set at sign-up when the guest flow is active. No personal data.
- The anon counters can be inflated by a hostile client. That's acceptable for a trend chart. The RPC accepts only the two kinds.
- **Hook points left by guest mode** (handover `docs/handoffs/2026-12-18-guest-mode-handover.md` §4.2):
  - `continueAsGuest()` in `AppStore` calls `guest_metric('browsed')`. The client dedupes per device per day with a localStorage date key.
  - The **Create account to book** tap in `CleanerDetail`, inside `requireAccount("book", …)`, calls `guest_metric('tapped_book')`.
  - At sign-up, the `cameFromGuest` boolean from `AppStore` sets `users.from_guest`.
  - Guest mode creates none of `guest_metrics`, `guest_metric()` or `from_guest`. This spec owns them.
  - If guest mode isn't built yet when Phase 5 starts, ship the table, the RPC and the column, and leave the client calls to land with guest mode.
- **Admin nav:** both chats edit `admin/src/App.tsx` and `admin-api`. This spec adds `/engagement` after Overview and the action `engagement`. Guest mode adds **Guest support** next to the support screens and the action `guest_support_list`. Pull before editing either file.

---

## Data model (new migration `engagement.sql`)

| Object | Purpose |
|---|---|
| `platform_settings.rewards jsonb` | streak %, cycle, minKeep, validity, referral amounts/cap, cleanerPerks, paymentCost, on/off flags |
| `bookings` + `margin numeric`, `reward_kind text`, `reward_amount numeric`, `credit_amount numeric` | price breakdown frozen at creation |
| `host_streaks` (owner: user_id or company_id) | current/best weeks, last counted week, skip month used, cycle start week, cycle rules snapshot, cycle margin, cycle rewards |
| `customer_credits` | kind `free_clean` / `streak_credit` / `referral_friend` / `referral_host`, amount, remaining, hours/rate cap (free clean), expires_at |
| `credit_uses` | credit_id, booking_id, amount; reversed if the booking is cancelled before completion |
| `referral_rewards` | inviter, friend, friend_phone (unique), status pending/paid/blocked, block_reason |
| `achievements` | user_id, side host/cleaner, badge, earned_at, seen_at |
| `cleaner_stats` | jobs, rating, cancel rate, level, streak, best streak, level_seen |
| `push_log` | id, user_id, kind, sent_at, opened_at |
| `guest_metrics` | day, kind, count |

- **RLS:** users read only their own rows in `host_streaks`, `customer_credits`, `achievements` and `cleaner_stats`. All writes come from triggers, cron or service role.
- **Exposed level:** `public_agents` and `guest_agents` get a `level` column so customers can see it.
  - Use `create or replace view` and **append `level` as the last column**, because Postgres rejects reordering existing view columns.
  - `guest_agents` is created by guest mode (`supabase/guest_mode.sql`). If it doesn't exist when the Phase 3 migration runs, add `level` to `public_agents` only. Then add it to `guest_agents` in a follow-up after `guest_mode.sql` has run (re-check before running).
  - Before replacing either view, read its live definition with `pg_get_viewdef`, so the row filter and existing columns stay exactly as they are.
- **Triggers on `bookings`:**
  - Before insert/update: extend `enforce_booking_price` with the step reward, credits and the floor (4.3), and the Royal commission cut.
  - After status → `completed`: host and cleaner streak +1 (once per week), cycle bookkeeping, free-clean issue at week 12, badges, levels, referral settlement.
  - After status → `cancelled`: reverse unused credit, and reset the cleaner streak when `cancelled_by = 'cleaner'`.
- **Cron (pg_cron, Cyprus times converted to UTC like the existing jobs):**
  - `engagement-weekly`, Monday 00:10: close the past week for empty weeks (host skip/reset, cleaner pause).
  - `engagement-nightly`, 00:20: expire credits, recompute ratings-based levels.
  - `cleaner-recap`, Sunday 19:00: calls a new edge function `cleaner-recap` that sends 3G pushes.

New code files:
- `supabase/engagement.sql`
- `supabase/engagement_cron.sql`
- `supabase/functions/cleaner-recap/index.ts`
- the admin screen `admin/src/screens/Engagement.tsx`
- client components for the sheets and overlays (named in each phase's plan)

## Error handling
- Pricing trigger errors abort the insert with a clear message. The client shows the existing booking error.
  - A reward is never applied client-side only. The server price is the truth, and the client mirrors it for display.
- If a reward calculation can't run (settings missing or margin 0), the booking is priced with no reward.
- Missing stats rows mean Starter / streak 0 / no badges.
- A push log insert failure doesn't block the push.
- `push_opened` and `guest_metric` failures are ignored on the client.

## Security
- Rewards, credits, streaks and levels are computed only on the server (triggers, cron, service role). The client can't write them.
- Anon can only call `push_opened(uuid)` and `guest_metric(kind)`, both with narrow effects.
- Admin rewards validation runs on the server as well as the client.
- No new personal data is exposed to other users. Customers see only the cleaner level.

## Testing
- **Pricing matrix SQL check** (run as a one-off through the Management API, not committed): insert rollback-wrapped bookings per tier and cycle week, assert discounts, the floor and the credit fallback against the 4.3 table.
- **Week-close simulation:** seed a test host and cleaner (`is_test`), run the weekly function for empty, skip and reset weeks, and a cleaner cancel.
- **Referral guards:** same phone, same card, 11th reward in a year, small first clean with rollover.
- **Admin:** a 15% weeks 8–12 value is blocked with "Highest allowed: 13.9%". A fee cut that would break the floor is blocked. `admin_actions` row written.
- **Playwright e2e** (existing `npm run e2e` setup, 390×780):
  - Sparkling pop-up once.
  - Rebook prefill.
  - Celebration plays and respects reduced motion.
  - Level chip and sheets.
  - Streak sheet amounts match the checkout line.
  - Referral sheet share fallback.
  - Admin Engagement page renders all cards for each range.
- **Regression:** signed-in booking price with rewards off equals today's price.
- No real pushes or emails during tests. Recap and reminder functions are checked with `dryRun` only.
