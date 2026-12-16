// company-team: everything the owner does with staff, and what staff ask of the owner.
// Owner/admin: list | set_schedule | set_rate | set_cities | decide_request | reassign | remove
// Owner only: remove_admin
// Staff: my | request | cancel_request  (staff can't leave; only the owner removes them)
import { createClient } from "jsr:@supabase/supabase-js@2";
import { json, preflight, requireUser, serve } from "../_shared/http.ts";
import { deliverAlert, type Audience } from "../_shared/push.ts";
import { companyAdminIds, companyForAdmin } from "../_shared/company.ts";

const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });

const OPEN_JOB = ["pending", "approved", "modified"];
const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
type Slot = { start: string; end: string };
type Range = { from: string; to: string; note?: string };

function today(): string { return new Date().toISOString().slice(0, 10); }
function mins(t: string): number { const [h, m] = t.split(":").map(Number); return h * 60 + (m || 0); }

function cleanSchedule(v: unknown): Record<string, Slot[]> | null {
  if (!v || typeof v !== "object") return null;
  const out: Record<string, Slot[]> = {};
  for (const d of DAYS) {
    const slots = (v as Record<string, unknown>)[d];
    if (!Array.isArray(slots) || !slots.length) continue;
    const ok = slots.filter((s): s is Slot => !!s && HHMM.test((s as Slot).start) && HHMM.test((s as Slot).end) && mins((s as Slot).start) < mins((s as Slot).end));
    if (ok.length !== slots.length || ok.length > 4) return null;
    out[d] = ok.map((s) => ({ start: s.start, end: s.end }));
  }
  return out;
}
function cleanRange(v: unknown): Range | null {
  const r = v as Range | null;
  if (!r || !DATE.test(r.from) || !DATE.test(r.to) || r.from > r.to) return null;
  return { from: r.from, to: r.to, note: r.note ? String(r.note).slice(0, 200) : undefined };
}

async function notify(uid: string, audience: Audience, kind: string, title: string, body: string, url: string, jobId?: string) {
  await admin.from("notifications").insert({
    id: crypto.randomUUID(), user_id: uid, audience, kind, title, body, read: false,
    job_id: jobId ?? null, created_at: new Date().toISOString(),
  });
  await deliverAlert(admin, uid, { audience, kind, title, body, url });
}

async function futureJobs(uid: string): Promise<number> {
  const { count } = await admin.from("jobs").select("id", { count: "exact", head: true })
    .eq("cleaner_uid", uid).in("status", OPEN_JOB).gte("date", today());
  return count ?? 0;
}

async function profileOf(uid: string): Promise<Record<string, unknown>> {
  const { data } = await admin.from("users").select("agent_profile").eq("id", uid).maybeSingle();
  return ((data as { agent_profile?: Record<string, unknown> } | null)?.agent_profile) ?? {};
}

async function patchProfile(uid: string, patch: Record<string, unknown>) {
  const p = await profileOf(uid);
  const next = { ...p, ...patch };
  if (patch.daySchedule) {
    const ds = patch.daySchedule as Record<string, Slot[]>;
    next.workDays = DAYS.filter((d) => ds[d]?.length);
    next.restDays = DAYS.filter((d) => !ds[d]?.length);
  }
  await admin.from("users").update({ agent_profile: next }).eq("id", uid);
}

// Same overlap rule the client uses: same date, time ranges intersect, or a time-off day.
async function isFree(uid: string, date: string, time: string, hours: number, skipJob: string): Promise<boolean> {
  const p = await profileOf(uid);
  const off = Array.isArray(p.timeOff) ? p.timeOff as Range[] : [];
  if (off.some((r) => r.from <= date && date <= r.to)) return false;
  const { data } = await admin.from("jobs").select("id, time, duration_hours")
    .eq("cleaner_uid", uid).eq("date", date).in("status", OPEN_JOB);
  const s = mins(time), e = s + hours * 60;
  return !(data ?? []).some((j) => {
    if (j.id === skipJob) return false;
    const js = mins(String(j.time)), je = js + Number(j.duration_hours ?? 0) * 60;
    return s < je && js < e;
  });
}

async function endMembership(uid: string, companyId: string) {
  await admin.from("company_members").update({ status: "removed", removed_at: new Date().toISOString() })
    .eq("user_id", uid).eq("company_id", companyId);
  await admin.from("users").update({ is_agent: false }).eq("id", uid);
  await admin.from("push_subscriptions").delete().eq("user_id", uid);
  await admin.auth.admin.updateUserById(uid, { ban_duration: "876000h" });
}

serve("company-team", async (req) => {
  const pf = preflight(req); if (pf) return pf;
  if (req.method !== "POST") return json({ error: "POST only" }, 405);
  const uid = await requireUser(req, admin);
  if (!uid) return json({ error: "not authenticated" }, 401);

  let body: Record<string, unknown>;
  try { body = await req.json(); } catch { return json({ error: "bad json" }, 400); }
  const action = String(body.action ?? "");

  const owned = await companyForAdmin(admin, uid);

  // ---------------------------------------------------------------- staff side
  if (!owned) {
    const { data: mem } = await admin.from("company_members").select("company_id").eq("user_id", uid).eq("status", "active").eq("role", "cleaner").maybeSingle();
    if (!mem) return json({ error: "You're not part of a company." }, 403);
    const { data: co } = await admin.from("companies").select("id, display_name, logo_url, owner_id").eq("id", mem.company_id).maybeSingle();
    if (!co) return json({ error: "Company not found." }, 404);
    const { data: me } = await admin.from("users").select("name").eq("id", uid).maybeSingle();
    const myName = (me as { name?: string } | null)?.name ?? "A team member";

    if (action === "my") {
      const { data: reqs } = await admin.from("schedule_requests").select("id, kind, payload, status, decided_at, created_at")
        .eq("user_id", uid).order("created_at", { ascending: false }).limit(30);
      return json({ ok: true, company: { id: co.id, name: co.display_name, logoUrl: co.logo_url }, requests: reqs ?? [] });
    }
    if (action === "request") {
      const kind = String(body.kind ?? "");
      let payload: Record<string, unknown> | null = null;
      if (kind === "weekly") { const s = cleanSchedule((body.payload as Record<string, unknown>)?.daySchedule); payload = s ? { daySchedule: s } : null; }
      if (kind === "time_off") { const r = cleanRange(body.payload); payload = r && r.from >= today() ? r : null; }
      if (!payload) return json({ error: "Check the dates and times." }, 400);
      const { count } = await admin.from("schedule_requests").select("id", { count: "exact", head: true }).eq("user_id", uid).eq("status", "pending");
      if ((count ?? 0) >= 10) return json({ error: "You have too many open requests." }, 429);
      const { data: row, error } = await admin.from("schedule_requests")
        .insert({ company_id: co.id, user_id: uid, kind, payload }).select("id, kind, payload, status, created_at").single();
      if (error) return json({ error: error.message }, 500);
      const what = kind === "weekly" ? "a change to their weekly hours" : `time off ${(payload as Range).from} to ${(payload as Range).to}`;
      for (const a of await companyAdminIds(admin, co.id)) {
        await notify(a, "business", "schedule_request", `${myName} sent a request`, `${myName} asked for ${what}.`, "/business/team");
      }
      return json({ ok: true, request: row });
    }
    if (action === "cancel_request") {
      const { data: r } = await admin.from("schedule_requests").update({ status: "cancelled" })
        .eq("id", String(body.requestId ?? "")).eq("user_id", uid).eq("status", "pending").select("id").maybeSingle();
      return r ? json({ ok: true }) : json({ error: "This request is no longer open." }, 404);
    }
    if (action === "leave") return json({ error: "Only your company can remove you from the team." }, 403);
    return json({ error: "unknown action" }, 400);
  }

  // ---------------------------------------------------------------- owner / admin side
  const company = owned;
  async function member(userId: string) {
    const { data } = await admin.from("company_members").select("user_id, status, role")
      .eq("company_id", company.id).eq("user_id", userId).maybeSingle();
    return data?.status === "active" && data.role === "cleaner" ? data : null;
  }

  if (action === "list") {
    const [{ data: mems }, { data: invites }, { data: reqs }] = await Promise.all([
      admin.from("company_members").select("user_id, status, role, rate_override, cities_override, joined_at, removed_at").eq("company_id", company.id),
      admin.from("company_invites").select("id, email, first_name, last_name, phone, role, expires_at, created_at")
        .eq("company_id", company.id).is("accepted_at", null).is("revoked_at", null).order("created_at", { ascending: false }),
      admin.from("schedule_requests").select("id, user_id, kind, payload, status, created_at")
        .eq("company_id", company.id).eq("status", "pending").order("created_at"),
    ]);
    const adminMems = (mems ?? []).filter((m) => m.role === "admin" && m.status === "active");
    const cleanerMems = (mems ?? []).filter((m) => m.role !== "admin");
    const ids = cleanerMems.map((m) => m.user_id);
    const [{ data: users }, { data: subs }, { data: jobs }] = ids.length ? await Promise.all([
      admin.from("users").select("id, name, email, phone, agent_profile, push_paused_at").in("id", ids),
      admin.from("push_subscriptions").select("user_id").in("user_id", ids),
      admin.from("jobs").select("cleaner_uid").in("cleaner_uid", ids).in("status", OPEN_JOB).gte("date", today()),
    ]) : [{ data: [] }, { data: [] }, { data: [] }];
    const staff = cleanerMems.map((m) => {
      const u = (users ?? []).find((x) => x.id === m.user_id) as Record<string, unknown> | undefined;
      const p = (u?.agent_profile ?? {}) as Record<string, unknown>;
      const pushOn = (subs ?? []).some((s) => s.user_id === m.user_id);
      const state = m.status === "removed" ? "removed" : !p.photoUrl ? "setting_up" : !pushOn ? "paused" : "live";
      return {
        userId: m.user_id, name: u?.name ?? "", email: u?.email ?? "", phone: u?.phone ?? null,
        photoUrl: p.photoUrl ?? null, state, pausedAt: u?.push_paused_at ?? null,
        daySchedule: p.daySchedule ?? {}, timeOff: p.timeOff ?? [], rateOverride: m.rate_override, citiesOverride: m.cities_override ?? null,
        upcoming: (jobs ?? []).filter((j) => j.cleaner_uid === m.user_id).length,
        joinedAt: m.joined_at, removedAt: m.removed_at,
      };
    });
    const adminIds = [company.owner_id, ...adminMems.map((m) => m.user_id)];
    const { data: adminUsers } = await admin.from("users").select("id, name, email, phone").in("id", adminIds);
    const admins = adminIds.map((id) => {
      const u = (adminUsers ?? []).find((x) => x.id === id) as Record<string, unknown> | undefined;
      const m = adminMems.find((x) => x.user_id === id);
      return { userId: id, name: u?.name ?? "", email: u?.email ?? "", phone: u?.phone ?? null,
        role: id === company.owner_id ? "owner" : "admin", joinedAt: m?.joined_at ?? null, isMe: id === uid };
    });
    return json({ ok: true, staff, admins, invites: invites ?? [], requests: reqs ?? [], isOwner: company.isOwner });
  }

  if (action === "set_schedule") {
    const userId = String(body.userId ?? "");
    if (!await member(userId)) return json({ error: "Not on your team." }, 404);
    const patch: Record<string, unknown> = {};
    if (body.daySchedule !== undefined) {
      const s = cleanSchedule(body.daySchedule);
      if (!s) return json({ error: "Check the working hours." }, 400);
      patch.daySchedule = s;
    }
    if (body.timeOff !== undefined) {
      if (!Array.isArray(body.timeOff) || body.timeOff.length > 50) return json({ error: "Check the time off dates." }, 400);
      const ranges = body.timeOff.map(cleanRange);
      if (ranges.some((r) => !r)) return json({ error: "Check the time off dates." }, 400);
      patch.timeOff = ranges;
    }
    await patchProfile(userId, patch);
    await notify(userId, "agent", "schedule_changed", "Your schedule changed", `${company.display_name} updated your working hours.`, "/agent/calendar");
    return json({ ok: true });
  }

  if (action === "set_rate") {
    const userId = String(body.userId ?? "");
    if (!await member(userId)) return json({ error: "Not on your team." }, 404);
    let rate: { weekday: number; weekend: number } | null = null;
    if (body.rateOverride) {
      const r = body.rateOverride as Record<string, unknown>;
      const wd = Number(r.weekday), we = Number(r.weekend ?? r.weekday);
      if (!(wd >= 5 && wd <= 200 && we >= 5 && we <= 200)) return json({ error: "Rates must be between €5 and €200 an hour." }, 400);
      rate = { weekday: wd, weekend: we };
    }
    const { error } = await admin.from("company_members").update({ rate_override: rate }).eq("company_id", company.id).eq("user_id", userId);
    if (error) return json({ error: error.message }, 500);
    return json({ ok: true });
  }

  if (action === "set_cities") {
    const userId = String(body.userId ?? "");
    if (!await member(userId)) return json({ error: "Not on your team." }, 404);
    const { data: co } = await admin.from("companies").select("cities").eq("id", company.id).maybeSingle();
    const allowed = ((co as { cities?: string[] } | null)?.cities) ?? [];
    let cities: string[] | null = null;
    if (Array.isArray(body.cities) && body.cities.length) {
      cities = [...new Set(body.cities.map(String))];
      if (cities.some((c) => !allowed.includes(c))) return json({ error: "Pick from your company's cities." }, 400);
      if (cities.length === allowed.length) cities = null;
    }
    const { error } = await admin.from("company_members").update({ cities_override: cities }).eq("company_id", company.id).eq("user_id", userId);
    if (error) return json({ error: error.message }, 500);
    return json({ ok: true });
  }

  if (action === "decide_request") {
    const approve = !!body.approve;
    const { data: r } = await admin.from("schedule_requests").select("id, user_id, kind, payload, status")
      .eq("id", String(body.requestId ?? "")).eq("company_id", company.id).maybeSingle();
    if (!r || r.status !== "pending") return json({ error: "This request is no longer open." }, 404);
    if (approve && await member(r.user_id)) {
      if (r.kind === "weekly") await patchProfile(r.user_id, { daySchedule: (r.payload as { daySchedule: Record<string, Slot[]> }).daySchedule });
      if (r.kind === "time_off") {
        const p = await profileOf(r.user_id);
        const off = Array.isArray(p.timeOff) ? p.timeOff as Range[] : [];
        await patchProfile(r.user_id, { timeOff: [...off, r.payload as Range].slice(-50) });
      }
    }
    await admin.from("schedule_requests").update({ status: approve ? "approved" : "declined", decided_by: uid, decided_at: new Date().toISOString() }).eq("id", r.id);
    const what = r.kind === "weekly" ? "weekly hours" : "time off";
    await notify(r.user_id, "agent", "schedule_decided", approve ? `Your ${what} request was approved` : `Your ${what} request was declined`,
      approve ? `${company.display_name} approved it. Your calendar is updated.` : `${company.display_name} declined it. Talk to them if you have questions.`, "/agent/calendar");
    return json({ ok: true });
  }

  if (action === "reassign") {
    const jobId = String(body.jobId ?? ""), toUser = String(body.toUserId ?? "");
    const { data: job } = await admin.from("jobs").select("id, booking_id, customer_uid, cleaner_uid, company_id, status, date, time, duration_hours")
      .eq("id", jobId).maybeSingle();
    if (!job || job.company_id !== company.id) return json({ error: "Job not found." }, 404);
    if (!OPEN_JOB.includes(String(job.status))) return json({ error: "This job can't be moved any more." }, 409);
    if (job.cleaner_uid === toUser) return json({ error: "Already assigned to them." }, 400);
    if (!await member(toUser)) return json({ error: "Pick someone on your team." }, 400);
    const { count: subs } = await admin.from("push_subscriptions").select("endpoint", { count: "exact", head: true }).eq("user_id", toUser);
    if (!subs) return json({ error: "They have notifications off, so they can't take jobs." }, 409);
    if (!await isFree(toUser, String(job.date), String(job.time), Number(job.duration_hours ?? 0), job.id)) {
      return json({ error: "They're busy or off at that time." }, 409);
    }
    const { data: u } = await admin.from("users").select("name, agent_profile").eq("id", toUser).maybeSingle();
    const prof = ((u as { agent_profile?: Record<string, unknown> } | null)?.agent_profile) ?? {};
    const toName = String(prof.displayName || (u as { name?: string } | null)?.name || "Your cleaner");
    const prev = job.cleaner_uid;
    const { error: jErr } = await admin.from("jobs").update({ cleaner_uid: toUser, seen_by_agent: false }).eq("id", job.id);
    if (jErr) return json({ error: jErr.message }, 500);
    if (job.booking_id) {
      await admin.from("bookings").update({ cleaner_id: toUser, cleaner_name: toName, cleaner_photo: prof.photoUrl ?? null }).eq("id", job.booking_id);
    }
    await admin.from("message_threads").update({ cleaner_id: toUser }).eq("job_id", job.id);
    const when = `${job.date} ${String(job.time).slice(0, 5)}`;
    await notify(toUser, "agent", "booking_new", "New job from your company", `${company.display_name} gave you a job on ${when}.`, `/agent/job/${job.id}`, job.id);
    if (prev) await notify(prev, "agent", "booking_cancelled", "Job moved", `${company.display_name} moved your ${when} job to someone else.`, "/agent/jobs", job.id);
    if (job.customer_uid) {
      await notify(job.customer_uid, "customer", "booking_modified", "Your cleaner changed",
        `${company.display_name} sent ${toName} for your ${when} clean. If that doesn't work for you, you can cancel for free.`, "/bookings", job.id);
    }
    return json({ ok: true, cleanerName: toName });
  }

  if (action === "remove") {
    const userId = String(body.userId ?? "");
    if (!await member(userId)) return json({ error: "Not on your team." }, 404);
    const n = await futureJobs(userId);
    if (n) return json({ error: `Move their ${n} upcoming job${n === 1 ? "" : "s"} to someone else first.` }, 409);
    await endMembership(userId, company.id);
    return json({ ok: true });
  }

  if (action === "remove_admin") {
    if (!company.isOwner) return json({ error: "Only the owner can remove admins." }, 403);
    const userId = String(body.userId ?? "");
    const { data: m } = await admin.from("company_members").select("user_id")
      .eq("company_id", company.id).eq("user_id", userId).eq("status", "active").eq("role", "admin").maybeSingle();
    if (!m) return json({ error: "Not an admin of your company." }, 404);
    await endMembership(userId, company.id);
    return json({ ok: true });
  }

  return json({ error: "unknown action" }, 400);
});
