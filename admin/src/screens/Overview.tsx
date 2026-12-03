import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { CheckCircle2, ChevronRight } from "lucide-react";
import { Row, call, useApi } from "../api";
import { Card, Loading, Stat, fmtTime, money } from "../ui";

export default function Overview() {
  const nav = useNavigate();
  const { data, error, updatedAt } = useApi<Row>("overview", {}, 10000);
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
            <Stat label="Net" value={money(all.net)} sub="Commission − refunds" />
          </div>

          <div className="section-title">Activity</div>
          <div className="grid stats">
            <Stat to={`/bookings?status=active&who=real&from=${data.today}&to=${data.today}`} label="Cleanings today" value={s.today} />
            <Stat to={monthDone} label="Completed this month" value={mo.completed} />
            <Stat to={allDone} label="Paid to cleaners" value={money(all.cleanerPay)} />
            <Stat to="/users" label="Users" value={s.users} sub={`${s.agents} cleaners`} />
          </div>
          {s.testBookings > 0 && (
            <p className="muted small mb">
              Real clients only. <Link to="/bookings?who=test">{s.testBookings} test bookings</Link> from admin/test accounts are excluded.
            </p>
          )}

          <Card title={`Issues (${data.issues.length})`} className="mb">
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
    </>
  );
}

type Tier = { id: string; label: string; minMonthlyHours: number; rate: number };
type Form = Record<string, { pct: string; hours: string }>;

const HINT: Record<string, (t: Tier) => string> = {
  "res-base": () => "All bookings",
  "res-vol": (t) => `${t.minMonthlyHours}+ h this month`,
  "biz-base": () => "Business accounts",
};

function CommissionSettings() {
  const { data, error, loading } = useApi<Row>("settings");
  const [saved, setSaved] = useState<Row | null>(null);
  const [form, setForm] = useState<Form>({});
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const cur = saved ?? data;
  const tiers: Tier[] = cur ? [...cur.commission_tiers.residential, ...cur.commission_tiers.business] : [];

  useEffect(() => {
    if (!cur) return;
    const f: Form = {};
    for (const t of [...cur.commission_tiers.residential, ...cur.commission_tiers.business] as Tier[]) {
      f[t.id] = { pct: String(+(t.rate * 100).toFixed(2)), hours: String(t.minMonthlyHours) };
    }
    setForm(f);
  }, [cur]);

  if (!cur) return <Card title="Commission"><Loading error={error} loading={loading} /></Card>;

  const pcts = tiers.map((t) => Number(form[t.id]?.pct ?? 0));
  const willBePaid = pcts.some((p) => p > 0);
  const dirty = tiers.some((t) => Number(form[t.id]?.pct) !== +(t.rate * 100).toFixed(2) || Number(form[t.id]?.hours) !== t.minMonthlyHours);
  const set = (id: string, k: "pct" | "hours", v: string) => setForm((f) => ({ ...f, [id]: { ...f[id], [k]: v } }));

  async function save() {
    if (willBePaid && !cur!.monetisation_enabled &&
      !confirm("This turns ON paid mode for everyone, right now.\n\nNew bookings will add the service fee on top of the cleaner's price and the app will show the payment step. Stripe is not live yet, so no card is actually charged.\n\nContinue?")) return;
    if (!willBePaid && cur!.monetisation_enabled &&
      !confirm("All rates are 0% — this turns paid mode OFF and the app goes back to free (no service fee). Continue?")) return;
    setBusy(true); setMsg(null);
    try {
      const body: Row = {};
      for (const t of tiers) body[t.id] = { rate: Number(form[t.id].pct) / 100, minMonthlyHours: Number(form[t.id].hours) };
      const r = await call<Row>("saveSettings", { tiers: body });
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
      title="Commission"
      right={<span className={`pill ${cur.monetisation_enabled ? "green" : ""}`} style={{ textTransform: "none" }}>{cur.monetisation_enabled ? "On" : "Off (free)"}</span>}
    >
      <div className="tablewrap">
        <table>
          <thead><tr><th>Tier</th><th>Applies to</th><th className="num">Rate</th><th className="num">Hours</th></tr></thead>
          <tbody>
            {tiers.map((t) => (
              <tr key={t.id}>
                <td style={{ fontWeight: 600 }}>{t.label}</td>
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
          </tbody>
        </table>
      </div>
      <div className="between" style={{ marginTop: 12 }}>
        <span className="muted small">
          Changed {fmtTime(cur.updated_at)}
        </span>
        <div className="row">
          {msg && <span className={msg.ok ? "okmsg" : "err"}>{msg.text}</span>}
          <button className="btn" disabled={busy} onClick={() => setForm(Object.fromEntries(tiers.map((t) => [t.id, { ...form[t.id], pct: "0" }])))}>Set all to 0%</button>
          <button className="btn primary" disabled={busy || !dirty} onClick={save}>{busy ? "Saving…" : "Save & apply"}</button>
        </div>
      </div>
    </Card>
  );
}
