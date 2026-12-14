import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Check as CheckIcon, CheckCircle2, ChevronRight, Info, Minus, Pencil, Trash2, X } from "lucide-react";
import { Row, call, useApi } from "../api";
import { Card, Loading, Stat, fmtTime, money } from "../ui";
import { Application } from "./Applications";
import { PromoPreview } from "../previews";

function ago(iso: string) {
  const m = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60000));
  if (m < 60) return `${m}m ago`;
  if (m < 1440) return `${Math.round(m / 60)}h ago`;
  return `${Math.round(m / 1440)}d ago`;
}

export default function Overview() {
  const nav = useNavigate();
  const { data, error, updatedAt } = useApi<Row>("overview", {}, 10000);
  const [help, setHelp] = useState(false);
  const s = data?.stats;
  const all = s?.allTime, mo = s?.month;
  const allDone = "/bookings?status=completed&who=real";
  const monthDone = `${allDone}&from=${data?.monthStart}&to=${data?.monthEnd}`;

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
            <Stat to="/support" label="Support awaiting reply" value={s.support.awaiting} hot={s.support.awaiting > 0}
              sub={s.support.oldest ? `oldest ${ago(s.support.oldest)}` : "All answered"} />
            <Stat to="/bookings?refund=pending&who=real" label="Refunds pending" value={s.refundsPending.count} hot={s.refundsPending.count > 0}
              sub={s.refundsPending.count ? money(s.refundsPending.value) : "None"} />
            <Stat to="/bookings?status=awaiting&who=real" label="Awaiting cleaner" value={s.awaitingCleaner} sub="Not accepted yet" />
            <Stat to="/reports" label="Open reports" value={s.openReports} hot={s.openReports > 0} sub={s.openReports ? "From chat" : "None"} />
          </div>

          <div className="section-title">Money</div>
          <div className="grid stats">
            <Stat to={monthDone} label="Commission this month" value={money(mo.commission)} />
            <Stat to={allDone} label="Commission all time" value={money(all.commission)} />
            <Stat to="/bookings?refund=approved&who=real" label="Refunded" value={money(all.refunds)} />
            <Stat label="Net" value={money(all.net)} />
          </div>

          <div className="section-title">Activity</div>
          <div className="grid stats">
            <Stat to={`/bookings?status=active&who=real&from=${data.today}&to=${data.today}`} label="Cleanings today" value={s.today} />
            <Stat to={monthDone} label="Completed this month" value={mo.completed} />
            <Stat to={allDone} label="Paid to cleaners" value={money(all.cleanerPay)} />
            <Stat to="/users" label="Users" value={s.users} sub={`${s.agents} cleaners`} />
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
      {tab === "promos" ? <Promos usualPct={cur.monetisation_enabled ? asPct(cur.commission_tiers.residential.find((t: Tier) => t.minMonthlyHours === 0)?.rate) : 0} /> : <>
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
const STATE_TONE: Record<string, string> = { active: "green", upcoming: "teal", ended: "" };
const AUD: Record<Audience, { who: string; fee: string }> = {
  customers: { who: "Customer", fee: "Service fee" },
  cleaners: { who: "Cleaner", fee: "Commission" },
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

function Promos({ usualPct }: { usualPct: number }) {
  const { data, error, loading, reload } = useApi<Row>("promos");
  const ev = useApi<Row[]>("events");
  const today: string = data?.today ?? new Date().toISOString().slice(0, 10);
  const blank = (): PromoForm => ({ kind: "promo", audience: "customers", label: "", startsOn: today, endsOn: addDays(today, 6), pct: "", alertTitle: "", alertBody: "", saveAsEvent: false, repeatYearly: false });
  const [form, setForm] = useState<PromoForm>(blank);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [note, setNote] = useState<Note>(null);
  const list: Row[] = data?.promos ?? [];
  const events: Row[] = ev.data ?? [];

  const reset = () => { setForm(blank()); setErr(null); };
  const load = (kind: PromoForm["kind"], r: Row) => {
    setErr(null); setNote(null);
    setForm({ kind, id: r.id, audience: asAudience(r.audience), label: r.label, startsOn: r.starts_on, endsOn: r.ends_on, pct: pctOf(r.rate), alertTitle: r.alert_title ?? "", alertBody: r.alert_body ?? "", saveAsEvent: false, repeatYearly: !!r.auto_yearly });
  };

  async function run(fn: () => Promise<Note>) {
    setBusy(true); setErr(null); setNote(null);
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
  });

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

  return (
    <>
      <Loading error={error} loading={loading && !data} />
      {data && (
        <div className="tablewrap">
          <table>
            <thead><tr><th>Promo</th><th>For</th><th>Booked between</th><th className="num">Rate</th><th className="num">Used</th><th /></tr></thead>
            <tbody>
              {list.map((p) => {
                const a = AUD[p.audience as Audience] ?? AUD.customers;
                return (
                <tr key={p.id}>
                  <td><span style={{ fontWeight: 600 }}>{p.label}</span> <span className={`pill ${STATE_TONE[p.state] ?? ""}`}>{p.state}</span></td>
                  <td className="nowrap small">{a.who}</td>
                  <td className="nowrap small">{fmtDay(p.starts_on)} – {fmtDay(p.ends_on)}</td>
                  <td className="num nowrap" title={a.fee}>{+(Number(p.rate) * 100).toFixed(2)}% <span className="muted small">{a.fee.toLowerCase()}</span></td>
                  <td className="num">{p.bookings}</td>
                  <td className="num nowrap">
                    <button className="iconbtn" title="Edit" aria-label="Edit" disabled={busy} onClick={() => load("promo", p)}><Pencil size={15} /></button>
                    <button className="iconbtn" title="Delete" aria-label="Delete" disabled={busy} onClick={() => removePromo(p)}><Trash2 size={15} /></button>
                  </td>
                </tr>
                );
              })}
              {!list.length && <tr><td colSpan={6} className="muted">No promos yet.</td></tr>}
            </tbody>
          </table>
        </div>
      )}

      <div className="section-title" style={{ marginTop: 16 }}>Saved events</div>
      <Loading error={ev.error} loading={ev.loading && !ev.data} />
      {ev.data && (
        <div className="tablewrap">
          <table>
            <thead><tr><th>Event</th><th>For</th><th>Dates</th><th className="num">Rate</th><th>Repeats</th><th>Next</th><th /></tr></thead>
            <tbody>
              {events.map((e) => {
                const a = AUD[asAudience(e.audience)];
                return (
                <tr key={e.id}>
                  <td style={{ fontWeight: 600 }}>{e.label}</td>
                  <td className="nowrap small">{a.who}</td>
                  <td className="nowrap small">{fmtMonthDay(e.starts_on)} – {fmtMonthDay(e.ends_on)}</td>
                  <td className="num nowrap" title={a.fee}>{pctOf(e.rate)}%</td>
                  <td>
                    <button className={`pill admintog ${e.auto_yearly ? "teal" : ""}`} disabled={busy} onClick={() => toggleRepeat(e)}
                      title={e.auto_yearly ? "Added automatically 30 days before it starts. Click to stop." : "Click to add it automatically every year."}>
                      {e.auto_yearly ? <><CheckIcon size={12} /> Every year</> : "Off"}
                    </button>
                  </td>
                  <td className="nowrap small">
                    {e.applied ? <span className="pill green">Applied {e.next.starts_on.slice(0, 4)}</span> : `${fmtDay(e.next.starts_on)}`}
                  </td>
                  <td className="num nowrap">
                    <button className="btn" style={{ padding: "3px 10px" }} disabled={busy || e.applied} onClick={() => apply(e)}>Apply</button>
                    <button className="iconbtn" title="Edit" aria-label="Edit" disabled={busy} onClick={() => load("event", e)}><Pencil size={15} /></button>
                    <button className="iconbtn" title="Delete" aria-label="Delete" disabled={busy} onClick={() => removeEvent(e)}><Trash2 size={15} /></button>
                  </td>
                </tr>
                );
              })}
              {!events.length && <tr><td colSpan={7} className="muted">No saved events. Tick "Save as event" when adding a promo to reuse it.</td></tr>}
            </tbody>
          </table>
        </div>
      )}

      <div className="promo-form">
        <div className="section-title" style={{ marginTop: 0 }}>{form.kind === "event" ? "Edit event" : form.id ? "Edit promo" : "New promo"}</div>
        <div className="row mb">
          <label className="field">Applies to
            <select value={form.audience} onChange={(e) => set("audience", e.target.value)}>
              <option value="customers">Customer</option>
              <option value="cleaners">Cleaner</option>
            </select>
          </label>
          <label className="field">Name<input value={form.label} maxLength={60} placeholder="e.g. Christmas week" onChange={(e) => set("label", e.target.value)} /></label>
          <label className="field">From<input type="date" value={form.startsOn} onChange={(e) => set("startsOn", e.target.value)} /></label>
          <label className="field">To<input type="date" value={form.endsOn} min={form.startsOn} onChange={(e) => set("endsOn", e.target.value)} /></label>
          <label className="field">{AUD[form.audience].fee}<span><input className="pct" type="number" min={0} max={50} step={0.5} value={form.pct} onChange={(e) => set("pct", e.target.value)} /> %</span></label>
        </div>
        {form.audience === "customers" && <div className="row mb" style={{ alignItems: "flex-start" }}>
          <label className="field" style={{ flex: "1 1 180px" }}>App alert title
            <input value={form.alertTitle} maxLength={60}
              placeholder={form.pct === "" || Number(form.pct) <= 0 ? "No service fee" : `${+Number(form.pct).toFixed(2)}% service fee`}
              onChange={(e) => set("alertTitle", e.target.value)} />
          </label>
          <label className="field" style={{ flex: "2 1 280px" }}>App alert text
            <input value={form.alertBody} maxLength={140}
              placeholder={form.label.trim() || "Limited-time offer"}
              onChange={(e) => set("alertBody", e.target.value)} />
          </label>
        </div>}
        {(form.kind === "event" || !form.id) && <div className="row mb">
          {form.kind === "promo" && !form.id && (
            <label className="chk small"><input type="checkbox" checked={form.saveAsEvent} onChange={(e) => setFlag("saveAsEvent", e.target.checked)} /> Save as event</label>
          )}
          {(form.kind === "event" || (!form.id && form.saveAsEvent)) && (
            <label className="chk small"><input type="checkbox" checked={form.repeatYearly} onChange={(e) => setFlag("repeatYearly", e.target.checked)} /> Repeat every year</label>
          )}
        </div>}
        <div className="row">
          <button className="btn primary" disabled={busy || !form.label.trim() || form.pct === ""} onClick={save}>
            {busy ? "Saving…" : form.kind === "event" ? "Save event" : form.id ? "Save changes" : "Add promo"}
          </button>
          {form.id && <button className="btn" disabled={busy} onClick={reset}>Cancel</button>}
          {err ? <span className="err">{err}</span>
            : note && <span className="okmsg">{note.text}{note.draft && <> Draft added to <Link to="/announcements">Announcements</Link> — review and send it there.</>}</span>}
        </div>
        <div className="section-title" style={{ marginTop: 18, marginBottom: 0 }}>Preview</div>
        {form.audience === "customers"
          ? <PromoPreview label={form.label} pctValue={form.pct === "" ? 0 : Number(form.pct)} alertTitle={form.alertTitle} alertBody={form.alertBody}
              startsOn={form.startsOn} endsOn={form.endsOn} today={today} usualPct={usualPct} />
          : <div className="muted small" style={{ marginTop: 6 }}>Cleaners don't see a banner. The lower commission shows in their payout for jobs booked in this window.</div>}
      </div>
    </>
  );
}
