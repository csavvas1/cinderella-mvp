# Business accounts — phases 2–6 (client + edge functions)

Spec: `docs/superpowers/specs/2026-12-14-business-accounts-design.md`. Phase 1 plan: `2026-12-14-business-accounts-phase1.md`.

## Shipped (2026-12-15, commit e1bb593)

- **SQL (phase 2–6 migration):** applied and verified (see spec for tables).
- **Edge functions:** `company-invite`, `company-invite-accept`, `company-team`, `agent-job-update` (owner can act on staff jobs), `send-email` (invite template).
- **Owner (business) views:** `src/screens/business/Team.tsx` (staff list, invite, requests), `Jobs.tsx` (team jobs grouped by day, staff filter chips, push-off warning), `Calendar.tsx` (day/week per staff), `shared.tsx` (`useMyCompany`).
- **Staff shell:** company pill in AppBar, referrals hidden in TabBar, `src/screens/staff/StaffSection.tsx` on Account (company card, My schedule, Request a change, Request time off, My requests, Leave company). Customer-only rows hidden for staff.
- **Invite acceptance:** `src/screens/InviteAccept.tsx` (`#/invite?token=`).
- **Company badge** on cleaner cards / detail (`CleanerList`, `CleanerDetail`).
- **Demo mode** (`?demo=`): `signup` (sign-up → Register company sheet → agreement → company setup), `business` (owner), `staff`, `invite`. Data in `src/data/demoBusiness.ts`.

## Fixes made during verification

- AppStore session bootstrap used a stale `currentKey` closure and logged demo users out → now reads `currentKeyRef`; `loginDemo` sets the ref first.
- Invite mascot overlapped the header → shown only while loading or on a bad invite.
- Staff demo seeded with time off so My schedule shows it.

## Open

- Real (non-demo) end-to-end with a test company: invite email in dry-run, accept, staff job flow.
- Owner visibility of paused staff copy + staff pause copy (from push-gate work).
- Legal document versions not bumped for the company agreement.
- Payouts to company account (Stripe Connect) not wired — mock only.
