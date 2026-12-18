# Engagement Phase 1 (Customers) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ship the customer-side engagement moments from spec Phase 1: the "Sparkling!" pop-up (1A), "Book {cleaner} again" on the calendar finished card (1B) and on the review thank-you step (1C), the mascot "proud" pose (1E), and friendlier push/bell wording in English and Greek (1F).

**Architecture:** Everything client-side lives in the files that already own each surface: the pop-up and both rebook entry points sit in `src/screens/customer/Bookings.tsx`, and the proud mood goes in `Mascot.tsx` + `theme.css`. All three rebook entry points share one helper, `rebookCleaner()`. It writes the existing one-shot `book-preset` session key, which Book.tsx now extends with recurrence, a cleared slot and a remembered cleaner, so "See available cleaners" goes straight to that cleaner's profile. Push and bell text for Greek users is built server-side from `users.lang` inside the three edge functions. A `dryRun` flag returns the computed text without touching the database.

**Tech Stack:** React 18 + Vite + TypeScript PWA (HashRouter), Supabase (Postgres, Edge Functions on Deno), Playwright e2e. There is no unit test runner. Verification is `npm run build` (tsc + vite) plus Playwright.

**Spec:** `docs/superpowers/specs/2026-12-16-engagement-design.md`, section "Phase 1 — Customers" (lines 52-89) and Testing.

---

## Project rules (read before every task)

- Repo root: `C:\Users\schrysostomou\Desktop\App\cinderella-mvp`. In Bash use `/c/Users/schrysostomou/Desktop/App/cinderella-mvp`. The Bash cwd persists, so `cd` to the repo root before running git, npm or e2e.
- Commit and push to `main` after every task. Stage files **by name** only. Never use `git add -A` or `git add .`. Never use `--no-verify`. A pre-commit secret scan runs.
- **NEVER stage:** `dev-dist/`, `tsconfig.tsbuildinfo`, `src/screens/customer/CleanerDetail.tsx`, `src/components/LinkedCardPicker.tsx`, `src/components/PaymentPicker.tsx`, `src/components/AddCardSheet.tsx`, `src/types.ts`, `src/data/seed.ts`, `src/lib/profile.ts`, `supabase/cards_display.sql`, `.gitignore`, `_t.mjs`.
- `src/types.ts` may be **imported**, never edited.
- No emojis anywhere (UI, code, commits). Minimal UI: build only what is listed, with no extra helper text, badges or icons.
- Never print keys, tokens or env file contents. Secrets live in `~/.claude/secrets/`.
- Never POST to cron functions except with `{"dryRun":true}`. Never send real pushes or emails.
- No new files beyond those approved in "Proposed new files" below. Delete any temp files you create.

**Build command:** `cd /c/Users/schrysostomou/Desktop/App/cinderella-mvp && npm run build`
Expected: exits 0 with no TS errors.

**E2E command (one spec):**
```bash
cd /c/Users/schrysostomou/Desktop/App/cinderella-mvp && NODE_OPTIONS=--use-system-ca E2E_ENV_FILE=~/.claude/secrets/cinderella_e2e.env npx playwright test e2e/engagement.spec.ts
```

---

## Proposed new files (need approval)

| File | Why | Default |
|---|---|---|
| `e2e/engagement.spec.ts` | E2E coverage for 1A/1B/1C as the spec's Testing section requires ("Sparkling pop-up once", "Rebook prefill"). | **Needed.** Create it. |
| `src/components/SparklingPopup.tsx` | Would hold the pop-up as its own component. | **Not created.** The pop-up is a local component inside `Bookings.tsx`, next to `ReviewModal`, because it needs `saveReview` and `rebookCleaner` from that screen. |
| `supabase/functions/_shared/copy.ts` | Would share the EN/EL text builders. | **Not created.** Each function owns its own text builder inline, since each needs only its own strings. |

## Open decisions (defaults chosen, change before executing if needed)

1. **Rebook landing screen: the spec says "opens the cleaner profile with the day and time empty".**
   - Problem: with an empty `booking-draft.date`, `CleanerDetail.tsx` hides the slot, and its `confirm()` still books with `date: ""` (`occurrenceDates("")` returns `[""]`). Fixing that needs edits to `CleanerDetail.tsx`, which is a forbidden file.
   - **Default (this plan):** rebook opens **Book** with the property, 4h and recurrence prefilled and the day and time empty. It also remembers the cleaner, so "See available cleaners" goes **straight to that cleaner's profile** with a complete draft. This needs no forbidden file.
   - Alternative: approve a `CleanerDetail.tsx` guard plus slot changes, and route to the profile first.
2. **Pop-up age limit.** Only the newest completed, unrated booking from the **last 7 days** is eligible. When the pop-up shows, every other eligible booking is marked seen too, so pop-ups never chain. "Seen" is stored as localStorage `sparkle-seen:<bookingId>` and is set when the pop-up opens.
3. **1E optional speech bubble.** Not built. The pop-up heading uses "{property} is sparkling!" instead. "{cleaner} nailed it!" is dropped (minimal UI).
4. **Greek text is a draft and needs your review.** Cleaners have no gender field, and Greek needs a gendered article before names. The drafts therefore use a "Name · sentence" pattern or gender-free verbs. Draft strings are in Tasks 6, 8 and 9.
5. **1-3 stars in the pop-up.** The pop-up closes and opens the existing review modal with that star preselected. The rating is saved only when they submit there.

---

## File map

| File | Change |
|---|---|
| `src/components/Mascot.tsx` | Add `"proud"` to `MascotMood`: happy eyes and mouth, both arms up, gold sparkle layer, no bubbles. |
| `src/theme.css` | `.msc--proud` motion (one bounce then sway), raised right arm, `.msc__spark` twinkle. |
| `src/screens/customer/Book.tsx` | `book-preset` gains `clearSlot`, `recurrence`, `days`, `rebookCleanerId`. `findCleaners()` routes to `/cleaner/<id>` when a rebook cleaner is set. |
| `src/App.tsx` | Clear `rebook-cleaner` with `book-form` when leaving the book flow or the customer role. |
| `src/screens/customer/Bookings.tsx` | Add `saveReview()` (extracted), `rebookCleaner()`, the 1B card button, the 1C ReviewModal box (auto-close removed), and the 1A `SparklingPopup` plus its trigger effect. |
| `src/data/i18n-el.ts` | Greek for the new client keys. |
| `src/context/AppStore.tsx` | New EN text for `job_completed` (builder and seed). |
| `supabase/functions/agent-job-update/index.ts` | `job_completed` customer text in EN/EL from `users.lang`, plus `dryRun`. |
| `supabase/functions/review-reminders/index.ts` | New stage 1/2 text in EN/EL, plus `dryRun`. |
| `supabase/functions/booking-reminders/index.ts` | New customer 2h text in EN/EL, plus `dryRun`. |
| `e2e/engagement.spec.ts` | **New (approval needed).** Covers 1A/1B/1C. |

---

### Task 1: Mascot "proud" mood (1E)

**Files:**
- Modify: `src/components/Mascot.tsx` (line 4, `EyesSvg` ~38, `Mouth` ~58, lines 88-89, line 101, after the sleepy block ~149)
- Modify: `src/theme.css` (after the `.msc--wave .msc__arm` rule, ~line 217)

- [ ] **Step 1: Extend the mood type**

In `src/components/Mascot.tsx` line 4, replace:
```ts
export type MascotMood = "idle" | "happy" | "scrub" | "sleepy" | "worried" | "wave";
```
with:
```ts
export type MascotMood = "idle" | "happy" | "scrub" | "sleepy" | "worried" | "wave" | "proud";
```

- [ ] **Step 2: Happy closed eyes for proud**

In `EyesSvg`, replace:
```ts
  if (mood === "scrub" || mood === "happy") {
```
with:
```ts
  if (mood === "scrub" || mood === "happy" || mood === "proud") {
```

- [ ] **Step 3: Open smile for proud**

In `Mouth`, replace:
```ts
    case "happy":
    case "wave":
```
with:
```ts
    case "happy":
    case "wave":
    case "proud":
```

- [ ] **Step 4: No bubbles for proud (the sparkles replace them)**

Replace line 89:
```ts
  const bubbleCount = mood === "scrub" ? 6 : mood === "happy" ? 5 : mood === "sleepy" || mood === "worried" ? 0 : 2;
```
with:
```ts
  const bubbleCount = mood === "scrub" ? 6 : mood === "happy" ? 5 : mood === "sleepy" || mood === "worried" || mood === "proud" ? 0 : 2;
```

- [ ] **Step 5: Raise the left arm**

Replace line 101 (the first left-arm rect inside `.msc__body`; leave the similar rect near line 779 alone):
```tsx
          <rect x="20" y="70" width="9" height="19" rx="4.5" fill={BODY_SHADE} transform="rotate(28 24.5 72)" />
```
with:
```tsx
          <rect x="20" y="70" width="9" height="19" rx="4.5" fill={BODY_SHADE} transform={mood === "proud" ? "rotate(150 24.5 72)" : "rotate(28 24.5 72)"} />
```

- [ ] **Step 6: Gold sparkle layer**

Directly after the closing `)}` of the `{mood === "sleepy" && (...)}` block (just before `{BUBBLES.slice(...`), insert:
```tsx
      {mood === "proud" && (
        <span className="msc__spark">
          <svg {...LAYER}>
            <g fill="#f7c948">
              <path transform="translate(2 14) scale(.6)" d="M10 0 Q11.4 8.6 20 10 Q11.4 11.4 10 20 Q8.6 11.4 0 10 Q8.6 8.6 10 0 Z" />
              <path transform="translate(100 8) scale(.75)" d="M10 0 Q11.4 8.6 20 10 Q11.4 11.4 10 20 Q8.6 11.4 0 10 Q8.6 8.6 10 0 Z" />
              <path transform="translate(104 84) scale(.5)" d="M10 0 Q11.4 8.6 20 10 Q11.4 11.4 10 20 Q8.6 11.4 0 10 Q8.6 8.6 10 0 Z" />
              <path transform="translate(4 92) scale(.45)" d="M10 0 Q11.4 8.6 20 10 Q11.4 11.4 10 20 Q8.6 11.4 0 10 Q8.6 8.6 10 0 Z" />
            </g>
          </svg>
        </span>
      )}
```

- [ ] **Step 7: Proud motion CSS**

In `src/theme.css`, directly after the `.msc--wave .msc__arm { ... }` rule, add:
```css
.msc--proud .msc__body { animation: cel-squash 1.3s both, cel-sway 2.8s ease-in-out 1.3s infinite; }
.msc--proud .msc__arm { transform: rotate(-150deg); }
.msc__spark { position: absolute; inset: 0; animation: msc-twinkle 1.6s ease-in-out infinite; }
@keyframes msc-twinkle { 0%, 100% { opacity: 1; transform: scale(1); } 50% { opacity: .55; transform: scale(.92); } }
```
`cel-squash` and `cel-sway` already exist in the celebrate block. The existing `@media (prefers-reduced-motion: reduce) { .msc *, .scene * { animation: none !important; } }` already stills the new layers. Do not add another reduced-motion rule.

- [ ] **Step 8: Build**

Run: `cd /c/Users/schrysostomou/Desktop/App/cinderella-mvp && npm run build`
Expected: exit 0.

- [ ] **Step 9: Commit and push**

```bash
cd /c/Users/schrysostomou/Desktop/App/cinderella-mvp
git add src/components/Mascot.tsx src/theme.css
git commit -m "Mascot: add proud pose (arms up, happy eyes, gold sparkles)"
git push
```

---

### Task 2: Book.tsx accepts a rebook preset and routes to the cleaner

**Files:**
- Modify: `src/screens/customer/Book.tsx` (preset effect ~lines 101-118, `findCleaners()` ~172-194)
- Modify: `src/App.tsx` (book-form clear effects ~lines 391-400)

- [ ] **Step 1: Extend the preset effect**

In `src/screens/customer/Book.tsx`, inside the `book-preset` effect, replace:
```ts
        if (p.replacesBookingId) sessionStorage.setItem("replaces-booking", p.replacesBookingId);
        else sessionStorage.removeItem("replaces-booking");
```
with:
```ts
        if (p.replacesBookingId) sessionStorage.setItem("replaces-booking", p.replacesBookingId);
        else sessionStorage.removeItem("replaces-booking");
        if (p.clearSlot) { setDate(""); setTime(""); }
        if (p.recurrence) { setRecurrence(p.recurrence); setDays(p.days ?? []); setHasEnd(false); setEndDate(""); }
        // a rebook sends "See available cleaners" straight to this cleaner's profile
        if (p.rebookCleanerId) sessionStorage.setItem("rebook-cleaner", p.rebookCleanerId);
        else sessionStorage.removeItem("rebook-cleaner");
```

- [ ] **Step 2: Route to the remembered cleaner**

In `findCleaners()`, replace:
```ts
    sessionStorage.setItem("booking-draft", JSON.stringify(draft));
    nav("/cleaners");
```
with:
```ts
    sessionStorage.setItem("booking-draft", JSON.stringify(draft));
    const rebook = sessionStorage.getItem("rebook-cleaner");
    nav(rebook ? "/cleaner/" + rebook : "/cleaners");
```

- [ ] **Step 3: Clear it when leaving the flow**

In `src/App.tsx`, in the effect that ends with:
```ts
    if (!inBookFlow) sessionStorage.removeItem("book-form");
  }, [pathname]);
```
replace that line with:
```ts
    if (!inBookFlow) { sessionStorage.removeItem("book-form"); sessionStorage.removeItem("rebook-cleaner"); }
  }, [pathname]);
```
In the next effect, replace:
```ts
    if (role !== "customer") sessionStorage.removeItem("book-form");
```
with:
```ts
    if (role !== "customer") { sessionStorage.removeItem("book-form"); sessionStorage.removeItem("rebook-cleaner"); }
```

- [ ] **Step 4: Build**

Run: `cd /c/Users/schrysostomou/Desktop/App/cinderella-mvp && npm run build`
Expected: exit 0.

- [ ] **Step 5: Regression e2e (Book flow unchanged)**

Run:
```bash
cd /c/Users/schrysostomou/Desktop/App/cinderella-mvp && NODE_OPTIONS=--use-system-ca E2E_ENV_FILE=~/.claude/secrets/cinderella_e2e.env npx playwright test e2e/booking.spec.ts
```
Expected: all pass.

- [ ] **Step 6: Commit and push**

```bash
cd /c/Users/schrysostomou/Desktop/App/cinderella-mvp
git add src/screens/customer/Book.tsx src/App.tsx
git commit -m "Book: rebook preset (recurrence, empty slot, go straight to the cleaner)"
git push
```

---

### Task 3: saveReview + rebookCleaner helpers and the finished-card button (1B)

**Files:**
- Create: `e2e/engagement.spec.ts` (approved new file)
- Modify: `src/screens/customer/Bookings.tsx` (imports, helpers after `rebookCancelled` ~line 219, ReviewModal mount ~383-423, CalendarView mount ~299-335, CalendarView signature ~1001-1013, finished card ~1335-1366)

- [ ] **Step 1: Write the failing e2e**

Create `e2e/engagement.spec.ts`:
```ts
import { expect, test, type Page } from "@playwright/test";
import { env, rest } from "./db";
import { acceptConsents, go, signIn } from "./helpers";

// The app tour is first-run per device and every test starts in a fresh browser context.
test.beforeEach(async ({ page }) => {
  await page.addLocatorHandler(page.getByRole("button", { name: "Skip tour" }), async (b) => { await b.click(); });
});

const seeded: string[] = [];
test.afterEach(async () => {
  while (seeded.length) await rest("DELETE", `bookings?id=eq.${seeded.pop()}`);
});

const nicosiaToday = () => new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Nicosia" });

async function seedCompleted(rating: number | null): Promise<{ id: string; addressId: string }> {
  const [addr] = await rest("GET", `addresses?user_id=eq.${env.customer.id}&nickname=eq.E2E%20Flat&select=id`);
  const id = crypto.randomUUID();
  await rest("POST", "bookings", {
    id, user_id: env.customer.id, cleaner_id: env.cleaner.id, cleaner_name: "E2E Cleaner",
    address_nickname: "E2E Flat", address: "1 Test Street, Nicosia", address_id: addr.id,
    date: nicosiaToday(), time: "09:00", duration_hours: 2, rate_per_hour: 15, total: 30,
    commission: 0, cleaner_pay: 30, scope: "whole", status: "completed", rating,
  });
  seeded.push(id);
  return { id, addressId: addr.id };
}

async function signInCustomer(page: Page) {
  await signIn(page, env.customer);
  if (await page.locator("button.legalrow").first().isVisible({ timeout: 5_000 }).catch(() => false)) {
    await acceptConsents(page);
  }
}

const session = (page: Page, key: string) => page.evaluate((k) => sessionStorage.getItem(k), key);

test("Finished card Book again prefills Book and goes straight to the cleaner", async ({ page }) => {
  const { addressId } = await seedCompleted(5);
  await signInCustomer(page);
  await go(page, "/bookings");
  await page.getByRole("button", { name: "Book E2E Cleaner again" }).click();

  await expect(page).toHaveURL(/#\/book$/);
  await expect.poll(() => session(page, "rebook-cleaner")).toBe(env.cleaner.id);
  const form = JSON.parse((await session(page, "book-form"))!);
  expect(form).toMatchObject({ addrId: addressId, duration: 4, date: "", time: "", recurrence: "none" });

  await page.getByRole("button", { name: "Next week" }).click();
  await page.locator(".bk-day:not([disabled]):not(.wknd):not(.today)").first().click();
  await page.locator(".bk-tgroup", { hasText: "Morning" }).click();
  await page.locator(".bk-chip", { hasText: /^10:00$/ }).click();
  await page.getByRole("button", { name: "See available cleaners" }).click();
  await expect(page).toHaveURL(new RegExp(`#/cleaner/${env.cleaner.id}$`));
});
```

- [ ] **Step 2: Run it and confirm it fails**

Run the E2E command.
Expected: FAIL. The button "Book E2E Cleaner again" is not found.

- [ ] **Step 3: Imports**

In `src/screens/customer/Bookings.tsx`:
- Replace `import type { Booking, Review, ListingPlatform, ExternalBooking, PropertyAddress } from "../../types";` with:
```ts
import type { Booking, Review, ListingPlatform, ExternalBooking, PropertyAddress, Recurrence } from "../../types";
```
- Before running the build, confirm that `Recurrence` is exported from `src/types.ts` with `grep -n "export type Recurrence" src/types.ts`. If it is missing, use `"none" | "weekly" | "biweekly"` inline instead. Never edit types.ts.

- [ ] **Step 4: Add the helpers**

Directly after the closing `}` of `rebookCancelled(b: Booking)` (~line 219), add:
```ts
  // Persist a review and tell the cleaner. Shared by the review modal and the
  // Sparkling pop-up so both write through the same path.
  function saveReview(b: Booking, rating: number, text: string) {
    const r: Review = {
      // id must be a real UUID or the Postgres insert (id uuid) silently fails
      id: crypto.randomUUID(), author: (userName || "Customer").trim(), rating, text,
      date: localISO(),
    };
    addReview(b.cleanerId, r);
    updateBooking(b.id, { rating, reviewText: text });
    notify({
      audience: "agent", kind: "review_new", jobId: b.jobId,
      title: "New review", body: `You got a ${rating}-star review for ${b.addressNickname} (${fmtDate(b.date, false, "en-GB")}).`,
    });
    const revJob = b.jobId ? jobs.find((j) => j.id === b.jobId) : undefined;
    if (revJob?.cleanerUid && revJob.cleanerUid !== myUid)
      void sendEmailToUser(revJob.cleanerUid, revJob.id, {
        subject: `New ${rating}-star review for ${b.addressNickname}`,
        heading: `You received a ${rating}-star review`,
        intro: rating >= 4
          ? `Great work. Your customer rated the cleaning at ${b.addressNickname} ${rating} out of 5. Strong reviews move you up in search results.`
          : `Your customer rated the cleaning at ${b.addressNickname} ${rating} out of 5. Take a look at their feedback, it helps you keep improving.`,
        rows: [
          { label: "Property", value: b.addressNickname },
          { label: "Date", value: fmtDate(b.date, true, "en-GB") },
          { label: "Rating", value: `${rating} / 5` },
          ...(text ? [{ label: "Comment", value: text }] : []),
        ],
        cta: { label: "Open the job", url: `${window.location.origin}/agent/job/${revJob.id}` },
      });
  }

  // Book the same cleaner again: property + 4h (+ recurrence on the cleaning's
  // weekday) prefilled on Book with the day and time empty. "See available
  // cleaners" then opens this cleaner's profile directly.
  function rebookCleaner(b: Booking, recurrence: Recurrence) {
    const prop = addresses.find((a) => a.id === b.addressId) ?? addresses.find((a) => a.nickname === b.addressNickname);
    const weekday = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][new Date(b.date + "T00:00:00").getDay()];
    sessionStorage.setItem("book-preset", JSON.stringify({
      addrId: prop?.id, duration: 4, clearSlot: true, recurrence,
      days: recurrence === "none" ? [] : [weekday],
      rebookCleanerId: realCleaners.some((c) => c.id === b.cleanerId) ? b.cleanerId : undefined,
    }));
    nav("/book");
  }
```
If `b.addressId` is not a field on `Booking` (check with `grep -n "addressId" src/types.ts`), drop the first `find` and match on the nickname only.

- [ ] **Step 5: ReviewModal mount uses saveReview**

Replace the whole `onSubmit={(rating, text) => { ... }}` prop of the `<ReviewModal ...>` mount (~lines 387-421, from `onSubmit={(rating, text) => {` to the matching `}}`) with:
```tsx
          onSubmit={(rating, text) => saveReview(reviewFor, rating, text)}
```

- [ ] **Step 6: Pass onRebook into CalendarView**

In the `<CalendarView ...>` mount, after `onReview={(b) => setReviewFor(b)}`, add:
```tsx
                onRebook={(b) => rebookCleaner(b, "none")}
```
In the `CalendarView` signature, replace:
```ts
  bookings, cancelledBookings, onBook, onEdit, onMessage, onReview, onRefund, onTip, onAddForDay,
```
with:
```ts
  bookings, cancelledBookings, onBook, onEdit, onMessage, onReview, onRebook, onRefund, onTip, onAddForDay,
```
and after `onReview: (b: Booking) => void;` add:
```ts
  onRebook: (b: Booking) => void;
```

- [ ] **Step 7: The 1B button**

In the finished card (`if (reviewable) { ... }`), directly after the `{b.rating ? ( ... ) : ( ... )}` expression closes and before `{!b.refund && !refundOpen(b) && (`, insert:
```tsx
                      {b.status === "completed" && (
                        <button className="btn sm secondary" onClick={() => onRebook(b)}
                          style={{ width: "100%", marginTop: 8, display: "inline-flex", alignItems: "center", justifyContent: "center", gap: 6 }}>
                          <Repeat size={15} />{t("Book {name} again", { name: b.cleanerName })}
                        </button>
                      )}
```

- [ ] **Step 8: Build, then run the e2e**

Run: `npm run build` (exit 0), then the E2E command.
Expected: "Finished card Book again prefills Book and goes straight to the cleaner" PASS.

- [ ] **Step 9: Commit and push**

```bash
cd /c/Users/schrysostomou/Desktop/App/cinderella-mvp
git add src/screens/customer/Bookings.tsx e2e/engagement.spec.ts
git commit -m "Calendar: Book {cleaner} again on finished cards; share review save path"
git push
```

---

### Task 4: Review thank-you "Book again" box (1C)

**Files:**
- Modify: `src/screens/customer/Bookings.tsx` (ReviewModal ~596-700, its mount ~383)
- Modify: `e2e/engagement.spec.ts`

- [ ] **Step 1: Add the failing e2e**

Append to `e2e/engagement.spec.ts`:
```ts
test("Review thank-you offers Book again with a frequency and does not auto-close", async ({ page }) => {
  const { id } = await seedCompleted(null);
  // keep the Sparkling pop-up out of this test
  await page.addInitScript((bid) => localStorage.setItem("sparkle-seen:" + bid, "1"), id);
  await signInCustomer(page);
  await go(page, "/bookings");
  await page.getByRole("button", { name: "Review", exact: true }).click();
  await page.getByRole("radio", { name: "5 stars" }).click();
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByRole("button", { name: "Submit review" }).click();

  const box = page.locator(".modal", { hasText: "Book E2E Cleaner again" });
  await expect(box).toBeVisible();
  await page.waitForTimeout(2_500);
  await expect(box).toBeVisible();

  await box.getByRole("button", { name: "Every week" }).click();
  await expect(page).toHaveURL(/#\/book$/);
  const form = JSON.parse((await session(page, "book-form"))!);
  expect(form.recurrence).toBe("weekly");
  expect(form.days).toHaveLength(1);
  expect(form.duration).toBe(4);
});
```

- [ ] **Step 2: Run it and confirm it fails**

Run the E2E command.
Expected: the new test FAILS (no "Book E2E Cleaner again" in the modal, and the modal closes after 1.9s).

- [ ] **Step 3: ReviewModal props**

Replace:
```ts
function ReviewModal({ booking, onClose, onSubmit }: {
  booking: Booking; onClose: () => void; onSubmit: (rating: number, text: string) => void;
}) {
```
with:
```ts
function ReviewModal({ booking, onClose, onSubmit, onRebook }: {
  booking: Booking; onClose: () => void; onSubmit: (rating: number, text: string) => void;
  onRebook?: (recurrence: Recurrence) => void;
}) {
```

- [ ] **Step 4: Remove the auto-close**

Delete the whole block:
```ts
  // On the thank-you step, auto-dismiss shortly after so the user isn't stuck.
  useEffect(() => {
    if (step !== "done") return;
    const timer = setTimeout(onClose, 1900);
    return () => clearTimeout(timer);
  }, [step]); // eslint-disable-line react-hooks/exhaustive-deps
```
In `submit()`, replace the comment `// persists + notifies (parent no longer closes)` with `// persists + notifies`.

- [ ] **Step 5: The box on the thank-you step**

In the `step === "done"` pane, replace:
```tsx
          <div style={{ height: 14 }} />
          <button className="btn" style={{ width: "100%" }} onClick={onClose}>{t("Done")}</button>
```
with:
```tsx
          {onRebook && rating >= 4 ? (
            <div style={{ width: "100%", marginTop: 16, display: "flex", flexDirection: "column", alignItems: "center", gap: 10 }}>
              <Mascot mood="proud" size={64} />
              <b>{t("Book {name} again", { name: booking.cleanerName })}</b>
              <div className="row" style={{ gap: 8, width: "100%" }}>
                {([["weekly", t("Every week")], ["biweekly", t("Every 2 weeks")], ["none", t("Just once")]] as const).map(([rec, label]) => (
                  <button key={rec} type="button" className="btn sm secondary grow" onClick={() => onRebook(rec)}>{label}</button>
                ))}
              </div>
              <button type="button" className="linkbtn" onClick={onClose}>{t("Maybe later")}</button>
            </div>
          ) : (
            <>
              <div style={{ height: 14 }} />
              <button className="btn" style={{ width: "100%" }} onClick={onClose}>{t("Done")}</button>
            </>
          )}
```

- [ ] **Step 6: Wire the mount**

In the `<ReviewModal ...>` mount, after the `onSubmit=...` line, add:
```tsx
          onRebook={(rec) => { const b = reviewFor; setReviewFor(null); rebookCleaner(b, rec); }}
```

- [ ] **Step 7: Build, then run the e2e**

Run: `npm run build` (exit 0). If `useEffect` is now unused in the file, tsc does not fail on it, so leave the import as is. Then run the E2E command.
Expected: both tests PASS.

- [ ] **Step 8: Commit and push**

```bash
cd /c/Users/schrysostomou/Desktop/App/cinderella-mvp
git add src/screens/customer/Bookings.tsx e2e/engagement.spec.ts
git commit -m "Review: Book again box on 4-5 star thank-you; no auto-close"
git push
```

---

### Task 5: "Sparkling!" pop-up (1A)

**Files:**
- Modify: `src/screens/customer/Bookings.tsx` (imports, store destructure ~57-61, state after ~line 80, render next to the ReviewModal mount, new component after `ReviewModal`)
- Modify: `e2e/engagement.spec.ts`

- [ ] **Step 1: Add the failing e2e**

Append to `e2e/engagement.spec.ts`:
```ts
// signIn() auto-clicks any "Not now" button, so seed after sign-in and drop that handler.
async function openWithUnrated(page: Page) {
  await signInCustomer(page);
  await page.removeLocatorHandler(page.getByRole("button", { name: "Not now" }));
  const seed = await seedCompleted(null);
  await page.reload();
  return seed;
}

test("Sparkling pop-up shows once per booking", async ({ page }) => {
  const { id } = await openWithUnrated(page);
  const pop = page.locator(".modal", { hasText: "E2E Flat is sparkling!" });
  await expect(pop).toBeVisible();
  await expect(pop.locator(".msc--proud")).toBeVisible();
  expect(await page.evaluate((k) => localStorage.getItem(k), "sparkle-seen:" + id)).toBe("1");

  await pop.getByRole("button", { name: "Not now" }).click();
  await expect(pop).toHaveCount(0);
  await page.reload();
  await expect(page.getByText("Book a cleaner").first()).toBeVisible();
  await page.waitForTimeout(2_500);
  await expect(page.locator(".modal", { hasText: "is sparkling!" })).toHaveCount(0);
});

test("Sparkling five stars saves the rating and offers Book again", async ({ page }) => {
  const { id, addressId } = await openWithUnrated(page);
  const pop = page.locator(".modal", { hasText: "E2E Flat is sparkling!" });
  await pop.getByRole("radio", { name: "5 stars" }).click();
  await expect(page.locator(".modal", { hasText: "Thank you!" })).toBeVisible();
  await expect.poll(async () => (await rest("GET", `bookings?id=eq.${id}&select=rating`))[0].rating).toBe(5);

  await page.getByRole("button", { name: "Book E2E Cleaner again" }).click();
  await expect(page).toHaveURL(/#\/book$/);
  await expect.poll(() => session(page, "rebook-cleaner")).toBe(env.cleaner.id);
  const form = JSON.parse((await session(page, "book-form"))!);
  expect(form).toMatchObject({ addrId: addressId, duration: 4, date: "", recurrence: "none" });
});

test("Sparkling low stars hands over to the review flow", async ({ page }) => {
  await openWithUnrated(page);
  await page.locator(".modal", { hasText: "E2E Flat is sparkling!" }).getByRole("radio", { name: "2 stars" }).click();
  const review = page.locator(".modal", { hasText: "Rate E2E Cleaner" });
  await expect(review).toBeVisible();
  await expect(review.getByRole("button", { name: "Continue" })).toBeEnabled();
  await expect(page.locator(".modal", { hasText: "is sparkling!" })).toHaveCount(0);
});
```

- [ ] **Step 2: Run it and confirm it fails**

Run the E2E command.
Expected: the three new tests FAIL (no pop-up).

- [ ] **Step 3: Imports and store fields**

- Replace `import { useNavigate } from "react-router-dom";` with:
```ts
import { useLocation, useNavigate } from "react-router-dom";
```
- In the `useStore()` destructure, change `cleaners: realCleaners,` to:
```ts
    cleaners: realCleaners, accountOpen, supportOpen,
```

- [ ] **Step 4: Trigger state and effect**

Directly after the `const [tipFor, setTipFor] = useState<Booking | null>(null);` line and the other modal-state lines that follow it (`seriesFor`, etc.), add:
```ts
  // "Sparkling!" pop-up: once per booking, newest completed + unrated cleaning
  // from the last 7 days, only on Book/Calendar and never over another sheet.
  const { pathname } = useLocation();
  const [sparkle, setSparkle] = useState<Booking | null>(null);
  useEffect(() => {
    if (sparkle || (pathname !== "/book" && pathname !== "/bookings")) return;
    const cutoff = localISO(new Date(Date.now() - 7 * 864e5));
    const eligible = bookings
      .filter((x) => x.status === "completed" && !x.rating && !x.dismissedByCustomer && x.date >= cutoff)
      .sort((a, b) => (b.date + b.time).localeCompare(a.date + a.time));
    const latest = eligible[0];
    if (!latest || localStorage.getItem("sparkle-seen:" + latest.id)) return;
    const tryOpen = () => {
      if (accountOpen || supportOpen || reviewFor || editFor || refundFor || tipFor || seriesFor) return false;
      if (document.querySelector(".modal__backdrop, .tour")) return false;
      for (const x of eligible) localStorage.setItem("sparkle-seen:" + x.id, "1");
      setSparkle(latest);
      return true;
    };
    if (tryOpen()) return;
    const id = setInterval(() => { if (tryOpen()) clearInterval(id); }, 800);
    return () => clearInterval(id);
  }, [pathname, bookings, sparkle, accountOpen, supportOpen, reviewFor, editFor, refundFor, tipFor, seriesFor]);
```
Check the exact name of the series modal state with `grep -n "useState<.*| null>(null)" src/screens/customer/Bookings.tsx`. If it is not `seriesFor`, use the real name in both places.

- [ ] **Step 5: Mount the pop-up**

Directly before `{reviewFor && (` in the render, add:
```tsx
      {sparkle && (
        <SparklingPopup
          booking={sparkle}
          onRate={(n) => saveReview(sparkle, n, "")}
          onLowRate={(n) => { const b = sparkle; setSparkle(null); setReviewFor({ ...b, rating: n }); }}
          onRebook={() => { const b = sparkle; setSparkle(null); rebookCleaner(b, "none"); }}
          onClose={() => setSparkle(null)}
        />
      )}
```

- [ ] **Step 6: The component**

Directly after the closing `}` of `function ReviewModal`, add:
```tsx
/* ---------------- Sparkling pop-up ---------------- */
function SparklingPopup({ booking, onRate, onLowRate, onRebook, onClose }: {
  booking: Booking; onRate: (n: number) => void; onLowRate: (n: number) => void;
  onRebook: () => void; onClose: () => void;
}) {
  const [hover, setHover] = useState(0);
  const [rated, setRated] = useState(0);
  useEffect(() => { feel("sparkling"); }, []);

  function pick(n: number) {
    feel("star");
    if (n <= 3) { onLowRate(n); return; }
    onRate(n);
    setRated(n);
  }

  return (
    <Modal onClose={onClose} title="">
      <div className="revpane revthanks">
        <Mascot mood="proud" size={96} />
        <b className="revthanks__title">
          {rated ? t("Thank you!") : t("{property} is sparkling!", { property: booking.addressNickname })}
        </b>
        {rated ? (
          <>
            <span className="revthanks__stars">
              {[1, 2, 3, 4, 5].map((n) => <Star key={n} size={20} fill={n <= rated ? "currentColor" : "none"} />)}
            </span>
            <div style={{ height: 14 }} />
            <button className="btn" onClick={onRebook}
              style={{ width: "100%", display: "inline-flex", alignItems: "center", justifyContent: "center", gap: 8 }}>
              <Repeat size={16} />{t("Book {name} again", { name: booking.cleanerName })}
            </button>
          </>
        ) : (
          <>
            <p className="sub" style={{ textAlign: "center", margin: "6px 0 0" }}>
              {t("How was your cleaning with {name}?", { name: booking.cleanerName })}
            </p>
            <div className="revstars" role="radiogroup" aria-label={t("Star rating")}>
              {[1, 2, 3, 4, 5].map((n) => (
                <button key={n} type="button" role="radio" aria-checked={false}
                  aria-label={tn(n, "{n} star", "{n} stars")}
                  className={"revstar" + (n <= hover ? " on" : "")}
                  onMouseEnter={() => setHover(n)} onMouseLeave={() => setHover(0)}
                  onClick={() => pick(n)}>
                  <Star size={40} fill={n <= hover ? "currentColor" : "none"} />
                </button>
              ))}
            </div>
            <button type="button" className="linkbtn" onClick={onClose}>{t("Not now")}</button>
          </>
        )}
      </div>
    </Modal>
  );
}
```

- [ ] **Step 7: Build, then run the e2e**

Run: `npm run build` (exit 0), then the E2E command.
Expected: all five tests in `engagement.spec.ts` PASS.

- [ ] **Step 8: Regression e2e**

Run:
```bash
cd /c/Users/schrysostomou/Desktop/App/cinderella-mvp && NODE_OPTIONS=--use-system-ca E2E_ENV_FILE=~/.claude/secrets/cinderella_e2e.env npx playwright test e2e/feel.spec.ts e2e/booking.spec.ts
```
Expected: all pass.

- [ ] **Step 9: Commit and push**

```bash
cd /c/Users/schrysostomou/Desktop/App/cinderella-mvp
git add src/screens/customer/Bookings.tsx e2e/engagement.spec.ts
git commit -m "Sparkling pop-up after a finished cleaning: one-tap stars, Book again"
git push
```

---

### Task 6: Greek for the new client keys

**Files:**
- Modify: `src/data/i18n-el.ts` (end of the `EL` object)

- [ ] **Step 1: Check which keys already exist**

Run: `cd /c/Users/schrysostomou/Desktop/App/cinderella-mvp && grep -n '"Every week"\|"Just once"\|"Book {name} again"\|"{property} is sparkling!"\|"How was your cleaning with {name}?"\|"Maybe later"\|"Not now"\|"Every 2 weeks"' src/data/i18n-el.ts`
Expected: "Maybe later", "Not now" and "Every 2 weeks" exist. Add only the missing keys below. If "How was your cleaning with {name}?" is missing, add it too.

- [ ] **Step 2: Add the keys**

Replace the file's ending:
```ts
  "Add my home": "Πρόσθεσε σπίτι",
};
```
with:
```ts
  "Add my home": "Πρόσθεσε σπίτι",
  "Every week": "Κάθε εβδομάδα",
  "Just once": "Μία φορά",
  "Book {name} again": "Κλείσε ξανά: {name}",
  "{property} is sparkling!": "{property}: όλα λάμπουν!",
};
```
If "How was your cleaning with {name}?" was missing, also add `"How was your cleaning with {name}?": "Πώς ήταν ο καθαρισμός; ({name})",`.

- [ ] **Step 3: Build**

Run: `npm run build`
Expected: exit 0.

- [ ] **Step 4: Commit and push**

```bash
cd /c/Users/schrysostomou/Desktop/App/cinderella-mvp
git add src/data/i18n-el.ts
git commit -m "i18n: Greek for Sparkling pop-up and Book again"
git push
```

---

### Task 7: Client-side "job done" wording (1F)

**Files:**
- Modify: `src/context/AppStore.tsx` (`seedNotifications` seed-n2 ~274-276, `buildJobStatusNotif` completed branch ~290-292)

- [ ] **Step 1: Builder**

Replace:
```ts
  if (status === "completed")
    return makeNotif({ audience: "customer", kind: "job_completed", bookingId,
      title: "Cleaning completed", body: `${who} marked your cleaning${when} as done. Leave a review?` });
```
with:
```ts
  if (status === "completed")
    return makeNotif({ audience: "customer", kind: "job_completed", bookingId,
      title: `${bk?.addressNickname ?? "Your home"} is sparkling!`,
      body: bk
        ? `${who} just finished. Tap to rate ${who.split(" ")[0]}, it takes one second.`
        : `${who} just finished. Tap to rate, it takes one second.` });
```

- [ ] **Step 2: Demo seed**

Replace:
```ts
      createdAt: Date.now() - 26 * hr, title: "Cleaning completed",
      body: "Elena Demetriou marked your cleaning at My Home as done. Leave a review?" },
```
with:
```ts
      createdAt: Date.now() - 26 * hr, title: "My Home is sparkling!",
      body: "Elena Demetriou just finished. Tap to rate Elena, it takes one second." },
```

- [ ] **Step 3: Build**

Run: `npm run build`
Expected: exit 0.

- [ ] **Step 4: Commit and push**

```bash
cd /c/Users/schrysostomou/Desktop/App/cinderella-mvp
git add src/context/AppStore.tsx
git commit -m "Notifications: friendlier job-done wording"
git push
```

---

### Task 8: agent-job-update sends EN/EL job-done text (1F)

**Files:**
- Modify: `supabase/functions/agent-job-update/index.ts` (helper above `serve(`, dryRun after the method check, customer notification block ~146-166)

Greek drafts (Open decision 4):
- title: `{property}: όλα λάμπουν!`
- body: `{cleaner} · Ο καθαρισμός ολοκληρώθηκε. Πάτα για βαθμολογία, παίρνει ένα δευτερόλεπτο.`

- [ ] **Step 1: Text builder**

Directly above `serve("agent-job-update", async (req) => {`, add:
```ts
// Customer "job done" text. Cleaners have no gender field: EN uses the first
// name, EL avoids gendered articles.
function doneCopy(lang: string, cleaner: string, property: string) {
  const first = cleaner.split(" ")[0] || cleaner;
  return lang === "el"
    ? { title: `${property}: όλα λάμπουν!`, body: `${cleaner} · Ο καθαρισμός ολοκληρώθηκε. Πάτα για βαθμολογία, παίρνει ένα δευτερόλεπτο.` }
    : { title: `${property} is sparkling!`, body: `${cleaner} just finished. Tap to rate ${first}, it takes one second.` };
}
```

- [ ] **Step 2: dryRun**

Directly after `if (req.method !== "POST") return json({ error: "POST only" }, 405);`, add:
```ts
  // dryRun returns the text for a sample only; it reads and writes nothing.
  const peek = await req.clone().json().catch(() => ({})) as { dryRun?: boolean; sample?: { cleaner?: string; property?: string } };
  if (peek.dryRun) {
    const c = peek.sample?.cleaner ?? "Elena Demetriou", p = peek.sample?.property ?? "My Home";
    return json({ dryRun: true, en: doneCopy("en", c, p), el: doneCopy("el", c, p) });
  }
```

- [ ] **Step 3: Override the text for job_completed**

In the customer block, replace:
```ts
    const title = String(n.title ?? "Σιντερέλλα").slice(0, 120);
    const text = String(n.body ?? "").slice(0, 500);
```
with:
```ts
    let title = String(n.title ?? "Σιντερέλλα").slice(0, 120);
    let text = String(n.body ?? "").slice(0, 500);
    // job done: rebuild in the customer's language (the bell shows server text as-is)
    if (n.kind === "job_completed" && job.booking_id) {
      const [{ data: bk }, { data: u }] = await Promise.all([
        admin.from("bookings").select("cleaner_name, address_nickname").eq("id", job.booking_id).maybeSingle(),
        admin.from("users").select("lang").eq("id", job.customer_uid).maybeSingle(),
      ]);
      if (bk) ({ title, body: text } = doneCopy(u?.lang ?? "en", bk.cleaner_name, bk.address_nickname));
    }
```

- [ ] **Step 4: Read the current verify_jwt (keep it unchanged)**

```bash
cd /c/Users/schrysostomou/Desktop/App/cinderella-mvp/supabase/functions
TOKEN=$(cat ~/.claude/secrets/supabase_token.txt)
curl --ssl-no-revoke -s -H "Authorization: Bearer $TOKEN" https://api.supabase.com/v1/projects/cpudfwfepexswgmqdbnm/functions \
  | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{for(const f of JSON.parse(s))if(["agent-job-update","review-reminders","booking-reminders"].includes(f.slug))console.log(f.slug,f.verify_jwt)})'
```
Expected: three lines like `agent-job-update true`. Note each value.

- [ ] **Step 5: Deploy**

Replace `VJ` with the verify_jwt value from Step 4:
```bash
cd /c/Users/schrysostomou/Desktop/App/cinderella-mvp/supabase/functions
TOKEN=$(cat ~/.claude/secrets/supabase_token.txt)
curl --ssl-no-revoke -s -X POST "https://api.supabase.com/v1/projects/cpudfwfepexswgmqdbnm/functions/deploy?slug=agent-job-update" \
  -H "Authorization: Bearer $TOKEN" \
  -F 'metadata={"entrypoint_path":"agent-job-update/index.ts","name":"agent-job-update","verify_jwt":VJ}' \
  -F "file=@agent-job-update/index.ts;filename=agent-job-update/index.ts" \
  -F "file=@_shared/http.ts;filename=_shared/http.ts" \
  -F "file=@_shared/push.ts;filename=_shared/push.ts" \
  -F "file=@_shared/email.ts;filename=_shared/email.ts" \
  -F "file=@_shared/company.ts;filename=_shared/company.ts"
```
Expected: JSON with `"slug":"agent-job-update"` and a higher `version`. No `error`.

- [ ] **Step 6: Verify with dryRun only**

```bash
set -a; . ~/.claude/secrets/cinderella_e2e.env; set +a
curl --ssl-no-revoke -s -X POST "$E2E_SUPABASE_URL/functions/v1/agent-job-update" \
  -H "Authorization: Bearer $E2E_SERVICE_ROLE_KEY" -H "content-type: application/json" \
  -d '{"dryRun":true,"sample":{"cleaner":"Elena Demetriou","property":"My Home"}}'
```
Expected: `{"dryRun":true,"en":{"title":"My Home is sparkling!","body":"Elena Demetriou just finished. Tap to rate Elena, it takes one second."},"el":{...}}`. Do not echo the env variables.

- [ ] **Step 7: Commit and push**

```bash
cd /c/Users/schrysostomou/Desktop/App/cinderella-mvp
git add supabase/functions/agent-job-update/index.ts
git commit -m "agent-job-update: job-done push and bell text in the customer's language"
git push
```

---

### Task 9: review-reminders and booking-reminders EN/EL text (1F)

**Files:**
- Modify: `supabase/functions/review-reminders/index.ts` (helper above `serve(`, handler start ~71, lang lookup after the bookings query, title/body ~122-125)
- Modify: `supabase/functions/booking-reminders/index.ts` (helper above `serve(`, handler start ~25, lang lookup, customer title/body ~60-61)

Emails stay unchanged in both functions.

Greek drafts (Open decision 4):
- Reminder 1: `Πώς ήταν ο καθαρισμός;` / `{cleaner} · Ένα πάτημα αρκεί. Τα αστέρια σου φέρνουν περισσότερη δουλειά.`
- Reminder 2: `Έχεις ένα λεπτό;` / `{cleaner} · Θα χαρεί να μάθει πώς βρήκες τον καθαρισμό ({property}).`
- 2h before: `Ο καθαρισμός πλησιάζει` / `{cleaner} · Άφιξη γύρω στις {time} ({property}). Θέλεις να πεις κάτι; Στείλε μήνυμα στην εφαρμογή.`

- [ ] **Step 1: review-reminders text builder**

Directly above `serve("review-reminders", async (_req) => {`, add:
```ts
function reviewCopy(stage: 1 | 2, lang: string, cleaner: string, property: string) {
  if (lang === "el") return stage === 1
    ? { title: "Πώς ήταν ο καθαρισμός;", body: `${cleaner} · Ένα πάτημα αρκεί. Τα αστέρια σου φέρνουν περισσότερη δουλειά.` }
    : { title: "Έχεις ένα λεπτό;", body: `${cleaner} · Θα χαρεί να μάθει πώς βρήκες τον καθαρισμό (${property}).` };
  return stage === 1
    ? { title: `How did ${cleaner} do?`, body: `One tap is all it takes. Your stars help ${cleaner} get more work.` }
    : { title: "Got a second?", body: `${cleaner} would love to hear how ${property} turned out.` };
}
```

- [ ] **Step 2: review-reminders dryRun**

Replace:
```ts
serve("review-reminders", async (_req) => {
  const now = Date.now();
```
with:
```ts
serve("review-reminders", async (req) => {
  // dryRun returns the text for a sample only; it claims, inserts and sends nothing.
  const opts = await req.json().catch(() => ({})) as { dryRun?: boolean; sample?: { cleaner?: string; property?: string } };
  if (opts.dryRun) {
    const c = opts.sample?.cleaner ?? "Elena Demetriou", p = opts.sample?.property ?? "My Home";
    return json({ dryRun: true, en: [reviewCopy(1, "en", c, p), reviewCopy(2, "en", c, p)], el: [reviewCopy(1, "el", c, p), reviewCopy(2, "el", c, p)] });
  }
  const now = Date.now();
```

- [ ] **Step 3: review-reminders language lookup**

Directly after:
```ts
  if (!bookings?.length) return json({ ok: true, scanned: 0, sent: 0 });
```
add:
```ts
  const { data: langRows } = await admin.from("users").select("id, lang").in("id", [...new Set(bookings.map((b) => b.user_id))]);
  const langOf = new Map((langRows ?? []).map((u) => [u.id as string, (u.lang as string) ?? "en"]));
```

- [ ] **Step 4: review-reminders text**

Replace:
```ts
    const title = stage === 1 ? "How was your cleaning?" : "A quick reminder";
    const body = stage === 1
      ? `Rate ${b.cleaner_name} for ${b.address_nickname}. It only takes a few seconds.`
      : `${b.cleaner_name} would love your feedback for ${b.address_nickname}. Leave a quick review?`;
```
with:
```ts
    const { title, body } = reviewCopy(stage, langOf.get(b.user_id) ?? "en", b.cleaner_name, b.address_nickname);
```

- [ ] **Step 5: booking-reminders text builder**

Directly above `serve("booking-reminders", async (_req) => {`, add:
```ts
function soonCopy(lang: string, cleaner: string, time: string, property: string) {
  const first = cleaner.split(" ")[0] || cleaner;
  return lang === "el"
    ? { title: "Ο καθαρισμός πλησιάζει", body: `${cleaner} · Άφιξη γύρω στις ${time} (${property}). Θέλεις να πεις κάτι; Στείλε μήνυμα στην εφαρμογή.` }
    : { title: `${first} is on the way soon`, body: `${first} arrives around ${time} at ${property}. Anything to tell ${first}? Send a message in the app.` };
}
```

- [ ] **Step 6: booking-reminders dryRun**

Replace:
```ts
serve("booking-reminders", async (_req) => {
  const now = Date.now();
```
with:
```ts
serve("booking-reminders", async (req) => {
  // dryRun returns the text for a sample only; it claims, inserts and sends nothing.
  const opts = await req.json().catch(() => ({})) as { dryRun?: boolean; sample?: { cleaner?: string; property?: string; time?: string } };
  if (opts.dryRun) {
    const c = opts.sample?.cleaner ?? "Elena Demetriou", p = opts.sample?.property ?? "My Home", tm = opts.sample?.time ?? "11:00";
    return json({ dryRun: true, en: soonCopy("en", c, tm, p), el: soonCopy("el", c, tm, p) });
  }
  const now = Date.now();
```

- [ ] **Step 7: booking-reminders language lookup and text**

Directly after:
```ts
  if (!bookings?.length) return json({ ok: true, scanned: 0, sent: 0 });
```
add:
```ts
  const { data: langRows } = await admin.from("users").select("id, lang").in("id", [...new Set(bookings.map((b) => b.user_id))]);
  const langOf = new Map((langRows ?? []).map((u) => [u.id as string, (u.lang as string) ?? "en"]));
```
In the customer block, replace:
```ts
        const title = "Your cleaning is coming up";
        const body = `${b.cleaner_name} arrives around ${b.time} for ${b.address_nickname}.`;
```
with:
```ts
        const { title, body } = soonCopy(langOf.get(b.user_id) ?? "en", b.cleaner_name, b.time, b.address_nickname);
```
Leave the agent block and both `serviceEmail` calls unchanged.

- [ ] **Step 8: Deploy both**

Use the verify_jwt values recorded in Task 8 Step 4 (`VJ_R` for review-reminders, `VJ_B` for booking-reminders):
```bash
cd /c/Users/schrysostomou/Desktop/App/cinderella-mvp/supabase/functions
TOKEN=$(cat ~/.claude/secrets/supabase_token.txt)
curl --ssl-no-revoke -s -X POST "https://api.supabase.com/v1/projects/cpudfwfepexswgmqdbnm/functions/deploy?slug=review-reminders" \
  -H "Authorization: Bearer $TOKEN" \
  -F 'metadata={"entrypoint_path":"review-reminders/index.ts","name":"review-reminders","verify_jwt":VJ_R}' \
  -F "file=@review-reminders/index.ts;filename=review-reminders/index.ts" \
  -F "file=@_shared/http.ts;filename=_shared/http.ts" \
  -F "file=@_shared/email.ts;filename=_shared/email.ts" \
  -F "file=@_shared/tz.ts;filename=_shared/tz.ts"
curl --ssl-no-revoke -s -X POST "https://api.supabase.com/v1/projects/cpudfwfepexswgmqdbnm/functions/deploy?slug=booking-reminders" \
  -H "Authorization: Bearer $TOKEN" \
  -F 'metadata={"entrypoint_path":"booking-reminders/index.ts","name":"booking-reminders","verify_jwt":VJ_B}' \
  -F "file=@booking-reminders/index.ts;filename=booking-reminders/index.ts" \
  -F "file=@_shared/http.ts;filename=_shared/http.ts" \
  -F "file=@_shared/email.ts;filename=_shared/email.ts" \
  -F "file=@_shared/push.ts;filename=_shared/push.ts" \
  -F "file=@_shared/tz.ts;filename=_shared/tz.ts"
```
Expected: two JSON responses with a bumped `version`. No `error`.

- [ ] **Step 9: Verify with dryRun only (never call without it)**

```bash
set -a; . ~/.claude/secrets/cinderella_e2e.env; set +a
for fn in review-reminders booking-reminders; do
  curl --ssl-no-revoke -s -X POST "$E2E_SUPABASE_URL/functions/v1/$fn" \
    -H "Authorization: Bearer $E2E_SERVICE_ROLE_KEY" -H "content-type: application/json" \
    -d '{"dryRun":true}'; echo
done
```
Expected:
- review-reminders: `"en":[{"title":"How did Elena Demetriou do?",...},{"title":"Got a second?",...}]` plus `el`.
- booking-reminders: `"en":{"title":"Elena is on the way soon","body":"Elena arrives around 11:00 at My Home. Anything to tell Elena? Send a message in the app."}` plus `el`.

- [ ] **Step 10: Commit and push**

```bash
cd /c/Users/schrysostomou/Desktop/App/cinderella-mvp
git add supabase/functions/review-reminders/index.ts supabase/functions/booking-reminders/index.ts
git commit -m "Reminders: friendlier review and arrival text in the customer's language"
git push
```

---

### Task 10: Full regression run

- [ ] **Step 1: All e2e specs**

```bash
cd /c/Users/schrysostomou/Desktop/App/cinderella-mvp && NODE_OPTIONS=--use-system-ca E2E_ENV_FILE=~/.claude/secrets/cinderella_e2e.env npx playwright test
```
Expected: all specs pass (booking, business, feel, engagement).

- [ ] **Step 2: Clean tree check**

Run: `git status --short`
Expected: only the pre-existing local `.gitignore` change and any forbidden files that were already dirty before this plan. Nothing from this plan is left unstaged. Delete any temp files.

---

## Self-review

**Spec coverage**

| Spec item | Where it is covered |
|---|---|
| 1A pop-up shows on first open after completion | Task 5, trigger effect |
| 1A once per booking | Task 5, seen flag |
| 1A never over sheets, chat or checkout | Task 5, `pathname` gate, state checks and `.modal__backdrop` / `.tour` DOM check |
| 1A proud mascot and one-tap stars | Task 5, plus Task 1 for the pose |
| 1A 4-5 stars: thanks, then Book again | Task 5 |
| 1A 1-3 stars: existing review flow | Task 5 `onLowRate` |
| 1A closes for good on "Not now", X or backdrop | Task 5; the flag is set on open |
| 1A writes through the existing review save path | Task 3 `saveReview`, used by Task 5 |
| 1A wires `feel("sparkling")` | Task 5 |
| 1B finished-card button | Task 3 |
| 1C frequency choice | Task 4 |
| 1C recurrence on the draft | Task 4, via Task 2's preset handling |
| 1C no auto-close; "Maybe later", X or outside tap closes | Task 4 |
| 1E proud pose and motion | Task 1 |
| 1E bubble | Not built (Open decision 3) |
| 1F all four messages, push and bell, Greek | Tasks 7-9 |
| 1F gender-free wording | Tasks 7-9 |
| 1F emails unchanged | Tasks 8-9 leave email code alone |
| 1F no new notification types | Tasks 7-9 keep the existing kinds |
| Testing: e2e "Sparkling once" | Task 5 |
| Testing: e2e "Rebook prefill" | Tasks 3, 4 and 5 |
| Testing: reminders dryRun only | Tasks 8-9 |

**Known deviation:** rebook lands on Book, not on the cleaner profile, then jumps to the profile on "See available cleaners" (Open decision 1).

**Type and name consistency:**
- The `book-preset` keys (`clearSlot`, `recurrence`, `days`, `rebookCleanerId`) written in Task 3 match what Task 2 reads.
- The `rebook-cleaner` session key is the same in Task 2 (Book.tsx, App.tsx) and the e2e.
- `saveReview(b, rating, text)` and `rebookCleaner(b, recurrence)` are defined in Task 3 and used in Tasks 4 and 5.
- `SparklingPopup` props match its mount.
- `doneCopy`, `reviewCopy` and `soonCopy` are each local to their own function.
