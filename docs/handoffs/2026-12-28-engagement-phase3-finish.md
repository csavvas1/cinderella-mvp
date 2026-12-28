# Engagement Phase 3 (Cleaners): finish-up handoff (2026-12-28)

All 15 plan tasks plus the final-review hardening are shipped, pushed to `main` and live. What remains: user checks, a short list of known gaps (code, optional), a security decision, then the Phase 4 plan.

- Spec: `docs/superpowers/specs/2026-12-16-engagement-design.md` (§3.1–3.4)
- Plan: `docs/superpowers/plans/2026-12-28-engagement-phase3-cleaners.md` (6f1a3ff)
- Vault: `projects/Cinderella.md` (main log) and `projects/Cinderella - Engagement Design Handover.md`

## State at pause

- HEAD `14ac719`. Tree clean except pre-existing ` M .gitignore` and untracked `mascot-review/`, `mascot-rive/`. Never stage those.
- A parallel session was working on the signed-out splash/bubbles intro (`src/App.tsx`, `src/screens/Login.tsx`, `src/components/SplashBubbles.tsx`, `src/theme.css`) and on the live job status design (`docs/handoffs/2026-12-28-live-job-status.md`). Always `git diff <file>` before staging; commit only your own hunks.
- Phase 3 commits:
  - SQL + cron: b9f55c1, d454a8d, 25fa9ea, a0b5875, 320bf4b, fbaf6d2
  - Client: b58ef66, eb7fb8f, da15382, 4857c87, 13d57c5, 65402a5, a3f89dd, d2661f2, 95d8c55, e0ee12e
  - Money / admin: a970da6, c7415ad
  - Recap: 835c58f, 5215fda
  - e2e: e853d74, a72fafd
  - Final-review hardening: b027058, 7e9bf89, 14ac719
- Live DB (`supabase/engagement.sql`, all sections applied):
  - Tables `cleaner_stats` (incl. `expert_since`), `achievements`, `cleaner_recaps`; `platform_settings.rewards`; `users.recap_push`; `reviews.job_id`.
  - `jobs_engagement_guard` (BEFORE on jobs) + `bookings_job_guard`: client job inserts must reference the inserter's own booking (same cleaner + date); completed status and cleaner cancels are server-only.
  - `counted_jobs`: booking-backed, non-cancelled, one job per booking, no full refunds, no self-booking.
  - Reviews: unique (author, job_id), no self-review.
  - No-show refund ("Cleaner didn't show up") resets the streak.
- Cron (`supabase/engagement_cron.sql`, committed with `<SERVICE_ROLE_KEY>` placeholder):
  - `engagement-nightly` `40 22 * * *` (job 11)
  - `cleaner-recap` `0 16,17 * * 0` (job 12), sends only at 19:xx Cyprus
- Edge functions:
  - `statements` v29, verify_jwt false
  - `admin-api` v59, verify_jwt false (auth checked in code)
  - `cleaner-recap` v3, verify_jwt true, service-role check in code. Only ever call with `{"dryRun":true}`.
- Live data: 2 cleaners with stats (`a322470d…` 10 jobs / level 2; `3768c995…` 0 / level 1). Nobody at level 4+, so no Expert/Royal perks or priority pills are visible yet.
- Tests: guest 13/13, booking 4/4, engagement 6/6, feel 4/4, levels 6/6 (33/33). Run with
  `E2E_ENV_FILE=~/.claude/secrets/cinderella_e2e.env NODE_OPTIONS=--use-system-ca npx playwright test <specs> --reporter=line`, then delete `test-results/`.
- Plan deviation worth remembering: `jobs.status` has no `booked` value (enum: pending, approved, declined, completed, cancelled, modified). The recap counts approved/modified as booked.

## Next steps

### 1. User checks (needs the user)
1. Visual check on a phone (390px), signed in as a cleaner:
   - Jobs header level + streak chips, instant switch on the summary line, first-time tip
   - Earnings (`/agent/referrals`) level card and latest badges
   - Levels sheet, Achievements sheet, streak rules sheet
   - Level-up overlay and badge toast. To see them, seed the E2E cleaner only (as `e2e/levels.spec.ts` does) and clean up afterwards.
   - Account: Notifications "Sunday recap" switch, Settings "How levels work"
   - Customer side: level tag on cleaner list and profile, explainer sheet, 2-tile summary
2. Admin: Fees -> Cleaners "Expert invite bonus" / "Royal fee cut" inputs (try 15% to see the validation error, then cancel), Support priority pill.
3. Greek review of the Phase 3 strings (e0ee12e), plus the still-open Phase 1 Greek drafts (Tasks 6, 8, 9).
4. Still open from earlier: Android hand check (Phases 1–2), admin inbox visual check, phone check of the rates card.

### 2. Security decision (needs the user)
- Existing `cron.job` commands hold the service-role key in plain text. Options: rotate the key, or move it to Supabase Vault and read it inside the cron SQL. Ask before doing either; rotation breaks every cron job until all are re-applied.

### 3. Known gaps (code, ask before building)
- No-shows reset the streak, but don't count toward the cancel rate or the "Rock solid" badge.
- A customer cancelling a booking after the job is done drops that job from the cleaner's count (follows from the booking-backed rule).
- `src/App.tsx` overlay/toast mount has no `!staffOnboarding` guard (minor).
- Minor review leftovers:
  - BadgeToast / overlay: a realtime refetch racing `mark_*_seen` can re-show a badge once.
  - LevelUpOverlay: back-gesture re-entry to `/agent/jobs` can replay the chime (keep a ref of the last celebrated level).
  - CleanerDetail level tag button: add `aria-haspopup="dialog"`.
  - `src/data/legal.ts:450` still names "Top rated" as an example badge.
  - Unused i18n keys after Task 10: "100+ jobs", "Weekday avg", "Weekend avg", "Avg for {n} hour(s)" (grep before pruning).
  - `cleaner-recap`: a cleaner with no stats row defaults to "10 jobs to Rising" (unlikely now that the nightly job covers jobs without a stats row).

### 4. Next phase
- Write the Phase 4 engagement plan (`superpowers:writing-plans`) only after the user checks above, or if the user says go. Then Phase 5.

## Rules carried over
- Commit + push to `main` after every agreed change; stage only touched files by name; no `--no-verify`.
- Never stage: `dev-dist/`, `tsconfig.tsbuildinfo`, `.gitignore`, `mascot-review/`, `mascot-rive/`, `src/screens/customer/CleanerDetail.tsx` (approved for Task 10 only), `LinkedCardPicker.tsx`, `PaymentPicker.tsx`, `AddCardSheet.tsx`, `src/types.ts`, `src/data/seed.ts`, `src/lib/profile.ts`, `supabase/cards_display.sql`. Leave `_t.mjs` alone.
- No new code/SQL/edge-function files without asking. Delete temp files.
- Secrets only in `~/.claude/secrets/*.txt`; never print keys. Committed cron SQL keeps `<SERVICE_ROLE_KEY>`.
- Never send emails/push to real users; never POST to cron functions except `{"dryRun":true}`.
- UI: no emojis, line icons only, minimal UI, confident labels.
- Subagents need `model: "opus"`.
