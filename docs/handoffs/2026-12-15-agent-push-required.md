# Handoff — Required push notifications for agents (2026-12-15)

## Goal
Cleaners (agents) must not miss job requests because they turned notifications off.
Approach agreed 2026-12-14:

- **A. Gate** — if push is off/broken, the agent is *paused*: not bookable, cannot accept jobs, until push is re-enabled. Re-checked on every app open/resume. Pause only, never a penalty.
- **B. Locked "Job alerts"** — for agents, job alerts (new request, pending approval, change/cancel, upcoming reminder, request expired) cannot be switched off. "Offers and promotions" stays optional.
- **C. Fallback** — if a job alert can't be pushed (no subscription or send fails) → email it. Admin alert if a request is still pending close to cleaning time.
- **D. Legal guardrails**
  - Cleaner terms clause: *"You must keep notifications enabled to receive and respond to job requests."*
  - Clear message: *"Your availability is paused because notifications are off. Turn them on to resume."*
  - Hold is transparent, automatic-release, and reviewable by a human (admin can see it).
  - Promo push/email remains consent-based (opt-in, switchable).
  - Job alerts = service messages necessary for the contract → no marketing consent needed (GDPR Art. 6(1)(b), ePrivacy marketing rules don't apply).

## Decisions (user, 2026-12-14)
1. **YES — paused cleaners are hidden from customer search** (`public_agents` view requires a push subscription) and blocked from accepting.
2. **YES — exclude test/admin accounts (testUserIds + `admins` table uids) from admin Issues** (and therefore from the digest, which reuses overview()). Do this first — small, independent.

## Current state (code map)

### Notification settings
- No agent-specific UI; agents share the modal in `src/screens/customer/Account.tsx:1201-1207, 1245-1283`.
  - Master push toggle (`togglePush`, `pushEnabled`), "Bookings and activity" push+email (`activityPush`, `emailNotifications`), "Offers and promotions" (`promoPush`, `marketingOptIn`).
- Store: `src/store/AppStore.tsx:3160-3188`.
- DB cols on `users`: `push_notifications, email_notifications, promo_push, marketing_opt_in, prefs_confirmed_at` (`src/lib/profile.ts:640-646, 675-683`, `supabase/notif_prefs.sql`).

### Push lifecycle
- `src/lib/push.ts:36-105` — `enablePush` / `disablePush` (VAPID, saves/deletes endpoint).
- `pushEnabled` is derived from `Notification.permission` only, not subscription health (`AppStore.tsx:771-773, 1376-1378, 3190-3200`).
- Table `push_subscriptions(endpoint PK, user_id, p256dh, auth, created_at)`, own-user RLS (`supabase/push_subscriptions.sql`).
- Nothing re-checks permission on resume.

### Delivery
- admin-api `notify()` (`supabase/functions/admin-api/index.ts` ~702-728): in-app row + best-effort push, no email fallback.
- `notify-user` (`index.ts:31-46, 97-115`) and `agent-job-update` (`index.ts:31-44, 140-160`): respect `users.push_notifications`, silently skip if no subscription, prune stale endpoints.
- `send-push` (`index.ts:55-92`) returns `{sent, failed}`, no pref check.
- New-booking email sent independently of push, gated by `email_notifications` (`src/screens/.../CleanerDetail.tsx:242-254, 291-319`; `send-email/index.ts:59-67`).
- Agent event kinds: `booking_new, booking_modified, booking_cancelled, booking_reminder, request_expired` (`src/types.ts:304-320`; `supabase/request_expiry_cron.sql:28-43`).

### Bookability / accept
- No availability toggle. `public_agents` gates on is_agent, agent_status='approved', rates, cities, schedule, payout, verified ID (`supabase/agent_approval.sql:70-85`; `AppStore.tsx:1522-1530`).
- Accept: `JobDetail.tsx:178-186` → `setJobStatus(id,"approved")`; backend `agent-job-update/index.ts:95-110` checks cleaner_uid, transition, 1h deadline.

### Crons
- booking-reminders every 15 min: agent 1h before, customer 2h before; in-app + push + pref-gated email (`booking_reminders_cron.sql:7-15`; `booking-reminders/index.ts:46-49, 106-129`).
- Request expiry every 5 min: expires at min(alert+1h, cleaning start) (`request_expiry_cron.sql:11-20, 48-54`).
- Admin digest daily (`admin_digest_cron.sql`); Overview flags pending jobs today/tomorrow (`admin-api/index.ts:178-183`) and has a `no_push` issue kind.

### Gate placement
- `src/main.tsx:42-50` AppStoreProvider → App → Shell.
- Agent routes + existing approval gate: `src/App.tsx:43-58, 123-125, 337-355, 417-456`. **App.tsx has hunks from the other session — stage only own hunks (`git add -p`).**
- i18n: English keys in `src/data/i18n-el.ts`; `t()` falls back to English (`src/lib/i18n.ts:24-27`).

## Tasks

### 1. Agent push health hook + gate (client)
- [x] `src/lib/usePushHealth.ts`: returns `ok | off | denied | unsupported | needs_install`.
  - ok = `Notification.permission==="granted"` AND `pushManager.getSubscription()` non-null AND endpoint present in `push_subscriptions` (re-save if missing).
  - Run on mount + `visibilitychange` (visible) + `focus`.
  - iOS Safari not installed to Home Screen → `needs_install` (push only works in installed PWA, iOS ≥16.4); show "Add to Home Screen" steps.
- [x] Gate screen in agent shell (App.tsx agent branch, after approval gate) — full-screen card: pause message (D), "Turn on notifications" button → `enablePush`; denied → per-platform instructions to re-allow in settings.
  - Agents can still view schedule/earnings? Decide: block accept + show banner, or full block. Recommendation: banner + disabled Accept on everything, full-screen card on first open.
- [x] `JobDetail.tsx:178-186`: disable Accept when not ok, show reason.

### 2. Server-side enforcement
- [x] Migration `supabase/agent_push_required.sql` (additive):
  - `users.push_paused_at timestamptz` (null = active) or compute live from `exists(push_subscriptions where user_id=…)`. Recommendation: compute live — no stale state.
  - Hide when paused (decided): add `and exists (select 1 from push_subscriptions s where s.user_id = u.id)` to `public_agents` view. **Re-create view carefully — copy current definition from DB first (`pg_get_viewdef`).**
- [x] `agent-job-update`: reject accept (`approved`) if agent has 0 push subscriptions → 409 `push_required`.
- [x] Watch: e2e.cleaner has 0 push subs → e2e accept tests will break. Seed a fake subscription row for e2e users (other session owns `e2e/*` — coordinate or add the seed in SQL, not in their files).

### 3. Locked "Job alerts" (UI + senders)
- [x] Account.tsx notifications modal, when `isAgent`: replace master push + "Bookings and activity" toggles with a locked row "Job alerts — always on" (lock icon, short explanation). Keep "Offers and promotions" toggles.
- [x] `notify-user`, `agent-job-update`, admin-api `notify()`, `booking-reminders`: for agent recipients with kind in the 5 job kinds above → ignore `push_notifications=false`.
- [x] Customers unchanged.

### 4. Email fallback for job alerts
- [x] Shared helper (in each function, Deno has no shared import set up — check `_shared/` exists first): after push attempt, if `sent === 0` → call `send-email` with job-alert template, **regardless of `email_notifications`** for those 5 kinds.
- [x] Avoid double email for `booking_new` (CleanerDetail already sends one when `email_notifications` on) — fallback only if that email wasn't sent; simplest: move new-booking email server-side into the fallback path or skip fallback for booking_new when email_notifications=true.
- [x] **Testing: never send real emails** — use dry-run / log only; check payload.

### 5. Admin escalation
- [x] In request-expiry cron (or new check): request still `pending` and cleaning start < now+2h (or agent had no push sub at alert time) → admin notification + Overview issue kind `pending_near_start`. Include in digest automatically (digest reuses overview()).

### 6. Terms + copy + i18n
- [x] Add clause to cleaner terms (find terms screen/text: grep "terms" in `src/screens/agent` / `src/data`).
- [x] Greek strings for: pause message, gate card, locked job-alerts row, install steps, `push_required` error.

### 7. Admin visibility (human review)
- [x] admin-api Overview: keep `no_push` issue as safety net, retitle "Paused — notifications off"; agent detail screen shows paused status + since when.

### 8. Customers — locked "Booking alerts" (added 2026-12-14)
Customers get the same *locked transactional alerts*, but a **soft gate, not a hard block** (customers who hit a wall go to a competitor; email fallback covers them).
- [x] Account.tsx modal, customer: locked row "Booking alerts — always on" (confirmed/declined, changes, cancellation, cleaner on the way, reminder 2h before, payment/refund receipts). Promos optional as now.
- [x] Senders: for customer recipients with booking kinds → ignore `push_notifications=false` and `email_notifications=false`. **Email always sent** for these (receipts/confirmations/reminders).
- [x] Checkout (CleanerDetail booking flow): if push not ok → prompt card "Turn on notifications so you don't miss your cleaner's reply" with Enable / "Use email only". Not blocking.
- [x] Customer terms clause: "Booking-related notices are sent by push and/or email and can't be switched off while you have an active booking."
- [x] Greek strings.

### Legal note (both roles)
- Job/booking alerts = service messages needed to perform the contract → no consent needed, can't be switched off while a booking/agent account is active. Marketing stays opt-in.
- We can't force the OS permission; we can only make it a condition of *using a feature* (agents: being bookable). Fine for a PWA.
- **If the app is ever wrapped for the App Store:** Apple guideline 4.5.4 says push must not be *required* for the app to function → agent hard gate would need to become "email/SMS fallback + strong prompt". Keep gate logic behind one flag so it can be switched.

### 9. Ship
- [x] `npx tsc -b`, `cd admin && npm run build`.
- [x] Deploy changed functions (`--yes`): agent-job-update, notify-user, admin-api, booking-reminders, request-expiry fn if changed.
- [x] Run migration via `sb_sql.mjs`, verify.
- [x] Playwright check: agent with push off → gate shows; enable → gate clears; Accept blocked server-side without sub.
- [x] Commit only own files, push (Vercel auto-deploy).

## 10. Business accounts tie-ins (added 2026-12-14 evening)
Business accounts Phase 1 is live (last commits fac88ae, 6e06ea0; spec `docs/superpowers/specs/2026-12-14-business-accounts-design.md`, plan `docs/superpowers/plans/2026-12-14-business-accounts-phase1.md`). Three account types now need notification rules: **company owner** (customer account + Business side), **staff** (Phase 2, `is_agent = true`, work-only) and the existing agent/customer.

### Current state
- Company decisions notify the owner from admin-api (`supabase/functions/admin-api/index.ts` `decideCompany` ~1127, `setCompanySuspended` ~1164):
  - kinds `company_approved` (push), `company_changes` (in-app only), `company_suspended` (in-app only), `company_unsuspended` (push).
  - All use `audience: "customer"` (the `notifications.audience` check only allows `customer | agent`). `NotificationBell.tsx:58` maps the business role to the customer audience; non-booking alerts open `/business/jobs`.
- **Spec gap:** the spec says company approved / changes requested also go by **email (Resend)**. Not built yet.

### What to do (fold into the tasks above)
- [x] **Task 3/8, owner row:** when the user owns a company, show a locked row "Business alerts — always on" in the notifications modal. It covers company approved / changes requested / suspended / reactivated now, and later staff joined, staff setup complete, schedule request, staff left, and a new request on a staff job. Promos stay optional.
- [x] **Task 4, email:** always email `company_approved`, `company_changes`, `company_suspended` (service messages, ignore `email_notifications`). Use the push-fallback helper for the rest. Add the 4 company kinds to the locked-kinds list in the senders.
- [x] **Owner gate = soft**, like customers: the owner isn't bookable themselves, so no hard block. Show a prompt on the Business side if push isn't ok ("Turn on notifications so you don't miss staff and job updates"). Revisit in Phase 5, when owners accept or reassign staff jobs. Email fallback covers them until then.
- [ ] **Staff (Phase 2) get the agent hard gate automatically** (`is_agent = true`, so they're in `public_agents`). When building Phase 2:
  - add "Turn on notifications" as a required step in the staff setup (photo + ID + notifications);
  - the staff Account sheet "Notifications" shows the locked "Job alerts" row;
  - the pause message for staff says "Turn them on to receive jobs from <Company>".
- [ ] **Owner visibility of paused staff (Phase 2/5):** the Team tab shows "Paused — notifications off" per staff member. The owner gets a notification when a staff member becomes paused, so they can chase them.
- [x] **`agent-job-update` 409 `push_required`:** check the subscriptions of the job's `cleaner_uid`, not the caller. In Phase 5 the owner can accept on behalf of staff, so a caller-based check would be wrong.
- [x] **`public_agents` ordering:** this task adds the push-subscription filter. Phase 3 re-creates the same view (company_id / name / logo, hide suspended companies' staff). Phase 3 must copy the live definition (`pg_get_viewdef`) again so it keeps the push filter.
- [x] **Admin Issues / test exclusion (do first):** the e2e customer owns a company during `e2e/business.spec.ts` (deleted in cleanup). Excluding test accounts from Issues already covers it.
- [x] i18n (Greek): "Business alerts — always on", the owner prompt, and staff pause copy. _(staff pause copy deferred to Phase 2)_

## Status (2026-12-15) — shipped in 42c2b6f
- Live: `public_agents` push filter, e2e placeholder subs, `push_paused_at` trigger, `admin_alerts`, cron `admin-near-start-15min`. Functions deployed: agent-job-update, notify-user, admin-api, booking-reminders.
- Verified: tsc + admin build; admin-api `digest`/`nearStart` dryRun (sb_secret bearer — legacy service_role JWT is rejected); server 409 `push_required` without sub / 200 with; Playwright gate card + banner when off, gone when ok (faked `is_test=false` route, since test users skip the device check).
- Senders: shared `_shared/push.ts` `deliverAlert` — locked kinds ignore the push toggle, email fallback when 0 pushes, company decisions always emailed. notify-user / agent-job-update pass `emailed` when the client already sent the email (notify-user: `email_notifications !== false`), so no double email.
- Open: owner visibility of paused staff + staff pause copy (Phase 2/5). App Store build must flip `AGENT_PUSH_GATE=false` (guideline 4.5.4). Legal doc versions not bumped — bump if re-consent is wanted.
