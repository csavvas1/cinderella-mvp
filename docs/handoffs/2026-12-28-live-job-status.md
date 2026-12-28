# Handoff 2026-12-28: splash/bubbles shipped, live job status design pending approval

## Shipped today (all live)
- afb50b9: the admin dashboard works on a phone. It has a bottom tab bar, card tables, 44px tap targets and safe areas.
- 4cb370b: the mascot now shows on the four remaining empty states and pops in.
- 6511fb8, fa39b9a, 1fb5350, b2442b6: liquid-wave splash when the app opens (signed in).
- 7805071, 214d7a3, 88279d3, d9e2826: signed-out cold open.
  - Soap bubbles rise in a steady line, wander sideways and leave past the top. No fade, no shadows.
  - The wordmark morphs into the Login hero.
  - Login renders a second bubble set (`src/components/SplashBubbles.tsx`) behind the mascot and sheet. It copies the curtain set's animation clocks every frame, so the hand-off doesn't jump.
- d2661f2: the cleaner list shows a single average rate when the weekday and weekend rates match.
- 320bf4b: bulk job patches skip completed jobs.

User to check on phone: fully reopen the PWA while signed out. The bubbles should pass behind the mascot and sheet.

## In progress: live job status (GPS check-in), brainstorming
Started as "NFC sticker check-in". The user narrowed it during clarifying questions:
- Scope: check-in plus a customer status card.
- No stickers and no QR codes. The user doesn't want hosts to buy or print anything.
- GPS only. If the cleaner is too far away, or location is off, check-in is still allowed but flagged "location not confirmed".
- "On my way" shows a rough ETA. Location is read once when the cleaner taps it. It uses distance × road factor ÷ city speed, rounded to 5 min. It's free and needs no Google key.

The design below was presented. The user has NOT approved it yet; it's awaiting their reply.

### Approach (recommended): timestamps on `jobs`
- Add `on_way_at`, `arrived_at`, `eta_min` and `arrive_dist_m` to `jobs`.
- The job status enum stays the same, because about 18 files switch on status.
- The existing realtime channel (AppStore `live-` channel on `jobs`) and the notifications table carry the updates.
- Rejected:
  - new status values, which touch every badge, filter and switch;
  - a `job_events` table, which is overkill for now.

### Design
- **Cleaner, on `agent/JobDetail.tsx`, on the job day, when the job is approved or modified:**
  - **On my way** → reads location once → ETA. If location is off, it shows plain "On the way" with no ETA.
  - **I've arrived** → reads location once and measures the distance to the property pin (`j.lat`/`j.lng`).
    - Within 150 m: confirmed.
    - Otherwise, or if there is no pin or location is off: allowed, but flagged.
  - **Done** is the existing complete step; proof photos are unchanged. The old flow, Done without the other taps, still works.
- **Customer card, on home and on booking detail:**
  - On the way: "Maria is on the way · ~15 min", counting down. At 0 it reads "Arriving any minute".
  - Cleaning: "Cleaning · 1h 42m left", measured from arrival plus the booked hours. Past the end it reads "Finishing up". A small flag shows if the location wasn't confirmed.
  - The mascot drives, then dusts, inside the card (the Waterllama idea).
  - Push is sent on "on the way" and on "arrived". These are new notification kinds, e.g. `job_on_way` and `job_arrived`.
- **Admin:** the flag and the distance show on the job.
- **Privacy:** raw coordinates are never stored, only the distance and the ETA. Permission is asked at the first tap, with the reason.
- **Testing:**
  - unit tests for the ETA and distance maths;
  - a two-browser e2e test with a customer and a cleaner and faked geolocation, playing a full job: book → accept → on my way → arrived → done → review. This is the video 3 idea; it goes in `e2e/`.
- **Out of scope:** live map, background GPS, Dynamic Island, NFC and QR. These stay in the Obsidian "WHEN NATIVE APP IS BUILT" note.

### Next steps
1. Get the user's approval of the design above, or revise it.
2. Write the spec at `docs/superpowers/specs/2026-12-28-live-job-status-design.md`. Self-review it, commit it, and ask the user to review it.
3. Invoke writing-plans and write the plan, then build it subagent-driven.
4. A migration is needed for the new `jobs` columns. Deploy it yourself through the Management API (see memory).

## Other open threads
- Video 2 (Waterllama) ideas: all 7 approved, nothing built yet.
  - mascot shows the job status
  - share card after a clean
  - property picture that builds up
  - collectible outfits
  - paywall that sells the fun
  - creator lists and TikTok
  - Rive loop tips
- Video 3 (Uber clone) ideas, offered and not picked yet:
  - pass declined jobs to the next priority cleaner (auto-dispatch)
  - security review before go-live (RLS, `swift-endpoint`, `admin-api`)
  - design polish pass
  - scroll-animated host website
  - native-note additions (vibration etc.)
- Mascot Rive animations: still waiting for the user's pick on the review site.
- Another session is running Engagement Phase 3 (cleaners). Its files are uncommitted in the working tree; don't commit them from here.
