import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Check as CheckIcon, CheckCircle2, ChevronRight, Info, Minus, Pencil, Plus, Trash2, X } from "lucide-react";
import { Row, call, useApi } from "../api";
import { Card, Loading, Stat, fmtTime, money } from "../ui";
import { Application } from "./Applications";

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
          <div className="section-title">Money</div>
          <div className="grid stats">
            <Stat to={monthDone} label="Commission this month" value={money(mo.commission)} />
            <Stat to={allDone} label="Commission all time" value={money(all.commission)} />
            <Stat to="/bookings?refund=approved&who=real" label="Refunded" value={money(all.refunds)} />
            {s.refundsPending.count > 0 && (
              <Stat to="/bookings?refund=pending&who=real" label="Refunds pending" value={s.refundsPending.count} sub={money(s.refundsPending.value)} />
            )}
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
      {tab === "promos" ? <Promos enabled={!!cur.monetisation_enabled} /> : <>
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
type PromoForm = { id?: string; audience: Audience; label: string; startsOn: string; endsOn: string; pct: string };
const STATE_TONE: Record<string, string> = { active: "green", upcoming: "teal", ended: "" };
const AUD: Record<Audience, { who: string; fee: string }> = {
  customers: { who: "Customers", fee: "Service fee" },
  cleaners: { who: "Cleaners", fee: "Commission" },
};

const fmtDay = (d: string) => new Date(`${d}T00:00:00`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
const addDays = (d: string, n: number) => {
  const x = new Date(`${d}T12:00:00Z`);
  x.setUTCDate(x.getUTCDate() + n);
  return x.toISOString().slice(0, 10);
};

function Promos({ enabled }: { enabled: boolean }) {
  const { data, error, loading, reload } = useApi<Row>("promos");
  const [form, setForm] = useState<PromoForm | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [drafted, setDrafted] = useState(false);
  const today: string = data?.today ?? new Date().toISOString().slice(0, 10);
  const list: Row[] = data?.promos ?? [];

  const edit = (p?: Row) => {
    setErr(null); setDrafted(false);
    setForm(p
      ? { id: p.id, audience: p.audience === "cleaners" ? "cleaners" : "customers", label: p.label, startsOn: p.starts_on, endsOn: p.ends_on, pct: String(+(Number(p.rate) * 100).toFixed(2)) }
      : { audience: "customers", label: "", startsOn: today, endsOn: addDays(today, 6), pct: "" });
  };

  async function save() {
    if (!form) return;
    setBusy(true); setErr(null);
    try {
      const r = await call<Row>("savePromo", { id: form.id, audience: form.audience, label: form.label, startsOn: form.startsOn, endsOn: form.endsOn, rate: Number(form.pct) / 100 });
      setDrafted(!!r?.draft_id);
      setForm(null);
      reload();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function remove(p: Row) {
    const used = p.bookings ? `\n\n${p.bookings} booking${p.bookings === 1 ? "" : "s"} already made keep their promo fee.` : "";
    if (!confirm(`Delete promo "${p.label}"?${used}`)) return;
    setBusy(true); setErr(null);
    try { await call("deletePromo", { id: p.id }); reload(); }
    catch (e) { setErr((e as Error).message); }
    finally { setBusy(false); }
  }

  const set = (k: keyof PromoForm, v: string) => setForm((f) => (f ? { ...f, [k]: v } : f));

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
                    <button className="iconbtn" title="Edit" aria-label="Edit" disabled={busy} onClick={() => edit(p)}><Pencil size={15} /></button>
                    <button className="iconbtn" title="Delete" aria-label="Delete" disabled={busy} onClick={() => remove(p)}><Trash2 size={15} /></button>
                  </td>
                </tr>
                );
              })}
              {!list.length && <tr><td colSpan={6} className="muted">No promos yet.</td></tr>}
            </tbody>
          </table>
        </div>
      )}

      {form ? (
        <div className="promo-form">
          <div className="section-title" style={{ marginTop: 0 }}>{form.id ? "Edit promo" : "New promo"}</div>
          <div className="row mb">
            <label className="field">Applies to
              <select value={form.audience} onChange={(e) => set("audience", e.target.value)}>
                <option value="customers">Customers · service fee</option>
                <option value="cleaners">Cleaners · commission</option>
              </select>
            </label>
            <label className="field">Name<input value={form.label} maxLength={60} placeholder="e.g. Christmas week" onChange={(e) => set("label", e.target.value)} /></label>
            <label className="field">From<input type="date" value={form.startsOn} onChange={(e) => set("startsOn", e.target.value)} /></label>
            <label className="field">To<input type="date" value={form.endsOn} min={form.startsOn} onChange={(e) => set("endsOn", e.target.value)} /></label>
            <label className="field">{AUD[form.audience].fee}<span><input className="pct" type="number" min={0} max={50} step={0.5} value={form.pct} onChange={(e) => set("pct", e.target.value)} /> %</span></label>
          </div>
          <div className="row">
            <button className="btn primary" disabled={busy || !form.label.trim() || form.pct === ""} onClick={save}>{busy ? "Saving…" : form.id ? "Save changes" : "Add promo"}</button>
            <button className="btn" disabled={busy} onClick={() => { setForm(null); setErr(null); }}>Cancel</button>
            {err && <span className="err">{err}</span>}
          </div>
        </div>
      ) : (
        <div className="between" style={{ marginTop: 12 }}>
          {err ? <span className="err">{err}</span>
            : drafted ? <span className="okmsg">Draft added to <Link to="/announcements">Announcements</Link> — review and send it there.</span>
            : <span />}
          <button className="btn primary" onClick={() => edit()}><Plus size={15} /> New promo</button>
        </div>
      )}

      <p className="muted small" style={{ marginBottom: 0 }}>
        Applies to bookings made between the dates (Cyprus time). Customer promos lower the service fee (Pro included); cleaner promos lower the commission taken from their payout. Each side pays the lower of the promo and its normal rate, locked when the booking is made. A draft announcement is created for each new promo — nothing is sent until you send it.
        {!enabled && <> <b>Paid mode is off</b>, so promos take effect once fees are switched on.</>}
      </p>
    </>
  );
}
