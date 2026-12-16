# Customer onboarding: auto tour, profile badges, real phone check (2026-12-16)

## Goal
New customers get from sign-up to "ready to book" without a Getting started card.
The app tour opens by itself once and ends by handing the user to the "Add a property"
row on the Book screen. Anything still outstanding is shown as a red count on the profile
icon, with a matching badge on each row inside the profile sheet. Sign-up only accepts
real-looking mobile numbers.

What a customer needs to book: a property (address) and a phone. The phone is collected and
validated at sign-up, so for new users the only blocker left is the property. Cards are not
required and are not prompted.

## 1. Remove the Getting started card
- Remove `<SetupGuide>` from `src/screens/customer/Book.tsx` (~line 312).
- Delete `src/components/SetupGuide.tsx` and its `.sg-*` / `.sg-mini` CSS in `src/theme.css`.
- Remove its now-unused i18n keys from `src/data/i18n-el.ts`. Keys still used elsewhere stay.
- No card prompt anywhere in onboarding. Cards can still be added at checkout or in Account.

## 2. Tour opens by itself, once
- `src/components/AppTour.tsx` keeps its current passive form (Next / Back / dots / X).
- Book screen mounts the tour automatically when all of these are true:
  - role is customer, not staff;
  - the user has 0 bookings;
  - `localStorage["cind-guide:<email>"].tourDone` is not set (same key SetupGuide used, so
    anyone who already took or skipped the tour never sees it again);
  - no other first-run overlay is open: `ConsentScreen`, `PrefsModal`, `BiometricOffer`, the
    Account sheet, or any `.modal`. The tour waits and starts as soon as they are closed.
- Finishing, skipping (X), Esc or "Later" sets `tourDone: true`. No replay entry point.
- The "Your account" stop body becomes: "Your homes, language and settings live here. A red
  number means something needs your attention."

### Hand-off to the property row (only when the user has no property)
- The final "You're ready" stop is replaced by a stop that spotlights the Book screen
  "Add a property" row (`Book.tsx` ~line 317). Add `data-tour="add-property"` to that row and
  target it by that attribute.
- Bubble: title "Last step: add your home", body "So cleaners know where to come and how big
  the job is." Buttons: **Add my home** (primary) and **Later**.
- **Add my home** closes the tour and opens the same `PropertySheet` the row opens
  (`setPropOpen(true)`). `AppTour` gets an optional `onAddHome` prop for this; Book passes it.
- **Later** closes the tour. No re-prompt; the row state and the profile badge carry it.
- Users who already have a property get the current "You're ready" final stop.

## 3. "Add a property" row needs-action state
- While `addresses.length === 0`, the row gets a needs-action class: teal accent border and
  the same red dot used by `notifbadge` (dot only, no number) at the trailing edge.
- One soft pulse on first render per session (CSS animation, skipped under
  `prefers-reduced-motion`). No looping animation.
- The existing helper text under the row stays.
- Once a property is saved the row shows the property name as today; class and dot go away.

## 4. Profile icon count
- New derived value in `src/context/AppStore.tsx`: `accountTodo`, plus its parts
  `todoProperty` (0/1) and `todoPhone` (0/1).
  - `todoProperty` = 1 when customer (not staff) and `addresses.length === 0`.
  - `todoPhone` = 1 when not staff and `validatePhone(userPhone).ok` is false (empty or
    invalid). For new users this is always 0 because sign-up enforces it.
  - `accountTodo = todoProperty + todoPhone + supportUnread`.
- `src/components/AppBar.tsx`: the profile button badge shows `accountTodo` instead of
  `supportUnread`. Same `notifbadge notifbadge--ondark` style, "9+" cap, hidden while the
  Account sheet is open (as today).

## 5. Badges inside the profile sheet
Badges use the existing `setrow__badge` style and always add up to the icon count.
- **My properties** row: badge "1" when `todoProperty`.
- **Missing phone**: the existing `phonebanner` (Account.tsx ~1154) now shows when
  `todoPhone` (was: phone empty only), plus badge "1" on the "Edit profile" chip. Tapping
  either opens `DetailsModal`.
- **Chat with support** row: `supportUnread`, unchanged.
- Each badge clears as soon as the item is done (property saved, valid phone saved, chat read).

## 6. Real phone check
### Library and helper
- Add dependency `libphonenumber-js` (mobile metadata build, `libphonenumber-js/mobile`).
  If `npm install` is blocked by the network: stop and report, do not hand-roll rules.
- New file `src/lib/phone.ts`:
  - `validatePhone(raw: string, country: CountryCode = "CY"): { ok: true; e164: string } | { ok: false; reason: "invalid" | "fake" }`
    - Parse with the given default country. A leading `+` / `00` overrides the country.
    - `invalid` unless the number is valid AND its type is `MOBILE` or `FIXED_LINE_OR_MOBILE`.
    - `fake` when the national number is all one digit, a straight ascending or descending
      run (e.g. `12345678`, `98765432`), or in a known fictional range (UK `7700 900xxx`).
  - `formatPhone(e164: string): string` — international display format.
  - `COUNTRIES`: list for the picker (code, calling code, name), Cyprus first, then Greece,
    UK, then the rest alphabetically. Names in English; Greek names for CY/GR/UK in i18n.
- Numbers stored before this change (e.g. `99123456`) parse as Cyprus and pass.

### Sign-up (`src/screens/Login.tsx`)
- Phone field gets a country-code button in front of the input (e.g. "CY +357"), text only,
  no flag emojis. Tapping opens a searchable list sheet of `COUNTRIES`. Default Cyprus.
- On submit: `validatePhone(phone, country)`. Errors:
  - invalid: "Enter a valid mobile number for {country}."
  - fake: "This number doesn't look real. Enter your own mobile."
- The E.164 value is what gets saved (`signup(..., e164, ...)` and the demo `loginDemo`).

### Other phone inputs (same helper, same messages)
- `src/screens/customer/Book.tsx` phone sheet (~line 535).
- `src/screens/customer/CleanerDetail.tsx` phone gate (~145) and sheet (~529).
- `DetailsModal` phone save (Account.tsx).
- `src/components/StaffOnboarding.tsx` (`phoneOk`).
- `src/lib/team.ts` (~84).
- `src/components/BecomeCleaner.tsx` phone field.
These inputs get the same country button + list as sign-up, defaulting to Cyprus, and save E.164.

### Server
- `bookings_require_phone` trigger unchanged (8+ digits). No stricter DB rule, so older
  local-format numbers keep booking.

### Limits
- This blocks typos and invented numbers. It does not prove ownership; SMS OTP stays deferred.

## 7. i18n
All new strings through `t()`, Greek added to `src/data/i18n-el.ts`: tour hand-off stop
(title, body, Add my home, Later), new "Your account" body, both phone errors, country picker
title + search placeholder, CY/GR/UK names.

## Out of scope
- Booking rules, agent and business badges, the island, the interactive (tap-through) tour
  from `docs/handoffs/2026-12-15-guided-tour.md` (superseded by this spec), SMS verification.

## Testing
- `npx tsc --noEmit -p .` clean.
- Unit-check `validatePhone` inline (node one-liner): valid CY mobile, CY landline (invalid),
  `11111111`, `12345678` (fake), `+447700900123` (fake), `+306912345678` (valid GR mobile),
  legacy `99123456` (valid).
- Playwright with system Chrome on `/?demo=signup` and `/?demo=customer`, 375x667 and
  430x932, light + dark, EN + EL, screenshots to `Downloads\cind-shots`:
  - Sign-up rejects `12345678` and a CY landline, accepts a CY mobile, saves E.164.
  - Fresh customer: tour opens after consent/prefs, last stop spotlights the property row,
    "Add my home" opens PropertySheet; profile icon shows 1; My properties row shows 1.
  - Save a property: row shows name, dot gone, icon count 0.
  - Reload: tour does not return. "Later" path: no re-prompt, row dot + icon badge remain.
  - No stuck overlay after X / Esc / Later.
- Commit + push to main (auto-deploys to Vercel).
