import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { CheckCircle2, ChevronRight, Info, X } from "lucide-react";
import { Row, call, useApi } from "../api";
import { Card, Loading, Stat, fmtTime, money } from "../ui";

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

          <Card
            title={`Issues (${data.issues.length})`}
            right={<button className="iconbtn" title="What can appear here" aria-label="What can appear here" onClick={() => setHelp(true)}><Info size={18} /></button>}
            className="mb"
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
        </>
      )}
      <CommissionSettings />
      {help && <IssuesHelp onClose={() => setHelp(false)} />}
    </>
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
    </Card>
  );
}
