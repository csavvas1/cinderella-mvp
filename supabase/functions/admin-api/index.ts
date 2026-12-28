// ============================================================================
// admin-api Edge Function — backend for the admin dashboard (admin/). Read-only
// except commission settings, resolving chat reports, user/role management, account help and support fixes.
// Caller must be signed in AND listed in public.admins (service-role-only table).
// Mutations and PII views are recorded in public.admin_actions (supabase/monitoring.sql).
//
// POST { action: "whoami" | "overview" | "bookings" | "booking" | "users" | "user" | "audit" | "search" | "settings"
//        | "saveSettings" | "addUser" | "setRole" | "setAdmin" | "removeUser"
//        | "sendPasswordReset" | "resetLink" | "setPassword" | "changeEmail" | "signOutEverywhere"
//        | "setSuspended" | "decideRefund" | "setBookingStatus" | "reassignCleaner" | "messageUser" | "broadcastPreview" | "broadcast" | "broadcastTest"
//        | "reports" | "report" | "resolveReport" | "errors" | "adminLog" | "finance" | "dac7" | "dac7Remind"
//        | "payoutsDue" | "markPaid" | "voidPayout"
//        | "companies" | "companyDetail" | "decideCompany" | "setCompanyCommission" | "setCompanySuspended", ...params }
// Service-role bearer (pg_cron) may only call { action: "digest" | "nearStart", dryRun? }.
// ============================================================================
import { createClient } from "jsr:@supabase/supabase-js@2";
import { json, preflight, requireUser, serve } from "../_shared/http.ts";
import { BRAND, type EmailPayload, emailAllowed, renderHtml, sendEmail, SITE_URL, unsubscribeUrl } from "../_shared/email.ts";
import { deliverAlert, pushToUser as sharedPush } from "../_shared/push.ts";
import { verifyCompany } from "../_shared/verify.ts";

const hi = (name?: string | null) => {
  const first = (name ?? "").trim().split(/\s+/)[0];
  return first ? `Hi ${first},` : "Hi there,";
};

const admin = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  { auth: { persistSession: false } },
);

// deno-lint-ignore no-explicit-any
type Row = Record<string, any>;

// deno-lint-ignore no-explicit-any
async function q(p: PromiseLike<{ data: any; error: any; count?: number | null }>): Promise<any> {
  const { data, error } = await p;
  if (error) throw new Error(error.message);
  return data;
}

function nicosiaDate(offsetDays = 0): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Nicosia" })
    .format(new Date(Date.now() + offsetDays * 86400e3));
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isUuid = (s: unknown) => typeof s === "string" && UUID_RE.test(s);
// strip characters that have meaning inside a PostgREST or() filter
const cleanSearch = (s: unknown) => String(s ?? "").replace(/[,()*%\\:"']/g, " ").trim().slice(0, 80);

async function userMap(ids: unknown[]): Promise<Record<string, Row>> {
  const uniq = [...new Set(ids.filter(isUuid))] as string[];
  if (!uniq.length) return {};
  const rows: Row[] = await q(admin.from("users").select("id, name, email, is_agent, account_no").in("id", uniq));
  return Object.fromEntries(rows.map((u) => [u.id, u]));
}

async function withActors(rows: Row[]): Promise<Row[]> {
  const m = await userMap(rows.map((r) => r.actor_uid));
  return rows.map((r) => ({ ...r, actor: r.actor_uid ? m[r.actor_uid] ?? null : null }));
}

// deno-lint-ignore no-explicit-any
function hideNoise(query: any) {
  return query
    .neq("entity_type", "webauthn_credential")
    .or("entity_type.neq.notification,action.eq.created");
}

const LIVE_JOB = ["pending", "approved", "modified"];

function mismatch(bs: string, js: string): boolean {
  if (bs === "confirmed" || bs === "upcoming") return !["approved", "modified"].includes(js);
  if (bs === "awaiting") return !["pending", "modified"].includes(js);
  if (bs === "completed") return js !== "completed";
  if (bs === "cancelled" || bs === "declined") return LIVE_JOB.includes(js) || js === "completed";
  return false;
}

// ---------------------------------------------------------------------------
const round2 = (n: number) => Math.round(n * 100) / 100;
const sum = (rows: Row[], k: string) => round2(rows.reduce((a, r) => a + Number(r[k] ?? 0), 0));
// Platform income = customer service fee + cleaner commission; the cleaner
// receives the cleaning price minus their commission.
const income = (rows: Row[]) => round2(sum(rows, "commission") + sum(rows, "cleaner_commission"));
const toCleaner = (rows: Row[]) => round2(sum(rows, "cleaner_pay") - sum(rows, "cleaner_commission"));
const refundStatus = (b: Row) => (b.refund && typeof b.refund === "object" ? b.refund.status : null);

// Bookings placed by admins or is_test accounts are testing and never count as company money.
async function testUserIds(): Promise<Set<string>> {
  const [adm, tst] = await Promise.all([
    q(admin.from("admins").select("user_id")),
    q(admin.from("users").select("id").eq("is_test", true)),
  ]) as Row[][];
  return new Set([...adm.map((a) => a.user_id), ...tst.map((u) => u.id)]);
}

function monthEndOf(day: string): string {
  const [y, m] = day.split("-").map(Number);
  return `${day.slice(0, 8)}${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, "0")}`;
}

async function overview() {
  const today = nicosiaDate(0), tomorrow = nicosiaDate(1);
  const monthStart = today.slice(0, 8) + "01", monthEnd = monthEndOf(today);
  const resolutions = await q(admin.from("admin_issue_resolutions").select("key, resolved_at")) as Row[];
  const resolvedKeys = new Set(resolutions.map((r) => r.key));
  const errorsResolvedAt = resolutions.find((r) => r.key === "function_errors")?.resolved_at as string | undefined;
  const errorsSince = errorsResolvedAt ?? new Date(Date.now() - 7 * 86400e3).toISOString();
  const [users, bookings, jobs, subs, openReports, fnErrors, test, supportMsgs, supportResolved, comps, members] = await Promise.all([
    q(admin.from("users").select("id, name, email, is_agent, agent_status, created_at")),
    q(admin.from("bookings").select("id, user_id, cleaner_id, cleaner_name, address_nickname, address, date, time, status, total, commission, cleaner_pay, cleaner_commission, tip, refund, created_at, job_id").limit(10000)),
    q(admin.from("jobs").select("id, booking_id, cleaner_uid, customer_uid, customer_name, address, status, date, time, created_at").limit(10000)),
    q(admin.from("push_subscriptions").select("user_id")),
    q(admin.from("user_reports").select("id, reported_id, reason, created_at").eq("status", "open").order("created_at")),
    q(admin.from("function_errors").select("fn").gt("at", errorsSince).limit(5000)),
    testUserIds(),
    q(admin.from("support_messages").select("user_id, from_admin, created_at").order("created_at", { ascending: false }).limit(5000)),
    q(admin.from("support_threads").select("user_id").not("resolved_at", "is", null)),
    q(admin.from("companies").select("id, owner_id, display_name, legal_name, status, verification, created_at")),
    q(admin.from("company_members").select("company_id, user_id").eq("status", "active")),
  ]) as [Row[], Row[], Row[], Row[], Row[], Row[], Set<string>, Row[], Row[], Row[], Row[]];

  const live = (b: Row) => !["cancelled", "declined"].includes(b.status);
  const real = bookings.filter((b) => !test.has(b.user_id));
  const completed = real.filter((b) => b.status === "completed");
  const inMonth = (b: Row) => String(b.date ?? "") >= monthStart && String(b.date ?? "") <= monthEnd;
  const refunded = real.filter((b) => refundStatus(b) === "approved");
  const refundPending = real.filter((b) => refundStatus(b) === "pending");
  const userById = Object.fromEntries(users.map((u) => [u.id, u]));
  const jobById = Object.fromEntries(jobs.map((j) => [j.id, j]));

  const money = (bs: Row[], rs: Row[]) => {
    const commission = income(bs), refunds = sum(rs, "total");
    return {
      commission, refunds, net: round2(commission - refunds),
      bookingValue: sum(bs, "total"), cleanerPay: toCleaner(bs), tips: sum(bs, "tip"),
      completed: bs.length, refundCount: rs.length,
    };
  };

  const resolvedSupport = new Set(supportResolved.map((t) => t.user_id));
  const lastByUser = new Map<string, Row>();
  for (const m of supportMsgs) if (!lastByUser.has(m.user_id)) lastByUser.set(m.user_id, m);
  const supportWaiting = [...lastByUser.values()].filter((m) => !m.from_admin && !resolvedSupport.has(m.user_id));

  const stats = {
    support: {
      awaiting: supportWaiting.length,
      oldest: supportWaiting.reduce<string | null>((o, m) => (!o || m.created_at < o ? m.created_at : o), null),
    },
    awaitingCleaner: real.filter((b) => b.status === "awaiting").length,
    openReports: openReports.length,
    users: users.length,
    agents: users.filter((u) => u.is_agent).length,
    newUsers7d: users.filter((u) => Date.now() - Date.parse(u.created_at) < 7 * 86400e3).length,
    bookings: real.length,
    testBookings: bookings.length - real.length,
    today: real.filter((b) => b.date === today && live(b)).length,
    allTime: money(completed, refunded),
    month: money(completed.filter(inMonth), refunded.filter(inMonth)),
    refundsPending: { count: refundPending.length, value: sum(refundPending, "total") },
  };

  const issues: Row[] = [];
  const isTest = (...uids: (string | null | undefined)[]) => uids.some((u) => !!u && test.has(u));
  const who = (uid?: string | null) => (uid && userById[uid] ? userById[uid].name || userById[uid].email : null);
  const bLabel = (b: Row) => `${b.address_nickname || b.address || "Booking"} · ${b.date} ${String(b.time ?? "").slice(0, 5)}`.trim();
  const custLink = (b: Row) => `/users/${b.user_id}?tab=orders&order=${b.id}`;
  const pushB = (severity: string, kind: string, title: string, b: Row) =>
    issues.push({ severity, kind, title, detail: bLabel(b), bookingId: b.id, userId: b.user_id, who: who(b.user_id), link: custLink(b) });
  for (const b of bookings) {
    if (isTest(b.user_id, b.cleaner_id)) continue;
    if (b.status === "awaiting" && Date.now() - Date.parse(b.created_at) > 24 * 3600e3) pushB("high", "stale_awaiting", "Awaiting cleaner reply > 24h", b);
    const j = b.job_id ? jobById[b.job_id] : null;
    if (j && mismatch(b.status, j.status)) pushB("high", "status_mismatch", `Status mismatch: booking ${b.status}, job ${j.status}`, b);
    if (refundStatus(b) === "pending") {
      issues.push({ severity: "medium", kind: "refund_pending", title: `Refund requested (€${b.total ?? 0})`, detail: bLabel(b), bookingId: b.id, userId: b.user_id, who: who(b.user_id), link: `/users/${b.user_id}?tab=refunds&order=${b.id}` });
    }
    if (live(b) && b.status !== "completed" && b.date < today && b.status !== "awaiting") pushB("low", "past_not_completed", `Past date but still ${b.status}`, b);
  }
  const withPush = new Set(subs.map((s) => s.user_id));
  const nicosia = (ms: number) => new Date(ms).toLocaleString("sv-SE", { timeZone: "Asia/Nicosia" }).slice(0, 16);
  const nowLocal = nicosia(Date.now()), soonLocal = nicosia(Date.now() + 2 * 3600e3);
  for (const j of jobs) {
    if (isTest(j.cleaner_uid, j.customer_uid)) continue;
    const jobLink = j.cleaner_uid ? `/users/${j.cleaner_uid}?tab=jobs&order=${j.booking_id ?? ""}` : j.customer_uid ? `/users/${j.customer_uid}?tab=orders&order=${j.booking_id ?? ""}` : j.booking_id ? `/bookings/${j.booking_id}` : null;
    const uid = j.cleaner_uid ?? j.customer_uid ?? null;
    const start = `${j.date ?? ""} ${String(j.time ?? "").slice(0, 5)}`;
    const paused = !!j.cleaner_uid && !withPush.has(j.cleaner_uid);
    if (j.status === "pending" && start >= nowLocal && (start < soonLocal || paused)) {
      issues.push({ severity: "high", kind: "pending_near_start", title: paused ? "Request waiting on a paused cleaner (notifications off)" : "Not accepted, starts within 2 hours", detail: `${j.customer_name ?? ""} · ${j.address ?? ""} · ${j.date} ${String(j.time ?? "").slice(0, 5)}`, bookingId: j.booking_id, jobId: j.id, userId: uid, who: who(uid), link: jobLink });
    } else if (j.status === "pending" && (j.date === today || j.date === tomorrow)) {
      issues.push({ severity: "high", kind: "pending_soon", title: `Cleaner hasn't accepted, cleaning ${j.date === today ? "today" : "tomorrow"}`, detail: `${j.customer_name ?? ""} · ${j.address ?? ""} · ${String(j.time ?? "").slice(0, 5)}`, bookingId: j.booking_id, jobId: j.id, userId: uid, who: who(uid), link: jobLink });
    }
    if (!j.cleaner_uid && LIVE_JOB.includes(j.status)) {
      const cu = j.customer_uid;
      issues.push({ severity: "medium", kind: "no_cleaner_uid", title: "Live job with no cleaner account", detail: `${j.customer_name ?? ""} · ${j.date}`, bookingId: j.booking_id, jobId: j.id, userId: cu, who: who(cu), link: jobLink });
    }
  }
  const cleanersLive = new Set(jobs.filter((j) => LIVE_JOB.includes(j.status) && j.date >= today && j.cleaner_uid).map((j) => j.cleaner_uid));
  for (const uid of cleanersLive) {
    if (!withPush.has(uid) && !isTest(uid)) {
      const u = userById[uid];
      issues.push({ severity: "medium", kind: "no_push", title: "Paused — notifications off (cleaner has upcoming jobs)", detail: u?.email ?? uid, userId: uid, who: who(uid), link: `/users/${uid}?tab=profile` });
    }
  }
  const memberIds = new Set(members.map((m) => m.user_id));
  for (const u of users) {
    if (!u.is_agent || u.agent_status !== "review" || isTest(u.id) || memberIds.has(u.id)) continue;
    issues.push({ severity: "medium", kind: "application_review", title: "Cleaner application waiting for review", detail: `${u.email ?? ""} · applied ${String(u.created_at).slice(0, 10)}`, userId: u.id, who: who(u.id), link: `/users/${u.id}?tab=profile` });
  }
  const compById = Object.fromEntries(comps.map((c) => [c.id, c]));
  for (const c of comps) {
    if (isTest(c.owner_id)) continue;
    const name = c.display_name || c.legal_name || "Company";
    const vs = c.verification?.status as string | undefined;
    const regOk = vs === "verified" || vs === "manual";
    const base = { companyId: c.id, userId: c.owner_id, who: who(c.owner_id), link: `/companies/${c.id}` };
    if (c.status === "review") {
      issues.push({ ...base, severity: "medium", kind: "company_review", title: `Company waiting for review: ${name}`, detail: regOk ? "Registry check passed" : `Registry: ${vs ?? "not checked"}` });
    } else if (c.status === "approved" && vs && !regOk) {
      issues.push({ ...base, severity: "medium", kind: "company_registry", title: `Approved company fails registry check: ${name}`, detail: (c.verification?.issues ?? []).join("; ") || vs });
    }
  }
  const pausedByCompany = new Map<string, number>();
  for (const m of members) {
    const c = compById[m.company_id];
    if (c?.status !== "approved" || withPush.has(m.user_id) || isTest(m.user_id) || cleanersLive.has(m.user_id)) continue;
    pausedByCompany.set(m.company_id, (pausedByCompany.get(m.company_id) ?? 0) + 1);
  }
  for (const [cid, n] of pausedByCompany) {
    const c = compById[cid];
    issues.push({ severity: "low", kind: "company_staff_paused", title: `${n} company cleaner${n === 1 ? "" : "s"} paused (notifications off)`, detail: c.display_name || c.legal_name || "Company", companyId: cid, userId: c.owner_id, who: who(c.owner_id), link: `/companies/${cid}`, count: n });
  }
  for (const r of openReports) {
    if (isTest(r.reported_id)) continue;
    issues.push({ severity: "high", kind: "open_report", title: `Chat report: ${String(r.reason).replace("_", " ")}`, detail: `Reported ${String(r.created_at).slice(0, 10)}`, reportId: r.id, userId: r.reported_id, who: who(r.reported_id), link: `/reports?id=${r.id}` });
  }
  if (fnErrors.length) {
    const byFn: Record<string, number> = {};
    for (const e of fnErrors) byFn[e.fn] = (byFn[e.fn] ?? 0) + 1;
    const top = Object.entries(byFn).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([f, n]) => `${f} (${n})`).join(", ");
    const since = errorsResolvedAt ? `since resolved ${new Date(errorsResolvedAt).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "Asia/Nicosia" })}` : "in the last 7 days";
    issues.push({ severity: "medium", kind: "function_errors", title: `${fnErrors.length} edge function error${fnErrors.length === 1 ? "" : "s"} ${since}`, detail: top, count: fnErrors.length, userId: null, who: null, link: "/system" });
  }
  for (const i of issues) i.key = i.kind === "function_errors" ? "function_errors" : `${i.kind}:${i.reportId ?? i.jobId ?? i.bookingId ?? i.companyId ?? i.userId}`;
  const open = issues.filter((i) => i.kind === "function_errors" || !resolvedKeys.has(i.key));
  // Once the underlying condition clears, forget the resolution so a recurrence alerts again.
  const liveKeys = new Set(issues.map((i) => i.key));
  const stale = [...resolvedKeys].filter((k) => k !== "function_errors" && !liveKeys.has(k));
  if (stale.length) await admin.from("admin_issue_resolutions").delete().in("key", stale);
  const rank: Record<string, number> = { high: 0, medium: 1, low: 2 };
  open.sort((a, b) => rank[a.severity] - rank[b.severity]);

  return { stats, issues: open, today, monthStart, monthEnd };
}

// ---------------------------------------------------------------------------
async function bookingsList(p: Row) {
  const page = Math.max(0, Number(p.page ?? 0)), size = Math.min(200, Math.max(1, Number(p.pageSize ?? 50)));
  const test = await testUserIds();
  const testList = `(${[...test].join(",")})`;
  const s = cleanSearch(p.q);
  const ors = [`address.ilike.%${s}%`, `address_nickname.ilike.%${s}%`, `cleaner_name.ilike.%${s}%`];
  if (s) {
    const us: Row[] = await q(admin.from("users").select("id").or(`name.ilike.%${s}%,email.ilike.%${s}%`));
    if (us.length) ors.push(`user_id.in.(${us.map((u) => u.id).join(",")})`);
    if (/^\d{1,15}$/.test(s)) {
      const acc: Row[] = await q(admin.from("users").select("id").eq("account_no", s));
      if (acc.length) ors.push(`user_id.in.(${acc.map((u) => u.id).join(",")})`);
    }
    const r = uuidRange(s.replace(/^#/, ""));
    if (r) ors.push(`and(id.gte.${r[0]},id.lte.${r[1]})`);
  }
  // Same filters for the page and for the totals over every matching row.
  // deno-lint-ignore no-explicit-any
  const filter = (query: any) => {
    if (p.status === "active") query = query.not("status", "in", "(cancelled,declined)");
    else if (p.status) query = query.eq("status", String(p.status));
    if (p.from) query = query.gte("date", String(p.from));
    if (p.to) query = query.lte("date", String(p.to));
    if (isUuid(p.userId)) query = query.eq("user_id", p.userId);
    if (p.company === "any") query = query.not("company_id", "is", null);
    else if (p.company === "solo") query = query.is("company_id", null);
    else if (isUuid(p.company)) query = query.eq("company_id", p.company);
    if (p.refund === "any") query = query.not("refund->>status", "is", null);
    else if (p.refund === "approved" || p.refund === "pending" || p.refund === "declined") query = query.eq("refund->>status", p.refund);
    if (p.who === "real" && test.size) query = query.not("user_id", "in", testList);
    else if (p.who === "test") query = test.size ? query.in("user_id", [...test]) : query.is("id", null);
    if (s) query = query.or(ors.join(","));
    return query;
  };
  const sort = p.sort === "created" ? "created_at" : "date";
  const [{ data, error, count }, all] = await Promise.all([
    filter(admin.from("bookings").select("id, user_id, cleaner_id, cleaner_name, address_nickname, address, date, time, duration_hours, total, commission, cleaner_pay, tip, status, payment_method, urgent, recurring, refund, created_at, job_id, company_id", { count: "exact" }))
      .order(sort, { ascending: false }).order("created_at", { ascending: false })
      .range(page * size, page * size + size - 1),
    q(filter(admin.from("bookings").select("total, commission, cleaner_pay, cleaner_commission, tip, refund")).limit(10000)),
  ]);
  if (error) throw new Error(error.message);
  const rows = data as Row[];
  const totals = {
    value: sum(all, "total"), commission: income(all), cleanerPay: toCleaner(all), tips: sum(all, "tip"),
    refunded: sum((all as Row[]).filter((b) => refundStatus(b) === "approved"), "total"),
  };
  const jobIds = rows.map((r) => r.job_id).filter(isUuid);
  const jobs: Row[] = jobIds.length ? await q(admin.from("jobs").select("id, status, cleaner_uid").in("id", jobIds)) : [];
  const jobById = Object.fromEntries(jobs.map((j) => [j.id, j]));
  const users = await userMap([...rows.map((r) => r.user_id), ...jobs.map((j) => j.cleaner_uid)]);
  const compIds = [...new Set(rows.map((r) => r.company_id).filter(isUuid))];
  const comps: Row[] = compIds.length ? await q(admin.from("companies").select("id, display_name, legal_name").in("id", compIds)) : [];
  const compById = Object.fromEntries(comps.map((c) => [c.id, { id: c.id, name: c.display_name || c.legal_name || "Company" }]));
  return {
    total: count ?? 0, page, pageSize: size, totals,
    rows: rows.map((r) => {
      const j = r.job_id ? jobById[r.job_id] : null;
      return { ...r, test: test.has(r.user_id), customer: users[r.user_id] ?? null, job: j ? { id: j.id, status: j.status } : null, cleaner: j?.cleaner_uid ? users[j.cleaner_uid] ?? null : null, company: r.company_id ? compById[r.company_id] ?? null : null };
    }),
  };
}

// ---------------------------------------------------------------------------
// Company finance report for a date range (inclusive, by cleaning date).
// Commission is the platform's income and is VAT-inclusive at 19% (same rate the
// customer statements use). Refunds are counted in the period of the cleaning.
const VAT_RATE = 0.19;
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

// Staff earnings belong to their company (cleaner_agreement §11.4): bookings with a company_id
// are paid to, and reported for, the company instead of the staff member who cleaned.
async function cleanerResolver(bs: Row[]): Promise<(b: Row) => string | null> {
  const jobIds = [...new Set(bs.map((b) => b.job_id).filter(isUuid))] as string[];
  const jobs: Row[] = jobIds.length ? await q(admin.from("jobs").select("id, cleaner_uid").in("id", jobIds)) : [];
  const of = Object.fromEntries(jobs.map((j) => [j.id, j.cleaner_uid]));
  return (b) => (b.job_id && of[b.job_id]) || (isUuid(b.cleaner_id) ? b.cleaner_id : null);
}
const payeeKey = (b: Row, cleanerId: string | null) =>
  isUuid(b.company_id) ? `co:${b.company_id}` : cleanerId ?? `name:${b.cleaner_name ?? "unknown"}`;
const payoutAmount = (b: Row) => Number(b.cleaner_pay ?? 0) - Number(b.cleaner_commission ?? 0) + Number(b.tip ?? 0);

const COMPANY_TAX = "id, owner_id, legal_name, display_name, reg_no, vat_no, tin, reg_address, reg_city, reg_postcode, payout";
async function companyMap(ids: unknown[]): Promise<Record<string, Row>> {
  const uniq = [...new Set(ids.filter(isUuid))] as string[];
  if (!uniq.length) return {};
  const rows: Row[] = await q(admin.from("companies").select(COMPANY_TAX).in("id", uniq));
  return Object.fromEntries(rows.map((c) => [c.id, c]));
}
const filled = (v: unknown) => !!String(v ?? "").trim();
function companyTaxMissing(c: Row | null | undefined): boolean {
  return !c || !["legal_name", "reg_no", "reg_address", "reg_city", "reg_postcode"].every((k) => filled(c[k]));
}

// Payout holds (DAC7 Annex III): cleaners without tax details, companies without their
// registered details. A company's reminders are sent to, and counted against, its owner.
async function holdsFor(cleanerIds: string[], cos: Row[]) {
  const ownerIds = cos.map((c) => c.owner_id).filter(isUuid) as string[];
  const [taxIds, rem] = await Promise.all([
    cleanerIds.length ? q(admin.from("tax_details").select("user_id").in("user_id", cleanerIds)) : [],
    reminderMap([...new Set([...cleanerIds, ...ownerIds])]),
  ]) as [Row[], Record<string, Row>];
  const hasTax = new Set(taxIds.map((t) => t.user_id));
  return {
    user: (id: string | null) => !!id && !hasTax.has(id) && taxHold(rem[id]),
    company: (c: Row | null | undefined) => !!c && companyTaxMissing(c) && taxHold(rem[c.owner_id]),
    rem,
  };
}

function payoutMethodLabel(type: string, holder: unknown, last4: unknown): string | null {
  if (!type) return null;
  const tail = String(last4 ?? "").replace(/\s/g, "").slice(-4);
  return [type === "card" ? "Card" : "Bank", tail ? `••${tail}` : "", holder ? `· ${holder}` : ""].filter(Boolean).join(" ");
}

async function finance(p: Row) {
  const from = String(p.from ?? ""), to = String(p.to ?? "");
  if (!DAY_RE.test(from) || !DAY_RE.test(to) || from > to) throw new Error("bad period");
  const who = p.who === "test" || p.who === "all" ? p.who : "real";
  const [bookings, test] = await Promise.all([
    q(admin.from("bookings").select("id, user_id, cleaner_id, cleaner_name, company_id, payout_id, address_nickname, address, date, time, duration_hours, total, commission, cleaner_pay, cleaner_commission, tip, status, refund, job_id")
      .gte("date", from).lte("date", to).order("date").order("time").limit(10000)),
    testUserIds(),
  ]) as [Row[], Set<string>];
  const scoped = bookings.filter((b) => who === "all" || (who === "test") === test.has(b.user_id));
  const done = scoped.filter((b) => b.status === "completed");
  const refunded = scoped.filter((b) => refundStatus(b) === "approved");

  const cleanerId = await cleanerResolver([...done, ...refunded]);
  const cos = await companyMap([...done, ...refunded].map((b) => b.company_id));
  const users = await userMap([...scoped.map((b) => b.user_id), ...[...done, ...refunded].map(cleanerId), ...Object.values(cos).map((c) => c.owner_id)]);

  const vatIn = (g: number) => round2(g - g / (1 + VAT_RATE));
  const totals = (bs: Row[], rs: Row[]) => {
    const commission = income(bs), refunds = sum(rs, "total");
    const commissionVat = vatIn(commission);
    return {
      completed: bs.length, bookingValue: sum(bs, "total"),
      commission, commissionVat, commissionNet: round2(commission - commissionVat),
      cleanerPay: toCleaner(bs), tips: sum(bs, "tip"),
      refunds, refundCount: rs.length, net: round2(commission - refunds),
    };
  };

  const months = [...new Set([...done, ...refunded].map((b) => String(b.date).slice(0, 7)))].sort();
  const byMonth = months.map((m) => ({
    month: m,
    ...totals(done.filter((b) => String(b.date).startsWith(m)), refunded.filter((b) => String(b.date).startsWith(m))),
  }));

  const agg: Record<string, Row> = {};
  for (const b of done) {
    const cid = cleanerId(b), key = payeeKey(b, cid);
    const c = agg[key] ??= (() => {
      const zero = { key, jobs: 0, hours: 0, bookingValue: 0, commission: 0, cleanerPay: 0, tips: 0, unpaid: 0, unpaidCount: 0 };
      if (isUuid(b.company_id)) {
        const co = cos[b.company_id], owner = co ? users[co.owner_id] : null;
        return { ...zero, type: "company", id: b.company_id, name: co?.display_name || "Company", legalName: co?.legal_name || null,
          email: owner?.email ?? null, account_no: owner?.account_no ?? null, staffIds: new Set<string>() };
      }
      const u = cid ? users[cid] : null;
      return { ...zero, type: "cleaner", id: u ? cid : null, name: u?.name || b.cleaner_name || "Unknown cleaner", email: u?.email ?? null, account_no: u?.account_no ?? null };
    })();
    if (c.staffIds && cid) c.staffIds.add(cid);
    c.jobs++;
    c.hours += Number(b.duration_hours ?? 0);
    c.bookingValue += Number(b.total ?? 0);
    c.commission += Number(b.commission ?? 0) + Number(b.cleaner_commission ?? 0);
    c.cleanerPay += Number(b.cleaner_pay ?? 0) - Number(b.cleaner_commission ?? 0);
    c.tips += Number(b.tip ?? 0);
    if (!b.payout_id && refundStatus(b) !== "approved") { c.unpaid += payoutAmount(b); c.unpaidCount++; }
  }
  const list = Object.values(agg);
  const holds = await holdsFor(list.filter((c) => c.type === "cleaner" && c.id).map((c) => c.id), list.filter((c) => c.type === "company").map((c) => cos[c.id]).filter(Boolean));
  const cleaners = list.map(({ staffIds, ...c }) => ({
    ...c, hours: round2(c.hours), bookingValue: round2(c.bookingValue), commission: round2(c.commission),
    cleanerPay: round2(c.cleanerPay), tips: round2(c.tips), toCleaner: round2(c.cleanerPay + c.tips), unpaid: round2(c.unpaid),
    staff: staffIds ? staffIds.size : null,
    taxMissing: c.type === "company" ? companyTaxMissing(cos[c.id]) : null,
    hold: c.type === "company" ? holds.company(cos[c.id]) : holds.user(c.id),
  })).sort((a, b) => b.toCleaner - a.toCleaner);

  const rowIds = new Set<string>();
  const rows = [...done, ...refunded].filter((b) => !rowIds.has(b.id) && rowIds.add(b.id))
    .sort((a, b) => `${a.date} ${a.time ?? ""}`.localeCompare(`${b.date} ${b.time ?? ""}`))
    .map((b) => {
      const cu = users[b.user_id], cid = cleanerId(b), cl = cid ? users[cid] : null;
      const ccomm = Number(b.cleaner_commission ?? 0);
      const commission = round2(Number(b.commission ?? 0) + ccomm);
      return {
        id: b.id, date: b.date, time: String(b.time ?? "").slice(0, 5), status: b.status,
        property: b.address_nickname || b.address || "",
        customer: cu?.name || cu?.email || "", customerAccount: cu?.account_no ?? "",
        cleaner: cl?.name || b.cleaner_name || "", cleanerAccount: cl?.account_no ?? "",
        company: isUuid(b.company_id) ? cos[b.company_id]?.display_name ?? "Company" : "",
        hours: Number(b.duration_hours ?? 0), total: Number(b.total ?? 0), commission, commissionVat: vatIn(commission),
        cleanerPay: round2(Number(b.cleaner_pay ?? 0) - ccomm), tip: Number(b.tip ?? 0),
        refund: refundStatus(b) ?? "", refunded: refundStatus(b) === "approved" ? Number(b.total ?? 0) : 0,
        paidOut: !!b.payout_id,
        test: test.has(b.user_id),
      };
    });

  return { from, to, who, vatRate: VAT_RATE, summary: totals(done, refunded), byMonth, cleaners, rows };
}

// ---------------------------------------------------------------------------
// Payouts are sent by hand (bank/card) and recorded here; each booking settled points at its payout.
// Due = completed, not refunded, real (non-test) bookings with no payout yet.
async function dueBookings(to: string): Promise<{ rows: Row[]; cleanerId: (b: Row) => string | null }> {
  const [bookings, test] = await Promise.all([
    q(admin.from("bookings").select("id, user_id, cleaner_id, cleaner_name, company_id, job_id, date, cleaner_pay, cleaner_commission, tip, refund")
      .eq("status", "completed").is("payout_id", null).lte("date", to).order("date").limit(20000)),
    testUserIds(),
  ]) as [Row[], Set<string>];
  const rows = bookings.filter((b) => !test.has(b.user_id) && refundStatus(b) !== "approved");
  return { rows, cleanerId: await cleanerResolver(rows) };
}

async function payoutsDue(p: Row) {
  const to = DAY_RE.test(String(p.to ?? "")) ? String(p.to) : nicosiaDate();
  const { rows, cleanerId } = await dueBookings(to);
  const agg: Record<string, Row> = {};
  for (const b of rows) {
    const cid = cleanerId(b), key = payeeKey(b, cid);
    if (key.startsWith("name:")) continue;
    const c = agg[key] ??= { key, type: isUuid(b.company_id) ? "company" : "cleaner", id: isUuid(b.company_id) ? b.company_id : cid, amount: 0, count: 0, from: b.date, to: b.date };
    c.amount += payoutAmount(b);
    c.count++;
    if (b.date < c.from) c.from = b.date;
    if (b.date > c.to) c.to = b.date;
  }
  const list = Object.values(agg);
  const cos = await companyMap(list.filter((c) => c.type === "company").map((c) => c.id));
  const cleanerIds = list.filter((c) => c.type === "cleaner").map((c) => c.id);
  const [users, profiles, holds] = await Promise.all([
    userMap([...cleanerIds, ...Object.values(cos).map((c) => c.owner_id)]),
    cleanerIds.length ? q(admin.from("users").select("id, agent_profile").in("id", cleanerIds)) : [],
    holdsFor(cleanerIds, Object.values(cos)),
  ]) as [Record<string, Row>, Row[], Awaited<ReturnType<typeof holdsFor>>];
  const profileOf = Object.fromEntries(profiles.map((u) => [u.id, u.agent_profile ?? {}]));
  const payees = list.map((c) => {
    if (c.type === "company") {
      const co = cos[c.id], owner = co ? users[co.owner_id] : null, po = co?.payout ?? {};
      return { ...c, amount: round2(c.amount), name: co?.display_name || "Company", email: owner?.email ?? null, account_no: owner?.account_no ?? null,
        method: payoutMethodLabel(po.type === "card" ? "card" : po.iban ? "bank" : "", po.holder, po.type === "card" ? po.card?.last4 : po.iban),
        taxMissing: companyTaxMissing(co), hold: holds.company(co) };
    }
    const u = users[c.id], ap = profileOf[c.id] ?? {};
    return { ...c, amount: round2(c.amount), name: u?.name || "Cleaner", email: u?.email ?? null, account_no: u?.account_no ?? null,
      method: payoutMethodLabel(ap.payoutType ?? "", ap.payoutName, ap.payoutNumber), taxMissing: null, hold: holds.user(c.id) };
  }).sort((a, b) => b.amount - a.amount);
  const recent: Row[] = await q(admin.from("payouts").select("*").order("paid_at", { ascending: false }).limit(50));
  const rcos = await companyMap(recent.map((r) => r.company_id));
  const rusers = await userMap(recent.map((r) => r.user_id));
  return {
    to, payees, total: round2(payees.reduce((a, c) => a + c.amount, 0)),
    recent: recent.map((r) => ({ ...r, name: r.company_id ? rcos[r.company_id]?.display_name ?? "Company" : rusers[r.user_id]?.name ?? "Cleaner", type: r.company_id ? "company" : "cleaner" })),
  };
}

const money = (n: number) => `€${n.toFixed(2)}`;

async function markPaid(p: Row, uid: string) {
  const type = p.type === "company" ? "company" : p.type === "cleaner" ? "cleaner" : null;
  if (!type || !isUuid(p.id)) throw new Error("bad payee");
  const to = DAY_RE.test(String(p.to ?? "")) ? String(p.to) : nicosiaDate();
  const method = String(p.method ?? "").trim().slice(0, 40) || null;
  const reference = String(p.reference ?? "").trim().slice(0, 120) || null;
  const { rows, cleanerId } = await dueBookings(to);
  const mine = rows.filter((b) => payeeKey(b, cleanerId(b)) === (type === "company" ? `co:${p.id}` : p.id));
  if (!mine.length) throw new Error("Nothing to pay");
  let co: Row | null = null, payeeUser: string = p.id;
  if (type === "company") {
    co = (await companyMap([p.id]))[p.id] ?? null;
    if (!co) throw new Error("Company not found");
    payeeUser = co.owner_id;
    if ((await holdsFor([], [co])).company(co)) throw new Error("Payouts are on hold until the company's registered details are added");
  } else if ((await holdsFor([p.id], [])).user(p.id)) {
    throw new Error("Payouts are on hold until the cleaner adds tax details");
  }
  const dates = mine.map((b) => b.date).sort();
  const payout: Row = await q(admin.from("payouts").insert({
    company_id: type === "company" ? p.id : null, user_id: type === "cleaner" ? p.id : null,
    amount: round2(mine.reduce((a, b) => a + payoutAmount(b), 0)), bookings_count: mine.length,
    period_from: dates[0], period_to: dates[dates.length - 1], method, reference, created_by: uid,
  }).select("*").single());
  const claimed: Row[] = await q(admin.from("bookings").update({ payout_id: payout.id })
    .in("id", mine.map((b) => b.id)).is("payout_id", null).select("id"));
  if (claimed.length !== mine.length) {
    const got = new Set(claimed.map((b) => b.id));
    const kept = mine.filter((b) => got.has(b.id));
    if (!kept.length) {
      await q(admin.from("payouts").delete().eq("id", payout.id));
      throw new Error("These bookings were just paid by someone else");
    }
    payout.amount = round2(kept.reduce((a, b) => a + payoutAmount(b), 0));
    payout.bookings_count = kept.length;
    await q(admin.from("payouts").update({ amount: payout.amount, bookings_count: kept.length }).eq("id", payout.id));
  }
  const n = payout.bookings_count;
  await notify(payeeUser, type === "company" ? "customer" : "agent", "admin_message", "Payout sent",
    `We've sent ${money(Number(payout.amount))} for ${n} cleaning${n === 1 ? "" : "s"}${type === "company" ? ` by ${co!.display_name}` : ""}`
      + `${reference ? ` (ref ${reference})` : ""}. It can take a few working days to arrive.`);
  return { payout, type, name: type === "company" ? co!.display_name : null };
}

async function voidPayout(p: Row, uid: string) {
  if (!isUuid(p.id)) throw new Error("bad id");
  const po: Row | null = await q(admin.from("payouts").select("*").eq("id", p.id).maybeSingle());
  if (!po) throw new Error("Payout not found");
  if (po.status === "void") throw new Error("Already voided");
  await q(admin.from("bookings").update({ payout_id: null }).eq("payout_id", p.id));
  await q(admin.from("payouts").update({ status: "void", voided_at: new Date().toISOString() }).eq("id", p.id));
  return { ...po, status: "void", voided_by: uid };
}

// DAC7 (Directive (EU) 2021/514) yearly seller report: one row per seller paid through the
// platform — an independent cleaner, or a company for its staff's work (§11.5) — with
// quarterly consideration / activity counts. Consideration is the gross cleaning price + tips;
// fees withheld are the cleaner commission (the customer service fee is not charged to the seller).
async function dac7(p: Row) {
  const year = Number(p.year);
  if (!Number.isInteger(year) || year < 2020 || year > 2100) throw new Error("bad year");
  const [bookings, test] = await Promise.all([
    q(admin.from("bookings").select("id, user_id, cleaner_id, cleaner_name, company_id, date, cleaner_pay, cleaner_commission, tip, status, refund, job_id")
      .eq("status", "completed").gte("date", `${year}-01-01`).lte("date", `${year}-12-31`).limit(20000)),
    testUserIds(),
  ]) as [Row[], Set<string>];
  const real = bookings.filter((b) => !test.has(b.user_id));
  const cleanerId = await cleanerResolver(real);

  const agg: Record<string, { type: string; id: string | null; name: string; amount: number[]; count: number[]; fees: number[] }> = {};
  for (const b of real) {
    const cid = cleanerId(b), key = payeeKey(b, cid);
    const qi = Math.floor((Number(String(b.date).slice(5, 7)) - 1) / 3);
    const pay = Number(b.cleaner_pay ?? 0);
    const refunded = refundStatus(b) === "approved";
    const c = agg[key] ??= isUuid(b.company_id)
      ? { type: "company", id: b.company_id, name: "Company", amount: [0, 0, 0, 0], count: [0, 0, 0, 0], fees: [0, 0, 0, 0] }
      : { type: "individual", id: isUuid(key) ? key : null, name: b.cleaner_name || "Unknown cleaner", amount: [0, 0, 0, 0], count: [0, 0, 0, 0], fees: [0, 0, 0, 0] };
    c.amount[qi] += pay + Number(b.tip ?? 0) - (refunded ? pay : 0);
    if (!refunded) c.fees[qi] += Number(b.cleaner_commission ?? 0);
    c.count[qi]++;
  }
  const list = Object.values(agg);
  const ids = list.filter((c) => c.type === "individual" && c.id).map((c) => c.id) as string[];
  const cos = await companyMap(list.filter((c) => c.type === "company").map((c) => c.id));
  const [users, taxRows, rem] = await Promise.all([
    userMap([...ids, ...Object.values(cos).map((c) => c.owner_id)]),
    ids.length ? q(admin.from("tax_details").select("*").in("user_id", ids)) : [],
    reminderMap([...ids, ...Object.values(cos).map((c) => c.owner_id)]),
  ]) as [Record<string, Row>, Row[], Record<string, Row>];
  const taxOf = Object.fromEntries(taxRows.map((t) => [t.user_id, t]));

  const sellers = list.map((c) => {
    const amount = c.amount.map(round2);
    const figures = {
      amount, count: c.count, total: round2(amount.reduce((a, n) => a + n, 0)),
      activities: c.count.reduce((a, n) => a + n, 0), fees: c.fees.map(round2),
    };
    if (c.type === "company") {
      const co = c.id ? cos[c.id] : null, owner = co ? users[co.owner_id] : null, r = co ? rem[co.owner_id] : null;
      const missing = companyTaxMissing(co);
      return {
        type: "company", id: c.id, account_no: owner?.account_no ?? null, email: owner?.email ?? null,
        name: co?.legal_name || co?.display_name || c.name, missing,
        reminders: Number(r?.sent ?? 0), hold: missing && taxHold(r),
        birth_date: null, tin: co?.tin || co?.reg_no || null, tin_country: "CY", reg_no: co?.reg_no ?? null,
        address: co?.reg_address ?? null, city: co?.reg_city ?? null, postcode: co?.reg_postcode ?? null, country: "CY",
        vat_number: co?.vat_no ?? null, ...figures,
      };
    }
    const u = c.id ? users[c.id] : null, t = c.id ? taxOf[c.id] : null, r = c.id ? rem[c.id] : null;
    return {
      type: "individual", id: c.id, account_no: u?.account_no ?? null, email: u?.email ?? null,
      name: t?.legal_name || u?.name || c.name, missing: !t,
      reminders: Number(r?.sent ?? 0), hold: !t && taxHold(r),
      birth_date: t?.birth_date ?? null, tin: t?.tin ?? null, tin_country: t?.tin_country ?? null, reg_no: null,
      address: t?.address ?? null, city: t?.city ?? null, postcode: t?.postcode ?? null, country: t?.country ?? null,
      vat_number: t?.vat_number ?? null, ...figures,
    };
  }).sort((a, b) => b.total - a.total);
  return { year, sellers, missing: sellers.filter((s) => s.missing).length };
}

// DAC7 Annex III: request the details, then two reminders; if still missing 60 days after the
// first request, hold the seller's payouts until they are provided.
const HOLD_AFTER_SENT = 3, HOLD_AFTER_DAYS = 60, REMIND_GAP_DAYS = 7;

function taxHold(r: Row | null | undefined): boolean {
  if (!r || Number(r.sent ?? 0) < HOLD_AFTER_SENT || !r.first_at) return false;
  return Date.now() - new Date(r.first_at).getTime() >= HOLD_AFTER_DAYS * 86400e3;
}

async function reminderMap(ids: string[]): Promise<Record<string, Row>> {
  if (!ids.length) return {};
  const rows: Row[] = await q(admin.from("tax_reminders").select("user_id, sent, first_at, last_at").in("user_id", ids));
  return Object.fromEntries(rows.map((r) => [r.user_id, r]));
}

// Independent cleaners with at least one completed real cleaning and no tax details, plus owners
// of companies with completed real bookings whose registered details are incomplete. Staff are
// never asked: their company is the seller.
async function taxRemindTargets() {
  const [agents, taxed, test, coBookings] = await Promise.all([
    q(admin.from("users").select("id, name, email, account_kind").eq("is_agent", true)),
    q(admin.from("tax_details").select("user_id")),
    testUserIds(),
    q(admin.from("bookings").select("company_id, user_id").eq("status", "completed").not("company_id", "is", null).limit(20000)),
  ]) as [Row[], Row[], Set<string>, Row[]];
  const hasTax = new Set(taxed.map((t) => t.user_id));
  const candidates = agents.filter((a) => !hasTax.has(a.id) && !test.has(a.id) && a.account_kind !== "staff");
  const ids = candidates.map((a) => a.id);
  const cos = Object.values(await companyMap(coBookings.filter((b) => !test.has(b.user_id)).map((b) => b.company_id)))
    .filter((c) => companyTaxMissing(c) && !test.has(c.owner_id));
  const owners = await userMap(cos.map((c) => c.owner_id));
  const [jobs, rem] = await Promise.all([
    ids.length ? q(admin.from("jobs").select("cleaner_uid, customer_uid, company_id").eq("status", "completed").in("cleaner_uid", ids).limit(20000)) : [],
    reminderMap([...ids, ...cos.map((c) => c.owner_id)]),
  ]) as [Row[], Record<string, Row>];
  const earned = new Set(jobs.filter((j) => !test.has(j.customer_uid) && !j.company_id).map((j) => j.cleaner_uid));
  const byId = new Map<string, Row>();
  for (const a of candidates) if (earned.has(a.id)) byId.set(a.id, a);
  for (const c of cos) {
    const o = owners[c.owner_id];
    if (o) byId.set(o.id, { id: o.id, name: o.name, email: o.email, company: c.display_name || c.legal_name || "your company" });
  }
  const sellers = [...byId.values()];
  const cutoff = Date.now() - REMIND_GAP_DAYS * 86400e3;
  const isRecent = (a: Row) => !!rem[a.id]?.last_at && new Date(rem[a.id].last_at).getTime() > cutoff;
  return { due: sellers.filter((a) => !isRecent(a)), recent: sellers.filter(isRecent).length, rem };
}

async function dac7Remind(p: Row) {
  const { due, recent, rem } = await taxRemindTargets();
  if (p.preview) return { due: due.length, recent };
  const now = new Date();
  let emailed = 0;
  for (const a of due) {
    const r = rem[a.id];
    const sent = Number(r?.sent ?? 0) + 1;
    const firstAt = r?.first_at ? new Date(r.first_at) : now;
    await q(admin.from("tax_reminders").upsert({ user_id: a.id, sent, first_at: firstAt.toISOString(), last_at: now.toISOString() }));
    const holdDay = new Date(Math.max(now.getTime(), firstAt.getTime() + HOLD_AFTER_DAYS * 86400e3));
    const holdLabel = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Nicosia", day: "numeric", month: "long", year: "numeric" }).format(holdDay);
    const what = a.company ? "company tax details" : "tax details";
    const where = a.company ? "Business > Company setup > Company details" : "Profile > Tax details";
    const title = sent === 1 ? `Add your ${what}` : sent === 2 ? `Reminder: add your ${what}` : `Final reminder: add your ${what}`;
    const who = a.company ? `${a.company}'s registered details (legal name, registration number and registered address)` : "tax details";
    const body = `EU tax rules (DAC7) require us to collect ${a.company ? "the registered details of every company" : "tax details from everyone"} that earns through Cinderella. Add ${a.company ? who : "them"} in ${where}.`
      + (sent >= HOLD_AFTER_SENT ? ` Payouts are held from ${holdLabel} until they are added.` : "");
    await notify(a.id, a.company ? "customer" : "agent", "admin_message", title, body);
    if (a.email && await emailAllowed(admin, a.id)) {
      const res = await sendEmail(a.email, title, {
        greeting: hi(a.name),
        heading: title,
        intro: (a.company
          ? `EU tax rules (DAC7) require every platform to report the companies that earn through it. We still need ${who} so payouts for your team's work can continue without interruption.`
          : "EU tax rules (DAC7) require every platform to collect tax details from people who earn through it. We still need yours so your payouts can continue without interruption.")
          + (sent >= HOLD_AFTER_SENT ? `\n\nPayouts are held from ${holdLabel} until your details are added.` : ""),
        rows: [
          { label: "Where", value: where },
          { label: "Takes", value: "About two minutes" },
        ],
        cta: { label: `Add ${what}`, url: SITE_URL },
        note: "Your details are stored securely and used only for the annual DAC7 report to the tax authority.",
      });
      if (res.ok) emailed++;
    }
  }
  return { sent: due.length, emailed, recent };
}

// ---------------------------------------------------------------------------
async function bookingDetail(p: Row) {
  if (!isUuid(p.id)) throw new Error("bad id");
  const booking: Row | null = await q(admin.from("bookings").select("*").eq("id", p.id).maybeSingle());
  if (!booking) return { booking: null };
  const job: Row | null = booking.job_id
    ? await q(admin.from("jobs").select("*").eq("id", booking.job_id).maybeSingle())
    : await q(admin.from("jobs").select("*").eq("booking_id", booking.id).limit(1).maybeSingle());
  const ids = [booking.id, job?.id].filter(isUuid) as string[];
  const [notifications, audit, bookingReminders, reviewReminders, address, external, series] = await Promise.all([
    q(admin.from("notifications").select("*").or(ids.map((i) => `booking_id.eq.${i},job_id.eq.${i}`).join(",")).order("created_at")),
    q(admin.from("audit_log").select("*").in("entity_id", ids).order("at")),
    q(admin.from("booking_reminders").select("*").eq("booking_id", booking.id).order("sent_at")),
    q(admin.from("review_reminders").select("*").eq("booking_id", booking.id).order("sent_at")),
    booking.address_id ? q(admin.from("addresses").select("id, user_id, nickname, address, property_type, bedrooms, bathrooms, auto_dispatch").eq("id", booking.address_id).maybeSingle()) : null,
    booking.external_booking_id ? q(admin.from("external_bookings").select("*").eq("id", booking.external_booking_id).maybeSingle()) : null,
    booking.series_id ? q(admin.from("bookings").select("id, date, time, status").eq("series_id", booking.series_id).order("date")) : [],
  ]);
  const companyId = booking.company_id ?? job?.company_id ?? null;
  const [users, cos] = await Promise.all([
    userMap([booking.user_id, job?.cleaner_uid, job?.customer_uid, booking.cleaner_id]),
    companySummaries([companyId]),
  ]);
  const cleanerUid = job?.cleaner_uid ?? (isUuid(booking.cleaner_id) ? booking.cleaner_id : null);
  return {
    booking, job, address, external, series,
    company: companyId ? cos[companyId] ?? null : null,
    customer: users[booking.user_id] ?? null,
    cleaner: cleanerUid ? users[cleanerUid] ?? null : null,
    notifications, bookingReminders, reviewReminders,
    audit: await withActors(audit),
    geo: await geoFor((audit as Row[]).map((r) => (r.ip ? String(r.ip) : ""))),
  };
}

// ---------------------------------------------------------------------------
async function usersList() {
  const [users, bookings, jobs, subs, verifs, addrs, admins, cos, members] = await Promise.all([
    q(admin.from("users").select("id, account_no, name, email, phone, is_agent, account_kind, business_customer, launch_side, email_verified, created_at").order("created_at", { ascending: false })),
    q(admin.from("bookings").select("user_id, status").limit(10000)),
    q(admin.from("jobs").select("cleaner_uid, status").limit(10000)),
    q(admin.from("push_subscriptions").select("user_id")),
    q(admin.from("identity_verifications").select("user_id, status")),
    q(admin.from("addresses").select("user_id")),
    q(admin.from("admins").select("user_id")),
    q(admin.from("companies").select("id, owner_id, display_name, legal_name, status")),
    q(admin.from("company_members").select("user_id, company_id, role, status")),
  ]) as Row[][];
  const tally = (rows: Row[], k: string) => rows.reduce((a: Record<string, number>, r) => { if (r[k]) a[r[k]] = (a[r[k]] ?? 0) + 1; return a; }, {});
  const b = tally(bookings, "user_id"), j = tally(jobs, "cleaner_uid"), s = tally(subs, "user_id"), a = tally(addrs, "user_id");
  const v = Object.fromEntries(verifs.map((x) => [x.user_id, x.status]));
  const adm = new Set(admins.map((x) => x.user_id));
  const coById = Object.fromEntries(cos.map((c) => [c.id, c]));
  const usersById = Object.fromEntries(users.map((u) => [u.id, u]));
  const companyName = (c: Row) => c.display_name || c.legal_name || "Unnamed company";
  const biz: Record<string, Row> = {};
  for (const m of members) {
    const c = coById[m.company_id];
    if (c) biz[m.user_id] = { id: c.id, name: companyName(c), role: m.role, member: m.status, status: c.status, accountNo: usersById[c.owner_id]?.account_no ?? null };
  }
  for (const c of cos) biz[c.owner_id] = { id: c.id, name: companyName(c), role: "owner", member: "active", status: c.status, accountNo: usersById[c.owner_id]?.account_no ?? null };
  return {
    rows: users.map((u) => ({ ...u, is_admin: adm.has(u.id), bookings: b[u.id] ?? 0, jobs: j[u.id] ?? 0, pushSubs: s[u.id] ?? 0, properties: a[u.id] ?? 0, verification: v[u.id] ?? null, company: biz[u.id] ?? null })),
  };
}

// ---------------------------------------------------------------------------
// User management. Accounts are created without sending any email; the person
// signs in later with a magic link or "forgot password". Admin = row in public.admins,
// which also marks the email and ID as verified.
const EMAIL_RE = /^[^\s@,;()<>"']+@[^\s@,;()<>"']+\.[a-z]{2,}$/i;
const ROLES = ["customer", "cleaner"];

async function grantAdmin(id: string) {
  await q(admin.from("admins").upsert({ user_id: id }, { onConflict: "user_id", ignoreDuplicates: true }));
  await q(admin.from("users").update({ email_verified: true }).eq("id", id));
  const idv: Row | null = await q(admin.from("identity_verifications").select("user_id").eq("user_id", id).maybeSingle());
  if (idv) await q(admin.from("identity_verifications").update({ status: "verified", updated_at: new Date().toISOString() }).eq("user_id", id));
  else await q(admin.from("identity_verifications").insert({ user_id: id, doc_type: "admin", status: "verified" }));
}

async function addUser(p: Row) {
  const email = String(p.email ?? "").trim().toLowerCase();
  if (!EMAIL_RE.test(email) || email.length > 200) throw new Error("Enter a valid email");
  const role = ROLES.includes(p.role) ? p.role : "customer";
  const name = String(p.name ?? "").trim().slice(0, 80) || email.split("@")[0];
  const exists: Row[] = await q(admin.from("users").select("id").ilike("email", email).limit(1));
  if (exists.length) throw new Error("This email already has an account. Change its role in the list.");
  const { data, error } = await admin.auth.admin.createUser({ email, email_confirm: true, user_metadata: { name } });
  if (error || !data?.user) throw new Error(error?.message ?? "Could not create the account");
  const id = data.user.id;
  await q(admin.from("users").update({ is_agent: role === "cleaner", launch_side: role === "cleaner" ? "agent" : "customer" }).eq("id", id));
  if (p.admin === true) await grantAdmin(id);
  return { id, email, role, admin: p.admin === true };
}

async function setRole(p: Row) {
  if (!isUuid(p.id)) throw new Error("bad id");
  if (!ROLES.includes(p.role)) throw new Error("bad role");
  const staff: Row | null = await q(admin.from("company_members").select("status").eq("user_id", p.id).eq("status", "active").maybeSingle());
  if (staff) throw new Error("This person is company staff. Their role is managed by the company — remove them from the team first.");
  if (p.role === "customer") {
    const { count } = await admin.from("jobs").select("id", { count: "exact", head: true })
      .eq("cleaner_uid", p.id).in("status", LIVE_JOB).gte("date", nicosiaDate(0));
    if (count) throw new Error(`This cleaner has ${count} upcoming job${count === 1 ? "" : "s"}. Reassign or cancel them first.`);
  }
  await q(admin.from("users").update({ is_agent: p.role === "cleaner" }).eq("id", p.id));
  return { id: p.id, role: p.role };
}

async function setAdmin(p: Row, uid: string) {
  if (!isUuid(p.id)) throw new Error("bad id");
  if (p.admin === true) {
    await grantAdmin(p.id);
    return { id: p.id, admin: true };
  }
  if (p.id === uid) throw new Error("You can't remove your own admin access.");
  const { count } = await admin.from("admins").select("user_id", { count: "exact", head: true });
  if ((count ?? 0) <= 1) throw new Error("At least one admin must remain.");
  await q(admin.from("admins").delete().eq("user_id", p.id));
  return { id: p.id, admin: false };
}

async function removeUser(p: Row, uid: string) {
  if (!isUuid(p.id)) throw new Error("bad id");
  if (p.id === uid) throw new Error("You can't remove your own account.");
  const isAdm: Row | null = await q(admin.from("admins").select("user_id").eq("user_id", p.id).maybeSingle());
  if (isAdm) throw new Error("Remove admin access first.");
  const owns: Row | null = await q(admin.from("companies").select("display_name").eq("owner_id", p.id).maybeSingle());
  if (owns) throw new Error(`This account owns the business "${owns.display_name || "unnamed"}" — deleting it would delete the company and its team links.`);
  const counts = await Promise.all([
    admin.from("bookings").select("id", { count: "exact", head: true }).or(`user_id.eq.${p.id},cleaner_id.eq.${p.id}`),
    admin.from("jobs").select("id", { count: "exact", head: true }).or(`customer_uid.eq.${p.id},cleaner_uid.eq.${p.id}`),
  ]);
  if (counts.some((c) => c.count)) throw new Error("This account has booking history and can't be removed.");
  const u: Row | null = await q(admin.from("users").select("email, name").eq("id", p.id).maybeSingle());
  const { error } = await admin.auth.admin.deleteUser(p.id);
  if (error) throw new Error(error.message);
  return { id: p.id, email: u?.email ?? null, name: u?.name ?? null };
}

// ---------------------------------------------------------------------------
// Account help for support requests (lost access, forgot password, wrong email).
// Recovery links land on the app, which shows its set-new-password screen.
const SITE = "https://cinderella-mvp.vercel.app";

// deno-lint-ignore no-explicit-any
async function targetUser(p: Row, uid: string, protect: boolean): Promise<any> {
  if (!isUuid(p.id)) throw new Error("bad id");
  const { data, error } = await admin.auth.admin.getUserById(p.id);
  if (error || !data?.user) throw new Error("Account not found");
  if (protect) {
    if (p.id === uid) throw new Error("Use the app to change your own sign-in details.");
    const isAdm: Row | null = await q(admin.from("admins").select("user_id").eq("user_id", p.id).maybeSingle());
    if (isAdm) throw new Error("Not allowed on another admin account.");
  }
  return data.user;
}

async function sendPasswordReset(p: Row, uid: string) {
  const u = await targetUser(p, uid, false);
  if (!u.email) throw new Error("This account has no email");
  const { error } = await admin.auth.resetPasswordForEmail(u.email, { redirectTo: SITE });
  if (error) throw new Error(error.message);
  return { id: u.id, email: u.email };
}

async function resetLink(p: Row, uid: string) {
  const u = await targetUser(p, uid, true);
  if (!u.email) throw new Error("This account has no email");
  const { data, error } = await admin.auth.admin.generateLink({ type: "recovery", email: u.email, options: { redirectTo: SITE } });
  if (error || !data?.properties?.action_link) throw new Error(error?.message ?? "Could not create the link");
  return { id: u.id, email: u.email, link: data.properties.action_link };
}

async function setPassword(p: Row, uid: string) {
  const u = await targetUser(p, uid, true);
  const pw = String(p.password ?? "");
  if (pw.length < 8 || pw.length > 72) throw new Error("Password must be 8 to 72 characters");
  const { error } = await admin.auth.admin.updateUserById(u.id, { password: pw });
  if (error) throw new Error(error.message);
  return { id: u.id, email: u.email };
}

async function changeEmail(p: Row, uid: string) {
  const u = await targetUser(p, uid, true);
  const email = String(p.email ?? "").trim().toLowerCase();
  if (!EMAIL_RE.test(email) || email.length > 200) throw new Error("Enter a valid email");
  if (email === String(u.email ?? "").toLowerCase()) throw new Error("That is already the account's email");
  const taken: Row[] = await q(admin.from("users").select("id").ilike("email", email).neq("id", u.id).limit(1));
  if (taken.length) throw new Error("Another account already uses this email");
  const { error } = await admin.auth.admin.updateUserById(u.id, { email, email_confirm: true });
  if (error) throw new Error(error.message);
  await q(admin.from("users").update({ email }).eq("id", u.id));
  return { id: u.id, from: u.email ?? null, to: email };
}

async function signOutEverywhere(p: Row, uid: string) {
  const u = await targetUser(p, uid, true);
  const n = await q(admin.rpc("admin_sign_out_user", { uid: u.id }));
  return { id: u.id, email: u.email, sessions: Number(n ?? 0) };
}

// Suspension = a long auth ban (blocks sign-in and token refresh) + sign-out of live sessions.
async function setSuspended(p: Row, uid: string) {
  const u = await targetUser(p, uid, true);
  const on = !!p.suspended;
  const reason = on ? String(p.reason ?? "").trim().slice(0, 300) || null : null;
  const { error } = await admin.auth.admin.updateUserById(u.id, {
    ban_duration: on ? "876000h" : "none",
    app_metadata: { suspended_reason: reason, suspended_at: on ? new Date().toISOString() : null },
  });
  if (error) throw new Error(error.message);
  if (on) await q(admin.rpc("admin_sign_out_user", { uid: u.id }));
  return { id: u.id, email: u.email, suspended: on, reason };
}

// ---------------------------------------------------------------------------
// Support fixes: in-app notification rows (the app picks them up via realtime) + web push.
// checkPref=false when the caller already applied the right category toggle (broadcasts).
const pushToUser = (userId: string, title: string, body: string, url = "/", checkPref = true) =>
  sharedPush(admin, userId, title, body, url, checkPref);

// Locked service kinds (bookings, refunds, company decisions) ignore the push
// toggle and fall back to email; see _shared/push.ts.
async function notify(userId: string | null | undefined, audience: "customer" | "agent", kind: string, title: string, body: string,
  ids: { booking_id?: string; job_id?: string } = {}, push = true) {
  if (!isUuid(userId)) return;
  await admin.from("notifications").insert({ user_id: userId, audience, kind, title, body, read: false, ...ids });
  const url = kind.startsWith("company_") ? "/" : audience === "agent" ? "/agent/jobs" : "/bookings";
  try { await deliverAlert(admin, userId!, { audience, kind, title, body, url, push }); } catch { /* best-effort */ }
}

const orderRef = (id: string) => "#" + id.slice(0, 8).toUpperCase();

async function decideRefund(p: Row) {
  if (!isUuid(p.id)) throw new Error("bad id");
  const status = p.status === "approved" || p.status === "declined" ? p.status : null;
  if (!status) throw new Error("bad status");
  const b: Row | null = await q(admin.from("bookings").select("id, user_id, job_id, refund").eq("id", p.id).maybeSingle());
  if (!b) throw new Error("Booking not found");
  if (!b.refund || typeof b.refund !== "object") throw new Error("This booking has no refund request");
  const note = String(p.note ?? "").trim().slice(0, 500);
  const refund = { ...b.refund, status, adminNote: note || null, decidedAt: new Date().toISOString() };
  await q(admin.from("bookings").update({ refund }).eq("id", b.id));
  const title = status === "approved" ? "Refund approved" : "Refund declined";
  const msg = `Order ${orderRef(b.id)}.${note ? " " + note : ""}`;
  await notify(b.user_id, "customer", "refund_resolved", title, msg, { booking_id: b.id });
  if (isUuid(b.job_id)) {
    const j: Row | null = await q(admin.from("jobs").select("id, cleaner_uid").eq("id", b.job_id).maybeSingle());
    if (j?.cleaner_uid) await notify(j.cleaner_uid, "agent", "refund_resolved", title, msg, { job_id: j.id });
  }
  return { id: b.id, customer: b.user_id, status, note };
}

const BOOKING_TO_JOB: Record<string, string> = { awaiting: "pending", confirmed: "approved", completed: "completed", cancelled: "cancelled" };

async function setBookingStatus(p: Row) {
  if (!isUuid(p.id)) throw new Error("bad id");
  const status = String(p.status ?? "");
  if (!BOOKING_TO_JOB[status]) throw new Error("bad status");
  const b: Row | null = await q(admin.from("bookings").select("id, user_id, job_id, status, address_nickname, address, date, time").eq("id", p.id).maybeSingle());
  if (!b) throw new Error("Booking not found");
  if (b.status === status) throw new Error(`Booking is already ${status}`);
  const now = new Date().toISOString();
  const bPatch: Row = { status, cancelled_by: null, cancelled_at: status === "cancelled" ? now : null };
  if (status === "confirmed") bPatch.confirmed_at = now;
  if (status === "awaiting") bPatch.confirmed_at = null;
  await q(admin.from("bookings").update(bPatch).eq("id", b.id));

  let job: Row | null = null;
  if (isUuid(b.job_id)) {
    job = await q(admin.from("jobs").select("id, cleaner_uid, status").eq("id", b.job_id).maybeSingle());
    if (job) {
      const jPatch: Row = { status: BOOKING_TO_JOB[status], cancelled_at: status === "cancelled" ? now : null };
      if (status === "completed") Object.assign(jPatch, { outcome: "completed", outcome_at: now });
      if (status === "cancelled") Object.assign(jPatch, { outcome: "cancelled", outcome_at: now });
      if (status === "awaiting" || status === "confirmed") Object.assign(jPatch, { outcome: null, outcome_at: null });
      await q(admin.from("jobs").update(jPatch).eq("id", job.id));
    }
  }

  if (status === "cancelled") {
    const label = `${b.address_nickname || b.address} ${b.date}`;
    const msg = `${label} was cancelled by Cinderella support.`;
    await notify(b.user_id, "customer", "booking_cancelled", "Booking cancelled", msg, { booking_id: b.id });
    if (job?.cleaner_uid) await notify(job.cleaner_uid, "agent", "booking_cancelled", "Booking cancelled", msg, { job_id: job.id });
  }
  return { id: b.id, customer: b.user_id, from: b.status, to: status };
}

// Mirrors the app's cleaner swap: old job cancelled, a fresh pending request goes to the new cleaner.
const JOB_RESET_KEYS = ["created_at", "before_photos", "after_photos", "seen_by_agent", "dismissed_by_agent"];

async function reassignCleaner(p: Row) {
  if (!isUuid(p.id) || !isUuid(p.cleanerId)) throw new Error("bad id");
  const b: Row | null = await q(admin.from("bookings").select("*").eq("id", p.id).maybeSingle());
  if (!b) throw new Error("Booking not found");
  if (["completed", "cancelled", "declined"].includes(b.status)) throw new Error("Only open bookings can be reassigned");
  if (b.cleaner_id === p.cleanerId) throw new Error("Already assigned to this cleaner");
  if (b.user_id === p.cleanerId) throw new Error("The customer cannot clean their own booking");
  const c: Row | null = await q(admin.from("users").select("id, name, is_agent, agent_profile").eq("id", p.cleanerId).maybeSingle());
  if (!c?.is_agent) throw new Error("Not a cleaner account");
  const cur: Row | null = isUuid(b.job_id) ? await q(admin.from("jobs").select("*").eq("id", b.job_id).maybeSingle()) : null;
  if (!cur) throw new Error("This booking has no job to reassign");

  const now = new Date().toISOString();
  const nj: Row = { ...cur };
  for (const k of JOB_RESET_KEYS) delete nj[k];
  Object.assign(nj, {
    id: crypto.randomUUID(), cleaner_id: c.id, cleaner_uid: c.id, status: "pending", alerted_at: now, auto_accepted: false,
    response: null, responded_at: null, prev_status: null, prev_date: null, prev_time: null, prev_duration_hours: null,
    modified_at: null, modified_note: null, cancelled_at: null, cleaner_cancelled_at: null, outcome: null, outcome_at: null,
    agent_rating_of_customer: null, agent_rating_note: null,
  });
  await q(admin.from("jobs").insert(nj));
  if (!["completed", "cancelled", "declined"].includes(cur.status)) {
    await q(admin.from("jobs").update({ status: "cancelled", cancelled_at: now }).eq("id", cur.id));
  }
  await q(admin.from("bookings").update({
    cleaner_id: c.id, cleaner_name: c.name ?? null, cleaner_photo: c.agent_profile?.photoUrl ?? null,
    status: "awaiting", job_id: nj.id, confirmed_at: null,
  }).eq("id", b.id));

  const nick = b.address_nickname || b.address;
  if (cur.cleaner_uid) {
    await notify(cur.cleaner_uid, "agent", "booking_cancelled", "Booking reassigned", `${nick} ${b.date} was moved to another cleaner.`, { job_id: cur.id });
  }
  await notify(c.id, "agent", "booking_new", "New cleaning request", `${nick} · ${b.date} ${b.time}.`, { job_id: nj.id });
  await notify(b.user_id, "customer", "booking_modified", "Cleaner changed", `${nick} ${b.date} is now with ${c.name ?? "a new cleaner"}.`, { booking_id: b.id });
  return { id: b.id, customer: b.user_id, from: b.cleaner_id ?? null, fromName: b.cleaner_name ?? null, to: c.id, toName: c.name ?? null, jobId: nj.id };
}

async function messageUser(p: Row) {
  if (!isUuid(p.id)) throw new Error("bad id");
  const u: Row | null = await q(admin.from("users").select("id, name, email, is_agent").eq("id", p.id).maybeSingle());
  if (!u) throw new Error("Account not found");
  const title = String(p.title ?? "").trim().slice(0, 120);
  const body = String(p.body ?? "").trim().slice(0, 1000);
  if (!title || !body) throw new Error("Title and message are required");
  await notify(u.id, "customer", "admin_message", title, body, {}, false);
  if (u.is_agent) await notify(u.id, "agent", "admin_message", title, body, {}, false);
  let pushed = 0;
  if (p.push) {
    try { pushed = await pushToUser(u.id, title, body, "/"); } catch { /* push is best-effort */ }
  }
  let emailed: string | null = null;
  if (p.email) {
    if (!u.email) emailed = "no email on account";
    else if (!(await emailAllowed(admin, u.id))) emailed = "user turned off email";
    else {
      const r = await sendEmail(u.email, title, {
        greeting: hi(u.name), heading: title, intro: body,
        cta: { label: `Open ${BRAND}`, url: SITE_URL },
        note: `This message was sent by the ${BRAND} team. You'll also find it in your notifications in the app.`,
      });
      emailed = r.ok ? "sent" : r.skipped ? "skipped" : r.error ?? "failed";
    }
  }
  return { id: u.id, title, pushed, emailed };
}

// Two categories, each with its own push + email toggle: notices use push_notifications/email_notifications,
// promos use promo_push/marketing_opt_in. A test send targets only the calling admin and skips the toggles.
async function broadcastAudience(p: Row, testUid?: string) {
  const type = p.type === "promo" ? "promo" : "notice";
  const audience = announceAudience(p.audience);
  const [users, subs, authList, cos, mems] = await Promise.all([
    q(admin.from("users").select("id, name, email, is_agent, email_notifications, push_notifications, marketing_opt_in, promo_push")),
    q(admin.from("push_subscriptions").select("user_id")),
    admin.auth.admin.listUsers({ perPage: 1000 }),
    q(admin.from("companies").select("id, owner_id, status")),
    q(admin.from("company_members").select("company_id, user_id, role").eq("status", "active")),
  ]) as [Row[], Row[], { data: { users: Row[] } }, Row[], Row[]];
  const liveCos = cos.filter((c) => c.status !== "rejected");
  const owners = new Set([...liveCos.map((c) => c.owner_id), ...mems.filter((m) => m.role === "admin").map((m) => m.user_id)]);
  const staff = new Set(mems.filter((m) => m.role === "cleaner").map((m) => m.user_id));
  for (const u of users) u.seg = owners.has(u.id) ? "owner" : staff.has(u.id) ? "staff" : u.is_agent ? "cleaner" : "customer";
  const coId = audience.startsWith("company:") ? audience.slice(8) : null;
  const coHeads = new Set(coId ? [...liveCos.filter((c) => c.id === coId).map((c) => c.owner_id),
    ...mems.filter((m) => m.company_id === coId && m.role === "admin").map((m) => m.user_id)] : []);
  const inAudience = (u: Row) => audience === "all" || (coId ? coHeads.has(u.id)
    : u.seg === ({ customers: "customer", cleaners: "cleaner", owners: "owner", staff: "staff" } as Row)[audience]);
  const now = Date.now();
  const banned = new Set((authList.data?.users ?? []).filter((a) => a.banned_until && new Date(a.banned_until).getTime() > now).map((a) => a.id));
  const hasPush = new Set(subs.map((s) => s.user_id));
  const promo = type === "promo";
  if (testUid) {
    const list = users.filter((u) => u.id === testUid);
    return { type, audience, list, hasPush, pushable: list.filter((u) => hasPush.has(u.id)), emailable: list.filter((u) => u.email) };
  }
  const list = users.filter((u) => !banned.has(u.id) && inAudience(u));
  const pushable = list.filter((u) => hasPush.has(u.id) && (promo ? u.promo_push !== false : u.push_notifications !== false));
  const emailable = list.filter((u) => u.email && (promo ? u.marketing_opt_in === true : u.email_notifications !== false));
  return { type, audience, list, hasPush, pushable, emailable };
}

// all | customers | cleaners (independent) | owners (company owners + admins) | staff (company cleaners) | company:<id> (its owner + admins)
function announceAudience(a: unknown): string {
  const s = String(a ?? "");
  if (["all", "customers", "cleaners", "owners", "staff"].includes(s)) return s;
  if (s.startsWith("company:") && isUuid(s.slice(8))) return s;
  return "all";
}

const segOf = (u: Row) => u.seg ?? (u.is_agent ? "cleaner" : "customer");
const segHome = (u: Row) => segOf(u) === "owner" ? "/business/jobs" : segOf(u) === "customer" ? "/" : "/agent/jobs";

function broadcastEmail(type: string, u: Row, subject: string, body: string, unsub?: string): EmailPayload {
  const seg = segOf(u);
  const promoCta = seg === "owner" ? { label: "Open your company", url: `${SITE_URL}/business/jobs` }
    : seg === "customer" ? { label: "Book a cleaner", url: `${SITE_URL}/book` }
    : { label: "Open Jobs", url: `${SITE_URL}/agent/jobs` };
  return {
    greeting: hi(u.name), heading: subject, intro: body,
    cta: type === "promo" ? promoCta : { label: `Open ${BRAND}`, url: SITE_URL },
    unsubscribeUrl: unsub,
  };
}

// Exact HTML the broadcast email would have, for the composer preview. Sample first name, dummy unsubscribe link.
function emailPreview(p: Row) {
  const type = p.type === "promo" ? "promo" : "notice";
  const title = String(p.title ?? "").trim().slice(0, 120);
  const body = String(p.body ?? "").trim().slice(0, 2000);
  const subject = String(p.emailSubject ?? "").trim().slice(0, 150) || title || "Email subject";
  const text = String(p.emailBody ?? "").trim().slice(0, 4000) || body || "Email body";
  const a = announceAudience(p.audience);
  const u = { name: "Maria", seg: a === "cleaners" ? "cleaner" : a === "staff" ? "staff" : a === "owners" || a.startsWith("company:") ? "owner" : "customer" };
  return { subject, html: renderHtml(broadcastEmail(type, u, subject, text, type === "promo" ? "#" : undefined)) };
}

async function broadcast(p: Row, dryRun: boolean, testUid?: string) {
  const a = await broadcastAudience(p, testUid);
  const ch = { inapp: !!p.inapp, push: !!p.push, email: !!p.email };
  const counts = { recipients: a.list.length, inapp: ch.inapp ? a.list.length : 0, push: ch.push ? a.pushable.length : 0, email: ch.email ? a.emailable.length : 0 };
  if (dryRun) return { ...counts, type: a.type, audience: a.audience };
  const title = String(p.title ?? "").trim().slice(0, 120);
  const body = String(p.body ?? "").trim().slice(0, 2000);
  if (!title || !body) throw new Error("Title and message are required");
  if (!ch.inapp && !ch.push && !ch.email) throw new Error("Pick at least one channel");
  const emailSubject = String(p.emailSubject ?? "").trim().slice(0, 150) || title;
  const emailBody = String(p.emailBody ?? "").trim().slice(0, 4000) || body;

  const notifId: Record<string, string> = {};
  if (ch.inapp && a.list.length) {
    const rows = a.list.map((u) => ({
      user_id: u.id, audience: segOf(u) === "owner" ? "business" : segOf(u) === "customer" ? "customer" : "agent",
      kind: "broadcast", title, body, read: false,
    }));
    for (let i = 0; i < rows.length; i += 500) {
      const ins: Row[] = await q(admin.from("notifications").insert(rows.slice(i, i + 500)).select("id, user_id"));
      for (const n of ins) notifId[n.user_id] = n.id;
    }
  }
  const inChunks = async (items: Row[], fn: (u: Row) => Promise<boolean>) => {
    const ok = new Set<string>();
    for (let i = 0; i < items.length; i += 10) {
      const chunk = items.slice(i, i + 10);
      const res = await Promise.all(chunk.map((u) => fn(u).catch(() => false)));
      chunk.forEach((u, j) => { if (res[j]) ok.add(u.id); });
    }
    return ok;
  };
  const pushOk = ch.push ? await inChunks(a.pushable, async (u) => (await pushToUser(u.id, title, body, segHome(u), false)) > 0) : new Set<string>();
  const emailOk = ch.email ? await inChunks(a.emailable, async (u) =>
    (await sendEmail(u.email, emailSubject, broadcastEmail(a.type, u, emailSubject, emailBody,
      a.type === "promo" ? await unsubscribeUrl(u.id) : undefined))).ok) : new Set<string>();

  const pushable = new Set(a.pushable.map((u) => u.id));
  const emailable = new Set(a.emailable.map((u) => u.id));
  const results = a.list.map((u) => ({
    user_id: u.id,
    notification_id: notifId[u.id] ?? null,
    inapp: ch.inapp,
    push: !ch.push ? null : pushOk.has(u.id) ? "sent" : pushable.has(u.id) ? "failed" : a.hasPush.has(u.id) ? "opted_out" : "no_device",
    email: !ch.email ? null : emailOk.has(u.id) ? "sent" : emailable.has(u.id) ? "failed" : u.email ? "opted_out" : "no_email",
  }));
  const email = ch.email && (emailSubject !== title || emailBody !== body) ? { email_subject: emailSubject, email_body: emailBody } : {};
  return { ...counts, type: a.type, audience: a.audience, title, body, ...email, channels: ch, pushed: pushOk.size, emailed: emailOk.size, results };
}

async function announcements() {
  const rows: Row[] = await q(admin.from("admin_actions").select("id, at, admin_uid, detail")
    .eq("action", "broadcast").order("at", { ascending: false }).limit(1000));
  const ids = rows.map((r) => r.id);
  const recips: Row[] = ids.length
    ? await q(admin.from("announcement_recipients").select("action_id, notification:notifications(read)").in("action_id", ids))
    : [];
  const stat: Record<string, { n: number; read: number }> = {};
  for (const r of recips) {
    const s = stat[r.action_id] ??= { n: 0, read: 0 };
    s.n++;
    if (r.notification?.read) s.read++;
  }
  const users = await userMap(rows.map((r) => r.admin_uid));
  return rows.map((r) => ({
    id: r.id, at: r.at, admin_uid: r.admin_uid, admin: users[r.admin_uid] ?? null, ...r.detail,
    logged: stat[r.id]?.n ?? 0, read: stat[r.id]?.read ?? 0,
  }));
}

async function announcement(p: Row) {
  const id = Number(p.id);
  if (!Number.isInteger(id)) throw new Error("Bad id");
  const row: Row = await q(admin.from("admin_actions").select("id, at, admin_uid, detail").eq("id", id).eq("action", "broadcast").single());
  const recipients: Row[] = await q(admin.from("announcement_recipients")
    .select("user_id, inapp, push, email, user:users(id, name, email, is_agent, account_no), notification:notifications(read)")
    .eq("action_id", id).limit(10000));
  const users = await userMap([row.admin_uid]);
  return {
    id: row.id, at: row.at, admin_uid: row.admin_uid, admin: users[row.admin_uid] ?? null, ...row.detail,
    recipients: recipients.map((r) => ({ ...r, read: r.notification ? !!r.notification.read : null, notification: undefined })),
  };
}

// ---------------------------------------------------------------------------
// Approximate city per public IP, cached in ip_geo; misses are looked up (bounded) via ipwho.is.
function isPublicIp(ip: string): boolean {
  if (!ip) return false;
  if (ip.includes(":")) return !/^(::1$|fc|fd|fe80)/i.test(ip);
  const [a, b] = ip.split(".").map(Number);
  return !(a === 10 || a === 127 || a === 0 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 169 && b === 254) || (a === 100 && b >= 64 && b <= 127));
}

async function geoFor(ips: string[]): Promise<Record<string, Row>> {
  const uniq = [...new Set(ips.filter((i) => typeof i === "string" && isPublicIp(i)))].slice(0, 50);
  if (!uniq.length) return {};
  const cached: Row[] = await q(admin.from("ip_geo").select("ip, city, region, country").in("ip", uniq));
  const out: Record<string, Row> = Object.fromEntries(cached.map((g) => [String(g.ip), g]));
  const missing = uniq.filter((i) => !out[i]).slice(0, 6);
  const found = await Promise.all(missing.map(async (ip) => {
    try {
      const r = await fetch(`https://ipwho.is/${ip}?fields=success,city,region,country`, { signal: AbortSignal.timeout(2500) });
      const g = await r.json();
      return g?.success ? { ip, city: g.city ?? null, region: g.region ?? null, country: g.country ?? null } : null;
    } catch { return null; }
  }));
  const rows = found.filter(Boolean) as Row[];
  if (rows.length) await admin.from("ip_geo").upsert(rows);
  for (const g of rows) out[g.ip] = g;
  return out;
}

// Stored evidence URLs are long-lived signed links; hand admins a fresh short one.
const EVIDENCE_RE = /\/storage\/v1\/object\/(?:sign|public)\/evidence\/([^?]+)/;
async function signEvidence(urls: unknown[]): Promise<string[]> {
  return Promise.all(urls.map(async (u) => {
    const m = typeof u === "string" ? u.match(EVIDENCE_RE) : null;
    if (!m) return String(u);
    const { data } = await admin.storage.from("evidence").createSignedUrl(decodeURIComponent(m[1]), 3600);
    return data?.signedUrl ?? String(u);
  }));
}

// Cleaner applications waiting on an admin (submitted, or sent back for changes).
async function applications(p: Row) {
  const status = p.status === "changes" ? ["changes"] : p.status === "all" ? ["review", "changes"] : ["review"];
  const users: Row[] = await q(admin.from("users")
    .select("id, name, email, phone, account_no, agent_profile, agent_status, agent_review_note, agent_approved_at, created_at")
    .eq("is_agent", true).in("agent_status", status).order("created_at", { ascending: true }).limit(200));
  const ids = users.map((u) => u.id);
  const [idvs, taxes] = ids.length ? await Promise.all([
    q(admin.from("identity_verifications").select("user_id, doc_type, doc_number, expiry, status, submitted_at, photos").in("user_id", ids)),
    q(admin.from("tax_details").select("*").in("user_id", ids)),
  ]) as Row[][] : [[], []];
  const idvOf = Object.fromEntries(idvs.map((v) => [v.user_id, v]));
  const taxOf = Object.fromEntries(taxes.map((t) => [t.user_id, t]));
  return Promise.all(users.map(async (u) => {
    const prof: Row = { ...(u.agent_profile ?? {}) };
    if (prof.photoUrl) prof.photoUrl = (await signEvidence([prof.photoUrl]))[0];
    const idv = idvOf[u.id] ? { ...idvOf[u.id] } : null;
    if (idv && Array.isArray(idv.photos)) idv.photos = await signEvidence(idv.photos);
    return { ...u, agent_profile: prof, idv, tax: taxOf[u.id] ?? null };
  }));
}

async function decideApplication(p: Row) {
  if (!isUuid(p.id)) throw new Error("bad id");
  const id = p.id as string;
  const decision = p.decision === "approve" ? "approve" : p.decision === "changes" ? "changes" : null;
  if (!decision) throw new Error("bad decision");
  const note = String(p.note ?? "").trim().slice(0, 600);
  const u: Row | null = await q(admin.from("users").select("id, is_agent, agent_approved_at").eq("id", id).maybeSingle());
  if (!u?.is_agent) throw new Error("Not a cleaner");
  if (decision === "approve") {
    const [tax, idv] = await Promise.all([
      q(admin.from("tax_details").select("user_id").eq("user_id", id).maybeSingle()),
      q(admin.from("identity_verifications").select("user_id").eq("user_id", id).maybeSingle()),
    ]) as (Row | null)[];
    if (!tax) throw new Error("Tax details missing");
    if (!idv) throw new Error("ID not submitted");
    const now = new Date().toISOString();
    await q(admin.from("identity_verifications").update({ status: "verified", updated_at: now }).eq("user_id", id));
    await q(admin.from("users").update({ agent_status: "approved", agent_review_note: null, agent_approved_at: u.agent_approved_at ?? now }).eq("id", id));
    await notify(id, "agent", "agent_approved", "You're approved", "Customers can now find and book you.");
  } else {
    if (!note) throw new Error("Add a note for the cleaner");
    await q(admin.from("users").update({ agent_status: "changes", agent_review_note: note }).eq("id", id));
    await notify(id, "agent", "agent_changes", "Changes requested", note, {}, false);
  }
  return { id, decision, note: note || null };
}

// ---- Companies (business accounts) ----------------------------------------
const COMPANY_STATUSES = ["setup", "review", "changes_requested", "approved", "suspended"];
const IBAN_RE = /^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/;

function ibanValid(raw: unknown): boolean {
  const s = String(raw ?? "").replace(/\s+/g, "").toUpperCase();
  if (!IBAN_RE.test(s)) return false;
  const r = s.slice(4) + s.slice(0, 4);
  let m = 0;
  for (const ch of r) {
    const v = ch >= "A" ? ch.charCodeAt(0) - 55 : Number(ch);
    m = (v >= 10 ? m * 100 + v : m * 10 + v) % 97;
  }
  return m === 1;
}

async function ownersOf(ids: string[]): Promise<Record<string, Row>> {
  if (!ids.length) return {};
  const rows: Row[] = await q(admin.from("users").select("id, name, email, phone, account_no").in("id", ids));
  return Object.fromEntries(rows.map((u) => [u.id, u]));
}

// Signed up as a business (users.business_customer) but never tapped "Get started", so no companies row yet.
async function businessSignups(): Promise<Row[]> {
  const users: Row[] = await q(admin.from("users")
    .select("id, name, email, phone, account_no, business_customer, created_at")
    .not("business_customer", "is", null).order("created_at", { ascending: true }).limit(500));
  if (!users.length) return [];
  const owned: Row[] = await q(admin.from("companies").select("owner_id").in("owner_id", users.map((u) => u.id)));
  const has = new Set(owned.map((c) => c.owner_id));
  return users.filter((u) => !has.has(u.id) && u.business_customer?.company_name).map((u) => ({
    id: u.id, signup: true, owner_id: u.id,
    display_name: u.business_customer.company_name, legal_name: u.business_customer.vat_no ? `VAT ${u.business_customer.vat_no}` : "",
    logo_url: null, cities: [], status: "signup", commission_override: null, created_at: u.created_at, approved_at: null,
    owner: { id: u.id, name: u.name, email: u.email, phone: u.phone, account_no: u.account_no }, activeStaff: 0,
  }));
}

async function companies(p: Row) {
  if (p.status === "signup") return businessSignups();
  const status = p.status === "all" ? null : COMPANY_STATUSES.includes(p.status) ? p.status : "review";
  let query = admin.from("companies")
    .select("id, owner_id, legal_name, display_name, reg_no, vat_no, logo_url, cities, status, commission_override, created_at, approved_at, verification_status:verification->>status")
    .order("created_at", { ascending: true }).limit(200);
  if (status) query = query.eq("status", status);
  const rows: Row[] = await q(query);
  const ids = rows.map((r) => r.id);
  const [owners, members, signups] = await Promise.all([
    ownersOf([...new Set(rows.map((r) => r.owner_id as string))]),
    ids.length ? q(admin.from("company_members").select("company_id").eq("status", "active").in("company_id", ids)) : [],
    status ? [] : businessSignups(),
  ]) as [Record<string, Row>, Row[], Row[]];
  return [...rows.map((r) => ({
    ...r, owner: owners[r.owner_id] ?? null,
    activeStaff: members.filter((m) => m.company_id === r.id).length,
  })), ...signups];
}

// Companies have no account number of their own: the business account number is the owner's.
const COMPANY_SUMMARY = "id, owner_id, legal_name, display_name, reg_no, vat_no, logo_url, cities, status, commission_override, created_at, approved_at";

async function companySummaries(ids: unknown[]): Promise<Record<string, Row>> {
  const uniqIds = [...new Set(ids.filter(isUuid))] as string[];
  if (!uniqIds.length) return {};
  const [rows, members]: Row[][] = await Promise.all([
    q(admin.from("companies").select(COMPANY_SUMMARY).in("id", uniqIds)),
    q(admin.from("company_members").select("company_id, status").in("company_id", uniqIds)),
  ]);
  const owners = await ownersOf(rows.map((r) => r.owner_id));
  return Object.fromEntries(rows.map((r) => [r.id, {
    ...r, owner: owners[r.owner_id] ?? null,
    activeStaff: members.filter((m) => m.company_id === r.id && m.status === "active").length,
  }]));
}

async function companyDetail(p: Row) {
  if (!isUuid(p.id)) throw new Error("bad id");
  const id = p.id as string;
  const c: Row | null = await q(admin.from("companies").select("*").eq("id", id).maybeSingle());
  if (!c) throw new Error("Company not found");
  const [members, invites, requests, jobs, bookings, payouts]: Row[][] = await Promise.all([
    q(admin.from("company_members").select("id, user_id, role, status, alerts_locked, rate_override, joined_at, removed_at").eq("company_id", id).order("joined_at")),
    q(admin.from("company_invites").select("id, email, first_name, last_name, phone, role, expires_at, accepted_at, revoked_at, created_at").eq("company_id", id).order("created_at", { ascending: false }).limit(100)),
    q(admin.from("schedule_requests").select("id, user_id, kind, payload, status, decided_by, decided_at, created_at").eq("company_id", id).order("created_at", { ascending: false }).limit(100)),
    q(admin.from("jobs").select("id, booking_id, cleaner_uid, customer_uid, customer_name, address, date, time, duration_hours, cleaner_pay, status").eq("company_id", id).order("date", { ascending: false }).limit(300)),
    q(admin.from("bookings").select("id, user_id, total, commission, cleaner_pay, cleaner_commission, tip, status, refund, payout_id").eq("company_id", id).limit(5000)),
    q(admin.from("payouts").select("*").eq("company_id", id).order("paid_at", { ascending: false }).limit(50)),
  ]);
  const memberIds = members.map((m) => m.user_id);
  const [owners, staffUsers, subs, people, idvs] = await Promise.all([
    ownersOf([c.owner_id]),
    memberIds.length ? q(admin.from("users").select("id, name, email, phone, account_no, is_agent, account_kind").in("id", memberIds)) : [],
    memberIds.length ? q(admin.from("push_subscriptions").select("user_id").in("user_id", memberIds)) : [],
    userMap([...jobs.map((j) => j.cleaner_uid), ...requests.map((r) => r.user_id), ...requests.map((r) => r.decided_by)]),
    memberIds.length ? q(admin.from("identity_verifications").select("user_id, doc_type, doc_number, expiry, photos, status, review_note, submitted_at, updated_at").in("user_id", memberIds)) : [],
  ]) as [Record<string, Row>, Row[], Row[], Record<string, Row>, Row[]];
  const staffById = Object.fromEntries(staffUsers.map((u) => [u.id, u]));
  const idvById: Record<string, Row> = {};
  for (const v of idvs) idvById[v.user_id] = { ...v, photos: await signEvidence(v.photos ?? []) };
  const done = bookings.filter((b) => b.status === "completed");
  const [insurance] = c.insurance_url ? await signEvidence([c.insurance_url]) : [null];
  return {
    ...c, insurance_url: insurance, owner: owners[c.owner_id] ?? null, agreement: await agreementOf(c.owner_id),
    members: members.map((m) => ({ ...m, user: staffById[m.user_id] ?? null, idv: idvById[m.user_id] ?? null, pushSubs: subs.filter((s) => s.user_id === m.user_id).length })),
    invites, requests, people,
    jobs: jobs.slice(0, 100),
    money: {
      bookings: bookings.length, completed: done.length,
      cancelled: bookings.filter((b) => b.status === "cancelled").length,
      gross: sum(done, "total"), income: income(done), tips: sum(done, "tip"), toCompany: toCleaner(done),
      refunded: sum(bookings.filter((b) => refundStatus(b) === "approved"), "total"),
      unpaid: round2(done.filter((b) => !b.payout_id && refundStatus(b) !== "approved").reduce((a, b) => a + payoutAmount(b), 0)),
      paidOut: round2(payouts.filter((x) => x.status === "paid").reduce((a, x) => a + Number(x.amount ?? 0), 0)),
    },
    payouts, taxMissing: companyTaxMissing(c),
  };
}

function companyMissing(c: Row): string | null {
  const pos = (n: unknown) => Number.isFinite(Number(n)) && Number(n) > 0;
  if (!String(c.legal_name ?? "").trim() || !String(c.display_name ?? "").trim()) return "Company details missing";
  if (!c.logo_url) return "Logo missing";
  if (!Array.isArray(c.cities) || !c.cities.length) return "Cities missing";
  if (!pos(c.rate_card?.weekday) || !pos(c.rate_card?.weekend)) return "Rate card missing";
  const cardPayout = c.payout?.type === "card" && !!c.payout?.card?.last4;
  if ((!cardPayout && !ibanValid(c.payout?.iban)) || !String(c.payout?.holder ?? "").trim()) return "Payout details missing";
  return null;
}

async function agreementOf(uid: string): Promise<Row | null> {
  return await q(admin.from("consents").select("version, accepted_at").eq("user_id", uid).eq("doc_id", "cleaner_agreement").maybeSingle());
}

async function decideCompany(p: Row) {
  if (!isUuid(p.id)) throw new Error("bad id");
  const id = p.id as string;
  const decision = p.decision === "approve" ? "approve" : p.decision === "changes" ? "changes" : null;
  if (!decision) throw new Error("bad decision");
  const note = String(p.note ?? "").trim().slice(0, 600);
  const c: Row | null = await q(admin.from("companies").select("*").eq("id", id).maybeSingle());
  if (!c) throw new Error("Company not found");
  if (c.status === "suspended") throw new Error("Company is suspended — unsuspend it instead");
  if (decision === "approve" && !["review", "changes_requested"].includes(c.status)) throw new Error("Company hasn't been submitted for review");
  if (decision === "changes" && c.status !== "review") throw new Error("Company isn't awaiting review");
  if (decision === "approve") {
    const missing = companyMissing(c);
    if (missing) throw new Error(missing);
    if (!await agreementOf(c.owner_id)) throw new Error("Owner hasn't accepted the Service Provider Agreement");
    const vs = c.verification?.status;
    if (vs !== "verified" && vs !== "manual") {
      throw new Error(vs === "mismatch" ? "Company details don't match the official registry"
        : "Registry check not passed — re-check or mark verified manually");
    }
    await q(admin.from("companies").update({
      status: "approved", review_note: null, approved_at: c.approved_at ?? new Date().toISOString(),
    }).eq("id", id));
    await notify(c.owner_id, "customer", "company_approved", "Your company is approved",
      "You can now switch to Business and start adding your team.");
  } else {
    if (!note) throw new Error("Add a note for the company");
    await q(admin.from("companies").update({ status: "changes_requested", review_note: note }).eq("id", id));
    await notify(c.owner_id, "customer", "company_changes", "Changes requested", note, {}, false);
  }
  return { id, name: c.display_name as string, decision, note: note || null };
}

async function recheckCompany(p: Row) {
  if (!isUuid(p.id)) throw new Error("bad id");
  const c: Row | null = await q(admin.from("companies").select("id, display_name, legal_name, reg_no, vat_no").eq("id", p.id).maybeSingle());
  if (!c) throw new Error("Company not found");
  const v = await verifyCompany(c as { legal_name: string | null; display_name: string | null; reg_no: string | null; vat_no: string | null });
  await q(admin.from("companies").update({ verification: v }).eq("id", p.id));
  return { id: c.id as string, name: c.display_name as string, verification: v };
}

async function setCompanyVerified(p: Row, uid: string) {
  if (!isUuid(p.id)) throw new Error("bad id");
  const note = String(p.note ?? "").trim().slice(0, 600);
  if (!note) throw new Error("Add a note on how you verified it");
  const c: Row | null = await q(admin.from("companies").select("id, display_name, verification").eq("id", p.id).maybeSingle());
  if (!c) throw new Error("Company not found");
  const prev = c.verification ?? {};
  const v = { ...prev, status: "manual", checked_at: new Date().toISOString(), by: uid, note,
    issues: prev.issues ?? [], warnings: prev.warnings ?? [] };
  await q(admin.from("companies").update({ verification: v }).eq("id", p.id));
  return { id: c.id as string, name: c.display_name as string, verification: v, from: prev.status ?? null, note };
}

async function setCompanyCommission(p: Row) {
  if (!isUuid(p.id)) throw new Error("bad id");
  const v = p.value === null || p.value === "" || p.value === undefined ? null : Number(p.value);
  if (v !== null && !(Number.isFinite(v) && v >= 0 && v <= 1)) throw new Error("Commission must be between 0% and 100%");
  const c: Row | null = await q(admin.from("companies").select("id, display_name, commission_override").eq("id", p.id).maybeSingle());
  if (!c) throw new Error("Company not found");
  await q(admin.from("companies").update({ commission_override: v }).eq("id", p.id));
  return { id: c.id as string, name: c.display_name as string, from: c.commission_override, to: v };
}

async function setCompanySuspended(p: Row) {
  if (!isUuid(p.id)) throw new Error("bad id");
  const on = p.suspended === true;
  const reason = String(p.reason ?? "").trim().slice(0, 600);
  const c: Row | null = await q(admin.from("companies").select("id, owner_id, display_name, status, approved_at").eq("id", p.id).maybeSingle());
  if (!c) throw new Error("Company not found");
  if (!on && c.status !== "suspended") throw new Error("Company isn't suspended");
  if (on) {
    if (!reason) throw new Error("Add a reason");
    await q(admin.from("companies").update({ status: "suspended", review_note: reason }).eq("id", p.id));
    await notify(c.owner_id, "customer", "company_suspended", "Company suspended", reason, {}, false);
  } else {
    await q(admin.from("companies").update({ status: c.approved_at ? "approved" : "review", review_note: null }).eq("id", p.id));
    await notify(c.owner_id, "customer", "company_unsuspended", "Your company is active again",
      "Your team is visible to customers again.");
  }
  return { id: c.id as string, name: c.display_name as string, suspended: on, reason: reason || null };
}

async function removeCompanyMember(p: Row) {
  if (!isUuid(p.companyId) || !isUuid(p.userId)) throw new Error("bad id");
  const c: Row | null = await q(admin.from("companies").select("id, owner_id, display_name").eq("id", p.companyId).maybeSingle());
  if (!c) throw new Error("Company not found");
  if (c.owner_id === p.userId) throw new Error("Can't remove the owner");
  const m: Row | null = await q(admin.from("company_members").select("id, role")
    .eq("company_id", p.companyId).eq("user_id", p.userId).eq("status", "active").maybeSingle());
  if (!m) throw new Error("Not an active member");
  const { count } = await admin.from("jobs").select("id", { count: "exact", head: true })
    .eq("cleaner_uid", p.userId).in("status", ["pending", "approved", "modified"]).gte("date", nicosiaDate(0));
  if (count) throw new Error(`Move their ${count} upcoming job${count === 1 ? "" : "s"} to someone else first`);
  await q(admin.from("company_members").update({ status: "removed", removed_at: new Date().toISOString() })
    .eq("company_id", p.companyId).eq("user_id", p.userId));
  await q(admin.from("users").update({ is_agent: false }).eq("id", p.userId));
  await admin.from("push_subscriptions").delete().eq("user_id", p.userId);
  await admin.auth.admin.updateUserById(p.userId as string, { ban_duration: "876000h" });
  return { id: c.id as string, name: c.display_name as string, user: p.userId as string, role: m.role as string };
}

async function setStaffIdCheck(p: Row) {
  if (!isUuid(p.companyId) || !isUuid(p.userId)) throw new Error("bad id");
  const decision = p.decision === "verified" ? "verified" : p.decision === "rejected" ? "rejected" : p.decision === "clear" ? "clear" : null;
  if (!decision) throw new Error("bad decision");
  const note = String(p.note ?? "").trim().slice(0, 600);
  if (decision === "rejected" && !note) throw new Error("Add a reason");
  const c: Row | null = await q(admin.from("companies").select("id, owner_id, display_name").eq("id", p.companyId).maybeSingle());
  if (!c) throw new Error("Company not found");
  const m: Row | null = await q(admin.from("company_members").select("id")
    .eq("company_id", p.companyId).eq("user_id", p.userId).eq("status", "active").maybeSingle());
  if (!m) throw new Error("Not an active member");
  const prev: Row | null = await q(admin.from("identity_verifications").select("status").eq("user_id", p.userId).maybeSingle());
  const now = new Date().toISOString();
  if (decision === "clear") {
    if (prev?.status !== "rejected") throw new Error("Staff member isn't blocked");
    await q(admin.from("identity_verifications").update({ status: "submitted", review_note: note || null, updated_at: now }).eq("user_id", p.userId));
  } else {
    await q(admin.from("identity_verifications").upsert({
      user_id: p.userId, status: decision, review_note: note || null, updated_at: now,
      ...(prev ? {} : { doc_type: "company_vouched", photos: [], submitted_at: now }),
    }));
  }
  const staff: Row | null = await q(admin.from("users").select("name").eq("id", p.userId).maybeSingle());
  if (decision === "rejected") {
    await notify(p.userId as string, "agent", "staff_id_blocked", "ID check failed",
      `You can't take bookings until your ID is sorted. ${note}`, {}, false);
    await notify(c.owner_id, "customer", "staff_id_blocked", "Team member blocked",
      `${staff?.name ?? "A team member"} failed the ID check and can't take bookings. ${note}`, {}, false);
  } else if (decision === "clear" || prev?.status === "rejected") {
    await notify(p.userId as string, "agent", "staff_id_cleared", "You can take bookings again",
      "Your ID check is sorted.");
    await notify(c.owner_id, "customer", "staff_id_cleared", "Team member unblocked",
      `${staff?.name ?? "A team member"} can take bookings again.`, {}, false);
  }
  return { id: c.id as string, name: c.display_name as string, user: p.userId as string, from: prev?.status ?? null, to: decision === "clear" ? "submitted" : decision, note: note || null };
}

async function revokeCompanyInvite(p: Row) {
  if (!isUuid(p.inviteId)) throw new Error("bad id");
  const i: Row | null = await q(admin.from("company_invites").select("id, company_id, email, accepted_at, revoked_at")
    .eq("id", p.inviteId).maybeSingle());
  if (!i) throw new Error("Invite not found");
  if (i.accepted_at) throw new Error("Invite already accepted");
  if (i.revoked_at) throw new Error("Invite already revoked");
  await q(admin.from("company_invites").update({ revoked_at: new Date().toISOString() }).eq("id", p.inviteId));
  return { id: i.company_id as string, invite: i.id as string, email: i.email as string };
}

async function userDetail(p: Row) {
  if (!isUuid(p.id)) throw new Error("bad id");
  const id = p.id as string;
  const profile: Row | null = await q(admin.from("users").select("*").eq("id", id).maybeSingle());
  if (!profile) return { profile: null };
  delete profile.email_verify_token;
  const [addresses, memberships, bookings, jobs, ratedAsCustomer, verification, billing, subs, audit, passkeys, reviewsReceived, reviewsGiven, sessions, authUser] = await Promise.all([
    q(admin.from("addresses").select("id, nickname, address, property_type, apartment_number, floor, bedrooms, bathrooms, kitchens, common_rooms, auto_dispatch, share_code, created_at").eq("user_id", id).order("created_at")),
    q(admin.from("property_members").select("id, address_id, role, created_at").eq("user_id", id)),
    q(admin.from("bookings").select("id, cleaner_id, cleaner_name, address_nickname, address, date, time, duration_hours, rate_per_hour, total, commission, cleaner_pay, tip, status, payment_method, urgent, recurring, refund, rating, review_text, cancelled_by, cancelled_at, confirmed_at, created_at, job_id, company_id").eq("user_id", id).order("date", { ascending: false }).limit(300)),
    q(admin.from("jobs").select("id, booking_id, customer_uid, customer_name, address, date, time, duration_hours, cleaner_pay, status, agent_rating_of_customer, agent_rating_note, cancelled_at, cleaner_cancelled_at, modified_at, created_at, company_id").eq("cleaner_uid", id).order("date", { ascending: false }).limit(300)),
    q(admin.from("jobs").select("id, booking_id, cleaner_uid, date, agent_rating_of_customer, agent_rating_note").eq("customer_uid", id).not("agent_rating_of_customer", "is", null)),
    q(admin.from("identity_verifications").select("doc_type, doc_number, expiry, status, submitted_at, updated_at, photos").eq("user_id", id).maybeSingle()),
    q(admin.from("billing_events").select("*").eq("user_id", id).order("created_at", { ascending: false }).limit(100)),
    q(admin.from("push_subscriptions").select("endpoint, created_at").eq("user_id", id)),
    q(hideNoise(admin.from("audit_log").select("*").or(`actor_uid.eq.${id},entity_id.eq.${id}`)).order("id", { ascending: false }).limit(300)),
    q(admin.from("webauthn_credentials").select("id, device_label, created_at, last_used_at").eq("user_id", id)),
    q(admin.from("reviews").select("id, author_id, author, rating, text, date, created_at").eq("cleaner_id", id).order("created_at", { ascending: false })),
    q(admin.from("reviews").select("id, cleaner_id, rating, text, date, created_at").eq("author_id", id).order("created_at", { ascending: false })),
    q(admin.rpc("admin_user_sessions", { uid: id })),
    admin.auth.admin.getUserById(id).then((r) => r.data?.user ?? null, () => null),
  ]) as Row[];
  const refCols = "id, name, email, is_agent, account_no, referral_code, created_at";
  const [isAdm, referrer, referrals, member, owned, invites] = await Promise.all([
    q(admin.from("admins").select("user_id").eq("user_id", id).maybeSingle()),
    profile.referred_by_code ? q(admin.from("users").select(refCols).eq("referral_code", String(profile.referred_by_code).toUpperCase()).limit(1).maybeSingle()) : null,
    profile.referral_code ? q(admin.from("users").select(refCols).eq("referred_by_code", String(profile.referral_code).toUpperCase()).order("created_at", { ascending: false })) : [],
    q(admin.from("company_members").select("id, company_id, role, status, alerts_locked, rate_override, joined_at, removed_at").eq("user_id", id).maybeSingle()),
    q(admin.from("companies").select("id").eq("owner_id", id).maybeSingle()),
    profile.email ? q(admin.from("company_invites").select("id, company_id, role, expires_at, created_at").ilike("email", String(profile.email)).is("accepted_at", null).is("revoked_at", null).gt("expires_at", new Date().toISOString())) : [],
  ]) as [Row | null, Row | null, Row[], Row | null, Row | null, Row[]];
  const cos = await companySummaries([member?.company_id, owned?.id, ...invites.map((i) => i.company_id)]);
  const business = {
    kind: profile.account_kind ?? "customer",
    customer: profile.business_customer ?? null,
    membership: member ? { ...member, company: cos[member.company_id] ?? null } : null,
    owned: owned ? cos[owned.id] ?? null : null,
    invites: invites.map((i) => ({ ...i, company: cos[i.company_id] ?? null })),
  };

  const memberAddrIds = (memberships as Row[]).map((m) => m.address_id).filter(isUuid);
  const jobBookingIds = (jobs as Row[]).map((j) => j.booking_id).filter(isUuid);
  const [shared, jobBookings] = await Promise.all([
    memberAddrIds.length ? q(admin.from("addresses").select("id, user_id, nickname, address").in("id", memberAddrIds)) : [],
    jobBookingIds.length ? q(admin.from("bookings").select("id, user_id, total, commission, tip, rating, review_text, refund, status, cancelled_by").in("id", jobBookingIds)) : [],
  ]) as Row[][];
  const jbById = Object.fromEntries(jobBookings.map((b) => [b.id, b]));
  const jobsOut = (jobs as Row[]).map((j) => ({ ...j, booking: j.booking_id ? jbById[j.booking_id] ?? null : null }));

  const people = await userMap([
    ...(bookings as Row[]).map((b) => b.cleaner_id), ...(jobs as Row[]).map((j) => j.customer_uid),
    ...(reviewsReceived as Row[]).map((r) => r.author_id), ...(reviewsGiven as Row[]).map((r) => r.cleaner_id),
    ...(ratedAsCustomer as Row[]).map((r) => r.cleaner_uid), ...(audit as Row[]).map((r) => r.actor_uid),
  ]);
  const geo = await geoFor([...(audit as Row[]).map((r) => r.ip), ...((sessions as Row[]) ?? []).map((s) => s.ip)].map((i) => (i ? String(i) : "")));

  const bs = bookings as Row[], done = bs.filter((b) => b.status === "completed");
  const jobsDone = jobsOut.filter((j) => j.status === "completed");
  const custRatings = (ratedAsCustomer as Row[]).map((r) => Number(r.agent_rating_of_customer)).filter((n) => n > 0);
  const money = {
    customer: {
      spent: sum(done, "total"), completed: done.length,
      cancelled: bs.filter((b) => b.status === "cancelled").length,
      refunded: sum(bs.filter((b) => refundStatus(b) === "approved"), "total"),
      tipsGiven: sum(done, "tip"), commission: sum(done, "commission"),
    },
    cleaner: {
      earned: sum(jobsDone, "cleaner_pay"), completed: jobsDone.length,
      tipsReceived: round2(jobsDone.reduce((a, j) => a + Number(j.booking?.tip ?? 0), 0)),
      commission: round2(jobsDone.reduce((a, j) => a + Number(j.booking?.commission ?? 0), 0)),
      cancelledByCleaner: jobsOut.filter((j) => j.cleaner_cancelled_at).length,
    },
  };

  return {
    profile, addresses, shared, memberships, bookings, jobs: jobsOut, billing, passkeys, people, geo, money, referrer, referrals, business,
    ratings: {
      asCleaner: { avg: Number(profile.customer_rating ?? 0), count: Number(profile.customer_reviews_count ?? 0) },
      asCustomer: { avg: custRatings.length ? round2(custRatings.reduce((a, n) => a + n, 0) / custRatings.length) : 0, count: custRatings.length },
    },
    reviewsReceived, reviewsGiven, ratedAsCustomer,
    verification: verification ? { ...verification, photos: await signEvidence(Array.isArray(verification.photos) ? verification.photos : []) } : null,
    pushSubs: (subs as Row[]).map((s) => ({ host: (() => { try { return new URL(s.endpoint).host; } catch { return "?"; } })(), created_at: s.created_at })),
    sessions: sessions ?? [],
    lastSignIn: authUser?.last_sign_in_at ?? null,
    isAdmin: !!isAdm,
    auth: authUser ? {
      providers: authUser.app_metadata?.providers ?? (authUser.identities ?? []).map((i: Row) => i.provider),
      emailConfirmedAt: authUser.email_confirmed_at ?? null,
      createdAt: authUser.created_at ?? null,
      lastSignIn: authUser.last_sign_in_at ?? null,
      recoverySentAt: authUser.recovery_sent_at ?? null,
      suspended: !!authUser.banned_until && new Date(authUser.banned_until).getTime() > Date.now(),
      suspendedReason: authUser.app_metadata?.suspended_reason ?? null,
      suspendedAt: authUser.app_metadata?.suspended_at ?? null,
    } : null,
    audit: (audit as Row[]).map((r) => ({ ...r, actor: r.actor_uid ? people[r.actor_uid] ?? null : null })),
  };
}

// ---------------------------------------------------------------------------
async function auditFeed(p: Row) {
  const page = Math.max(0, Number(p.page ?? 0)), size = Math.min(500, Math.max(1, Number(p.pageSize ?? 100)));
  let query = admin.from("audit_log").select("*", { count: "exact" });
  if (p.entityType) query = query.eq("entity_type", String(p.entityType));
  if (p.op) query = query.eq("action", String(p.op));
  if (isUuid(p.actor)) query = query.eq("actor_uid", p.actor);
  if (isUuid(p.entityId)) query = query.eq("entity_id", p.entityId);
  if (p.from) query = query.gte("at", String(p.from));
  if (p.to) query = query.lt("at", String(p.to));
  if (p.hideNoise) query = hideNoise(query);
  const { data, error, count } = await query.order("id", { ascending: false }).range(page * size, page * size + size - 1);
  if (error) throw new Error(error.message);
  return { total: count ?? 0, page, pageSize: size, rows: await withActors(data as Row[]) };
}

// ---------------------------------------------------------------------------
// Global search: account no, phone, email, name, any id (full or the 8-char prefix shown in the UI),
// Stripe refs, referral/share codes, Beds24 booking id, address text.
type Hit = { kind: string; id: string; label: string; sub?: string; link: string };

function uuidRange(prefix: string): [string, string] | null {
  const hex = prefix.toLowerCase().replace(/-/g, "");
  if (hex.length < 4 || hex.length > 32 || !/^[0-9a-f]+$/.test(hex)) return null;
  const fmt = (h: string) => `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
  return [fmt(hex.padEnd(32, "0")), fmt(hex.padEnd(32, "f"))];
}

async function search(p: Row) {
  const raw = String(p.q ?? "").trim().replace(/^#/, "");
  const s = cleanSearch(raw);
  if (!s) return { hits: [] };
  const like = `%${s}%`;
  const range = uuidRange(s);
  const digits = /^\d+$/.test(s) ? s : null;
  const byRange = (table: string, cols: string, col = "id") =>
    range ? q(admin.from(table).select(cols).gte(col, range[0]).lte(col, range[1]).limit(20)) : Promise.resolve([]);

  const userCols = "id, name, email, phone, account_no, is_agent, account_kind";
  const companyCols = "id, owner_id, display_name, legal_name, reg_no, vat_no, status";
  const bookingCols = "id, user_id, date, time, status, total, address_nickname, cleaner_name";
  const userOrs = [`name.ilike.${like}`, `email.ilike.${like}`, `phone.ilike.${like}`, `referral_code.ilike.${like}`,
    `stripe_customer_id.ilike.${like}`, `stripe_subscription_id.ilike.${like}`];
  if (digits && digits.length <= 15) userOrs.push(`account_no.eq.${digits}`);

  const [users, usersById, bookingsById, bookingsBySeries, bookingsByText, jobsById, jobsByPhone, billing, addrs, addrsById, ext, reports] = await Promise.all([
    q(admin.from("users").select(userCols).or(userOrs.join(",")).limit(20)),
    byRange("users", userCols),
    byRange("bookings", bookingCols),
    byRange("bookings", bookingCols, "series_id"),
    q(admin.from("bookings").select(bookingCols).or(`address.ilike.${like},address_nickname.ilike.${like},cleaner_name.ilike.${like}`).order("date", { ascending: false }).limit(15)),
    byRange("jobs", "id, booking_id, cleaner_uid, customer_name, date, time, status"),
    digits ? q(admin.from("jobs").select("id, booking_id, cleaner_uid, customer_name, date, time, status").ilike("customer_phone", like).limit(10)) : Promise.resolve([]),
    q(admin.from("billing_events").select("id, user_id, kind, amount, stripe_ref, created_at").ilike("stripe_ref", like).limit(20)),
    q(admin.from("addresses").select("id, user_id, nickname, address").ilike("share_code", like).limit(10)),
    byRange("addresses", "id, user_id, nickname, address"),
    digits && digits.length <= 15
      ? q(admin.from("external_bookings").select("id, user_id, beds24_booking_id").eq("beds24_booking_id", digits).limit(10))
      : byRange("external_bookings", "id, user_id, beds24_booking_id"),
    byRange("user_reports", "id, reporter_id, reported_id, reason, status, created_at"),
  ]) as Row[][];
  const userIds = [...users, ...usersById].map((u) => u.id);
  const [companiesByText, companiesById, companiesByOwner] = await Promise.all([
    q(admin.from("companies").select(companyCols).or(`display_name.ilike.${like},legal_name.ilike.${like},reg_no.ilike.${like},vat_no.ilike.${like}`).limit(15)),
    byRange("companies", companyCols),
    userIds.length ? q(admin.from("companies").select(companyCols).in("owner_id", userIds)) : [],
  ]) as Row[][];
  const companyRows = [...companiesByText, ...companiesById, ...companiesByOwner];
  const staffRows: Row[] = userIds.length ? await q(admin.from("company_members").select("user_id, company_id, role, status").in("user_id", userIds)) : [];
  const staffCos = await companySummaries(staffRows.map((m) => m.company_id));

  const extIds = ext.map((e) => e.id);
  const extBookings: Row[] = extIds.length ? await q(admin.from("bookings").select("id, external_booking_id").in("external_booking_id", extIds)) : [];
  const names = await userMap([...bookingsById, ...bookingsBySeries, ...bookingsByText].map((b) => b.user_id)
    .concat(billing.map((b) => b.user_id), addrs.map((a) => a.user_id), addrsById.map((a) => a.user_id), ext.map((e) => e.user_id),
      reports.flatMap((r) => [r.reporter_id, r.reported_id]), companyRows.map((c) => c.owner_id)));
  const who = (uid: string) => names[uid]?.name || names[uid]?.email || uid?.slice(0, 8);

  const hits: Hit[] = [];
  for (const c of companyRows) {
    const o = names[c.owner_id];
    hits.push({ kind: "Business", id: c.id, label: c.display_name || c.legal_name || "Unnamed company", sub: `#${o?.account_no ?? "?"} · ${c.status} · owner ${who(c.owner_id)}${c.vat_no ? ` · VAT ${c.vat_no}` : ""}`, link: `/companies/${c.id}` });
  }
  for (const u of [...users, ...usersById]) {
    const m = staffRows.find((x) => x.user_id === u.id);
    const co = m ? staffCos[m.company_id] : null;
    const kind = m && m.status === "active" ? (m.role === "admin" ? "Company admin" : "Staff") : u.is_agent ? "Cleaner" : "Customer";
    const at = co ? ` · ${co.display_name || co.legal_name}${m?.status === "removed" ? " (left)" : ""}` : "";
    hits.push({ kind, id: u.id, label: u.name || u.email, sub: `#${u.account_no ?? "?"} · ${u.email ?? ""} · ${u.phone ?? ""}${at}`, link: `/users/${u.id}` });
  }
  for (const b of [...bookingsById, ...bookingsBySeries, ...bookingsByText]) {
    hits.push({ kind: "Booking", id: b.id, label: `${b.address_nickname ?? "Booking"} · ${b.date} ${String(b.time ?? "").slice(0, 5)}`, sub: `${b.status} · €${b.total ?? 0} · ${who(b.user_id)} → ${b.cleaner_name ?? "?"}`, link: `/users/${b.user_id}?tab=orders&order=${b.id}` });
  }
  for (const j of [...jobsById, ...jobsByPhone]) {
    hits.push({ kind: "Job", id: j.id, label: `${j.customer_name ?? "Job"} · ${j.date} ${String(j.time ?? "").slice(0, 5)}`, sub: j.status, link: j.cleaner_uid ? `/users/${j.cleaner_uid}?tab=jobs&order=${j.booking_id ?? ""}` : `/bookings/${j.booking_id}` });
  }
  for (const e of billing) {
    hits.push({ kind: "Payment", id: e.id, label: `${e.kind} · €${e.amount ?? 0}`, sub: `${e.stripe_ref} · ${who(e.user_id)}`, link: `/users/${e.user_id}?tab=money` });
  }
  for (const a of [...addrs, ...addrsById]) {
    hits.push({ kind: "Property", id: a.id, label: a.nickname || a.address, sub: `${a.address} · ${who(a.user_id)}`, link: `/users/${a.user_id}?tab=properties` });
  }
  for (const e of ext) {
    const b = extBookings.find((x) => x.external_booking_id === e.id);
    hits.push({ kind: "Beds24 booking", id: e.id, label: `Beds24 #${e.beds24_booking_id}`, sub: who(e.user_id), link: b ? `/users/${e.user_id}?tab=orders&order=${b.id}` : `/users/${e.user_id}?tab=properties` });
  }
  for (const r of reports) {
    hits.push({ kind: "Report", id: r.id, label: `Report · ${r.reason}`, sub: `${r.status} · ${who(r.reporter_id)} → ${who(r.reported_id)}`, link: `/reports?id=${r.id}` });
  }
  const seen = new Set<string>();
  return { hits: hits.filter((h) => !seen.has(h.kind + h.id) && seen.add(h.kind + h.id)) };
}

// ---------------------------------------------------------------------------
// Fee settings. Customer service-fee tiers (rate / threshold of known tiers),
// cleaner commission and Pro service-fee cap. Any tier or cleaner rate > 0
// switches paid mode on (enforce_booking_price + the app read this row).
async function getSettings() {
  return await q(admin.from("platform_settings").select("*").eq("id", 1).single());
}

async function saveSettings(p: Row, uid: string) {
  const cur = await getSettings();
  const edits: Row = p.tiers ?? {};
  const tiers: Row = {};
  let anyPaid = false;
  for (const kind of Object.keys(cur.commission_tiers)) {
    tiers[kind] = (cur.commission_tiers[kind] as Row[]).map((t) => {
      const e = edits[t.id] ?? {};
      const rate = e.rate === undefined ? Number(t.rate) : Number(e.rate);
      if (!Number.isFinite(rate) || rate < 0 || rate > 0.5) throw new Error(`${t.label}: rate must be 0–50%`);
      let hours = Number(t.minMonthlyHours);
      if (hours > 0 && e.minMonthlyHours !== undefined) {
        hours = Number(e.minMonthlyHours);
        if (!Number.isFinite(hours) || hours < 1 || hours > 744) throw new Error(`${t.label}: hours must be 1–744`);
      }
      if (rate > 0) anyPaid = true;
      return { ...t, rate: Math.round(rate * 10000) / 10000, minMonthlyHours: hours };
    });
  }
  const pct = (v: unknown, fallback: unknown, label: string) => {
    const n = v === undefined ? Number(fallback) || 0 : Number(v);
    if (!Number.isFinite(n) || n < 0 || n > 0.5) throw new Error(`${label} must be 0–50%`);
    return Math.round(n * 10000) / 10000;
  };
  const cleanerRate = pct(p.cleanerCommissionRate, cur.cleaner_commission_rate, "Cleaner commission");
  const proRate = pct(p.proServiceFeeRate, cur.pro_service_fee_rate, "Pro service fee");
  if (cleanerRate > 0) anyPaid = true;
  const price = p.propertyPriceEur === undefined ? Number(cur.property_price_eur ?? 14.99) : Number(p.propertyPriceEur);
  if (!Number.isFinite(price) || price < 0 || price > 999) throw new Error("Property price must be €0–999");
  const perks: Row = cur.rewards?.cleanerPerks ?? {};
  const perkPct = (v: unknown, fallback: number, max: number, label: string) => {
    const n = v === undefined ? fallback : Number(v);
    if (!Number.isFinite(n) || n < 0 || n > max) throw new Error(`${label} must be 0–${max * 100}%`);
    return Math.round(n * 10000) / 10000;
  };
  const rewards = {
    ...(cur.rewards ?? {}),
    cleanerPerks: {
      ...perks,
      expertReferrerShare: perkPct(p.cleanerPerks?.expertReferrerShare, Number(perks.expertReferrerShare ?? 0.035), 0.2, "Expert invite bonus"),
      royalCommissionCut: perkPct(p.cleanerPerks?.royalCommissionCut, Number(perks.royalCommissionCut ?? 0.01), 0.1, "Royal fee cut"),
    },
  };
  return await q(admin.from("platform_settings")
    .update({
      commission_tiers: tiers, cleaner_commission_rate: cleanerRate, pro_service_fee_rate: proRate,
      property_price_eur: Math.round(price * 100) / 100, rewards,
      monetisation_enabled: anyPaid, updated_at: new Date().toISOString(), updated_by: uid,
    })
    .eq("id", 1).select("*").single());
}

// Promotional fees (fee_promos). audience customers = service fee, cleaners =
// cleaner commission. Window = date the booking is MADE; the winning promo is
// frozen on the booking, so edits only affect new ones.
async function promos() {
  const rows: Row[] = await q(admin.from("fee_promos").select("*").order("starts_on", { ascending: false }));
  const ids = rows.map((r) => r.id);
  const [used, usedC]: Row[][] = ids.length
    ? await Promise.all([
      q(admin.from("bookings").select("promo_id").in("promo_id", ids)),
      q(admin.from("bookings").select("cleaner_promo_id").in("cleaner_promo_id", ids)),
    ])
    : [[], []];
  const today = nicosiaDate(0);
  return {
    today,
    promos: rows.map((r) => ({
      ...r,
      bookings: r.audience !== "customers"
        ? usedC.filter((u) => u.cleaner_promo_id === r.id).length
        : used.filter((u) => u.promo_id === r.id).length,
      state: r.ends_on < today ? "ended" : r.starts_on > today ? "upcoming" : "active",
    })),
  };
}

function promoDay(iso: string): string {
  const d = new Date(`${iso}T12:00:00Z`);
  const sameYear = iso.slice(0, 4) === nicosiaDate(0).slice(0, 4);
  return d.toLocaleDateString("en-GB", { day: "numeric", month: "short", ...(sameYear ? {} : { year: "numeric" }), timeZone: "UTC" });
}

function promoDraft(p: Row): Row {
  const from = promoDay(p.starts_on), to = promoDay(p.ends_on);
  const pct = `${+(Number(p.rate) * 100).toFixed(2)}%`;
  const zero = Number(p.rate) === 0;
  if (p.audience === "business" || String(p.audience).startsWith("company:")) {
    return {
      audience: p.audience === "business" ? "owners" : p.audience,
      title: `${p.label}: ${zero ? "zero commission" : `${pct} commission`} for your company`,
      body: `For every job your team is booked for between ${from} and ${to}, ${zero ? "your company keeps the full rate with no commission" : `our commission drops to just ${pct}`}. The rate is locked in when the job is booked.`,
    };
  }
  if (p.audience === "cleaners") {
    return {
      audience: "cleaners",
      title: `${p.label}: ${zero ? "zero commission" : `${pct} commission`}`,
      body: `For every job booked between ${from} and ${to}, ${zero ? "you keep your full rate with no commission" : `our commission drops to just ${pct}`}. The rate is locked in when the job is booked, so more of every cleaning goes to you.`,
    };
  }
  return {
    audience: "customers",
    title: `${p.label}: ${zero ? "no service fee" : `${pct} service fee`}`,
    body: `Book a cleaning between ${from} and ${to} and pay ${zero ? "no service fee at all" : `a service fee of just ${pct}`}. The lower fee is locked in the moment you book.`,
  };
}

// Announcement drafts (announcement_drafts). Never sent automatically.
async function drafts() {
  return await q(admin.from("announcement_drafts").select("*, promo:fee_promos(label, starts_on, ends_on, audience)").order("created_at", { ascending: false }));
}

function draftRow(p: Row): Row {
  return {
    type: p.type === "promo" ? "promo" : "notice",
    audience: announceAudience(p.audience),
    title: String(p.title ?? "").trim().slice(0, 120),
    body: String(p.body ?? "").trim().slice(0, 2000),
    email_subject: String(p.emailSubject ?? "").trim().slice(0, 150) || null,
    email_body: String(p.emailBody ?? "").trim().slice(0, 4000) || null,
  };
}

async function saveDraft(p: Row, uid: string) {
  const row = { ...draftRow(p), updated_at: new Date().toISOString() };
  if (!row.title && !row.body) throw new Error("Draft is empty");
  if (p.id) return await q(admin.from("announcement_drafts").update(row).eq("id", p.id).select("*").single());
  return await q(admin.from("announcement_drafts").insert({ ...row, created_by: uid }).select("*").single());
}

async function deleteDraft(p: Row) {
  const row = await q(admin.from("announcement_drafts").select("*").eq("id", p.id).single());
  await q(admin.from("announcement_drafts").delete().eq("id", p.id));
  return row;
}

function promoRow(p: Row): Row {
  const label = String(p.label ?? "").trim();
  if (!label || label.length > 60) throw new Error("Name is required (max 60 characters)");
  const iso = /^\d{4}-\d{2}-\d{2}$/;
  if (!iso.test(p.startsOn ?? "") || !iso.test(p.endsOn ?? "")) throw new Error("Start and end dates are required");
  if (p.endsOn < p.startsOn) throw new Error("End date is before the start date");
  const rate = Number(p.rate);
  if (!Number.isFinite(rate) || rate < 0 || rate > 0.5) throw new Error("Rate must be 0–50%");
  const a = String(p.audience ?? "");
  const audience = a === "cleaners" || a === "business" ? a : a.startsWith("company:") && isUuid(a.slice(8)) ? a : "customers";
  const alert_title = String(p.alertTitle ?? "").trim().slice(0, 60) || null;
  const alert_body = String(p.alertBody ?? "").trim().slice(0, 140) || null;
  return { label, audience, starts_on: p.startsOn, ends_on: p.endsOn, rate: Math.round(rate * 10000) / 10000, alert_title, alert_body };
}

async function savePromo(p: Row, uid: string) {
  const row = promoRow(p);
  if (!p.id && p.endsOn < nicosiaDate(0)) throw new Error("End date is in the past");
  if (p.id) return await q(admin.from("fee_promos").update(row).eq("id", p.id).select("*").single());
  let eventId: string | null = null;
  if (p.saveAsEvent) {
    const ev: Row = await q(admin.from("promo_events").insert({ ...row, auto_yearly: !!p.repeatYearly, created_by: uid }).select("id").single());
    eventId = ev.id;
  }
  const promo: Row = await q(admin.from("fee_promos").insert({ ...row, created_by: uid, event_id: eventId }).select("*").single());
  const draft: Row = await q(admin.from("announcement_drafts")
    .insert({ type: "promo", ...promoDraft(promo), promo_id: promo.id, created_by: uid }).select("id").single());
  return { ...promo, draft_id: draft.id };
}

// Saved promo events (promo_events): templates where only month/day + length
// matter. Applying creates the fee_promos row for the next occurrence plus a
// draft — done in SQL (apply_promo_event) so the yearly cron shares the logic.
function nextOccurrence(e: Row, today: string): { starts_on: string; ends_on: string } {
  const [, m, d] = String(e.starts_on).split("-").map(Number);
  const len = Math.round((Date.parse(`${e.ends_on}T00:00:00Z`) - Date.parse(`${e.starts_on}T00:00:00Z`)) / 86_400_000);
  const at = (y: number) => {
    let s = new Date(Date.UTC(y, m - 1, d));
    if (s.getUTCMonth() !== m - 1) s = new Date(Date.UTC(y, m, 0)); // 29 Feb -> 28 Feb
    const t = new Date(s.getTime() + len * 86_400_000);
    return { starts_on: s.toISOString().slice(0, 10), ends_on: t.toISOString().slice(0, 10) };
  };
  const y =Number(today.slice(0, 4));
  const cur = at(y);
  return cur.ends_on < today ? at(y + 1) : cur;
}

async function events() {
  const rows: Row[] = await q(admin.from("promo_events").select("*").order("label"));
  const ids = rows.map((r) => r.id);
  const made: Row[] = ids.length ? await q(admin.from("fee_promos").select("event_id, starts_on").in("event_id", ids)) : [];
  const today = nicosiaDate(0);
  return rows.map((e) => {
    const next = nextOccurrence(e, today);
    const applied = made.some((f) => f.event_id === e.id && String(f.starts_on).slice(0, 4) === next.starts_on.slice(0, 4));
    return { ...e, next, applied };
  });
}

async function saveEvent(p: Row, uid: string) {
  const row = { ...promoRow(p), auto_yearly: !!p.repeatYearly, updated_at: new Date().toISOString() };
  if (p.id) return await q(admin.from("promo_events").update(row).eq("id", p.id).select("*").single());
  return await q(admin.from("promo_events").insert({ ...row, created_by: uid }).select("*").single());
}

async function applyEvent(p: Row, uid: string) {
  const ev: Row = await q(admin.from("promo_events").select("*").eq("id", p.id).single());
  const r = await q(admin.rpc("apply_promo_event", { p_event: p.id, p_by: uid }));
  if (!r) throw new Error(`"${ev.label}" is already applied for ${nextOccurrence(ev, nicosiaDate(0)).starts_on.slice(0, 4)}`);
  return { ...r, label: ev.label, audience: ev.audience, rate: ev.rate };
}

async function deleteEvent(p: Row) {
  const row = await q(admin.from("promo_events").select("*").eq("id", p.id).single());
  await q(admin.from("promo_events").delete().eq("id", p.id));
  return row;
}

async function deletePromo(p: Row) {
  const row = await q(admin.from("fee_promos").select("*").eq("id", p.id).single());
  await q(admin.from("fee_promos").delete().eq("id", p.id));
  return row;
}

// ---------------------------------------------------------------------------
// Chat reports (user_reports). Transcript = the thread's messages up to 7 days
// after the report, newest 60, so admins see what was reported in context.
const REPORT_STATUSES = ["open", "actioned", "dismissed"];

async function reportsList(p: Row) {
  const status = REPORT_STATUSES.includes(p.status) ? p.status : null;
  let query = admin.from("user_reports").select("*").order("created_at", { ascending: false }).limit(300);
  if (status) query = query.eq("status", status);
  const rows: Row[] = await q(query);
  const reportedIds = [...new Set(rows.map((r) => r.reported_id))];
  const prior: Row[] = reportedIds.length
    ? await q(admin.from("user_reports").select("reported_id, reporter_id").in("reported_id", reportedIds))
    : [];
  const reporterCount: Record<string, Set<string>> = {};
  for (const r of prior) (reporterCount[r.reported_id] ??= new Set()).add(r.reporter_id);
  const users = await userMap([...rows.map((r) => r.reporter_id), ...rows.map((r) => r.reported_id), ...rows.map((r) => r.resolved_by)]);
  const { count: open } = await admin.from("user_reports").select("id", { count: "exact", head: true }).eq("status", "open");
  return {
    open: open ?? 0,
    rows: rows.map((r) => ({
      ...r,
      reporter: users[r.reporter_id] ?? null,
      reported: users[r.reported_id] ?? null,
      resolver: r.resolved_by ? users[r.resolved_by] ?? null : null,
      reportersAgainst: reporterCount[r.reported_id]?.size ?? 1,
    })),
  };
}

async function reportDetail(p: Row) {
  if (!isUuid(p.id)) throw new Error("bad id");
  const report: Row | null = await q(admin.from("user_reports").select("*").eq("id", p.id).maybeSingle());
  if (!report) return { report: null };
  let thread: Row | null = null, messages: Row[] = [];
  if (report.thread_id) {
    thread = await q(admin.from("message_threads").select("*").eq("id", report.thread_id).maybeSingle());
    const until = new Date(Date.parse(report.created_at) + 7 * 86400e3).toISOString();
    messages = (await q(admin.from("messages").select("id, from_user_id, body, created_at")
      .eq("thread_id", report.thread_id).lte("created_at", until)
      .order("created_at", { ascending: false }).limit(60)) as Row[]).reverse();
  }
  const history: Row[] = await q(admin.from("user_reports").select("id, reporter_id, reason, status, created_at")
    .eq("reported_id", report.reported_id).neq("id", report.id).order("created_at", { ascending: false }).limit(50));
  const users = await userMap([report.reporter_id, report.reported_id, report.resolved_by, ...history.map((h) => h.reporter_id)]);
  return { report, thread, messages, history, users };
}

async function resolveReport(p: Row, uid: string) {
  if (!isUuid(p.id)) throw new Error("bad id");
  if (!["actioned", "dismissed", "open"].includes(p.status)) throw new Error("bad status");
  const note = String(p.note ?? "").slice(0, 2000);
  const reopen = p.status === "open";
  return await q(admin.from("user_reports").update({
    status: p.status, admin_note: note,
    resolved_at: reopen ? null : new Date().toISOString(), resolved_by: reopen ? null : uid,
  }).eq("id", p.id).select("*").single());
}

// ---------------------------------------------------------------------------
// Messages guests (no account) send through the in-app support form.
async function guestSupportList() {
  return { rows: await q(admin.from("guest_support").select("id,email,body,created_at").order("created_at", { ascending: false }).limit(500)) };
}

// Support chat (support_messages): one conversation per user. A conversation
// awaits a reply while its newest message is from the user and it isn't resolved.
async function supportList(p: Row) {
  const rows: Row[] = await q(admin.from("support_messages").select("user_id, from_admin, body, read, created_at")
    .order("created_at", { ascending: false }).limit(5000));
  const convs: Record<string, Row> = {};
  for (const m of rows) {
    const c = convs[m.user_id] ??= { user_id: m.user_id, last: m, unread: 0, total: 0 };
    c.total++;
    if (!m.from_admin && !m.read) c.unread++;
  }
  const ids = Object.keys(convs);
  const threads: Row[] = ids.length ? await q(admin.from("support_threads").select("*").in("user_id", ids)) : [];
  const resolved = new Map(threads.filter((t) => t.resolved_at).map((t) => [t.user_id, t.resolved_at]));
  const users = await userMap(ids);
  const priority = new Set<string>(ids.length
    ? ((await q(admin.from("cleaner_stats").select("user_id").in("user_id", ids).gte("level", 4))) as Row[]).map((s) => s.user_id)
    : []);
  let list = Object.values(convs).map((c) => ({
    ...c,
    user: users[c.user_id] ?? null,
    resolved_at: resolved.get(c.user_id) ?? null,
    awaiting: !c.last.from_admin && !resolved.has(c.user_id),
    priority: priority.has(c.user_id),
  }));
  const awaiting = list.filter((c) => c.awaiting).length;
  if (p.status === "awaiting") list = list.filter((c) => c.awaiting);
  else if (p.status === "resolved") list = list.filter((c) => c.resolved_at);
  return { awaiting, rows: list };
}

async function navCounts() {
  const [bookings, test, supportMsgs, supportResolved, reports, apps, comps] = await Promise.all([
    q(admin.from("bookings").select("user_id, refund").eq("refund->>status", "pending").limit(10000)),
    testUserIds(),
    q(admin.from("support_messages").select("user_id, from_admin").order("created_at", { ascending: false }).limit(5000)),
    q(admin.from("support_threads").select("user_id").not("resolved_at", "is", null)),
    admin.from("user_reports").select("id", { count: "exact", head: true }).eq("status", "open"),
    admin.from("users").select("id", { count: "exact", head: true }).eq("is_agent", true).eq("agent_status", "review"),
    admin.from("companies").select("id", { count: "exact", head: true }).eq("status", "review"),
  ]) as [Row[], Set<string>, Row[], Row[], { count: number | null }, { count: number | null }, { count: number | null }];
  const real = bookings.filter((b) => !test.has(b.user_id));
  const resolved = new Set(supportResolved.map((t) => t.user_id));
  const last = new Map<string, Row>();
  for (const m of supportMsgs) if (!last.has(m.user_id)) last.set(m.user_id, m);
  return {
    support: [...last.values()].filter((m) => !m.from_admin && !resolved.has(m.user_id)).length,
    refunds: real.length,
    reports: reports.count ?? 0,
    applications: apps.count ?? 0,
    companies: comps.count ?? 0,
  };
}

async function supportThread(p: Row) {
  if (!isUuid(p.userId)) throw new Error("bad user");
  const messages: Row[] = (await q(admin.from("support_messages").select("id, from_admin, author_id, body, read, created_at")
    .eq("user_id", p.userId).order("created_at", { ascending: false }).limit(300)) as Row[]).reverse();
  await admin.from("support_messages").update({ read: true }).eq("user_id", p.userId).eq("from_admin", false).eq("read", false);
  const thread: Row | null = await q(admin.from("support_threads").select("*").eq("user_id", p.userId).maybeSingle());
  const users = await userMap([p.userId, ...messages.map((m) => m.author_id), thread?.resolved_by]);
  return { messages, thread, users, user: users[p.userId] ?? null };
}

async function supportReply(p: Row, uid: string) {
  if (!isUuid(p.userId)) throw new Error("bad user");
  const body = String(p.body ?? "").trim().slice(0, 2000);
  if (!body) throw new Error("Write a reply first");
  const exists: Row | null = await q(admin.from("users").select("id").eq("id", p.userId).maybeSingle());
  if (!exists) throw new Error("User not found");
  const msg: Row = await q(admin.from("support_messages").insert({ user_id: p.userId, from_admin: true, author_id: uid, body }).select("*").single());
  await admin.from("support_threads").upsert({ user_id: p.userId, resolved_at: null, resolved_by: null });
  try { await pushToUser(p.userId, "Cinderella support", body.length > 120 ? body.slice(0, 117) + "…" : body, "/?support=1"); } catch { /* push is best-effort */ }
  return msg;
}

async function supportResolve(p: Row, uid: string) {
  if (!isUuid(p.userId)) throw new Error("bad user");
  const resolve = p.resolved !== false;
  return await q(admin.from("support_threads").upsert({
    user_id: p.userId, resolved_at: resolve ? new Date().toISOString() : null, resolved_by: resolve ? uid : null,
  }).select("*").single());
}

const ADDRESS_FIELDS = "id, user_id, nickname, address, property_type, apartment_number, floor, bedrooms, bathrooms, kitchens, common_rooms, auto_dispatch";

async function updateAddress(p: Row) {
  if (!isUuid(p.id)) throw new Error("bad id");
  const f: Row = p.fields ?? {};
  const text = (v: unknown, max: number) => String(v ?? "").trim().slice(0, max);
  const count = (v: unknown, min: number) => {
    const n = Number(v);
    if (!Number.isInteger(n) || n < min || n > 50) throw new Error("room counts must be whole numbers 0-50");
    return n;
  };
  const patch: Row = {};
  if ("nickname" in f) patch.nickname = text(f.nickname, 80);
  if ("address" in f) {
    patch.address = text(f.address, 300);
    if (!patch.address) throw new Error("address is required");
  }
  if ("property_type" in f) {
    if (!["apartment", "house"].includes(f.property_type)) throw new Error("bad property type");
    patch.property_type = f.property_type;
  }
  if ("apartment_number" in f) patch.apartment_number = text(f.apartment_number, 20) || null;
  if ("floor" in f) patch.floor = text(f.floor, 20) || null;
  if ("bedrooms" in f) patch.bedrooms = count(f.bedrooms, 0);
  if ("bathrooms" in f) patch.bathrooms = count(f.bathrooms, 0);
  if ("kitchens" in f) patch.kitchens = count(f.kitchens, 0);
  if ("common_rooms" in f) patch.common_rooms = count(f.common_rooms, 0);
  if ("auto_dispatch" in f) patch.auto_dispatch = !!f.auto_dispatch;
  const before: Row | null = await q(admin.from("addresses").select(ADDRESS_FIELDS).eq("id", p.id).maybeSingle());
  if (!before) throw new Error("property not found");
  const after: Row = await q(admin.from("addresses").update(patch).eq("id", p.id).select(ADDRESS_FIELDS).single());
  const changed: Row = {};
  for (const k of Object.keys(patch)) if (before[k] !== after[k]) changed[k] = { from: before[k], to: after[k] };
  return { address: after, changed };
}

// ---------------------------------------------------------------------------
// Monitoring: edge function errors (30-day retention) and the admin action log.
async function errorsList(p: Row) {
  await admin.from("function_errors").delete().lt("at", new Date(Date.now() - 30 * 86400e3).toISOString());
  const fn = typeof p.fn === "string" && /^[a-z0-9-]{1,40}$/.test(p.fn) ? p.fn : null;
  let query = admin.from("function_errors").select("*").order("at", { ascending: false }).limit(300);
  if (fn) query = query.eq("fn", fn);
  const [rows, week] = await Promise.all([
    q(query),
    q(admin.from("function_errors").select("fn, at").gte("at", new Date(Date.now() - 7 * 86400e3).toISOString()).limit(10000)),
  ]) as Row[][];
  const dayAgo = Date.now() - 86400e3;
  const agg: Record<string, Row> = {};
  for (const e of week) {
    const a = agg[e.fn] ??= { fn: e.fn, day: 0, week: 0, last: e.at };
    a.week++;
    if (Date.parse(e.at) >= dayAgo) a.day++;
    if (e.at > a.last) a.last = e.at;
  }
  const summary = Object.values(agg).sort((a, b) => b.day - a.day || b.week - a.week);
  return { rows, summary };
}

async function adminLog(p: Row) {
  let query = admin.from("admin_actions").select("*").order("at", { ascending: false }).limit(300);
  if (isUuid(p.adminUid)) query = query.eq("admin_uid", p.adminUid);
  if (typeof p.action === "string" && p.action) query = query.eq("action", p.action);
  const rows: Row[] = await q(query);
  const users = await userMap([...rows.map((r) => r.admin_uid), ...rows.filter((r) => r.target_type === "user").map((r) => r.target_id)]);
  return {
    rows: rows.map((r) => ({
      ...r,
      admin: users[r.admin_uid] ?? null,
      target: r.target_type === "user" ? users[r.target_id] ?? null : null,
    })),
  };
}

const VIEW_ACTIONS = new Set(["view_user", "view_booking", "view_report"]);

// Best-effort; views are deduped to one row per admin + target per 10 minutes.
async function logAction(uid: string, action: string, targetType: string | null, targetId: string | null, detail: Row | null = null) {
  try {
    if (VIEW_ACTIONS.has(action) && targetId) {
      const { count } = await admin.from("admin_actions").select("id", { count: "exact", head: true })
        .eq("admin_uid", uid).eq("action", action).eq("target_id", targetId)
        .gte("at", new Date(Date.now() - 10 * 60e3).toISOString());
      if (count) return;
    }
    await admin.from("admin_actions").insert({ admin_uid: uid, action, target_type: targetType, target_id: targetId, detail });
  } catch { /* the log must never block the admin */ }
}

// ---------------------------------------------------------------------------
const DASHBOARD_URL = "https://cinderella-admin-amber.vercel.app";
const DIGEST_LABEL: Record<string, string> = {
  pending_near_start: "Not accepted, starting soon / cleaner paused",
  pending_soon: "Not accepted, due soon",
  stale_awaiting: "Awaiting reply > 24h",
  status_mismatch: "Status mismatch",
  open_report: "Open chat reports",
  refund_pending: "Refunds pending",
  no_cleaner_uid: "Job without cleaner",
  no_push: "Paused — notifications off",
  function_errors: "Function errors (24h)",
  past_not_completed: "Past date, not completed",
  application_review: "Cleaner applications to review",
  company_review: "Companies to review",
  company_registry: "Approved companies failing registry check",
  company_staff_paused: "Company cleaners paused",
};

// Daily issues email to every admin; called by pg_cron with the service-role key. Skipped when there are no issues.
async function digest(p: Row) {
  const { issues, today } = await overview();
  if (!issues.length && !p.dryRun) return { sent: 0, skipped: "no issues" };
  const groups = new Map<string, { severity: string; n: number }>();
  for (const i of issues) {
    const g = groups.get(i.kind) ?? { severity: i.severity, n: 0 };
    g.n += Number(i.count ?? 1);
    groups.set(i.kind, g);
  }
  const high = issues.filter((i) => i.severity === "high").length;
  const rows = [...groups.entries()].map(([kind, g]) => ({ label: DIGEST_LABEL[kind] ?? kind, value: String(g.n) }));
  const dayLabel = new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", weekday: "long", day: "numeric", month: "long" }).format(new Date(`${today}T00:00:00Z`)).replace(",", "");
  const subject = `Daily digest: ${issues.length} issue${issues.length === 1 ? "" : "s"}${high ? ` (${high} high)` : ""} · ${dayLabel}`;
  const payload = {
    heading: "Daily admin digest",
    intro: `There ${issues.length === 1 ? "is" : "are"} ${issues.length} open issue${issues.length === 1 ? "" : "s"} on the platform today${high ? `, ${high} of them high priority` : ""}. Here's the breakdown by type.`,
    rows,
    cta: { label: "Open dashboard", url: DASHBOARD_URL },
    note: "Sent to all admins every morning when there is something to review. Days with no issues are skipped.",
  };
  const ids = ((await q(admin.from("admins").select("user_id"))) as Row[]).map((a) => a.user_id);
  const to = ((await q(admin.from("users").select("email").in("id", ids))) as Row[]).map((u) => u.email).filter(Boolean) as string[];
  if (p.dryRun) return { dryRun: true, recipients: to.length, subject, rows };
  let sent = 0;
  const failed: string[] = [];
  for (const addr of to) {
    const r = await sendEmail(addr, subject, payload);
    if (r.ok && !r.skipped) sent++; else failed.push(r.error ?? "skipped");
  }
  return { sent, failed, subject, rows };
}

// Every 15 min (pg_cron): email admins once per job that is still pending close
// to start or waiting on a paused cleaner. Sent keys live in admin_alerts.
async function nearStart(p: Row) {
  const { issues } = await overview();
  const hits = issues.filter((i: Row) => i.kind === "pending_near_start" && i.jobId);
  if (!hits.length) return { sent: 0, alerts: 0 };
  const keys = hits.map((i: Row) => `near_start:${i.jobId}`);
  const done = new Set(((await q(admin.from("admin_alerts").select("key").in("key", keys))) as Row[]).map((r) => r.key));
  const fresh = hits.filter((i: Row) => !done.has(`near_start:${i.jobId}`));
  if (!fresh.length) return { sent: 0, alerts: 0 };
  const subject = `Action needed: ${fresh.length} request${fresh.length === 1 ? "" : "s"} not accepted`;
  const payload: EmailPayload = {
    heading: "Requests need attention",
    intro: "These cleaning requests are still waiting for the cleaner. Call the cleaner or reassign the booking.",
    rows: fresh.map((i: Row) => ({ label: i.title, value: `${i.detail}${i.who ? ` · ${i.who}` : ""}` })),
    cta: { label: "Open dashboard", url: DASHBOARD_URL },
  };
  const ids = ((await q(admin.from("admins").select("user_id"))) as Row[]).map((a) => a.user_id);
  const to = ((await q(admin.from("users").select("email").in("id", ids))) as Row[]).map((u) => u.email).filter(Boolean) as string[];
  if (p.dryRun) return { dryRun: true, recipients: to.length, subject, rows: payload.rows };
  let sent = 0;
  for (const addr of to) if ((await sendEmail(addr, subject, payload)).ok) sent++;
  if (sent) await admin.from("admin_alerts").upsert(fresh.map((i: Row) => ({ key: `near_start:${i.jobId}` })));
  return { sent, alerts: fresh.length };
}

function isServiceRole(req: Request): boolean {
  const auth = req.headers.get("authorization") ?? "";
  const tok = auth.startsWith("Bearer ") ? auth.slice(7) : "";
  const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  if (!tok || !key || tok.length !== key.length) return false;
  let diff = 0;
  for (let i = 0; i < key.length; i++) diff |= tok.charCodeAt(i) ^ key.charCodeAt(i);
  return diff === 0;
}

serve("admin-api", async (req) => {
  const pre = preflight(req);
  if (pre) return pre;
  if (req.method !== "POST") return json({ error: "POST only" }, 405);

  if (isServiceRole(req)) {
    let b: Row = {};
    try { b = await req.json(); } catch { /* cron sends a JSON body */ }
    if (b.action !== "digest" && b.action !== "nearStart") return json({ error: "unknown action" }, 400);
    try { return json(b.action === "digest" ? await digest(b) : await nearStart(b)); } catch (e) { return json({ error: (e as Error).message }, 500); }
  }

  const uid = await requireUser(req, admin);
  if (!uid) return json({ error: "not authenticated" }, 401);
  const { data: isAdmin } = await admin.from("admins").select("user_id").eq("user_id", uid).maybeSingle();
  if (!isAdmin) return json({ error: "not an admin" }, 403);

  let body: Row;
  try { body = await req.json(); } catch { return json({ error: "bad json" }, 400); }

  try {
    switch (body.action) {
      case "overview": return json(await overview());
      case "bookings": return json(await bookingsList(body));
      case "booking": {
        const r = await bookingDetail(body);
        if (r.booking) await logAction(uid, "view_booking", "booking", body.id);
        return json(r);
      }
      case "whoami": return json({ uid });
      case "users": return json(await usersList());
      case "addUser": {
        const r = await addUser(body);
        await logAction(uid, "add_user", "user", r.id, { email: r.email, role: r.role, admin: r.admin });
        return json(r);
      }
      case "setRole": {
        const r = await setRole(body);
        await logAction(uid, "set_role", "user", r.id, { role: r.role });
        return json(r);
      }
      case "setAdmin": {
        const r = await setAdmin(body, uid);
        await logAction(uid, r.admin ? "grant_admin" : "revoke_admin", "user", r.id);
        return json(r);
      }
      case "removeUser": {
        const r = await removeUser(body, uid);
        await logAction(uid, "remove_user", "user", r.id, { email: r.email, name: r.name });
        return json(r);
      }
      case "sendPasswordReset": {
        const r = await sendPasswordReset(body, uid);
        await logAction(uid, "send_password_reset", "user", r.id, { email: r.email });
        return json(r);
      }
      case "resetLink": {
        const r = await resetLink(body, uid);
        await logAction(uid, "reset_link", "user", r.id, { email: r.email });
        return json(r);
      }
      case "setPassword": {
        const r = await setPassword(body, uid);
        await logAction(uid, "set_password", "user", r.id, { email: r.email });
        return json(r);
      }
      case "changeEmail": {
        const r = await changeEmail(body, uid);
        await logAction(uid, "change_email", "user", r.id, { from: r.from, to: r.to });
        return json(r);
      }
      case "signOutEverywhere": {
        const r = await signOutEverywhere(body, uid);
        await logAction(uid, "sign_out_everywhere", "user", r.id, { sessions: r.sessions });
        return json(r);
      }
      case "user": {
        const r = await userDetail(body);
        if (r.profile) await logAction(uid, "view_user", "user", body.id);
        return json(r);
      }
      case "audit": return json(await auditFeed(body));
      case "search": {
        const r = await search(body);
        await logAction(uid, "search", null, null, { q: String(body.q ?? "").slice(0, 80), hits: r.hits.length });
        return json(r);
      }
      case "settings": return json(await getSettings());
      case "finance": {
        const r = await finance(body);
        if (body.export) await logAction(uid, "export_finance", null, null, { from: r.from, to: r.to, who: r.who });
        return json(r);
      }
      case "dac7": {
        const r = await dac7(body);
        await logAction(uid, "export_dac7", null, null, { year: r.year, sellers: r.sellers.length, missing: r.missing });
        return json(r);
      }
      case "payoutsDue": return json(await payoutsDue(body));
      case "markPaid": {
        const r = await markPaid(body, uid);
        await logAction(uid, "mark_payout_paid", r.type === "company" ? "company" : "user", body.id, { payout_id: r.payout.id, amount: r.payout.amount, bookings: r.payout.bookings_count, to: r.payout.period_to, method: r.payout.method, reference: r.payout.reference, name: r.name });
        return json(r);
      }
      case "voidPayout": {
        const r = await voidPayout(body, uid);
        await logAction(uid, "void_payout", r.company_id ? "company" : "user", r.company_id ?? r.user_id, { payout_id: r.id, amount: r.amount });
        return json(r);
      }
      case "dac7Remind": {
        const r = await dac7Remind(body);
        if (!body.preview) await logAction(uid, "dac7_remind", null, null, { sent: r.sent, emailed: r.emailed });
        return json(r);
      }
      case "saveSettings": {
        const before = await getSettings();
        const after = await saveSettings(body, uid);
        const pick = (s: Row) => ({
          commission_tiers: s.commission_tiers, monetisation_enabled: s.monetisation_enabled,
          cleaner_commission_rate: s.cleaner_commission_rate, pro_service_fee_rate: s.pro_service_fee_rate,
          property_price_eur: s.property_price_eur, rewards: s.rewards,
        });
        await logAction(uid, "save_settings", "platform_settings", "1", { before: pick(before), after: pick(after) });
        return json(after);
      }
      case "promos": return json(await promos());
      case "savePromo": {
        const r = await savePromo(body, uid);
        await logAction(uid, body.id ? "edit_promo" : "add_promo", "fee_promo", r.id, { label: r.label, audience: r.audience, starts_on: r.starts_on, ends_on: r.ends_on, rate: r.rate });
        return json(r);
      }
      case "deletePromo": {
        const r = await deletePromo(body);
        await logAction(uid, "delete_promo", "fee_promo", r.id, { label: r.label, audience: r.audience, starts_on: r.starts_on, ends_on: r.ends_on, rate: r.rate });
        return json({ ok: true });
      }
      case "events": return json(await events());
      case "saveEvent": {
        const r = await saveEvent(body, uid);
        await logAction(uid, body.id ? "edit_event" : "add_event", "promo_event", r.id, { label: r.label, audience: r.audience, starts_on: r.starts_on, ends_on: r.ends_on, rate: r.rate, auto_yearly: r.auto_yearly });
        return json(r);
      }
      case "applyEvent": {
        const r = await applyEvent(body, uid);
        await logAction(uid, "apply_event", "fee_promo", r.promo_id, { label: r.label, audience: r.audience, starts_on: r.starts_on, ends_on: r.ends_on, rate: r.rate });
        return json(r);
      }
      case "deleteEvent": {
        const r = await deleteEvent(body);
        await logAction(uid, "delete_event", "promo_event", r.id, { label: r.label, audience: r.audience, starts_on: r.starts_on, ends_on: r.ends_on, rate: r.rate, auto_yearly: r.auto_yearly });
        return json({ ok: true });
      }
      case "resolveIssue": {
        const key = String(body.key ?? "").slice(0, 200), kind = String(body.kind ?? "").slice(0, 50);
        if (!key || !kind) throw new Error("key and kind required");
        const title = body.title ? String(body.title).slice(0, 300) : null;
        await q(admin.from("admin_issue_resolutions").upsert({ key, kind, title, resolved_at: new Date().toISOString(), resolved_by: uid }));
        await logAction(uid, "resolve_issue", "issue", key, { kind, title });
        return json({ ok: true });
      }
      case "reports": return json(await reportsList(body));
      case "report": {
        const r = await reportDetail(body);
        if (r.report) await logAction(uid, "view_report", "report", body.id);
        return json(r);
      }
      case "resolveReport": {
        const r = await resolveReport(body, uid);
        await logAction(uid, "resolve_report", "report", body.id, { status: r.status, note: r.admin_note, reported_id: r.reported_id });
        return json(r);
      }
      case "support": return json(await supportList(body));
      case "guestSupport": return json(await guestSupportList());
      case "navCounts": return json(await navCounts());
      case "supportThread": return json(await supportThread(body));
      case "supportReply": {
        const r = await supportReply(body, uid);
        await logAction(uid, "support_reply", "user", body.userId, { message_id: r.id, length: r.body.length });
        return json(r);
      }
      case "supportResolve": {
        const r = await supportResolve(body, uid);
        await logAction(uid, r.resolved_at ? "support_resolve" : "support_reopen", "user", body.userId);
        return json(r);
      }
      case "updateAddress": {
        const r = await updateAddress(body);
        await logAction(uid, "update_address", "user", r.address.user_id, { property: r.address.nickname || r.address.address, address_id: r.address.id, changed: r.changed });
        return json(r);
      }
      case "setSuspended": {
        const r = await setSuspended(body, uid);
        await logAction(uid, r.suspended ? "suspend_user" : "unsuspend_user", "user", r.id, { email: r.email, reason: r.reason });
        return json(r);
      }
      case "applications": return json(await applications(body));
      case "decideApplication": {
        const r = await decideApplication(body);
        await logAction(uid, "decide_application", "user", r.id, { decision: r.decision, note: r.note });
        return json(r);
      }
      case "companies": return json(await companies(body));
      case "companyDetail": return json(await companyDetail(body));
      case "decideCompany": {
        const r = await decideCompany(body);
        await logAction(uid, "decide_company", "company", r.id, { company: r.name, decision: r.decision, note: r.note });
        return json(r);
      }
      case "recheckCompany": {
        const r = await recheckCompany(body);
        await logAction(uid, "recheck_company", "company", r.id, { company: r.name, status: r.verification.status, issues: r.verification.issues });
        return json(r);
      }
      case "setCompanyVerified": {
        const r = await setCompanyVerified(body, uid);
        await logAction(uid, "verify_company_manual", "company", r.id, { company: r.name, from: r.from, note: r.note });
        return json(r);
      }
      case "setCompanyCommission": {
        const r = await setCompanyCommission(body);
        await logAction(uid, "set_company_commission", "company", r.id, { company: r.name, from: r.from, to: r.to });
        return json(r);
      }
      case "setCompanySuspended": {
        const r = await setCompanySuspended(body);
        await logAction(uid, r.suspended ? "suspend_company" : "unsuspend_company", "company", r.id, { company: r.name, reason: r.reason });
        return json(r);
      }
      case "removeCompanyMember": {
        const r = await removeCompanyMember(body);
        await logAction(uid, "remove_company_member", "company", r.id, { company: r.name, user: r.user, role: r.role });
        return json(r);
      }
      case "setStaffIdCheck": {
        const r = await setStaffIdCheck(body);
        await logAction(uid, "set_staff_id_check", "company", r.id, { company: r.name, user: r.user, from: r.from, to: r.to, note: r.note });
        return json(r);
      }
      case "revokeCompanyInvite": {
        const r = await revokeCompanyInvite(body);
        await logAction(uid, "revoke_company_invite", "company", r.id, { invite: r.invite, email: r.email });
        return json(r);
      }
      case "decideRefund": {
        const r = await decideRefund(body);
        await logAction(uid, "decide_refund", "user", r.customer, { booking_id: r.id, status: r.status, note: r.note || null });
        return json(r);
      }
      case "setBookingStatus": {
        const r = await setBookingStatus(body);
        await logAction(uid, r.to === "cancelled" ? "cancel_booking" : "set_booking_status", "user", r.customer, { booking_id: r.id, from: r.from, to: r.to });
        return json(r);
      }
      case "reassignCleaner": {
        const r = await reassignCleaner(body);
        await logAction(uid, "reassign_cleaner", "user", r.customer, { booking_id: r.id, from: r.fromName, to: r.toName, to_id: r.to });
        return json(r);
      }
      case "messageUser": {
        const r = await messageUser(body);
        await logAction(uid, "message_user", "user", r.id, { title: r.title, push: r.pushed, email: r.emailed });
        return json(r);
      }
      case "broadcastPreview": return json(await broadcast(body, true));
      case "emailPreview": return json(emailPreview(body));
      case "broadcastTest": {
        const { results: _, ...r } = await broadcast(body, false, uid) as Row;
        return json(r);
      }
      case "broadcast": {
        const { results, ...r } = await broadcast(body, false) as Row;
        const { data: act } = await admin.from("admin_actions").insert({
          admin_uid: uid, action: "broadcast", target_type: null, target_id: null,
          detail: {
            type: r.type, audience: r.audience, title: r.title, body: r.body,
            email_subject: r.email_subject, email_body: r.email_body, channels: r.channels,
            recipients: r.recipients, pushed: r.pushed, emailed: r.emailed,
          },
        }).select("id").single();
        if (act?.id) {
          const rows = (results as Row[]).map((x) => ({ ...x, action_id: act.id }));
          for (let i = 0; i < rows.length; i += 500) await admin.from("announcement_recipients").insert(rows.slice(i, i + 500));
        }
        if (body.draftId) await admin.from("announcement_drafts").delete().eq("id", body.draftId);
        return json(r);
      }
      case "announcements": return json(await announcements());
      case "announcement": return json(await announcement(body));
      case "drafts": return json(await drafts());
      case "saveDraft": return json(await saveDraft(body, uid));
      case "deleteDraft": {
        const r = await deleteDraft(body);
        await logAction(uid, "delete_draft", null, null, { title: r.title, audience: r.audience });
        return json(r);
      }
      case "errors": return json(await errorsList(body));
      case "adminLog": return json(await adminLog(body));
      default: return json({ error: "unknown action" }, 400);
    }
  } catch (e) {
    return json({ error: (e as Error).message }, 500);
  }
});
