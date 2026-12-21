# Cleaner detail, rates card and push fixes: handoff (2026-12-21)

## State at pause (2026-12-21 evening)

- HEAD is `c2e4ebf`. Everything is pushed to `main` and live on Vercel.
- The tree is clean apart from these, none of which are mine:
  - ` M .gitignore` (never stage it);
  - untracked `mascot-review/` and `mascot-rive/` (never stage them).
- Typecheck `npx tsc -b` passes.

## Shipped today (in order)

| Commit | What |
|---|---|
| 05940bb | CleanerDetail looks the same with or without a property. The only difference is the "Add a property" CTA. |
| f556468 | Push changes:<br>- the device endpoint is claimed for whoever is signed in, using the RPC `claim_push_subscription` (`supabase/claim_push_subscription.sql`, applied);<br>- the push soft prompt is hidden when notifications are already granted;<br>- the "Booking alerts: always on" card is gone from Account. |
| a8f4a28 | When no slot is picked (`hours <= 0`), the card shows hourly rates (weekday and weekend). "Pay with" is hidden until a property exists. |
| f5bf666 / e46154a | Example price row. It uses the drafted date, or today if none, to pick the weekday or weekend rate. |
| c2e4ebf | Rates card enrichment, see below. |

## Rates card (CleanerDetail.tsx, inside the `{hours <= 0 && …}` block)

- **Hour chips 2/3/4/6h:**
  - State is `exHours`, default 4. The options are `EX_HOUR_OPTIONS`.
  - Picking a chip recalculates the example price with `priceJob(rate × h, undefined, customerMonthHours(...))`.
  - If monetisation is on, the row "Includes service fee · final price shown before you book" also shows.
- **"How many hours do I need?":** uses `estimateCleaningHours` for 1-, 2- and 3-bed apartments (1 kitchen, 1 common room), shown as min–max.
- **"Next free for {h}h":**
  - Scans 14 days, 06:00–22:00, in 30-minute steps.
  - Respects `getConfig().booking.noticeHours`.
  - Checks against `isCleanerFree(...)` using the store's slot bookings.
  - Shows "Today" or "Tomorrow" or a short date, plus the time. If nothing is free it shows "Nothing in the next 2 weeks".
- **Greek:** all new keys are in `src/data/i18n-el.ts` (around lines 938–950).
- **Verified in the browser** as a guest: real agent `a322470d-e845-4b24-a176-f3b5002c9816`, sessionStorage `booking-draft = {"duration":0}` so the card shows, hash route `#/cleaner/<id>`.

## Open / next

1. **Check on my phone (needs the user):** fully close and reopen the PWA, then check:
   - the rates card;
   - that the chips change the price;
   - the next free slot;
   - that the push prompt is gone when notifications are on.
2. **Not checked yet:** whether `screen_info` rows arrive from the user's phone (admin logger, 271c4b0).
3. **Optional rates extras I suggested but didn't build:**
   - what's included;
   - weekday-savings hint;
   - recurring/series pricing.

   Ask before building them.
4. Bigger threads still open are listed in Obsidian `projects/Cinderella.md` → Open items:
   - go-live email/phone verification;
   - business accounts Phase 2;
   - engagement increments 2–4;
   - Beds24 messages cron.
