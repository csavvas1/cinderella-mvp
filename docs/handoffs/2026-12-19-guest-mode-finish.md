# Guest mode: finish-up handoff (2026-12-19)

> **Update 2026-12-19 (later): guest polish shipped** (94f5743..7ac9bec, live). Town picker on Book, `guest_agents` exposes `serviceCities`, shared `SettingsSheet`, member-style GuestAccount, hop-and-wave guest entry. Guest e2e 13/13, member regression 14/14, live check 7/7. Spec/plan: `docs/superpowers/{specs,plans}/2026-12-19-guest-polish*`. Step 4 below still needs the user.

> **Update 2026-12-19: steps 1–3 are DONE.** f0ce483 (Greek where-card, 4 Greek keys, €0 price + 0-hour booking gate) and b6b36d9 (final review: 4 Important fixed, `guest_support` rate-limit trigger live, e2e tightened). Guest/booking/engagement e2e 17/17. Only step 4 (needs the user) remains. Open minors: favourites merge uses cached `base.favourites`; the held-pick e2e seeds localStorage; no sign-up-path e2e.

All 11 plan tasks are shipped, pushed to `main` and live. Phase 1 engagement is shipped too (f59e79f closed its review). What remains is the final whole-feature review, a few polish fixes, and checks the user must do.

## State at pause (2026-12-18 evening)

- HEAD `4fac3d1`. The tree is clean except a pre-existing ` M .gitignore`. Never stage `.gitignore`.
- Guest commits:
  - fc91afa, 1188c86, 6900067, d99dbfc, 90fc46b, a685bf4, 9e0c64f
  - 3b758ae (review fixes)
  - aa7b634, c5cb0e6, cfbeba6, 4fac3d1
- Live DB:
  - `supabase/guest_mode.sql` is applied. Short names are whitespace-safe.
  - Anon has SELECT on `guest_agents` and `guest_reviews`, INSERT only on `guest_support`, and nothing on `public_agents`.
- admin-api is v58 with the `guestSupport` action, admin-only. `verify_jwt` stays false: auth is checked in code.
- Tests:
  - `tests/guest.test.ts`: 4/4.
  - `e2e/guest.spec.ts`: 7/7.
  - Full e2e: 21/22. The failing one is the known-stale `e2e/business.spec.ts` "Register your cleaning company".
  - The e2e run needs `E2E_ENV_FILE=~/.claude/secrets/cinderella_e2e.env NODE_OPTIONS=--use-system-ca`.
- Live check on https://cinderella-mvp.vercel.app passed 6/6:
  - Guest flow, tabs, account sheet, heart and reload, gate and held-pick card, Greek all work.
  - No requests to public_agents, reviews or users.
  - No console errors.

## Next steps

1. **Final review.** It was stopped mid-run, so dispatch it again as a read-only general-purpose subagent:
   - Scope: the guest commits above (exclude f59e79f).
   - Read against the plan and the spec.
   - Focus areas:
     - security: guest paths, `guest_support` abuse limits, admin-api auth, mailto safety;
     - state transitions: guest to sign-up via ConsentScreen and PrefsModal, guest to sign-in, logout, reload, the Shell key swap, `guestFavPendingRef`, the exposed `dataReady`, the role switch in the restore effect, the AppBar `guest-intent`;
     - signed-in regressions;
     - member-only features a guest can reach that would error or 401;
     - quality of the guest e2e tests.
   - Then fix the findings: implementer subagent, then re-review.
2. **Live side findings** (from the prod check):
   - The Greek "Το σπίτι σου" on the Book where-card is truncated by the "Προστίθεται στην κράτηση" chip.
   - The cleaner profile shows "Cleaning (3 x 0h) €0.00 / Total €0.00" when the user browses without a time or duration. Check whether signed-in users see the same.
   - The held-pick card with no slot shows only the "Saved" tag. That is probably fine, but confirm it.
3. **Missing Greek keys** in `CleanerDetail.tsx`, outside guest scope:
   - "Works for {company}"
   - "Before you book"
   - "Have your cleaning products ready"
   - "Cleaners don't bring supplies..."
4. **Needs the user:**
   - Admin inbox visual check at https://cinderella-admin-amber.vercel.app/#/guest-support (needs an admin login).
   - Live sign-up flow test (plan Task 11 step 5, items 4-6). It creates test accounts, so ask before creating them and before deleting them.
   - Review the Greek drafts (engagement Phase 1, tasks 6/8/9).
   - Android hand check.

## Rules reminder

- Commit and push each change.
- Stage files by name. Never stage:
  - `.gitignore`, `dev-dist/`, `tsconfig.tsbuildinfo`
  - `src/types.ts`, `src/data/seed.ts`, `src/lib/profile.ts`
  - `CleanerDetail.tsx` unless the change is inside guest scope
- No emojis. Minimal UI. Greek is informal (σου).
- Deploy SQL and edge functions via the Management API, with the token in `~/.claude/secrets/supabase_token.txt`.
- No real emails or pushes. Use dryRun only for cron functions.
- Delete the verify-script row (`verify@example.com`) from `guest_support` after every run.
