// cleaner-recap: Sunday 19:00 Cyprus push to cleaners with at least one completed
// job this week (Mon-Sun, Cyprus dates). pg_cron calls it at 16:00 and 17:00 UTC;
// only the call that lands on 19:xx Cyprus time sends. One recap per cleaner per
// week (cleaner_recaps claim). {"dryRun":true} returns sample copy and the
// recipient count on any day, and claims or sends nothing.
import { createClient } from "jsr:@supabase/supabase-js@2";
import { json, serve } from "../_shared/http.ts";
import { pushToUser } from "../_shared/push.ts";
import { nicosiaLocalToUtc, nicosiaOffsetHours } from "../_shared/tz.ts";

const admin = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  { auth: { persistSession: false } },
);

// Must match LEVELS in src/data/levels.ts, recompute_cleaner_stats() and the Greek in src/data/i18n-el.ts.
const LEVELS = [
  { en: "Starter", el: "Ξεκίνημα", jobs: 0, rating: 0 },
  { en: "Rising", el: "Άνοδος", jobs: 10, rating: 4.5 },
  { en: "Pro", el: "Pro", jobs: 25, rating: 4.6 },
  { en: "Expert", el: "Expert", jobs: 40, rating: 4.7 },
  { en: "Royal", el: "Royal", jobs: 100, rating: 4.8 },
];

const RECAP_HOUR = 19;

// Deployed with verify_jwt on, so the gateway has checked the signature and the role claim is trusted.
function isServiceRole(req: Request): boolean {
  const auth = req.headers.get("authorization") ?? "";
  const tok = auth.startsWith("Bearer ") ? auth.slice(7) : "";
  try {
    const p = tok.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
    return JSON.parse(atob(p)).role === "service_role";
  } catch { return false; }
}

const addDays = (ymd: string, n: number) =>
  new Date(Date.parse(ymd + "T00:00:00Z") + n * 864e5).toISOString().slice(0, 10);

const money = (n: number) => {
  const c = Math.round(n * 100) / 100;
  return Number.isInteger(c) ? String(c) : c.toFixed(2);
};

interface Recap {
  jobs: number;
  earned: number;
  rating: number | null;
  streak: number;
  // Jobs still needed for the next level, or, with enough jobs, the rating it needs.
  toNext: { n: number; level: number } | { rating: number; level: number } | null;
  nextWeek: number;
}

function recapCopy(r: Recap, lang: string): { title: string; body: string } {
  const pl = (n: number, one: string, other: string) => (n === 1 ? one : other).replace("{n}", String(n));
  const parts: string[] = [];
  if (lang === "el") {
    if (r.rating !== null) parts.push(`Μέση βαθμολογία ${r.rating.toFixed(1)}.`);
    if (r.streak > 0) parts.push(`Σερί ${pl(r.streak, "{n} εβδομάδα", "{n} εβδομάδες")}.`);
    if (r.toNext && "n" in r.toNext) parts.push(`Μόνο ${pl(r.toNext.n, "{n} εργασία", "{n} εργασίες")} ακόμα για το επίπεδο ${LEVELS[r.toNext.level - 1].el}.`);
    else if (r.toNext) parts.push(`Με βαθμολογία ${r.toNext.rating.toFixed(1)}+ περνάς στο επίπεδο ${LEVELS[r.toNext.level - 1].el}.`);
    if (r.nextWeek > 0) parts.push(`Επόμενη εβδομάδα: ${pl(r.nextWeek, "{n} κλεισμένη εργασία", "{n} κλεισμένες εργασίες")}.`);
    return { title: `Η εβδομάδα σου: ${pl(r.jobs, "{n} εργασία", "{n} εργασίες")}, €${money(r.earned)} κέρδη`, body: parts.join(" ") };
  }
  if (r.rating !== null) parts.push(`${r.rating.toFixed(1)} average rating.`);
  if (r.streak > 0) parts.push(`Streak now ${pl(r.streak, "{n} week", "{n} weeks")}.`);
  if (r.toNext && "n" in r.toNext) parts.push(`Only ${pl(r.toNext.n, "{n} job", "{n} jobs")} to ${LEVELS[r.toNext.level - 1].en}.`);
  else if (r.toNext) parts.push(`A ${r.toNext.rating.toFixed(1)}+ rating gets you to ${LEVELS[r.toNext.level - 1].en}.`);
  if (r.nextWeek > 0) parts.push(`Next week: ${pl(r.nextWeek, "{n} job", "{n} jobs")} booked.`);
  return { title: `Your week: ${pl(r.jobs, "{n} job", "{n} jobs")}, €${money(r.earned)} earned`, body: parts.join(" ") };
}

const SAMPLE: Recap = { jobs: 6, earned: 342.5, rating: 4.8, streak: 5, toNext: { n: 4, level: 3 }, nextWeek: 3 };

serve("cleaner-recap", async (req) => {
  if (!isServiceRole(req)) return json({ error: "forbidden" }, 403);
  const opts = await req.json().catch(() => ({})) as { dryRun?: boolean };

  const now = Date.now();
  const local = new Date(now + nicosiaOffsetHours(now) * 3600e3);
  const today = local.toISOString().slice(0, 10);
  if (!opts.dryRun && (local.getUTCDay() !== 0 || local.getUTCHours() !== RECAP_HOUR)) {
    return json({ skipped: "not Sunday 19:00 Cyprus time" });
  }
  const monday = addDays(today, -((local.getUTCDay() + 6) % 7));
  const sunday = addDays(monday, 6);
  const nextMonday = addDays(monday, 7);
  const nextSunday = addDays(monday, 13);

  const { data: jobRows, error: jErr } = await admin.from("jobs")
    .select("cleaner_uid, date, status, duration_hours, rate_per_hour, cleaner_pay")
    .not("cleaner_uid", "is", null)
    .in("status", ["completed", "approved", "modified"])
    .gte("date", monday).lte("date", nextSunday)
    .range(0, 9999);
  if (jErr) return json({ error: jErr.message }, 500);

  // Same as supabase/functions/statements: cleaner_pay, else rate * hours.
  const num = (v: unknown) => Number(v ?? 0) || 0;
  const done = new Map<string, { jobs: number; earned: number }>();
  const booked = new Map<string, number>();
  for (const j of (jobRows ?? []) as { cleaner_uid: string; date: string; status: string; duration_hours: number | null; rate_per_hour: number | null; cleaner_pay: number | null }[]) {
    // This week: completed, or approved/modified up to Sunday (auto-complete runs after the recap).
    if (j.date <= sunday) {
      const d = done.get(j.cleaner_uid) ?? { jobs: 0, earned: 0 };
      d.jobs += 1;
      d.earned += j.cleaner_pay == null ? num(j.rate_per_hour) * num(j.duration_hours) : num(j.cleaner_pay);
      done.set(j.cleaner_uid, d);
    } else if (j.status !== "completed" && j.date >= nextMonday) {
      booked.set(j.cleaner_uid, (booked.get(j.cleaner_uid) ?? 0) + 1);
    }
  }
  const uids = [...done.keys()];
  if (!uids.length) return json(opts.dryRun ? { dryRun: true, week: monday, recipients: 0, en: recapCopy(SAMPLE, "en"), el: recapCopy(SAMPLE, "el") } : { sent: 0, recipients: 0 });

  const [y, m, d] = monday.split("-").map(Number);
  const weekStartUtc = new Date(nicosiaLocalToUtc(y, m, d, 0, 0)).toISOString();
  const [{ data: users, error: uErr }, { data: stats, error: sErr }, { data: reviews, error: rErr }] = await Promise.all([
    admin.from("users").select("id, lang, recap_push").in("id", uids),
    admin.from("cleaner_stats").select("user_id, jobs, rating, level, streak").in("user_id", uids),
    admin.from("reviews").select("cleaner_id, rating").in("cleaner_id", uids).gte("created_at", weekStartUtc).range(0, 9999),
  ]);
  const qErr = uErr ?? sErr ?? rErr;
  if (qErr) return json({ error: qErr.message }, 500);
  const userOf = new Map(((users ?? []) as { id: string; lang: string | null; recap_push: boolean | null }[]).map((u) => [u.id, u]));
  const statOf = new Map(((stats ?? []) as { user_id: string; jobs: number; rating: number | string; level: number; streak: number }[]).map((s) => [s.user_id, s]));
  const ratings = new Map<string, number[]>();
  for (const r of (reviews ?? []) as { cleaner_id: string; rating: number | null }[]) {
    if (r.rating == null) continue;
    ratings.set(r.cleaner_id, [...(ratings.get(r.cleaner_id) ?? []), Number(r.rating)]);
  }

  const recipients = uids.filter((uid) => userOf.get(uid)?.recap_push !== false);
  if (opts.dryRun) {
    return json({ dryRun: true, week: monday, recipients: recipients.length, en: recapCopy(SAMPLE, "en"), el: recapCopy(SAMPLE, "el") });
  }

  let sent = 0;
  for (const uid of recipients) {
    const { error: claimErr } = await admin.from("cleaner_recaps").insert({ user_id: uid, week: monday });
    if (claimErr) continue;
    const s = statOf.get(uid);
    const level = Math.min(5, Math.max(1, Number(s?.level) || 1));
    const next = level < 5 ? LEVELS[level] : null;
    const left = next ? next.jobs - (Number(s?.jobs) || 0) : 0;
    const ratingGap = !!next && left <= 0 && (Number(s?.rating) || 0) < next.rating;
    const rs = ratings.get(uid) ?? [];
    const copy = recapCopy({
      jobs: done.get(uid)!.jobs,
      earned: done.get(uid)!.earned,
      rating: rs.length ? rs.reduce((a, b) => a + b, 0) / rs.length : null,
      streak: Number(s?.streak) || 0,
      toNext: left > 0 ? { n: left, level: level + 1 } : ratingGap ? { rating: next!.rating, level: level + 1 } : null,
      nextWeek: booked.get(uid) ?? 0,
    }, userOf.get(uid)?.lang ?? "en");
    sent += await pushToUser(admin, uid, copy.title, copy.body, "/agent/referrals") > 0 ? 1 : 0;
  }
  return json({ sent, recipients: recipients.length });
});
