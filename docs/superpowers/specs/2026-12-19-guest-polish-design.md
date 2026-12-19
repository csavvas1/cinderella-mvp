# Guest mode polish: town picker, member-style account, hop-and-wave entry

Date: 2026-12-19. Follows `2026-12-18-growth-guest-mode-design.md` (shipped). Three independent changes, guest side only. Members see no change, except that `Account.tsx` now renders its Settings sheet through a shared component (same output).

## 1. Town picker

**Problem:** guests search with no city, so the list shows every cleaner in Cyprus, including ones who don't serve their town.

**Data**
- Add `'serviceCities', u.agent_profile->'serviceCities'` to the `agent_profile` jsonb in the `guest_agents` view (`supabase/guest_mode.sql`). Deploy it live.
- This reverses one line of the guest spec ("never exposed: serviceCities"). The values are a subset of the 6 public town names in `CY_CITIES`, so no personal data is exposed. `city` (the cleaner's home town) stays hidden.
- `AppStore.tsx` guest fetch (~line 1649): stop overwriting with `serviceCities: []`. Keep `city: ""`. `agentRowToCleaner` already maps `serviceCities`.

**State**
- `GuestData` gains `city: string` (default `""`). `sanitizeGuestData` keeps it only if it is in `CY_CITIES`, otherwise uses `""`.
- New store action `setGuestCity(city)`. The city persists with `guestData` in localStorage and survives reload.
- The city is cleared together with the rest of `guestData` on sign-in, sign-up or logout (existing `setGuestData(emptyGuestData())` paths). It is never written to the account.

**UI (`Book.tsx`, guest branch only)**
- The guest where-card becomes a `<button>`. When a city is set it shows `small` "Cleaning at" and `b` the town, e.g. "Limassol" (translated via `t(city)`, as CleanerSetup does). When no city is set it shows "Choose your town".
- The "Added at booking" chip is replaced by a chevron, the same as the member card. This drops the chip CSS added in f0ce483 if it is no longer used.
- Tapping opens a bottom sheet (portal into `.phone`, same pattern as the existing location sheet). Its title is "Where do you need cleaning?" and it shows the 6 `CY_CITIES` as `citychip` buttons, with the active one highlighted. Tapping a chip sets the city and closes the sheet.
- Search with no city opens the sheet instead of navigating. After a pick the user taps Search again; no auto-submit.
- The draft written on Search carries `city: guestData.city`. CleanerList's existing service-area filter (`draft.city && c.serviceCities?.length && !includes`) then does the work. The existing empty state copy covers "none in this town".

**Not in scope:** carrying the town into the sign-up address form; distance/radius matching.

## 2. Guest account mirrors member account

**Layout (`GuestAccount.tsx`, rewritten)**
- Hero is unchanged: wave mascot, "Hi there", "You're looking around as a guest", [Create account] [Sign in].
- One `card setgroup acct-grp` list in member order, each row with an icon and chevron:
  - **My properties** → `requireAccount("properties")`
  - **Cards** (only if `monetisationEnabled()`) → `requireAccount("cards")`
  - **Booking history** → `requireAccount("properties")`
  - **Notifications** → `requireAccount("properties")`
  - **Settings** → opens the shared `SettingsSheet`
  - **Chat with support** → opens a `modal tall` sheet holding the existing guest email form (insert into `guest_support`, same validation and messages)
  - **Privacy** → opens a `modal tall` sheet with one row, "Legal & policies", which opens the existing legal list / `LegalDocModal` flow. No Delete account.
- The "Saved cleaners" row is removed (hearts already show on the cards).
- The `data-tour="account-menu"` stays on the list card.
- The member `signout` button slot is not used. The hero buttons already cover sign-up and sign-in.

**Shared component `src/components/SettingsSheet.tsx` (new file, approved)**
- Props: `onClose: () => void`, `extraRows?: ReactNode` (rendered first inside the top `card setgroup`), `footer?: ReactNode` (rendered after the Feel group, e.g. the member `bioErr`).
- Owns: the header ("Settings" plus a close X), the Appearance and Language rows (`THEME_OPTS`, `LANG_OPTS`, store `themePref`/`setThemePref`/`setLanguage`), and the Feel group (Sounds, Vibration if `canVibrate`, with the member subtitles, state via `getFeelPrefs`/`setFeelPrefs`).
- `THEME_OPTS`/`LANG_OPTS` move to this file. `Account.tsx` and `GuestAccount.tsx` import them from here.
- `Account.tsx` replaces its inline `showSettings` modal with `<SettingsSheet onClose extraRows={Open on launch / Deactivate cleaner mode / Face ID rows} footer={bioErr} />`. The member markup and behaviour stay identical. Account's own `feelPrefs`/`toggleFeel` state is removed if nothing else uses it.

## 3. Hop-and-wave entry animation

**Trigger:** "Continue as guest" on `Login.tsx`.

**Sequence (about 1.2s)**
- 0–350ms: the form fades out by reusing the existing `sx--out` class.
- At the same time, the `sx__buddy` mascot switches to `mood="happy"` and gets class `sx__buddy--hop`. It travels from its corner (top -60px, right 30px of the sheet) to the screen centre with a squash-and-stretch hop (keyframe `sxHop`, spring ease, about 450ms).
- 450–900ms: it waves twice. `.msc__arm` renders in every mood, so the mascot stays in `mood="happy"` (closed happy eyes, open smile, bubbles) and the arm runs the existing `splashWave` keyframe via `.sx__buddy--hop .msc__arm`. No `Mascot.tsx` change.
- 900–1200ms: it shrinks to 0.6 and slides down while fading out. At about 1000ms `continueAsGuest()` is called, so the guest Shell mounts under the fading overlay and Book appears without a flash.

**Implementation**
- Local `leaving` state in Login. The button handler sets it and starts a `setTimeout(continueAsGuest, 1000)`, cleared on unmount.
- All motion is CSS keyframes in `theme.css`, next to the existing `sx*` keyframes.
- **Reduced motion:** if `matchMedia("(prefers-reduced-motion: reduce)")` matches, call `continueAsGuest()` at once. Also add the new classes to the existing reduced-motion `animation: none` rule.
- The button is disabled while `leaving`, so a double tap does nothing.

## Testing

- **`tests/guest.test.ts`:** `sanitizeGuestData` keeps a valid city, drops an unknown one, and defaults to `""`.
- **`e2e/guest.spec.ts`:**
  - Search with no town opens the town sheet.
  - Picking a town updates the card and survives a reload.
  - The list only shows cleaners whose `serviceCities` include the town (assert on the response data versus the rendered cards).
  - The Account rows open: Settings sheet (switch language, then the label changes), support sheet, Privacy → Legal, and Booking history → gate.
  - The allow-list in the "never requests member-only tables" test adds `serviceCities` (an `agent_profile` key, so the top-level column list is unchanged). Add an assertion that `agent_profile` keys are a subset of the view's 12 keys.
  - The Continue as guest animation must not break `enterGuest`. Its wait already targets the Book screen, so allow for the 1s delay.
- **Member regression:** run `booking`, `engagement`, `feel` (the Settings sheet Feel switches are covered by `feel.spec.ts`).
- **Visual check:** screenshot at 360px of the guest Book screen (with and without a town), the town sheet, the guest Account, and the Settings sheet, in EN and EL.
- **Greek keys:**
  - "Choose your town"
  - "Where do you need cleaning?"
  - any other new string

  Town names already have Greek keys, used by CleanerSetup. Verify.
