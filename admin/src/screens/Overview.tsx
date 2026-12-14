import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link, useNavigate } from "react-router-dom";
import { CalendarDays, Check as CheckIcon, CheckCircle2, ChevronDown, ChevronRight, Info, Minus, Pencil, Trash2, X } from "lucide-react";
import { Row, call, useApi } from "../api";
import { Card, Loading, Stat, fmtTime, money } from "../ui";
import { Application } from "./Applications";
import { PromoPreview } from "../previews";

function monthLabel(from: string, to: string) {
  const d = (s: string, o: Intl.DateTimeFormatOptions) => new Date(`${s}T12:00:00Z`).toLocaleDateString("en-GB", { timeZone: "UTC", ...o });
  return `${d(from, { day: "numeric" })}–${d(to, { day: "numeric", month: "short", year: "numeric" })}`;
}

export default function Overview() {
  const nav = useNavigate();
  const { data, error, updatedAt } = useApi<Row>("overview", {}, 10000);
  const [help, setHelp] = useState(false);
  const s = data?.stats;
  const mo = s?.month;
  const monthDone = `/bookings?status=completed&who=real&from=${data?.monthStart}&to=${data?.monthEnd}`;

  return (
    <>
      <div className="between mb">
        <h1 style={{ margin: 0 }}>Overview</h1>
        <span className={`live ${error ? "off" : ""}`}>
          <span className="live-dot" /> {error ? "Reconnecting…" : `Live${updatedAt ? ` · ${updatedAt.toLocaleTimeString("en-GB")}` : ""}`}
        </span>
      </div>
      <div className="grid split even">
        <div className="col">
          {!data && <Loading error={error} loading={!error} />}
          {s && (
            <>
          <div className="section-title">Needs you</div>
          <div className="grid stats">
            <Stat to="/support" label="Customer queries" value={s.support.awaiting} hot={s.support.awaiting > 0} />
            <Stat to="/bookings?refund=pending&who=real" label="Pending refunds" value={s.refundsPending.count} hot={s.refundsPending.count > 0} />
            <Stat to="/reports" label="Chat reports" value={s.openReports} hot={s.openReports > 0} />
          </div>

          <div className="section-title">Monthly Statistics · {monthLabel(data.monthStart, data.monthEnd)}</div>
          <div className="grid stats">
            <Stat to={monthDone} label="Commission" value={money(mo.commission)} />
            <Stat to={`/bookings?refund=approved&who=real&from=${data.monthStart}&to=${data.monthEnd}`} label="Refunded" value={money(mo.refunds)} />
            <Stat label="Net Profit" value={money(mo.net)} />
          </div>
            </>
          )}
        {data ? (
          <Card
            className="grow"
            title={`Issues (${data.issues.length})`}
            right={<button className="iconbtn" title="What can appear here" aria-label="What can appear here" onClick={() => setHelp(true)}><Info size={18} /></button>}
          >
            {data.issues.length === 0 ? (
              <div className="ok"><CheckCircle2 size={18} /> No issues detected</div>
            ) : (
              data.issues.map((i: Row, n: number) => (
                <div className={`issue ${i.link ? "click" : ""}`} key={n} onClick={() => i.link && nav(i.link)}>
                  <span className={`dot ${i.severity}`} />
                  <div style={{ flex: 1 }}>
                    <div style={{ fontWeight: 600 }}>{i.title}</div>
                    <div className="muted small">{[i.who, i.detail].filter(Boolean).join(" · ")}</div>
                  </div>
                  {i.link && <ChevronRight size={16} className="muted" />}
                </div>
              ))
            )}
          </Card>
        ) : <Card className="grow" title="Issues"><Loading error={error} loading={!error} /></Card>}
        </div>
        <CommissionSettings />
      </div>

      <ApplicationsCard />
      {help && <IssuesHelp onClose={() => setHelp(false)} />}
    </>
  );
}

function ApplicationsCard() {
  const { data, error, loading, reload } = useApi<Row[]>("applications", { status: "all" }, 60_000);
  const [tab, setTab] = useState<"review" | "changes">("review");
  const [openId, setOpenId] = useState<string | null>(null);
  const all = data ?? [];
  const waiting = all.filter((a) => a.agent_status === "review");
  const changes = all.filter((a) => a.agent_status === "changes");
  const rows = tab === "review" ? waiting : changes;
  const open = all.find((a) => a.id === openId);

  return (
    <Card title={`Applications (${waiting.length})`}>
      <div className="tabs">
        <button className={tab === "review" ? "on" : ""} onClick={() => setTab("review")}>Waiting<span className="n">{waiting.length}</span></button>
        <button className={tab === "changes" ? "on" : ""} onClick={() => setTab("changes")}>Changes requested<span className="n">{changes.length}</span></button>
      </div>
      <Loading error={error} loading={loading && !data} />
      {data && !rows.length && (
        tab === "review" ? <div className="ok"><CheckCircle2 size={18} /> Nothing to review</div> : <div className="muted">None.</div>
      )}
      {rows.map((a) => {
        const p: Row = a.agent_profile ?? {};
        return (
          <div className="issue click" key={a.id} onClick={() => setOpenId(a.id)}>
            {p.photoUrl
              ? <img src={p.photoUrl} alt="" style={{ width: 32, height: 32, borderRadius: "50%", objectFit: "cover", flexShrink: 0 }} />
              : <span className="avatar-blank" />}
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontWeight: 600 }}>{a.name || a.email}</div>
              <div className="muted small">{[a.account_no ? `#${a.account_no}` : null, `applied ${fmtTime(a.created_at)}`].filter(Boolean).join(" · ")}</div>
            </div>
            <span className="row small nowrap">
              <Check ok={!!a.idv} label="ID" />
              <Check ok={!!a.tax} label="Tax" />
            </span>
            <ChevronRight size={16} className="muted" style={{ alignSelf: "center" }} />
          </div>
        );
      })}
      {open && (
        <div className="modal-bg" onClick={() => setOpenId(null)}>
          <div className="modal" role="dialog" aria-modal="true" style={{ padding: 0 }} onClick={(e) => e.stopPropagation()}>
            <Application
              a={open}
              onDone={() => { setOpenId(null); reload(); }}
              right={<button className="btn" onClick={() => setOpenId(null)} aria-label="Close"><X size={15} /></button>}
            />
          </div>
        </div>
      )}
    </Card>
  );
}

function Check({ ok, label }: { ok: boolean; label: string }) {
  return (
    <span className={ok ? "okmsg" : "muted"} style={{ display: "inline-flex", alignItems: "center", gap: 3 }}>
      {ok ? <CheckIcon size={14} /> : <Minus size={14} />} {label}
    </span>
  );
}

const ISSUE_TYPES: [string, string, string, string][] = [
  ["high", "Awaiting cleaner reply > 24h", "Booking still awaiting more than 24h after it was created.", "Customer's order"],
  ["high", "Status mismatch", "Booking status and its cleaner job disagree (e.g. booking confirmed, job cancelled).", "Customer's order"],
  ["high", "Cleaner hasn't accepted", "Job still pending and the cleaning is today or tomorrow.", "Cleaner's job"],
  ["high", "Chat report", "A user reported someone in chat and the report is still open.", "Reports"],
  ["medium", "Refund requested", "Customer asked for a refund that is still pending.", "Customer's refunds"],
  ["medium", "Live job with no cleaner account", "Active job with no cleaner account linked.", "Customer's order"],
  ["medium", "Cleaner won't get alerts", "Cleaner has upcoming jobs but push notifications are off on every device.", "Cleaner's profile"],
  ["medium", "Edge function errors", "A server function failed in the last 24h (top 5 shown).", "System"],
  ["low", "Past date but not completed", "Cleaning date has passed but the booking is still confirmed/upcoming.", "Customer's order"],
];

function IssuesHelp({ onClose }: { onClose: () => void }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [onClose]);

  return (
    <div className="modal-bg" onClick={onClose}>
      <div className="modal" role="dialog" aria-modal="true" style={{ maxWidth: 720 }} onClick={(e) => e.stopPropagation()}>
        <div className="between mb">
          <h2 style={{ margin: 0 }}>What can appear in Issues</h2>
          <button className="btn" onClick={onClose} aria-label="Close"><X size={15} /></button>
        </div>
        <div className="tablewrap">
          <table>
            <thead><tr><th>Issue</th><th>When</th><th>Click opens</th></tr></thead>
            <tbody>
              {ISSUE_TYPES.map(([sev, title, when, opens]) => (
                <tr key={title}>
                  <td className="nowrap"><span className={`dot ${sev}`} style={{ display: "inline-block", marginRight: 8 }} /><b>{title}</b></td>
                  <td>{when}</td>
                  <td className="muted nowrap">{opens}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

type Tier = { id: string; label: string; minMonthlyHours: number; rate: number };
type Form = Record<string, { pct: string; hours: string }>;

const HINT: Record<string, (t: Tier) => string> = {
  "res-base": () => "All bookings",
  "res-vol": (t) => `${t.minMonthlyHours}h > bookings (customer)`,
  "biz-base": () => "Business accounts",
};

function CommissionSettings() {
  const { data, error, loading } = useApi<Row>("settings");
  const [saved, setSaved] = useState<Row | null>(null);
  const [form, setForm] = useState<Form>({});
  const [cleanerPct, setCleanerPct] = useState("0");
  const [proPct, setProPct] = useState("0");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [tab, setTab] = useState<"standard" | "promos">("standard");
  const cur = saved ?? data;
  const tiers: Tier[] = cur ? [...cur.commission_tiers.residential, ...cur.commission_tiers.business] : [];
  const asPct = (r: unknown) => +(Number(r ?? 0) * 100).toFixed(2);

  useEffect(() => {
    if (!cur) return;
    const f: Form = {};
    for (const t of [...cur.commission_tiers.residential, ...cur.commission_tiers.business] as Tier[]) {
      f[t.id] = { pct: String(+(t.rate * 100).toFixed(2)), hours: String(t.minMonthlyHours) };
    }
    setForm(f);
    setCleanerPct(String(asPct(cur.cleaner_commission_rate)));
    setProPct(String(asPct(cur.pro_service_fee_rate)));
  }, [cur]);

  if (!cur) return <Card title="Fees"><Loading error={error} loading={loading} /></Card>;

  const pcts = tiers.map((t) => Number(form[t.id]?.pct ?? 0));
  const willBePaid = pcts.some((p) => p > 0) || Number(cleanerPct) > 0;
  const dirty = tiers.some((t) => Number(form[t.id]?.pct) !== +(t.rate * 100).toFixed(2) || Number(form[t.id]?.hours) !== t.minMonthlyHours)
    || Number(cleanerPct) !== asPct(cur.cleaner_commission_rate) || Number(proPct) !== asPct(cur.pro_service_fee_rate);
  const set = (id: string, k: "pct" | "hours", v: string) => setForm((f) => ({ ...f, [id]: { ...f[id], [k]: v } }));

  async function save() {
    if (willBePaid && !cur!.monetisation_enabled &&
      !confirm("This turns ON paid mode for everyone, right now.\n\nNew bookings will add the service fee on top of the cleaner's price, deduct the cleaner commission from their payout, and the app will show the payment step. Stripe is not live yet, so no card is actually charged.\n\nContinue?")) return;
    if (!willBePaid && cur!.monetisation_enabled &&
      !confirm("All rates are 0% — this turns paid mode OFF and the app goes back to free (no fees). Continue?")) return;
    setBusy(true); setMsg(null);
    try {
      const body: Row = {};
      for (const t of tiers) body[t.id] = { rate: Number(form[t.id].pct) / 100, minMonthlyHours: Number(form[t.id].hours) };
      const r = await call<Row>("saveSettings", {
        tiers: body, cleanerCommissionRate: Number(cleanerPct) / 100, proServiceFeeRate: Number(proPct) / 100,
      });
      setSaved(r);
      setMsg({ ok: true, text: "Saved — applies to new bookings from now on." });
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message });
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card
      title="Fees"
      right={<span className={`pill ${cur.monetisation_enabled ? "green" : ""}`} style={{ textTransform: "none" }}>{cur.monetisation_enabled ? "On" : "Off (free)"}</span>}
    >
      <div className="tabs">
        <button className={tab === "standard" ? "on" : ""} onClick={() => setTab("standard")}>Standard</button>
        <button className={tab === "promos" ? "on" : ""} onClick={() => setTab("promos")}>Promos</button>
      </div>
      {tab === "promos" ? <Promos /> : <>
      <div className="tablewrap">
        <table>
          <thead><tr><th>Fee</th><th>Applies to</th><th className="num">Rate</th><th className="num">Hours</th></tr></thead>
          <tbody>
            {tiers.map((t) => (
              <tr key={t.id}>
                <td style={{ fontWeight: 600 }}>Service fee · {t.label}</td>
                <td className="muted">{HINT[t.id]?.(t) ?? ""}</td>
                <td className="num">
                  <input className="pct" type="number" min={0} max={50} step={0.5} value={form[t.id]?.pct ?? ""} onChange={(e) => set(t.id, "pct", e.target.value)} /> %
                </td>
                <td className="num">
                  {t.minMonthlyHours > 0
                    ? <input className="pct" type="number" min={1} max={744} step={1} value={form[t.id]?.hours ?? ""} onChange={(e) => set(t.id, "hours", e.target.value)} />
                    : <span className="muted">—</span>}
                </td>
              </tr>
            ))}
            <tr>
              <td style={{ fontWeight: 600 }}>Service fee · Pro</td>
              <td className="muted">Pro customers pay the lower of this and their tier</td>
              <td className="num"><input className="pct" type="number" min={0} max={50} step={0.5} value={proPct} onChange={(e) => setProPct(e.target.value)} /> %</td>
              <td className="num"><span className="muted">—</span></td>
            </tr>
            <tr>
              <td style={{ fontWeight: 600 }}>Cleaner commission</td>
              <td className="muted">Deducted from the cleaner's payout</td>
              <td className="num"><input className="pct" type="number" min={0} max={50} step={0.5} value={cleanerPct} onChange={(e) => setCleanerPct(e.target.value)} /> %</td>
              <td className="num"><span className="muted">—</span></td>
            </tr>
          </tbody>
        </table>
      </div>
      <div className="between" style={{ marginTop: 12 }}>
        <span className="muted small">
          Changed {fmtTime(cur.updated_at)}
        </span>
        <div className="row">
          {msg && <span className={msg.ok ? "okmsg" : "err"}>{msg.text}</span>}
          <button className="btn" disabled={busy} onClick={() => { setForm(Object.fromEntries(tiers.map((t) => [t.id, { ...form[t.id], pct: "0" }]))); setCleanerPct("0"); setProPct("0"); }}>Set all to 0%</button>
          <button className="btn primary" disabled={busy || !dirty} onClick={save}>{busy ? "Saving…" : "Save & apply"}</button>
        </div>
      </div>
      </>}
    </Card>
  );
}

type Audience = "customers" | "cleaners";
type PromoForm = {
  kind: "promo" | "event"; id?: string; audience: Audience; label: string; startsOn: string; endsOn: string; pct: string;
  alertTitle: string; alertBody: string; saveAsEvent: boolean; repeatYearly: boolean;
};
type Note = { text: string; draft?: boolean } | null;
const AUD: Record<Audience, { who: string; group: string; fee: string; tone: string }> = {
  customers: { who: "Customer", group: "Customers", fee: "Service fee", tone: "teal" },
  cleaners: { who: "Cleaner", group: "Cleaners", fee: "Commission", tone: "purple" },
};

const fmtDay = (d: string) => new Date(`${d}T00:00:00`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
const fmtMonthDay = (d: string) => new Date(`${d}T00:00:00`).toLocaleDateString("en-GB", { day: "numeric", month: "short" });
const addDays = (d: string, n: number) => {
  const x = new Date(`${d}T12:00:00Z`);
  x.setUTCDate(x.getUTCDate() + n);
  return x.toISOString().slice(0, 10);
};
const pctOf = (r: unknown) => String(+(Number(r) * 100).toFixed(2));
const asAudience = (a: unknown): Audience => (a === "cleaners" ? "cleaners" : "customers");
const dayNum = (d: string) => Math.round(Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10)) / 86_400_000);
const spanDays = (a: string, b: string) => dayNum(b) - dayNum(a) + 1;
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;
const fmtRange = (a: string, b: string) => (a.slice(0, 4) === b.slice(0, 4) ? `${fmtMonthDay(a)} – ${fmtDay(b)}` : `${fmtDay(a)} – ${fmtDay(b)}`);

function whenText(p: Row, today: string) {
  const t = dayNum(today);
  if (p.state === "upcoming") {
    const n = dayNum(p.starts_on) - t;
    return n <= 1 ? "Starts tomorrow" : `Starts in ${n} days`;
  }
  if (p.state === "active") {
    const n = dayNum(p.ends_on) - t;
    return n <= 0 ? "Last day today" : n === 1 ? "Ends tomorrow" : `${n} days left`;
  }
  return `Ended ${fmtDay(p.ends_on)}`;
}

function PromoCard({ p, today, busy, editing, onEdit, onDelete }: {
  p: Row; today: string; busy: boolean; editing: boolean; onEdit: () => void; onDelete: () => void;
}) {
  const aud = asAudience(p.audience);
  return (
    <div className={`pcard ${p.state ?? ""} ${editing ? "editing" : ""}`}>
      <div className={`prate ${aud}`}><b>{pctOf(p.rate)}%</b><span>{aud === "cleaners" ? "commission" : "service fee"}</span></div>
      <div style={{ minWidth: 0 }}>
        <div className="pcard__title">{p.label} <span className={`pill ${AUD[aud].tone}`}>{AUD[aud].group}</span></div>
        <div className="pmeta">
          <CalendarDays size={13} /> {fmtRange(p.starts_on, p.ends_on)}
          <span>·</span><span className="pwhen">{whenText(p, today)}</span>
        </div>
      </div>
      <div className="pused" title="Bookings made with this promo">
        {p.state !== "upcoming" && <><b>{p.bookings}</b><span>{p.bookings === 1 ? "booking" : "bookings"}</span></>}
      </div>
      <div className="pacts">
        <button className="iconbtn" title="Edit" aria-label="Edit" disabled={busy} onClick={onEdit}><Pencil size={15} /></button>
        <button className="iconbtn" title="Delete" aria-label="Delete" disabled={busy} onClick={onDelete}><Trash2 size={15} /></button>
      </div>
    </div>
  );
}

function EventCard({ e, busy, editing, onEdit, onDelete, onApply, onRepeat }: {
  e: Row; busy: boolean; editing: boolean; onEdit: () => void; onDelete: () => void; onApply: () => void; onRepeat: () => void;
}) {
  const aud = asAudience(e.audience);
  const year = e.next.starts_on.slice(0, 4);
  return (
    <div className={`ecard ${editing ? "editing" : ""}`}>
      <div className="ecard__top">
        <div style={{ minWidth: 0 }}>
          <div className="ecard__name">{e.label}</div>
          <div className="ecard__sub"><span className={`pill ${AUD[aud].tone}`}>{AUD[aud].group}</span> {pctOf(e.rate)}% {AUD[aud].fee.toLowerCase()}</div>
        </div>
        <div className="pacts">
          <button className="iconbtn" title="Edit" aria-label="Edit" disabled={busy} onClick={onEdit}><Pencil size={15} /></button>
          <button className="iconbtn" title="Delete" aria-label="Delete" disabled={busy} onClick={onDelete}><Trash2 size={15} /></button>
        </div>
      </div>
      <div className="ecard__dates">
        <CalendarDays size={14} /> {fmtMonthDay(e.starts_on)} – {fmtMonthDay(e.ends_on)}
        <span className="muted">· {plural(spanDays(e.starts_on, e.ends_on), "day")}</span>
      </div>
      <div className="ecard__foot">
        <button type="button" role="switch" aria-checked={!!e.auto_yearly} className={`switch ${e.auto_yearly ? "on" : ""}`} disabled={busy} onClick={onRepeat}
          title={e.auto_yearly ? "Added automatically 30 days before it starts. Click to stop." : "Click to add it automatically every year."}>
          <span className="switch__track" /> Every year
        </button>
        {e.applied
          ? <span className="pill green" style={{ textTransform: "none" }}><CheckIcon size={11} /> Added for {year}</span>
          : <button className="btn primary sm" disabled={busy} onClick={onApply}>Apply for {year}</button>}
      </div>
    </div>
  );
}

function Promos() {
  const { data, error, loading, reload } = useApi<Row>("promos");
  const ev = useApi<Row[]>("events");
  const today: string = data?.today ?? new Date().toISOString().slice(0, 10);
  const blank = (): PromoForm => ({ kind: "promo", audience: "customers", label: "", startsOn: today, endsOn: addDays(today, 6), pct: "", alertTitle: "", alertBody: "", saveAsEvent: false, repeatYearly: false });
  const [form, setForm] = useState<PromoForm>(blank);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [note, setNote] = useState<Note>(null);
  const [msgAt, setMsgAt] = useState<"top" | "form">("top");
  const [showEnded, setShowEnded] = useState(false);
  const formRef = useRef<HTMLDivElement>(null);
  const list: Row[] = data?.promos ?? [];
  const events: Row[] = ev.data ?? [];
  const live = list.filter((p) => p.state === "active");
  const soon = list.filter((p) => p.state === "upcoming");
  const ended = list.filter((p) => p.state !== "active" && p.state !== "upcoming");

  const reset = () => { setForm(blank()); setErr(null); };
  const load = (kind: PromoForm["kind"], r: Row) => {
    setErr(null); setNote(null);
    setForm({ kind, id: r.id, audience: asAudience(r.audience), label: r.label, startsOn: r.starts_on, endsOn: r.ends_on, pct: pctOf(r.rate), alertTitle: r.alert_title ?? "", alertBody: r.alert_body ?? "", saveAsEvent: false, repeatYearly: !!r.auto_yearly });
    formRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  async function run(fn: () => Promise<Note>, at: "top" | "form" = "top") {
    setBusy(true); setErr(null); setNote(null); setMsgAt(at);
    try { setNote(await fn()); }
    catch (e) { setErr((e as Error).message); }
    finally { setBusy(false); }
  }

  const fields = (f: PromoForm) => ({
    id: f.id, audience: f.audience, label: f.label, startsOn: f.startsOn, endsOn: f.endsOn, rate: Number(f.pct) / 100,
    alertTitle: f.alertTitle, alertBody: f.alertBody,
  });

  const save = () => run(async () => {
    const f = form;
    if (f.kind === "event") {
      await call("saveEvent", { ...fields(f), repeatYearly: f.repeatYearly });
      reset(); ev.reload();
      return { text: "Event saved." };
    }
    const r = await call<Row>("savePromo", { ...fields(f), saveAsEvent: f.saveAsEvent, repeatYearly: f.saveAsEvent && f.repeatYearly });
    reset(); reload();
    if (f.saveAsEvent) ev.reload();
    if (r?.draft_id) return { text: f.saveAsEvent ? "Promo added and saved as an event." : "Promo added.", draft: true };
    return { text: "Promo saved." };
  }, "form");

  const removePromo = (p: Row) => {
    const used = p.bookings ? `\n\n${p.bookings} booking${p.bookings === 1 ? "" : "s"} already made keep their promo fee.` : "";
    if (!confirm(`Delete promo "${p.label}"?${used}`)) return;
    run(async () => {
      await call("deletePromo", { id: p.id });
      if (form.kind === "promo" && form.id === p.id) reset();
      reload(); ev.reload();
      return null;
    });
  };

  const apply = (e: Row) => {
    if (!confirm(`Apply "${e.label}" for ${fmtDay(e.next.starts_on)} – ${fmtDay(e.next.ends_on)}?`)) return;
    run(async () => {
      const r = await call<Row>("applyEvent", { id: e.id });
      reload(); ev.reload();
      return { text: `${e.label} applied for ${fmtDay(r.starts_on)} – ${fmtDay(r.ends_on)}.`, draft: true };
    });
  };

  const toggleRepeat = (e: Row) => run(async () => {
    await call("saveEvent", { id: e.id, audience: e.audience, label: e.label, startsOn: e.starts_on, endsOn: e.ends_on, rate: Number(e.rate), alertTitle: e.alert_title, alertBody: e.alert_body, repeatYearly: !e.auto_yearly });
    ev.reload();
    return { text: e.auto_yearly ? `${e.label} no longer repeats.` : `${e.label} now repeats every year — added automatically 30 days before it starts.` };
  });

  const removeEvent = (e: Row) => {
    if (!confirm(`Delete event "${e.label}"?\n\nPromos already created from it stay.`)) return;
    run(async () => {
      await call("deleteEvent", { id: e.id });
      if (form.kind === "event" && form.id === e.id) reset();
      ev.reload();
      return null;
    });
  };

  const set = (k: "audience" | "label" | "startsOn" | "endsOn" | "pct" | "alertTitle" | "alertBody", v: string) => setForm((f) => ({ ...f, [k]: v }));
  const setFlag = (k: "saveAsEvent" | "repeatYearly", v: boolean) => setForm((f) => ({ ...f, [k]: v }));

  const msg = (err || note) && (
    <div className={`pmsg ${err ? "bad" : ""}`}>
      <span>{err ?? <>{note!.text}{note!.draft && <> Draft added to <Link to="/announcements">Announcements</Link> — review and send it there.</>}</>}</span>
      <button className="iconbtn" aria-label="Dismiss" onClick={() => { setErr(null); setNote(null); }}><X size={14} /></button>
    </div>
  );
  const promoCard = (p: Row) => (
    <PromoCard key={p.id} p={p} today={today} busy={busy} editing={form.kind === "promo" && form.id === p.id}
      onEdit={() => load("promo", p)} onDelete={() => removePromo(p)} />
  );
  const step = (n: number, title: string, body: ReactNode) => (
    <div className="pf-step"><span className="pf-num">{n}</span><div style={{ minWidth: 0 }}><h4>{title}</h4>{body}</div></div>
  );
  const days = /^\d{4}-\d{2}-\d{2}$/.test(form.startsOn) && /^\d{4}-\d{2}-\d{2}$/.test(form.endsOn) && form.endsOn >= form.startsOn
    ? spanDays(form.startsOn, form.endsOn) : 0;
  const shownPct = form.pct === "" ? "…" : `${+Number(form.pct).toFixed(2)}%`;

  return (
    <>
      {msgAt === "top" && msg}
      <div className="ph" style={{ marginTop: 0 }}>
        <h3>Running promos</h3>
        {data && <span className="muted small">{live.length} live · {soon.length} coming up</span>}
      </div>
      <Loading error={error} loading={loading && !data} />
      {data && <>
        {!live.length && !soon.length && <div className="pempty">Nothing running or scheduled. Create a promo below or apply a saved event.</div>}
        {live.length > 0 && <><div className="pgroup green"><i /> Live now</div><div className="plist">{live.map(promoCard)}</div></>}
        {soon.length > 0 && <><div className="pgroup teal"><i /> Coming up</div><div className="plist">{soon.map(promoCard)}</div></>}
        {ended.length > 0 && <>
          <button className="linkbtn" onClick={() => setShowEnded((v) => !v)}>
            <ChevronDown size={14} style={{ transform: showEnded ? "rotate(180deg)" : undefined }} /> {showEnded ? "Hide" : "Show"} {plural(ended.length, "past promo")}
          </button>
          {showEnded && <div className="plist">{ended.map(promoCard)}</div>}
        </>}
      </>}

      <div className="ph">
        <h3>Saved events</h3>
        <span className="muted small">Reusable promos, applied with one click</span>
      </div>
      <Loading error={ev.error} loading={ev.loading && !ev.data} />
      {ev.data && (events.length
        ? <div className="egrid">
            {events.map((e) => (
              <EventCard key={e.id} e={e} busy={busy} editing={form.kind === "event" && form.id === e.id}
                onEdit={() => load("event", e)} onDelete={() => removeEvent(e)} onApply={() => apply(e)} onRepeat={() => toggleRepeat(e)} />
            ))}
          </div>
        : <div className="pempty">No saved events yet. Tick “Save as event” when creating a promo to reuse it next time.</div>)}

      <div className="promo-form" ref={formRef}>
        <div className="pf-head">
          <h3>{form.kind === "event" ? "Edit event" : form.id ? "Edit promo" : "New promo"}</h3>
          {form.id && <button className="btn sm" disabled={busy} onClick={reset}>Cancel</button>}
        </div>

        {step(1, "Name & audience", (
          <div className="row" style={{ alignItems: "flex-end", gap: 12 }}>
            <label className="field" style={{ flex: "1 1 200px" }}>Name
              <input value={form.label} maxLength={60} placeholder="e.g. Christmas week" onChange={(e) => set("label", e.target.value)} />
            </label>
            <div className="field">For
              <div className="seg">
                {(["customers", "cleaners"] as const).map((a) => (
                  <button key={a} type="button" className={form.audience === a ? "on" : ""} onClick={() => set("audience", a)}>{AUD[a].group}</button>
                ))}
              </div>
            </div>
          </div>
        ))}

        {step(2, "Booking window", (<>
          <div className="row" style={{ alignItems: "flex-end", gap: 12 }}>
            <label className="field">From<input type="date" value={form.startsOn} onChange={(e) => set("startsOn", e.target.value)} /></label>
            <label className="field">To<input type="date" value={form.endsOn} min={form.startsOn} onChange={(e) => set("endsOn", e.target.value)} /></label>
            {days > 0 && <span className="pill teal pf-days">{plural(days, "day")}</span>}
          </div>
          <div className="pf-hint">Bookings made in this window get the promo rate. The cleaning itself can be later.</div>
        </>))}

        {step(3, form.audience === "customers" ? "Service fee" : "Cleaner commission", (<>
          <label className="field"><span><input className="pct" type="number" min={0} max={50} step={0.5} value={form.pct} placeholder="0" onChange={(e) => set("pct", e.target.value)} /> %</span></label>
          <div className="pf-hint">
            {form.audience === "customers"
              ? <>Customers pay <b>{shownPct}</b> service fee instead of their usual one.</>
              : <>Cleaners pay <b>{shownPct}</b> commission instead of the usual one. They don't see a banner — it shows in their payout.</>}
          </div>
        </>))}

        {form.audience === "customers" && step(4, "App banner", (<>
          <label className="field">Title <span className="muted" style={{ fontWeight: 500 }}>(optional)</span>
            <input value={form.alertTitle} maxLength={60}
              placeholder={form.pct === "" || Number(form.pct) <= 0 ? "No service fee" : `${+Number(form.pct).toFixed(2)}% service fee`}
              onChange={(e) => set("alertTitle", e.target.value)} />
          </label>
          <div className="pf-hint">Shown in the strip at the top of the Book screen. Leave empty to use the suggested title.</div>
        </>))}

        <div className="pf-foot">
          {(form.kind === "event" || !form.id) && <div className="row" style={{ gap: 16 }}>
            {form.kind === "promo" && !form.id && (
              <label className="chk small"><input type="checkbox" checked={form.saveAsEvent} onChange={(e) => setFlag("saveAsEvent", e.target.checked)} /> Also save as event</label>
            )}
            {(form.kind === "event" || (!form.id && form.saveAsEvent)) && (
              <label className="chk small"><input type="checkbox" checked={form.repeatYearly} onChange={(e) => setFlag("repeatYearly", e.target.checked)} /> Repeat every year</label>
            )}
          </div>}
          <button className="btn primary" disabled={busy || !form.label.trim() || form.pct === ""} onClick={save}>
            {busy ? "Saving…" : form.kind === "event" ? "Save event" : form.id ? "Save changes" : "Add promo"}
          </button>
        </div>
        {msgAt === "form" && msg}

        <div className="pf-preview">
          <h4>Preview</h4>
          {form.audience === "customers"
            ? <PromoPreview label={form.label} pctValue={form.pct === "" ? 0 : Number(form.pct)} alertTitle={form.alertTitle}
                startsOn={form.startsOn} endsOn={form.endsOn} today={today} />
            : <div className="muted small">Cleaners don't see a banner. The lower commission shows in their payout for jobs booked in this window.</div>}
        </div>
      </div>
    </>
  );
}
