// ============================================================================
// statements Edge Function — PDF statements built from server data only.
//
// POST {
//   type:   "expenses" | "earnings",
//   period: { kind: "current" | "month" | "year", month?: 1-12, year?: number },
//   userId?: string          // admins only: statement for another account
// }
//   ->  application/pdf   |   { error }
//
// expenses = CUSTOMER Statement of Account: completed bookings paid through the
//            platform (cleaning service, platform fee, tip, refunds).
// earnings = AGENT Earnings Statement: completed jobs, tips, refunds, referral
//            bonuses and (for a year) a quarterly breakdown matching DAC7.
//
// Company identifiers come from function secrets and are omitted when unset:
// COMPANY_NAME, COMPANY_ADDRESS (lines split by "|"), COMPANY_REG_NO,
// COMPANY_TIC, VAT_NUMBER, COMPANY_EMAIL.
// ============================================================================
import { createClient } from "jsr:@supabase/supabase-js@2";
import { PDFDocument, rgb, type PDFFont, type PDFPage } from "npm:pdf-lib@1.17.1";
import fontkit from "npm:@pdf-lib/fontkit@1.1.1";
import { serve } from "../_shared/http.ts";

const admin = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  { auth: { persistSession: false } },
);

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, content-type, apikey, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Expose-Headers": "content-disposition",
};
function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...cors, "content-type": "application/json" } });
}

const env = (k: string) => (Deno.env.get(k) ?? "").trim();
const CO = {
  name: env("COMPANY_NAME"),
  address: env("COMPANY_ADDRESS"),
  regNo: env("COMPANY_REG_NO"),
  tic: env("COMPANY_TIC"),
  vat: env("VAT_NUMBER"),
  email: env("COMPANY_EMAIL"),
};
const BRAND = "Cinderella";
const ISSUER = CO.name || BRAND;
const VAT_RATE = 0.19;
// Mirrors DEFAULT_CONFIG.referral in src/data/platform.ts.
const REFERRAL = { minHours: 80, minRating: 4.0, maxCancellations: 3, referrerShare: 0.025, refereeShare: 0.025 };
// Mirrors DEFAULT_CONFIG.cleanerPerks.expertReferrerShare (used when platform_settings has none).
const EXPERT_REFERRER_SHARE = 0.035;
const nicosiaMonth = (ts: string) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Nicosia", year: "numeric", month: "2-digit" }).format(new Date(ts)).slice(0, 7);

const MONTHS = ["January","February","March","April","May","June","July","August","September","October","November","December"];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PAY: Record<string, string> = { applepay: "Apple Pay", googlepay: "Google Pay", card: "Card", cash: "Cash" };

const pad = (n: number) => String(n).padStart(2, "0");
const dmy = (iso: string) => { const [y, m, d] = String(iso).slice(0, 10).split("-"); return `${d}/${m}/${y}`; };
const round2 = (n: number) => Math.round(n * 100) / 100;
const eur = (n: number) => {
  const v = round2(n);
  const s = Math.abs(v).toLocaleString("en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return `${v < 0 ? "−" : ""}€${s}`;
};
const hrs = (n: number) => { const v = round2(n); return Number.isInteger(v) ? String(v) : String(v); };
const ref = (id: unknown) => String(id ?? "").replace(/-/g, "").slice(0, 8).toUpperCase();
const num = (v: unknown) => Number(v ?? 0) || 0;
const humanise = (s: string) => { const t = s.replace(/[_-]+/g, " ").trim(); return t ? t[0].toUpperCase() + t.slice(1) : ""; };

function cyNow() {
  const d = new Date();
  const iso = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Nicosia", year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
  const stamp = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/Nicosia", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).format(d).replace(",", "");
  const [y, m, dd] = iso.split("-").map(Number);
  return { iso, y, m, d: dd, stamp };
}
type Now = ReturnType<typeof cyNow>;

type Period = { kind: "current" | "month" | "year"; month?: number; year?: number };
type Win = { from: string; to: string; first: string; last: string; label: string; code: string; isYear: boolean };

function windowFor(p: Period, now: Now): Win | null {
  if (p?.kind === "year") {
    const y = Number(p.year ?? now.y);
    if (!Number.isInteger(y) || y < 2020 || y > now.y) return null;
    const toDate = y === now.y;
    return {
      from: `${y}-01-01`, to: `${y + 1}-01-01`, first: `${y}-01-01`, last: toDate ? now.iso : `${y}-12-31`,
      label: `Year ${y}${toDate ? " (to date)" : ""}`, code: `${y}`, isYear: true,
    };
  }
  const isMonth = p?.kind === "month";
  const y = Number(isMonth ? (p.year ?? now.y) : now.y);
  const m = Number(isMonth ? (p.month ?? now.m) : now.m);
  if (!Number.isInteger(y) || !Number.isInteger(m) || m < 1 || m > 12 || y < 2020) return null;
  if (y > now.y || (y === now.y && m > now.m)) return null;
  const toDate = y === now.y && m === now.m;
  const end = `${y}-${pad(m)}-${pad(new Date(Date.UTC(y, m, 0)).getUTCDate())}`;
  return {
    from: `${y}-${pad(m)}-01`, to: m === 12 ? `${y + 1}-01-01` : `${y}-${pad(m + 1)}-01`,
    first: `${y}-${pad(m)}-01`, last: toDate ? now.iso : end,
    label: `${MONTHS[m - 1]} ${y}${toDate ? " (to date)" : ""}`, code: `${y}${pad(m)}`, isYear: false,
  };
}

// DejaVu Sans covers Latin + Greek in one file (Greek names render correctly).
let REG: Uint8Array | null = null;
let BLD: Uint8Array | null = null;
async function loadFonts() {
  if (REG && BLD) return;
  const base = "https://cdn.jsdelivr.net/npm/dejavu-fonts-ttf@2.37.3/ttf/";
  const [a, b] = await Promise.all([fetch(base + "DejaVuSans.ttf"), fetch(base + "DejaVuSans-Bold.ttf")]);
  if (!a.ok || !b.ok) throw new Error(`font fetch failed (${a.status}/${b.status})`);
  REG = new Uint8Array(await a.arrayBuffer());
  BLD = new Uint8Array(await b.arrayBuffer());
}

type Line = {
  date: string; time: string; ref: string; title: string; sub: string;
  hours: number; rate: number; service: number; fee: number; earned: number; tip: number; refund: number; total: number;
};
type Bonus = { month: string; desc: string; basis: number; share: number; amount: number };

// Referral bonuses accrue per completed calendar month (month fully ended).
async function referralBonuses(
  uid: string, me: Record<string, unknown>, win: Win, now: Now,
): Promise<Bonus[]> {
  const months: string[] = [];
  for (let d = win.from; d < win.to;) {
    const [y, m] = d.split("-").map(Number);
    const next = m === 12 ? `${y + 1}-01-01` : `${y}-${pad(m + 1)}-01`;
    if (next <= now.iso) months.push(d.slice(0, 7));
    d = next;
  }
  if (!months.length) return [];

  type P = { id: string; desc: string; share: (month: string) => number };
  const parts: P[] = [];
  const myCode = String(me.referral_code ?? "");
  if (myCode) {
    const [{ data }, { data: st }, { data: ps }] = await Promise.all([
      admin.from("users").select("id, name, account_no").eq("referred_by_code", myCode).eq("is_agent", true),
      admin.from("cleaner_stats").select("level, expert_since").eq("user_id", uid).maybeSingle(),
      admin.from("platform_settings").select("rewards").eq("id", 1).maybeSingle(),
    ]);
    // Expert (4) and Royal (5) get platform_settings.rewards.cleanerPerks.expertReferrerShare,
    // for months starting on/after the Cyprus month they first reached Expert (expert_since).
    const raw = (ps?.rewards as { cleanerPerks?: { expertReferrerShare?: number } } | null)?.cleanerPerks?.expertReferrerShare;
    const expert = typeof raw === "number" && Number.isFinite(raw) ? raw : EXPERT_REFERRER_SHARE;
    const expertFrom = Number(st?.level ?? 1) >= 4 && st?.expert_since ? nicosiaMonth(String(st.expert_since)) : null;
    const myShare = (mo: string) => (expertFrom && mo >= expertFrom ? expert : REFERRAL.referrerShare);
    for (const r of data ?? []) {
      if (r.id === uid) continue;
      parts.push({ id: r.id, desc: `Referral: ${r.name || "member"} (Acc. ${r.account_no ?? "-"})`, share: myShare });
    }
  }
  const byCode = String(me.referred_by_code ?? "");
  if (byCode) {
    const { data } = await admin.from("users").select("id, account_no").eq("referral_code", byCode).maybeSingle();
    if (data && data.id !== uid) parts.push({ id: uid, desc: `Referred member bonus (referred by Acc. ${data.account_no ?? "-"})`, share: () => REFERRAL.refereeShare });
  }
  if (!parts.length) return [];

  const ids = [...new Set(parts.map((p) => p.id))];
  const from = `${months[0]}-01`;
  // Completed jobs come from counted_jobs(): backed by a live booking of the same
  // customer and cleaner, one per booking, not fully refunded, never self-booked.
  const jobQs = await Promise.all(ids.map((id) =>
    admin.rpc("counted_jobs", { uid: id }).select("cleaner_uid, date, duration_hours, rate_per_hour, cleaner_pay")
      .gte("date", from).lt("date", win.to)));
  for (const q of jobQs) if (q.error) throw q.error;
  const jobRows = jobQs.flatMap((q) => (q.data ?? []) as { cleaner_uid: string; date: string; duration_hours: number | null; rate_per_hour: number | null; cleaner_pay: number | null }[]);
  const [cancQ, verQ, revQ] = await Promise.all([
    admin.from("jobs").select("cleaner_uid, cleaner_cancelled_at")
      .in("cleaner_uid", ids).not("cleaner_cancelled_at", "is", null)
      .gte("cleaner_cancelled_at", from).lt("cleaner_cancelled_at", win.to),
    admin.from("identity_verifications").select("user_id").in("user_id", ids).eq("status", "verified"),
    admin.from("reviews").select("cleaner_id, rating").in("cleaner_id", ids),
  ]);
  for (const q of [cancQ, verQ, revQ]) if (q.error) throw q.error;

  const verified = new Set((verQ.data ?? []).map((v) => v.user_id));
  const rating = new Map<string, { s: number; n: number }>();
  for (const r of revQ.data ?? []) {
    const k = String(r.cleaner_id); const cur = rating.get(k) ?? { s: 0, n: 0 };
    cur.s += num(r.rating); cur.n += 1; rating.set(k, cur);
  }
  const agg = new Map<string, { h: number; e: number; c: number }>();
  const key = (id: string, mo: string) => `${id}|${mo}`;
  for (const j of jobRows) {
    const k = key(j.cleaner_uid, String(j.date).slice(0, 7)); const cur = agg.get(k) ?? { h: 0, e: 0, c: 0 };
    const gross = num(j.rate_per_hour) * num(j.duration_hours);
    cur.h += num(j.duration_hours); cur.e += j.cleaner_pay == null ? gross : num(j.cleaner_pay); agg.set(k, cur);
  }
  for (const c of cancQ.data ?? []) {
    const k = key(c.cleaner_uid, String(c.cleaner_cancelled_at).slice(0, 7)); const cur = agg.get(k) ?? { h: 0, e: 0, c: 0 };
    cur.c += 1; agg.set(k, cur);
  }

  const out: Bonus[] = [];
  for (const mo of months) {
    const [y, m] = mo.split("-").map(Number);
    for (const p of parts) {
      const a = agg.get(key(p.id, mo));
      if (!a || a.h < REFERRAL.minHours || a.c > REFERRAL.maxCancellations) continue;
      if (!verified.has(p.id)) continue;
      const r = rating.get(p.id);
      if (r && r.s / r.n < REFERRAL.minRating) continue;
      const share = p.share(mo);
      const amount = round2(a.e * share);
      if (amount > 0) out.push({ month: `${MONTHS[m - 1]} ${y}`, desc: p.desc, basis: a.e, share, amount });
    }
  }
  return out;
}

serve("statements", async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "POST only" }, 405);

  const auth = req.headers.get("authorization");
  if (!auth?.startsWith("Bearer ")) return json({ error: "not authenticated" }, 401);
  const { data: userData, error: authErr } = await admin.auth.getUser(auth.slice(7));
  if (authErr || !userData.user) return json({ error: "not authenticated" }, 401);
  const caller = userData.user.id;
  let uid = caller;

  let type: "expenses" | "earnings" = "expenses";
  let period: Period = { kind: "current" };
  let target: unknown = null;
  try {
    const body = await req.json();
    type = body.type === "earnings" ? "earnings" : "expenses";
    if (body.period && typeof body.period === "object") period = body.period as Period;
    target = body.userId;
  } catch { return json({ error: "bad json" }, 400); }

  const isAdminCall = !!target && target !== caller;
  if (isAdminCall) {
    if (typeof target !== "string" || !UUID.test(target)) return json({ error: "bad userId" }, 400);
    const { data: isAdmin } = await admin.from("admins").select("user_id").eq("user_id", caller).maybeSingle();
    if (!isAdmin) return json({ error: "not an admin" }, 403);
    uid = target;
  }

  const now = cyNow();
  const win = windowFor(period, now);
  if (!win) return json({ error: "bad period" }, 400);
  const isEarn = type === "earnings";

  const { data: me, error: meErr } = await admin.from("users")
    .select("name, email, phone, account_no, agent_profile, referral_code, referred_by_code, is_agent")
    .eq("id", uid).maybeSingle();
  if (meErr) throw meErr;
  if (!me) return json({ error: "account not found" }, 404);
  const ap = (me.agent_profile ?? {}) as Record<string, unknown>;

  // ---- gather lines --------------------------------------------------------
  const lines: Line[] = [];
  let bonuses: Bonus[] = [];
  let verifiedDoc = "";
  let taxRow: Record<string, unknown> | null = null;

  if (!isEarn) {
    const { data, error } = await admin.from("bookings")
      .select("id, date, time, duration_hours, total, commission, tip, refund, payment_method, cleaner_id, cleaner_name, address_nickname, address")
      .eq("user_id", uid).eq("status", "completed")
      .gte("date", win.from).lt("date", win.to)
      .order("date", { ascending: true }).order("time", { ascending: true });
    if (error) throw error;
    const rows = data ?? [];
    const cids = [...new Set(rows.map((b) => String(b.cleaner_id ?? "")).filter((x) => UUID.test(x)))];
    const acc = new Map<string, string>();
    if (cids.length) {
      const { data: cs } = await admin.from("users").select("id, account_no").in("id", cids);
      for (const c of cs ?? []) acc.set(c.id, String(c.account_no ?? ""));
    }
    for (const b of rows) {
      const total = num(b.total), fee = num(b.commission), tip = num(b.tip);
      const refunded = (b.refund as { status?: string } | null)?.status === "approved";
      const refund = refunded ? total : 0;
      const cAcc = acc.get(String(b.cleaner_id ?? ""));
      const sub = [cAcc ? `Acc. ${cAcc}` : "", b.time, b.address_nickname,
        PAY[String(b.payment_method)] ?? humanise(String(b.payment_method ?? "")), refunded ? "Refunded" : ""]
        .filter(Boolean).join(" · ");
      lines.push({
        date: String(b.date), time: String(b.time ?? ""), ref: ref(b.id),
        title: String(b.cleaner_name || "Cleaner"), sub,
        hours: num(b.duration_hours), rate: 0, service: total - fee, fee, earned: 0, tip, refund,
        total: total + tip - refund,
      });
    }
  } else {
    const { data, error } = await admin.from("jobs")
      .select("id, booking_id, date, time, duration_hours, rate_per_hour, cleaner_pay, customer_name, address")
      .eq("cleaner_uid", uid).eq("status", "completed")
      .gte("date", win.from).lt("date", win.to)
      .order("date", { ascending: true }).order("time", { ascending: true });
    if (error) throw error;
    const rows = data ?? [];
    const bids = [...new Set(rows.map((j) => String(j.booking_id ?? "")).filter((x) => UUID.test(x)))];
    const bk = new Map<string, { tip: number; refunded: boolean }>();
    if (bids.length) {
      const { data: bs, error: bErr } = await admin.from("bookings").select("id, tip, refund").in("id", bids);
      if (bErr) throw bErr;
      for (const b of bs ?? []) bk.set(b.id, { tip: num(b.tip), refunded: (b.refund as { status?: string } | null)?.status === "approved" });
    }
    for (const j of rows) {
      const rate = num(j.rate_per_hour), hours = num(j.duration_hours);
      const gross = rate * hours;
      const earned = j.cleaner_pay == null ? gross : num(j.cleaner_pay);
      const b = bk.get(String(j.booking_id ?? ""));
      const tip = b?.tip ?? 0;
      const refund = b?.refunded ? earned : 0;
      const city = String(j.address ?? "").split(",").map((s) => s.trim()).filter(Boolean).pop() ?? "";
      lines.push({
        date: String(j.date), time: String(j.time ?? ""), ref: ref(j.booking_id || j.id),
        title: String(j.customer_name || "Customer"),
        sub: [j.time, city, b?.refunded ? "Refunded to customer" : ""].filter(Boolean).join(" · "),
        hours, rate, service: gross, fee: Math.max(0, gross - earned), earned, tip, refund,
        total: earned + tip - refund,
      });
    }
    const [bon, ver, tax] = await Promise.all([
      referralBonuses(uid, me, win, now),
      admin.from("identity_verifications").select("doc_type").eq("user_id", uid).eq("status", "verified").limit(1),
      admin.from("tax_details").select("legal_name, tin, tin_country, address, city, postcode, country, vat_number").eq("user_id", uid).maybeSingle(),
    ]);
    bonuses = bon;
    taxRow = (tax.data as Record<string, unknown> | null) ?? null;
    const dt = ver.data?.[0]?.doc_type;
    if (dt) {
      const d = String(dt).toLowerCase();
      verifiedDoc = d === "id" || d === "id_card" || d === "national_id" ? "ID card"
        : d === "passport" ? "Passport" : d.startsWith("residence") ? "Residence permit"
        : d.startsWith("driv") ? "Driving licence" : humanise(d);
    }
  }

  const sum = (f: (l: Line) => number) => round2(lines.reduce((s, l) => s + f(l), 0));
  const T_ = {
    count: lines.length, hours: sum((l) => l.hours), service: sum((l) => l.service), fee: sum((l) => l.fee),
    earned: sum((l) => l.earned), tip: sum((l) => l.tip), refund: sum((l) => l.refund), total: sum((l) => l.total),
    bonus: round2(bonuses.reduce((s, b) => s + b.amount, 0)),
  };
  const grand = round2(T_.total + T_.bonus);

  const accNo = String(me.account_no ?? "").trim() || ref(uid);
  const stmtNo = `${isEarn ? "ES" : "CS"}-${accNo}-${win.code}`;
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify({
    stmtNo, uid, type, first: win.first, last: win.last, issued: now.stamp,
    lines: lines.map((l) => [l.ref, l.date, round2(l.total)]), bonuses: bonuses.map((b) => [b.month, b.amount]), totals: T_,
  }))));
  const hash = [...digest].map((x) => x.toString(16).padStart(2, "0")).join("");
  const code = hash.slice(0, 16).toUpperCase().match(/.{4}/g)!.join("-");

  // ---- PDF -----------------------------------------------------------------
  await loadFonts();
  const pdf = await PDFDocument.create();
  pdf.registerFontkit(fontkit);
  const font = await pdf.embedFont(REG!, { subset: true });
  const bold = await pdf.embedFont(BLD!, { subset: true });
  const title = isEarn ? "Earnings Statement" : "Statement of Account";
  const subtitle = isEarn ? "Income summary for tax purposes" : "Payments for cleaning services";
  pdf.setTitle(`${title} ${stmtNo}`);
  pdf.setSubject(`${title} — ${win.label}`);
  pdf.setAuthor(ISSUER);
  pdf.setCreator(ISSUER);
  pdf.setProducer(ISSUER);
  pdf.setCreationDate(new Date());

  const W = 595, H = 842, M = 44, RE = W - M, BOTTOM = 66;
  const ink = rgb(0.10, 0.11, 0.13);
  const ink2 = rgb(0.25, 0.27, 0.31);
  const muted = rgb(0.46, 0.48, 0.53);
  const rule = rgb(0.86, 0.87, 0.90);
  const zebra = rgb(0.968, 0.971, 0.978);
  const panel = rgb(0.955, 0.960, 0.970);
  const accent = isEarn ? rgb(0.035, 0.52, 0.76) : rgb(0.27, 0.31, 0.82);
  const accentSoft = isEarn ? rgb(0.91, 0.96, 0.99) : rgb(0.93, 0.94, 0.99);
  const white = rgb(1, 1, 1);
  const faint = rgb(0.88, 0.92, 0.98);

  const pages: PDFPage[] = [];
  let page = pdf.addPage([W, H]); pages.push(page);
  let y = H;

  const T = (s: string, x: number, yy: number, size: number, f: PDFFont = font, color = ink) =>
    page.drawText(s, { x, y: yy, size, font: f, color });
  const TR = (s: string, xr: number, yy: number, size: number, f: PDFFont = font, color = ink) =>
    page.drawText(s, { x: xr - f.widthOfTextAtSize(s, size), y: yy, size, font: f, color });
  const clip = (s: string, size: number, maxW: number, f: PDFFont = font) => {
    if (f.widthOfTextAtSize(s, size) <= maxW) return s;
    let out = s;
    while (out.length > 1 && f.widthOfTextAtSize(out + "…", size) > maxW) out = out.slice(0, -1);
    return out + "…";
  };
  const wrap = (s: string, size: number, maxW: number, f: PDFFont = font) => {
    const out: string[] = []; let cur = "";
    for (const w of s.split(/\s+/).filter(Boolean)) {
      const next = cur ? `${cur} ${w}` : w;
      if (f.widthOfTextAtSize(next, size) <= maxW) cur = next;
      else { if (cur) out.push(cur); cur = w; }
    }
    if (cur) out.push(cur);
    return out;
  };
  const hline = (yy: number, x1 = M, x2 = RE, t = 0.6, c = rule) =>
    page.drawLine({ start: { x: x1, y: yy }, end: { x: x2, y: yy }, thickness: t, color: c });

  const newPage = () => {
    page = pdf.addPage([W, H]); pages.push(page);
    T(BRAND, M, H - M, 12, bold, accent);
    TR(`${title} · ${stmtNo}`, RE, H - M + 1, 8.5, font, muted);
    hline(H - M - 9, M, RE, 0.8);
    y = H - M - 32;
  };
  const ensure = (h: number, onBreak?: () => void) => {
    if (y - h < BOTTOM) { newPage(); onBreak?.(); }
  };
  const section = (s: string) => {
    ensure(64);
    T(s, M, y, 11, bold, ink);
    y -= 8; hline(y, M, RE, 0.8); y -= 18;
  };

  // ---- header band ----
  const bandH = 96;
  page.drawRectangle({ x: 0, y: H - bandH, width: W, height: bandH, color: accent });
  T(BRAND, M, H - 50, 24, bold, white);
  if (CO.name) T(clip(CO.name, 9, 240), M, H - 68, 9, font, faint);
  TR(title, RE, H - 42, 15, bold, white);
  TR(subtitle, RE, H - 58, 9, font, faint);
  TR(win.label, RE, H - 76, 10.5, bold, white);
  y = H - bandH - 28;

  // ---- parties ----
  const colW = (RE - M) / 2 - 12;
  const block = (x: number, heading: string, first: string, rows: string[]) => {
    let yy = y;
    T(heading, x, yy, 7.5, bold, muted); yy -= 15;
    T(clip(first, 10.5, colW, bold), x, yy, 10.5, bold, ink); yy -= 14;
    for (const r of rows) for (const w of wrap(r, 8.5, colW)) { T(w, x, yy, 8.5, font, ink2); yy -= 12; }
    return yy;
  };
  const issuerRows = [
    ...CO.address.split(/\s*\|\s*/).filter(Boolean),
    CO.regNo && `Company reg. no. ${CO.regNo}`,
    CO.tic && `Tax identification code (TIC) ${CO.tic}`,
    CO.vat && `VAT reg. no. ${CO.vat}`,
    CO.email,
  ].filter(Boolean) as string[];
  const payout = String(ap.payoutNumber ?? "");
  const tx = isEarn ? taxRow : null;
  const recRows = [
    tx ? [tx.address, [tx.postcode, tx.city].filter(Boolean).join(" "), tx.country].filter(Boolean).join(", ") : "",
    tx ? `Tax ID (TIN) ${tx.tin} (${tx.tin_country})` : "",
    tx?.vat_number ? `VAT reg. no. ${tx.vat_number}` : "",
    `Account no. ${accNo}`,
    String(me.email ?? ""),
    String(me.phone ?? ""),
    isEarn && !tx && ap.city ? String(ap.city) : "",
    isEarn ? (verifiedDoc ? `Identity verified (${verifiedDoc})` : "Identity not verified") : "",
    isEarn && payout ? `Payout: ${ap.payoutType === "card" ? "card" : "bank account"} ${payout}` : "",
  ].filter(Boolean);
  const yL = block(M, "ISSUED BY", ISSUER, issuerRows);
  const yR = block(M + colW + 24, isEarn ? "SERVICE PROVIDER" : "CUSTOMER", String(tx?.legal_name || me.name || "Account holder"), recRows);
  y = Math.min(yL, yR) - 12;

  // ---- meta strip ----
  const stripH = 40;
  page.drawRectangle({ x: M, y: y - stripH, width: RE - M, height: stripH, color: panel });
  const cells: [string, string][] = [
    ["Statement no.", stmtNo],
    ["Statement period", `${dmy(win.first)} – ${dmy(win.last)}`],
    ["Date of issue", dmy(now.iso)],
    ["Currency", "EUR"],
  ];
  const cwt = [0.25, 0.36, 0.21, 0.18];
  let mx = M + 12;
  cells.forEach(([k, v], i) => {
    const cw = (RE - M) * cwt[i];
    T(k.toUpperCase(), mx, y - 15, 6.5, bold, muted);
    T(clip(v, 9, cw - 16, bold), mx, y - 29, 9, bold, ink);
    mx += cw;
  });
  y -= stripH + 26;

  // ---- summary ----
  section("Summary");
  const sumRows: [string, string, boolean][] = isEarn
    ? [
      ["Completed jobs", String(T_.count), false],
      ["Hours worked", hrs(T_.hours), false],
      ["Gross job value", eur(T_.service), false],
      ["Platform fees deducted", eur(-T_.fee), false],
      ["Net earnings from jobs", eur(T_.earned), false],
      ["Tips", eur(T_.tip), false],
      ...(T_.refund ? [["Refunds to customers", eur(-T_.refund), false] as [string, string, boolean]] : []),
      ...(T_.bonus ? [["Referral bonuses", eur(T_.bonus), false] as [string, string, boolean]] : []),
    ]
    : [
      ["Completed bookings", String(T_.count), false],
      ["Hours", hrs(T_.hours), false],
      ["Cleaning services", eur(T_.service), false],
      ["Platform service fees", eur(T_.fee), false],
      ...(CO.vat ? [["of which VAT 19%", eur(T_.fee * VAT_RATE / (1 + VAT_RATE)), true] as [string, string, boolean]] : []),
      ["Tips", eur(T_.tip), false],
      ...(T_.refund ? [["Refunds", eur(-T_.refund), false] as [string, string, boolean]] : []),
    ];
  const cardW = 176, listRight = RE - cardW - 22;
  const boxH = Math.max(sumRows.length * 18 + 4, 92);
  ensure(boxH + 12);
  let yy = y;
  for (const [k, v, sub] of sumRows) {
    T(k, sub ? M + 12 : M, yy, sub ? 8.5 : 9.5, font, sub ? muted : ink2);
    TR(v, listRight, yy, sub ? 8.5 : 9.5, sub ? font : bold, sub ? muted : ink);
    page.drawLine({ start: { x: M, y: yy - 6 }, end: { x: listRight, y: yy - 6 }, thickness: 0.4, color: rule });
    yy -= 18;
  }
  const cardTop = y + 10;
  page.drawRectangle({ x: RE - cardW, y: cardTop - boxH, width: cardW, height: boxH, color: accentSoft });
  page.drawRectangle({ x: RE - cardW, y: cardTop - boxH, width: 3, height: boxH, color: accent });
  T(isEarn ? "TOTAL INCOME" : "TOTAL PAID", RE - cardW + 16, cardTop - 24, 8, bold, accent);
  T(eur(isEarn ? grand : T_.total), RE - cardW + 16, cardTop - 52, 20, bold, ink);
  T(win.label, RE - cardW + 16, cardTop - 70, 8, font, muted);
  y = Math.min(yy, cardTop - boxH) - 22;

  // ---- quarterly breakdown (agent, year) ----
  if (isEarn && win.isYear) {
    section("Quarterly breakdown");
    const qc = [RE - 300, RE - 220, RE - 110, RE];
    const qHead = () => {
      page.drawRectangle({ x: M, y: y - 6, width: RE - M, height: 20, color: panel });
      T("Quarter", M + 8, y, 8, bold, muted);
      ["Jobs", "Hours", "Fees deducted", "Earnings"].forEach((h, i) => TR(h, qc[i] - 8, y, 8, bold, muted));
      y -= 22;
    };
    ensure(130); qHead();
    const qs = [0, 1, 2, 3].map((q) => {
      const ls = lines.filter((l) => Math.floor((Number(l.date.slice(5, 7)) - 1) / 3) === q);
      return { n: ls.length, h: ls.reduce((s, l) => s + l.hours, 0), f: ls.reduce((s, l) => s + l.fee, 0), e: ls.reduce((s, l) => s + l.total, 0) };
    });
    const yr = win.code;
    const qLabel = ["Jan – Mar", "Apr – Jun", "Jul – Sep", "Oct – Dec"];
    qs.forEach((q, i) => {
      T(`Q${i + 1} ${yr}`, M + 8, y, 9, bold, ink);
      T(qLabel[i], M + 70, y, 8.5, font, muted);
      TR(String(q.n), qc[0] - 8, y, 9); TR(hrs(q.h), qc[1] - 8, y, 9);
      TR(eur(q.f), qc[2] - 8, y, 9); TR(eur(q.e), qc[3] - 8, y, 9, bold);
      hline(y - 7, M, RE, 0.4); y -= 20;
    });
    T("Total", M + 8, y, 9, bold, ink);
    TR(String(T_.count), qc[0] - 8, y, 9, bold); TR(hrs(T_.hours), qc[1] - 8, y, 9, bold);
    TR(eur(T_.fee), qc[2] - 8, y, 9, bold); TR(eur(T_.total), qc[3] - 8, y, 9, bold, accent);
    y -= 28;
  }

  // ---- detail table ----
  section(isEarn ? "Completed jobs" : "Completed bookings");
  const cx = { hours: RE - 226, a: RE - 172, b: RE - 116, tip: RE - 64, total: RE };
  const xDesc = M + 76, descMax = cx.hours - 34 - xDesc;
  const heads = isEarn ? ["Hours", "Rate/h", "Earned", "Tip", "Total"] : ["Hours", "Service", "Fee", "Tip", "Total"];
  const tHead = () => {
    page.drawRectangle({ x: M, y: y - 6, width: RE - M, height: 20, color: panel });
    T("Date / Ref.", M + 6, y, 8, bold, muted);
    T(isEarn ? "Customer" : "Cleaner", xDesc, y, 8, bold, muted);
    [cx.hours, cx.a, cx.b, cx.tip, cx.total].forEach((x, i) => TR(heads[i], x - 6, y, 8, bold, muted));
    y -= 24;
  };
  ensure(80); tHead();
  const rowH = 28;
  if (!lines.length) {
    T("No completed activity in this period.", M + 6, y, 9, font, muted);
    y -= rowH;
  } else {
    lines.forEach((l, i) => {
      ensure(rowH + 4, tHead);
      if (i % 2 === 1) page.drawRectangle({ x: M, y: y - rowH + 13, width: RE - M, height: rowH, color: zebra });
      T(dmy(l.date), M + 6, y, 8.5, bold, ink);
      T(l.ref, M + 6, y - 11, 7, font, muted);
      T(clip(l.title, 9, descMax, bold), xDesc, y, 9, bold, ink);
      if (l.sub) T(clip(l.sub, 7.5, descMax), xDesc, y - 11, 7.5, font, muted);
      TR(hrs(l.hours), cx.hours - 6, y, 9);
      TR(eur(isEarn ? l.rate : l.service), cx.a - 6, y, 9);
      TR(eur(isEarn ? l.earned : l.fee), cx.b - 6, y, 9);
      TR(eur(l.tip), cx.tip - 6, y, 9, font, l.tip ? ink : muted);
      TR(eur(l.total), cx.total - 6, y, 9, bold, l.refund ? muted : ink);
      if (l.refund) TR(`refund ${eur(-l.refund)}`, cx.total - 6, y - 11, 7, font, muted);
      y -= rowH;
    });
  }
  ensure(30);
  page.drawRectangle({ x: M, y: y - 6, width: RE - M, height: 22, color: accentSoft });
  T("Totals", xDesc, y + 1, 9.5, bold, ink);
  TR(hrs(T_.hours), cx.hours - 6, y + 1, 9, bold);
  if (!isEarn) TR(eur(T_.service), cx.a - 6, y + 1, 9, bold);
  TR(eur(isEarn ? T_.earned : T_.fee), cx.b - 6, y + 1, 9, bold);
  TR(eur(T_.tip), cx.tip - 6, y + 1, 9, bold);
  TR(eur(T_.total), cx.total - 6, y + 1, 9.5, bold, accent);
  y -= 36;

  // ---- referral bonuses ----
  if (bonuses.length) {
    section("Referral bonuses");
    const rc = { basis: RE - 150, rate: RE - 80, amt: RE };
    const rHead = () => {
      page.drawRectangle({ x: M, y: y - 6, width: RE - M, height: 20, color: panel });
      T("Month", M + 6, y, 8, bold, muted); T("Description", M + 100, y, 8, bold, muted);
      TR("Basis", rc.basis - 6, y, 8, bold, muted); TR("Rate", rc.rate - 6, y, 8, bold, muted); TR("Bonus", rc.amt - 6, y, 8, bold, muted);
      y -= 22;
    };
    ensure(60); rHead();
    for (const b of bonuses) {
      ensure(24, rHead);
      T(b.month, M + 6, y, 8.5, bold, ink);
      T(clip(b.desc, 8.5, rc.basis - 60 - (M + 100)), M + 100, y, 8.5, font, ink2);
      TR(eur(b.basis), rc.basis - 6, y, 8.5); TR(`${(b.share * 100).toFixed(1)}%`, rc.rate - 6, y, 8.5);
      TR(eur(b.amount), rc.amt - 6, y, 9, bold);
      hline(y - 7, M, RE, 0.4); y -= 20;
    }
    T("Total", M + 100, y, 9, bold, ink); TR(eur(T_.bonus), rc.amt - 6, y, 9.5, bold, accent);
    y -= 30;
  }

  // ---- important information ----
  const notes: string[] = isEarn
    ? [
      `You provide cleaning services through ${ISSUER} as an independent, self-employed contractor. This statement lists the income you received through the platform for completed jobs dated within the statement period.`,
      `${ISSUER} has not deducted income tax, social insurance or GESY contributions from these amounts. You are responsible for declaring this income to the Cyprus Tax Department, paying your own social insurance and GESY contributions, and registering for VAT if your taxable turnover exceeds the registration threshold.`,
      `Platform service fees are charged to customers in addition to your hourly rate and are not part of your income. "Platform fees deducted" shows any amount retained from the job value.`,
      `Tips are paid to you in full. Where a customer received a refund, the refunded amount is deducted from your income.`,
      ...(bonuses.length ? [`Referral bonuses are calculated for each completed calendar month under the referral programme terms and form part of your taxable income.`] : []),
      `Under Council Directive (EU) 2021/514 (DAC7), ${ISSUER} reports the income of sellers on the platform, broken down by quarter, to the Cyprus Tax Department each year. Those reports are prepared from the same records as this statement.`,
      `Amounts are in euro (EUR). Keep this statement with your tax records for at least six years.`,
      `The verification code in the footer identifies this statement in ${ISSUER}'s records${CO.email ? `; to confirm its authenticity, contact ${CO.email}` : ""}.`,
    ]
    : [
      `${ISSUER} operates an online marketplace connecting customers with independent, self-employed cleaners. The cleaning services listed are supplied by the named cleaner, not by ${ISSUER}.`,
      CO.vat
        ? `Platform service fees include VAT at 19% (VAT reg. no. ${CO.vat}). Cleaning service amounts include VAT only where the cleaner is registered for VAT.`
        : `${ISSUER} is not registered for VAT and has not charged VAT on platform service fees. Cleaning service amounts include VAT only where the cleaner is registered for VAT.`,
      `Card, Apple Pay and Google Pay payments were collected through the platform on behalf of the cleaner. Tips are passed to the cleaner in full. Refunded bookings are shown with the refunded amount deducted.`,
      `This statement summarises payments made through the platform for completed bookings dated within the statement period. It is not a VAT invoice. Receipts for cleaning services are issued by the cleaner.`,
      `The verification code in the footer identifies this statement in ${ISSUER}'s records${CO.email ? `; for questions or to confirm its authenticity, contact ${CO.email}` : ""}.`,
    ];
  section("Important information");
  const noteW = RE - M - 16;
  notes.forEach((n, i) => {
    const ws = wrap(n, 8, noteW);
    ensure(Math.min(ws.length, 3) * 11 + 4);
    T(`${i + 1}.`, M, y, 8, bold, muted);
    for (const w of ws) { ensure(11); T(w, M + 16, y, 8, font, ink2); y -= 11; }
    y -= 5;
  });

  // ---- footer on every page ----
  pages.forEach((p, i) => {
    p.drawLine({ start: { x: M, y: 50 }, end: { x: RE, y: 50 }, thickness: 0.6, color: rule });
    p.drawText(`${ISSUER} · ${stmtNo}`, { x: M, y: 38, size: 7.5, font: bold, color: muted });
    const pg = `Page ${i + 1} of ${pages.length}`;
    p.drawText(pg, { x: RE - font.widthOfTextAtSize(pg, 7.5), y: 38, size: 7.5, font, color: muted });
    p.drawText(`Issued ${now.stamp} (Cyprus time) · Verification code ${code}`, { x: M, y: 27, size: 7, font, color: muted });
  });

  const bytes = await pdf.save();

  await admin.from("audit_log").insert({
    entity_type: "statement", entity_id: stmtNo, action: "issued", actor_uid: caller,
    new_data: { code, hash, user_id: uid, type, period: { first: win.first, last: win.last }, totals: { ...T_, grand } },
  }).then(() => {}, () => {});
  if (isAdminCall) {
    await admin.from("admin_actions").insert({
      admin_uid: caller, action: "download_statement", target_type: "user", target_id: uid, detail: { type, period, stmtNo, code },
    }).then(() => {}, () => {});
  }

  const fname = `cinderella-${isEarn ? "earnings" : "expenses"}-statement-${win.code}.pdf`;
  return new Response(bytes, {
    status: 200,
    headers: {
      ...cors, "content-type": "application/pdf", "cache-control": "no-store",
      "content-disposition": `attachment; filename="${fname}"`,
    },
  });
});
