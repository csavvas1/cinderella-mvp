# Business Accounts — Design

Date: 2026-12-14
Status: Approved in brainstorming, pending spec review

## Goal

Let cleaning companies offer their own staff through Cinderella. A company signs up like any user, registers as a cleaning company, gets approved by admin, then invites staff by email. Staff get a work-only account and receive jobs through the platform. Customers still book individual cleaners but see which company they work for before booking. Admin can set a custom commission per company and target promotions at businesses.

Secondary goal: companies that only want their offices cleaned can sign up as business customers (business pricing + VAT details).

## Locked decisions

| Topic | Decision |
|---|---|
| Who is paid | The company. Payouts and DAC7 reporting are per company. Staff "Earnings" shows jobs/hours, not money. |
| Staff pricing | Company sets a team rate card; optional per-staff override. Staff cannot change prices. |
| Staff vetting | Company vouches. Staff go live once the company is approved, membership is active and staff setup (photo + ID) is complete. Admin can suspend any staff member. |
| Staff account type | Work-only. No customer mode, no role toggle, no referrals. A staff work account needs an email not already on Cinderella. |
| Customer view | Cleaners shown as individuals with a company badge (logo + name) on card, profile and booking summary. |
| Managers | One owner per company (v1). No multiple managers. |
| Staff chats | Owner cannot read staff ↔ customer chats. |
| Architecture | Relational tables (companies, members, invites, schedule requests) with RLS. Staff remain normal `users` rows with `is_agent = true`. |

## Account types after this change

1. **Customer** (residential or business pricing). Existing flow plus an optional "Signing up for a business?" switch.
2. **Customer + Agent** (independent cleaner). Existing, unchanged.
3. **Customer + Business** (cleaning company owner). New. Role toggle shows `Customer | Business`. A user cannot be both an independent agent and a company owner. Registering a company requires that agent mode is not activated, and vice versa.
4. **Staff** (company employee). New. Work-only. No toggle.

## Data model

New SQL script `supabase/business_accounts.sql` (idempotent, run via Management API).

### `companies`
- `id uuid pk`, `owner_id uuid unique → users.id`
- `legal_name text`, `display_name text`, `reg_no text`, `vat_no text`, `logo_url text`
- `cities text[]`, `rate_card jsonb` (`{weekday, weekend}` per hour, same shape as agent rates)
- `payout jsonb` (IBAN, account holder), `insurance_url text null`
- `status text` in `setup | review | approved | changes_requested | suspended`
- `review_note text null`
- `commission_override numeric null`. Cleaner-side commission %. Null means use the platform default.
- `created_at`, `approved_at`

### `company_members`
- `id`, `company_id → companies`, `user_id → users unique` (a staff user belongs to one company)
- `status` in `active | removed`
- `rate_override jsonb null`
- `joined_at`, `removed_at`

### `company_invites`
- `id`, `company_id`, `email citext`, `first_name`, `last_name`, `phone`
- `token_hash text` (sha256 of a random 32-byte token; raw token only in the email)
- `expires_at` (now + 7 days), `accepted_at null`, `revoked_at null`, `created_at`
- Unique on (`company_id`, `email`) where not accepted and not revoked.

### `schedule_requests`
- `id`, `company_id`, `user_id` (staff)
- `kind` in `weekly | time_off`
- `payload jsonb`. Proposed weekly slots, or `{from, to, note}` for time off.
- `status` in `pending | approved | declined | cancelled`, `decided_by`, `decided_at`, `created_at`

### Changes to existing tables
- `users`: add `account_kind text default 'customer'` in `customer | staff`, and `business_customer jsonb null` (`{company_name, vat_no}` for business-pricing customers).
- `jobs` and `bookings`: add `company_id uuid null`. Snapshotted at booking creation from the cleaner's active membership.
- `agent_profile.time_off`: array of `{from, to}` written only by approved `time_off` requests.

### Commission and pricing
- Booking pricing trigger (`promo_audience.sql` logic): when the cleaner has an active company membership, the cleaner-side commission is `coalesce(companies.commission_override, platform default)`. The rate is snapshotted on the booking as today.
- Fix existing bug: when the booking customer has `business_customer` set, use the **business** customer fee tier instead of always residential.
- Staff rate = `rate_override` if set, else company `rate_card`. Written into the staff `agent_profile.rates` by a trigger when company/member rates change, so existing booking and price code is untouched.

### Promotions
- Fee promo audience gains `business` (all company-staff bookings) and `company:<uuid>` (one company). The trigger matches on the booking's `company_id`.

## Permissions (RLS + triggers)

- `companies`: owner selects/updates own row except `status`, `commission_override` and `approved_at`, which are admin-only via `admin-api`. Public read of `display_name`, `logo_url` and aggregate rating via a view for approved companies.
- `company_members` / `company_invites` / `schedule_requests`: owner full access for own company. Staff can read their own membership and insert/cancel their own schedule requests.
- Staff **cannot** update `agent_profile.slots`, `rates` or `time_off` directly. A trigger rejects these column changes when `account_kind = 'staff'` unless the change comes from a security-definer function (request approval, company edit).
- Owner can update staff schedule/rates only through security-definer RPCs: `company_set_staff_schedule`, `company_set_staff_rate`, `company_decide_request`.
- Owner can read and act on jobs where `jobs.company_id = own company`. Owner has no access to `messages` of staff threads.
- `public_agents` view: staff visible only when the company is `approved`, membership is `active`, staff setup is complete and the staff user is not suspended. The view adds `company_id`, `company_name` and `company_logo`.

## Flows

### 1. Signup switch (business customers)
- Signup form gets a "Signing up for a business?" toggle that reveals Company name + VAT number (optional VAT).
- Stored in `users.business_customer`. Bookings by this user use the business customer tier. Invoices/receipts show company name + VAT.
- Editable later in Account → Personal details.

### 2. Register a cleaning company (owner)
- Entry: Account sheet → "Register your cleaning company" row, shown in the same spot as "Become a cleaner" and hidden if agent mode is active.
- Consent screen (provider terms, as BecomeCleaner) → `CompanySetup` checklist:
  1. Company details (legal name, display name, reg no, VAT)
  2. Logo
  3. Cities served
  4. Team rate card
  5. Payout bank details
  6. Insurance (optional)
- Submit for review → status `review` → admin approves → toggle `Customer | Business` unlocks. "Changes requested" returns to the checklist with the admin note, mirroring the agent approval flow.
- Before approval the owner can already invite staff, but nobody is visible to customers until approval.

### 3. Business mode (owner)
- Tabs: **Jobs**, **Calendar**, **Messages**, **Team**. Earnings is reachable from Account as for agents today.
- Jobs/Calendar: all jobs where `company_id` = own company, with a staff avatar on each card. Filter chip per staff member.
- Owner actions on a job: accept / decline a pending request on behalf of the staff member, and **reassign** to another active staff member who is free in that slot. On reassign, the customer gets a push + in-app notification and a free-cancel option for that booking.
- Messages: owner ↔ customer threads for company jobs (new thread per customer, owner as sender "Sparkle Ltd"). No access to staff threads.
- Earnings: company totals per period. Statements PDF in the company's name.

### 4. Team tab (owner)
- List of staff (avatar, name, status chip: Invited / Setting up / Live / Removed), plus pending invites and a pending-requests counter.
- **Add staff**: name, surname, phone, email → `company-invite` edge function:
  - rejects if the email already exists in `auth.users` ("This email already has a Cinderella account. Use a different email.")
  - creates the invite row and sends the Resend email "Sparkle Ltd added you to Cinderella" with link `/?invite=<token>`
  - Resend / Revoke actions on pending invites.
- **Staff detail**: weekly schedule editor (same slot editor as CleanerSetup), time-off list, rate override, jobs this month, **Remove**.
- **Requests**: list of pending schedule requests with Approve / Decline.

### 5. Staff onboarding
- Invite link `/?invite=<token>` → `InviteAccept` screen (shown before login): company logo + "Sparkle Ltd invited you", prefilled name and email (read-only), password + confirm.
- `company-invite-accept` edge function: validates token hash, not expired, not revoked, not accepted. Creates the auth user with email confirmed (the email link proves ownership), creates the `users` row with `account_kind = 'staff'`, `is_agent = true`, profile prefilled (name, phone, company cities, rates, default schedule from the company rate card) and an active membership. Marks the invite accepted and returns a session.
- Staff land in a short setup: profile photo + identity verification (existing flow). No payout, no tax, no cities and no rates.
- Live once the checklist is complete (no admin review).

### 6. Staff app
- No role toggle. App bar shows company logo + name instead.
- Tabs: **Jobs**, **Calendar**, **Messages**. Earnings in Account shows jobs and hours only, no money.
- Account sheet for staff: profile photo, personal details (name/phone), My schedule, Notifications, Language, Help & support, Sign out. No cards, properties, referrals, payouts, tax or "become a cleaner".
- **My schedule**: read-only weekly view + time off, with "Request change" (edit the slots or add time off) → creates a `schedule_requests` row → owner gets push + in-app notification. Staff see request status and can cancel while pending.
- Leave company: "Leave Sparkle Ltd" in Account → confirm → same as removal.

### 7. Removal / leaving
- Blocked while the staff member has future jobs. The owner is shown those jobs and must reassign or cancel each (customer notified) before removal completes.
- On removal: membership `removed`, the staff user is deactivated (auth user banned via admin API, `is_agent = false`), hidden from search. Job and review history is retained.
- Pending invites can be revoked at any time.

### 8. Customer view
- Cleaner card (search list) and cleaner profile: small company badge (logo + display name).
- Cleaner profile: "Works for Sparkle Ltd" row with company aggregate rating.
- Booking summary / confirm step: "Cleaner: Maria · Sparkle Ltd".
- Reviews attach to the staff member. Company rating = average over its staff's reviews.

### 9. Admin dashboard
- New **Companies** page: list (status, staff count, jobs, revenue, commission), detail with company documents, approve / request changes / suspend, commission override input, staff list with per-staff suspend.
- Overview: companies awaiting review counted in the existing applications card (no layout change).
- Fee promos: audience selector adds "All businesses" and a company picker.
- `admin-api` actions: `company_list`, `company_get`, `company_decide`, `company_set_commission`, `company_suspend`, `company_staff_suspend`.
- Suspending a company hides all its staff and blocks new bookings. Existing confirmed jobs remain and admin handles them case by case.

## Notifications

All use the existing `notify-user` / push / in-app notifications. `notify-user` counterparties extend to company owner ↔ own staff.
- Owner: staff accepted invite, staff completed setup, new schedule request, staff left, new request on a staff job.
- Staff: assigned/reassigned job, schedule request approved/declined, schedule changed by company, removed.
- Customer: job reassigned (with free-cancel).
- Email (Resend): staff invite. Company approved / changes requested.

## Error handling and edge cases

- Expired/used/revoked invite → InviteAccept shows "This invite is no longer valid. Ask your company to send a new one."
- Invite email already registered → blocked at invite time (see 4).
- Owner deletes account → blocked while the company has active staff or future jobs.
- Reassign target unavailable → only free staff are listed. Server re-checks busy slots.
- Company suspended mid-flow → staff hidden, invites disabled, owner sees a banner.
- Staff tries direct schedule write → trigger rejects with a clear error. The UI never offers it.
- Rate-limit invite sending (existing `rate_limits` table): max 30 invites/hour per company.

## i18n

All new strings through `t()` with Greek entries in `src/data/i18n-el.ts`.

## Testing

- SQL: verify script (like existing `.claude/scripts` verify SQL) checks tables, RLS policies and triggers exist, and RLS denies staff schedule writes and owner reads of other companies.
- Edge functions: invite (new email OK, existing email rejected, rate limit), accept (valid, expired, reused, revoked).
- E2E (Playwright, prod) per phase: owner registers company → admin approves → owner invites → staff accepts via link → staff setup → customer sees badge and books → owner reassigns → staff requests time off → owner approves.
- Add an E2E company owner account to `cinderella_e2e.env`.

## Phases

Each phase ships and is verified on prod independently.

1. **Foundation**: SQL tables/RLS, signup business switch + business tier fix, Register company + CompanySetup, admin Companies page + approval + commission override, `Customer | Business` toggle with empty business tabs.
2. **Staff invites**: Team tab list/add/resend/revoke, `company-invite` + `company-invite-accept` functions, InviteAccept screen, staff work-only shell + setup (photo + ID).
3. **Customer badge**: `public_agents` company fields, badge on card/profile/booking summary, `company_id` snapshot on bookings/jobs, company commission in pricing trigger.
4. **Schedules**: owner schedule/rate editors, staff My schedule + requests, approval RPCs, guard trigger, time off respected in availability.
5. **Team operations**: business Jobs/Calendar/Messages across staff, accept/decline on behalf, reassign + customer notice, removal flow, company earnings/statements.
6. **Company promos**: promo audience `business` / `company:<id>`.

## Out of scope (v1)

- Multiple managers per company.
- Customers booking "a company" instead of a person.
- Owner access to staff chats.
- Per-staff payouts or company-chooses payout mode.
- Converting an existing customer account into a staff account.
