# Messages tab redesign

Date: 2026-12-09
Scope: `src/screens/customer/Messages.tsx` (ThreadList + header), `src/components/Mascot.tsx`, `src/theme.css`, `src/data/i18n-el.ts`, new `supabase/agent_auto_message.sql`.

## Goal

The Messages list looks plain. Give it structure that adapts to the account, a discreet entry point for auto messages, and a small animated mascot on the title in place of the big header scene. Minimal UI rules apply: no subtitles, helper text, badges or emojis.

## Layout by account

| Account | List style | Auto send pill |
|---|---|---|
| Customer, fewer than 2 saved properties, not Pro | Floating cards: one white card per chat | No |
| Customer, 2+ saved properties, not Pro | Grouped by property | No |
| Customer, Pro (paid API) | Grouped by property, platform mark on guest names | Yes |
| Agent | Floating cards | Yes |

"Pro" is the existing `pro` flag from `useStore()`. Property count is `addresses.length`. Pro customers are always grouped, even with one property.

## Screen structure (top to bottom)

1. **Title row**: `h1` "Messages" with the peeking mascot behind the end of the word. Nothing else on this row.
2. **Filter row**: chips `All` / `Unread` on the left. For agents and Pro customers the `Auto send` pill sits on the right of the same row (`margin-left:auto`).
3. **Search**: unchanged, only when there are more than 6 threads.
4. **List**: floating cards or grouped, per the table above.
5. **Empty state**: unchanged (mascot + "No messages yet" + "Book a cleaner" for customers).

Removed: the `PageHeader` with the `chat` scene, and the `.autorow` block (it has a subtitle line, which is no longer allowed).

## Filter chips

- `All` (default) shows every thread. `Unread` shows threads with `unread === true`.
- Selected chip is filled teal (`#0e7c7b`, white text); the other is white with a light border.
- With `Unread` selected and nothing unread, show one `.note` line: "No unread messages".
- The filter combines with search.
- The selected chip is local component state; it resets to `All` when you leave the tab.

## Chat row

The same row is used in both list styles:

- **Avatar** (40px): photo, otherwise initials on a colour.
  - Guest threads now show initials, not the platform icon, because the platform moves next to the name.
- **Top line**: name (ellipsis) and time.
- **Bottom line**: preview (single line, ellipsis) and the unread dot.
- **Unread**: name weight 800, preview weight 600 in ink colour, time teal and bold, 8px teal dot.
- **Read**: name 600, preview 400 muted, time muted.
- **Pro accounts only**: guest threads (`kind === "guest"`) get a small platform mark after the name: Airbnb or Booking.com, using the existing `PlatformIcon` at about 15px. Cleaner/in-app threads get no mark.
- Existing logic is kept as is: `nameOf` (duplicate-name disambiguation), `previewOf`, `listTime`, `photoOf`.

## List styles

- **Floating cards**: each row is its own white card (`#fff`, 1px `#e7e2da` border, 18px radius), 8px apart.
- **Grouped**:
  - For each property: a heading (home line icon in teal, then the property name, 13px/800), followed by one white card holding that property's rows. Rows inside the card are separated by a 1px `#efebe4` line.
  - **Group key**:
    - Guest threads use `t.property`.
    - Cleaner threads use the property of the thread's job: `addressNickname` of the linked booking, falling back to the first comma part of `job.address`, then `t.property`.
  - Threads with no resolvable property go in a final group with no heading.
  - Groups are ordered by their newest thread; rows within a group by `lastAt` descending.

## Peeking mascot (title)

A new `TitlePeek` component inside `Mascot.tsx`, reusing the existing mascot art: the same body/eye/arm geometry and colour constants. It is placed inside the `h1` as an absolutely positioned box anchored to the end of the text. Animation uses CSS `transform`/`opacity` only; no JS timers.

- **Masking**: the box sits behind the text (`z-index` below the `h1` glyphs). Only its bottom edge, the text baseline, hides the mascot, with a 5px soft fade (`mask-image: linear-gradient(to top, transparent 0, #000 5px)`). No hard side cut.
- **Entrance, once per mount** (each time the tab opens):
  - Rises straight up from behind the word in 0.62s, `cubic-bezier(.2,.9,.3,1.25)`, 0.5s delay.
  - Then a landing squash of 0.5s (scale 1.07/.93 → .98/1.03 → 1).
- **Idle**: slow breathing, scale up to 1.012/1.022, 3.4s sine loop.
- **Glass loop**: 8s, starting 1.8s after mount. Never more than two eyes are visible.
  1. Eyes glance at the chats, then blink.
  2. The right arm slides down behind the title (`translateY(24px)`) while the eyes follow it.
  3. The magnifying glass (hand, teal handle, lens frame at 50% fill opacity) rises from behind the title in an arc and settles centred on the right eye, with a small overshoot.
  4. Once seated, the real right eye fades out and a magnified pupil grows from eye size to lens size inside the lens.
  5. The whole body leans toward the chats (rotate between -4° and -9°) while both pupils look left and right together.
  6. Reverse: the magnified pupil shrinks, the real eye returns, the glass arcs back down behind the title, and the arm comes back up with a small bounce.
- **Reduced motion**: under `prefers-reduced-motion: reduce` all animations are off; it shows the static peeking mascot with no glass.
- **Size and position**:
  - The mascot renders at 64px inside a 110×90 box.
  - Box left edge is `calc(100% - 34px)` of the title, bottom offset 7px.
  - The title row has nothing else on it, so no space reservation is needed.
- **Decorative only**: `aria-hidden="true"`, `pointer-events: none`.

## Auto send pill

- **Look**: white pill, 1px border, teal text, paper-plane line icon (`M22 2 11 13` + `M22 2 15 22l-4-9-9-4z`) and the label "Auto send".
- **Visibility**: `role === "agent" || pro`.
- **Tap**: opens the existing `AutomationModal` (title "Auto message on booking", textarea, "Save template").
  - The modal's existing placeholder line stays as is: it is functional, not decorative.

### Customers (Pro)

No behaviour change. The template is still sent into each booking's cleaner thread when a booking is created (`fireAutoMessages`).

### Agents (new)

- **What**: a message the agent writes once. It is sent automatically to the client's chat when the agent accepts that client's booking.
- **Storage**:
  - Same profile field as customers (`autoMessageTemplate`, `auto_message_template` column via `writeProfile`).
  - An account is either customer or agent per login, so there is no clash.
  - Agents default to an empty template: nothing is sent until they save one. The demo seed's `DEFAULT_AUTO_TEMPLATE` applies only to the customer demo account.
- **When it's sent**: the job becomes accepted, either by a manual agent accept or by auto-accept.
  - Auto-accepted jobs are created on the customer's device, which cannot read the agent's profile, so the send happens in the database, not the client.
- **Database** (new file `supabase/agent_auto_message.sql`, idempotent, deployed via the Management API):
  - `alter table users add column if not exists auto_message_template text;`
    - The column is missing in production today, so template saves currently fail silently.
  - `alter table jobs add column if not exists auto_message_sent_at timestamptz;`
    - Guarantees the message is sent at most once per job.
  - A `security definer` trigger function `send_agent_auto_message()`:
    - Runs `after insert or update of status on jobs`.
    - Fires when `new.status = 'approved'`, `new.cleaner_uid` and `new.customer_uid` are set, `new.auto_message_sent_at` is null, and the agent's trimmed `auto_message_template` is non-empty.
    - Upserts `message_threads (customer_id, cleaner_id)` on its unique pair, setting `job_id` and bumping `last_message_at`.
    - Inserts into `messages` with `from_user_id = cleaner_uid`. The existing contact-masking trigger still applies.
    - Stamps `jobs.auto_message_sent_at = now()`.
    - Wrapped in an exception block so a failure never blocks the job update.
- **Placeholders**, rendered in SQL to match `renderTemplate`:
  - `{guest}`: the client's first name (`users.name`), else "there".
  - `{property}`: the linked booking's `address_nickname`, else the first comma part of `jobs.address`.
  - `{date}`: the job date as `DD Mon`.
  - `{cleaner}`: the agent's name.
- **Delivery**:
  - The client sees the message through the existing realtime subscription.
  - No separate push for it: the client already gets the "booking accepted" notification, and a second push would double up.
- **Failures**: logged with `raise warning`. The job update still succeeds and no message is sent. No extra UI.

## Strings

- New EN keys: "Auto send", "No unread messages".
- Reused: "All", "Unread".
- Greek translations go in `src/data/i18n-el.ts`.
- Strings that become unused are removed: "Greets your guest when a cleaning is booked" and the `.autorow` styles.

## CSS

- Remove `.autorow*`.
- Restyle `.threadrow*` for the card look.
- Add the chips, pill, group heading, group card and `TitlePeek` keyframes in `theme.css` next to the existing Messages block.
- Teal accents use the existing scrub teal (`#0e7c7b`) to match the mascot.
- Dark theme: cards and chips use the existing surface/border tokens, not hard-coded white.

## Verification

- `pnpm build` (tsc + vite) passes.
- Playwright screenshots on the dev server at 360, 375 and 430px wide, EN and EL. Seed demo thread data for each of the four account types and check:
  - mascot clear of the chips row and never clipped at the side;
  - glass sequence frames show two eyes only;
  - pill fully visible;
  - Unread filter and its empty line;
  - grouping order;
  - platform marks only on Pro guest threads.
- Reduced-motion screenshot shows a static mascot.
- The agent auto message is checked with two test accounts (agent + customer). Test both paths:
  - a manual accept;
  - an auto-accepted booking.

  Each posts the template into the client thread exactly once. Re-approving a modified job does not resend. An empty template sends nothing. No messages are sent to real users during testing.
