// booking-reminders — remind each side before an upcoming cleaning.
//   agent    1h before   customer 2h before
// Runs on pg_cron every ~15m. Alerts via in-app notification + push + email.
// Reminders are locked service alerts: push ignores the toggle, customers are
// always emailed, cleaners are emailed when their toggle is on or push failed.
// Exactly-once per (booking, audience).
//
// The agent's account uid is NOT on the booking (bookings.cleaner_id is text);
// it lives on the linked job (jobs.cleaner_uid) via bookings.job_id.
import { createClient } from "jsr:@supabase/supabase-js@2";
import { json, serve } from "../_shared/http.ts";
import { emailAllowed, fmtDay, SITE_URL } from "../_shared/email.ts";
import { pushToUser, serviceEmail } from "../_shared/push.ts";
import { nicosiaLocalToUtc } from "../_shared/tz.ts";

const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });

// UTC ms for a booking's start (date + HH:MM, Cyprus local).
function startUtc(dateISO: string, time: string): number {
  const [y, m, d] = dateISO.split("-").map(Number);
  const [hh, mm] = (time || "00:00").split(":").map(Number);
  return nicosiaLocalToUtc(y, m, d, hh || 0, mm || 0);
}

function soonCopy(lang: string, cleaner: string, time: string, property: string) {
  const first = cleaner.split(" ")[0] || cleaner;
  return lang === "el"
    ? { title: "Ο καθαρισμός πλησιάζει", body: `${cleaner} · Άφιξη γύρω στις ${time} (${property}). Θέλεις να πεις κάτι; Στείλε μήνυμα στην εφαρμογή.` }
    : { title: `${first} is on the way soon`, body: `${first} arrives around ${time} at ${property}. Anything to tell ${first}? Send a message in the app.` };
}

serve("booking-reminders", async (req) => {
  // dryRun returns the text for a sample only; it claims, inserts and sends nothing.
  const opts = await req.json().catch(() => ({})) as { dryRun?: boolean; sample?: { cleaner?: string; property?: string; time?: string } };
  if (opts.dryRun) {
    const c = opts.sample?.cleaner ?? "Elena Demetriou", p = opts.sample?.property ?? "My Home", tm = opts.sample?.time ?? "11:00";
    return json({ dryRun: true, en: soonCopy("en", c, tm, p), el: soonCopy("el", c, tm, p) });
  }
  const now = Date.now();
  const today = new Date(now).toISOString().slice(0, 10);
  const tomorrow = new Date(now + 864e5).toISOString().slice(0, 10);

  const { data: bookings, error } = await admin.from("bookings")
    .select("id, user_id, cleaner_name, address_nickname, date, time, status, job_id")
    .in("status", ["confirmed", "upcoming"]) // not awaiting: unaccepted requests get no reminder
    .in("date", [today, tomorrow]);
  if (error) return json({ error: error.message }, 500);
  if (!bookings?.length) return json({ ok: true, scanned: 0, sent: 0 });
  const { data: langRows } = await admin.from("users").select("id, lang").in("id", [...new Set(bookings.map((b) => b.user_id))]);
  const langOf = new Map((langRows ?? []).map((u) => [u.id as string, (u.lang as string) ?? "en"]));

  const ids = bookings.map((b) => b.id);
  const { data: already } = await admin.from("booking_reminders").select("booking_id, audience").in("booking_id", ids);
  const sent = new Set((already ?? []).map((r) => `${r.booking_id}:${r.audience}`));

  // resolve agent uid per booking via its linked job (jobs.cleaner_uid)
  const jobIds = bookings.map((b) => b.job_id).filter(Boolean) as string[];
  const agentByJob = new Map<string, string>();
  if (jobIds.length) {
    const { data: jobs } = await admin.from("jobs").select("id, cleaner_uid").in("id", jobIds);
    for (const j of jobs ?? []) if (j.cleaner_uid) agentByJob.set(j.id, j.cleaner_uid);
  }

  let count = 0;
  for (const b of bookings) {
    const start = startUtc(b.date, b.time);
    const ref = `#${b.id.slice(0, 8).toUpperCase()}`;
    const custDue = now >= start - 2 * 3600e3 && now < start;
    const agentDue = now >= start - 1 * 3600e3 && now < start;

    // ---- customer (2h before) ----
    if (custDue && !sent.has(`${b.id}:customer`)) {
      const claim = await admin.from("booking_reminders").insert({ booking_id: b.id, audience: "customer" });
      if (!claim.error) {
        const { title, body } = soonCopy(langOf.get(b.user_id) ?? "en", b.cleaner_name, b.time, b.address_nickname);
        await admin.from("notifications").insert({ user_id: b.user_id, audience: "customer", kind: "booking_reminder", title, body, read: false, booking_id: b.id, job_id: b.job_id ?? null });
        try { await pushToUser(admin, b.user_id, title, body, "/bookings", false); } catch { /* best-effort */ }
        {
          await serviceEmail(admin, b.user_id, `Reminder: ${b.cleaner_name} arrives at ${b.time} today`, {
            heading: "Your cleaning is coming up",
            intro: `${b.cleaner_name} is due at ${b.address_nickname} around ${b.time}. Please make sure they can get in, and let them know in the app if anything has changed.`,
            rows: [
              { label: "Cleaner", value: b.cleaner_name },
              { label: "Property", value: b.address_nickname },
              { label: "When", value: `${fmtDay(b.date)}, ${b.time}` },
              { label: "Order", value: ref },
            ],
            cta: { label: "View booking", url: `${SITE_URL}/bookings` },
            note: "Need to change something? You can message your cleaner or manage the booking from the Bookings tab.",
          });
        }
        count++;
      }
    }

    // ---- agent (1h before) ----
    const agentUid = b.job_id ? agentByJob.get(b.job_id) : undefined;
    if (agentDue && agentUid && !sent.has(`${b.id}:agent`)) {
      const claim = await admin.from("booking_reminders").insert({ booking_id: b.id, audience: "agent" });
      if (!claim.error) {
        const title = "Cleaning in 1 hour";
        const body = `You're due at ${b.address_nickname} around ${b.time}.`;
        await admin.from("notifications").insert({ user_id: agentUid, audience: "agent", kind: "booking_reminder", title, body, read: false, booking_id: b.id, job_id: b.job_id ?? null });
        let pushed = 0;
        try { pushed = await pushToUser(admin, agentUid, title, body, "/agent/jobs", false); } catch { /* best-effort */ }
        if (!pushed || await emailAllowed(admin, agentUid)) {
          await serviceEmail(admin, agentUid, `Reminder: cleaning at ${b.address_nickname} at ${b.time}`, {
            heading: "Your next job starts in about an hour",
            intro: `You're due at ${b.address_nickname} around ${b.time}. Open the job for the address, access details and any notes from the customer.`,
            rows: [
              { label: "Property", value: b.address_nickname },
              { label: "When", value: `${fmtDay(b.date)}, ${b.time}` },
              { label: "Order", value: ref },
            ],
            cta: { label: "Open job", url: `${SITE_URL}/agent/jobs` },
            note: "Running late? Message the customer from the job so they know when to expect you.",
          });
        }
        count++;
      }
    }
  }
  return json({ ok: true, scanned: bookings.length, sent: count });
});
