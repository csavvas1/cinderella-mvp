// Client for the company team Edge Functions (company-team, company-invite,
// company-invite-accept). Demo accounts get an in-memory mock with the same
// shapes so every button in the walkthrough works without touching Supabase.
import { supabase } from "./supabase";
import { t } from "./i18n";
import { validatePhone } from "./phone";
import { demoCompany, demoTeamSeed, demoStaffRequests, STAFF_DEMO_EMAIL } from "../data/demoBusiness";

type Slot = { start: string; end: string };
export type DaySchedule = Partial<Record<"Mon" | "Tue" | "Wed" | "Thu" | "Fri" | "Sat" | "Sun", Slot[]>>;
export type Range = { from: string; to: string; note?: string };
export type StaffState = "setting_up" | "live" | "paused" | "removed";

export interface TeamStaff {
  userId: string; name: string; email: string; phone: string | null; photoUrl: string | null;
  state: StaffState; pausedAt: string | null; daySchedule: DaySchedule; timeOff: Range[];
  rateOverride: { weekday: number; weekend: number } | null; citiesOverride?: string[] | null; upcoming: number;
  joinedAt: string | null; removedAt: string | null;
}
export type TeamRole = "cleaner" | "admin";
export interface TeamInvite { id: string; email: string; first_name: string; last_name: string; phone: string | null; role?: TeamRole; expires_at: string; created_at: string }
export interface TeamAdmin { userId: string; name: string; email: string; phone: string | null; role: "owner" | "admin"; joinedAt: string | null; isMe: boolean }
export interface TeamRequest {
  id: string; user_id?: string; kind: "weekly" | "time_off";
  payload: { daySchedule?: DaySchedule; from?: string; to?: string; note?: string };
  status: string; created_at: string; decided_at?: string | null;
}
export interface TeamList { staff: TeamStaff[]; invites: TeamInvite[]; requests: TeamRequest[]; admins?: TeamAdmin[]; isOwner?: boolean }
export interface MyCompany { company: { id: string; name: string; logoUrl: string | null }; requests: TeamRequest[] }
export interface InvitePreview { invite: { firstName: string; lastName: string; email: string; role?: TeamRole }; company: { name: string; logoUrl: string | null } }

export const DEMO_INVITE_TOKEN = "demo";

const BASE = String(import.meta.env.VITE_SUPABASE_URL || "").replace(/\/+$/, "");
const ANON = import.meta.env.VITE_SUPABASE_ANON_KEY as string;

async function callFn<T>(name: string, body: Record<string, unknown>): Promise<T> {
  const { data: sess } = await supabase.auth.getSession();
  const bearer = sess.session?.access_token || ANON;
  const res = await fetch(`${BASE}/functions/v1/${name}`, {
    method: "POST",
    headers: { "content-type": "application/json", apikey: ANON, authorization: `Bearer ${bearer}` },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(t((data as { error?: string }).error || "Something went wrong. Try again."));
  return data as T;
}

// ---- demo mock --------------------------------------------------------------
let demo: (TeamList & { admins: TeamAdmin[]; staffReqs: TeamRequest[] }) | null = null;
let demoEmpty = false;
function demoAdmins(empty: boolean): TeamAdmin[] {
  const owner: TeamAdmin = { userId: "demo-owner", name: "Nikos Sparkle", email: "nikos@sparkle.cy", phone: "+357 99 222333", role: "owner", joinedAt: null, isMe: true };
  if (empty) return [owner];
  return [owner, { userId: "demo-admin-1", name: "Christina Petrou", email: "christina@sparkle.cy", phone: "+357 99 314159", role: "admin",
    joinedAt: new Date(Date.now() - 40 * 86400_000).toISOString(), isMe: false }];
}
function D() {
  if (!demo) {
    const s = demoEmpty ? { staff: [], invites: [], requests: [] } : demoTeamSeed();
    demo = { staff: s.staff.map((x) => ({ ...x })), invites: [...s.invites], requests: [...s.requests], admins: demoAdmins(demoEmpty), staffReqs: demoStaffRequests() };
  }
  return demo;
}
// A freshly signed-up demo company starts with nobody on the team.
export function resetDemoTeam(empty = false) { demo = null; demoEmpty = empty; }
const wait = <T,>(v: T) => new Promise<T>((r) => setTimeout(() => r(v), 350));
const fail = (msg: string) => new Promise<never>((_, rej) => setTimeout(() => rej(new Error(t(msg))), 350));
const rid = () => "demo-" + Math.random().toString(36).slice(2, 10);
const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v));

// ---- owner ------------------------------------------------------------------
export function teamList(isDemo: boolean): Promise<TeamList> {
  if (isDemo) { const d = D(); return wait(clone({ staff: d.staff, invites: d.invites, requests: d.requests, admins: d.admins, isOwner: true })); }
  return callFn("company-team", { action: "list" });
}

export function inviteStaff(isDemo: boolean, v: { firstName: string; lastName: string; email: string; phone: string; role?: TeamRole }): Promise<{ invite: TeamInvite }> {
  if (isDemo) {
    const d = D();
    const email = v.email.trim().toLowerCase();
    if (!v.firstName.trim() || !v.lastName.trim()) return fail("Enter a first and last name.");
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return fail("Enter a valid email.");
    if (!validatePhone(v.phone).ok) return fail("Enter a valid phone number.");
    if (d.invites.some((i) => i.email === email)) return fail("You already invited this email.");
    if (d.admins.some((a) => a.email === email)) return fail("This person is already an admin.");
    const inv: TeamInvite = { id: rid(), email, first_name: v.firstName.trim(), last_name: v.lastName.trim(), phone: v.phone.trim(), role: v.role ?? "cleaner",
      expires_at: new Date(Date.now() + 7 * 86400_000).toISOString(), created_at: new Date().toISOString() };
    d.invites.unshift(inv);
    return wait({ invite: inv });
  }
  return callFn("company-invite", { action: "create", ...v });
}

export function resendInvite(isDemo: boolean, inviteId: string): Promise<{ expires_at: string }> {
  if (isDemo) {
    const inv = D().invites.find((i) => i.id === inviteId);
    if (!inv) return fail("This invite is no longer open.");
    inv.expires_at = new Date(Date.now() + 7 * 86400_000).toISOString();
    return wait({ expires_at: inv.expires_at });
  }
  return callFn("company-invite", { action: "resend", inviteId });
}

export function revokeInvite(isDemo: boolean, inviteId: string): Promise<unknown> {
  if (isDemo) { const d = D(); d.invites = d.invites.filter((i) => i.id !== inviteId); return wait({ ok: true }); }
  return callFn("company-invite", { action: "revoke", inviteId });
}

export function setStaffSchedule(isDemo: boolean, userId: string, patch: { daySchedule?: DaySchedule; timeOff?: Range[] }): Promise<unknown> {
  if (isDemo) {
    const s = D().staff.find((x) => x.userId === userId);
    if (!s) return fail("Not on your team.");
    if (patch.daySchedule) s.daySchedule = clone(patch.daySchedule);
    if (patch.timeOff) s.timeOff = clone(patch.timeOff);
    return wait({ ok: true });
  }
  return callFn("company-team", { action: "set_schedule", userId, ...patch });
}

export function setStaffRate(isDemo: boolean, userId: string, rateOverride: { weekday: number; weekend: number } | null): Promise<unknown> {
  if (isDemo) {
    const s = D().staff.find((x) => x.userId === userId);
    if (!s) return fail("Not on your team.");
    if (rateOverride && [rateOverride.weekday, rateOverride.weekend].some((n) => !(n >= 5 && n <= 200))) return fail("Rates must be between €5 and €200 an hour.");
    s.rateOverride = rateOverride;
    return wait({ ok: true });
  }
  return callFn("company-team", { action: "set_rate", userId, rateOverride });
}

// null / all company cities = follows the company's cities
export function setStaffCities(isDemo: boolean, userId: string, cities: string[] | null): Promise<unknown> {
  if (isDemo) {
    const s = D().staff.find((x) => x.userId === userId);
    if (!s) return fail("Not on your team.");
    s.citiesOverride = cities && cities.length ? [...cities] : null;
    return wait({ ok: true });
  }
  return callFn("company-team", { action: "set_cities", userId, cities });
}

export function decideRequest(isDemo: boolean, requestId: string, approve: boolean): Promise<unknown> {
  if (isDemo) {
    const d = D();
    const r = d.requests.find((x) => x.id === requestId);
    if (!r) return fail("This request is no longer open.");
    const s = d.staff.find((x) => x.userId === r.user_id);
    if (approve && s) {
      if (r.kind === "weekly" && r.payload.daySchedule) s.daySchedule = clone(r.payload.daySchedule);
      if (r.kind === "time_off" && r.payload.from && r.payload.to) s.timeOff = [...s.timeOff, { from: r.payload.from, to: r.payload.to }];
    }
    d.requests = d.requests.filter((x) => x.id !== requestId);
    const mine = d.staffReqs.find((x) => x.id === requestId);
    if (mine) { mine.status = approve ? "approved" : "declined"; mine.decided_at = new Date().toISOString(); }
    return wait({ ok: true });
  }
  return callFn("company-team", { action: "decide_request", requestId, approve });
}

export function reassignJob(isDemo: boolean, jobId: string, toUserId: string): Promise<{ cleanerName: string }> {
  if (isDemo) {
    const s = D().staff.find((x) => x.userId === toUserId);
    if (!s || s.state === "removed") return fail("Pick someone on your team.");
    if (s.state === "paused" || s.state === "setting_up") return fail("They have notifications off, so they can't take jobs.");
    void jobId;
    return wait({ cleanerName: s.name });
  }
  return callFn("company-team", { action: "reassign", jobId, toUserId });
}

export function removeStaff(isDemo: boolean, userId: string): Promise<unknown> {
  if (isDemo) {
    const s = D().staff.find((x) => x.userId === userId);
    if (!s) return fail("Not on your team.");
    if (s.upcoming > 0) return fail(`Move their ${s.upcoming} upcoming job${s.upcoming === 1 ? "" : "s"} to someone else first.`);
    s.state = "removed"; s.removedAt = new Date().toISOString();
    return wait({ ok: true });
  }
  return callFn("company-team", { action: "remove", userId });
}

export function removeAdmin(isDemo: boolean, userId: string): Promise<unknown> {
  if (isDemo) {
    const d = D();
    if (!d.admins.some((a) => a.userId === userId && a.role === "admin")) return fail("Not an admin of your company.");
    d.admins = d.admins.filter((a) => a.userId !== userId);
    return wait({ ok: true });
  }
  return callFn("company-team", { action: "remove_admin", userId });
}

// ---- staff ------------------------------------------------------------------
export function myCompany(isDemo: boolean): Promise<MyCompany> {
  if (isDemo) {
    const c = demoCompany();
    return wait(clone({ company: { id: c.id, name: c.displayName, logoUrl: c.logoUrl ?? null }, requests: D().staffReqs }));
  }
  return callFn("company-team", { action: "my" });
}

export function requestChange(isDemo: boolean, kind: "weekly" | "time_off", payload: TeamRequest["payload"]): Promise<{ request: TeamRequest }> {
  if (isDemo) {
    const d = D();
    const row: TeamRequest = { id: rid(), kind, payload: clone(payload), status: "pending", created_at: new Date().toISOString() };
    d.staffReqs.unshift(row);
    d.requests.push({ ...row, user_id: STAFF_DEMO_EMAIL });
    return wait({ request: row });
  }
  return callFn("company-team", { action: "request", kind, payload });
}

export function cancelRequest(isDemo: boolean, requestId: string): Promise<unknown> {
  if (isDemo) {
    const d = D();
    d.staffReqs = d.staffReqs.filter((x) => x.id !== requestId);
    d.requests = d.requests.filter((x) => x.id !== requestId);
    return wait({ ok: true });
  }
  return callFn("company-team", { action: "cancel_request", requestId });
}

// ---- invite acceptance (signed-out) -----------------------------------------
export function lookupInvite(token: string): Promise<InvitePreview> {
  if (token === DEMO_INVITE_TOKEN) {
    const c = demoCompany();
    return wait({ invite: { firstName: "Elena", lastName: "Charalambous", email: "elena@sparkle.cy" }, company: { name: c.displayName, logoUrl: c.logoUrl ?? null } });
  }
  return callFn("company-invite-accept", { action: "lookup", token });
}

export function acceptInvite(token: string, secret: string): Promise<{ email: string }> {
  if (token === DEMO_INVITE_TOKEN) {
    if (secret.length < 8) return fail("Use at least 8 characters.");
    return wait({ email: "elena@sparkle.cy" });
  }
  return callFn("company-invite-accept", { action: "accept", token, secret });
}
