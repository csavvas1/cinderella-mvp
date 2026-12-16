import { useState } from "react";
import { Link } from "react-router-dom";
import { FileSpreadsheet, Printer } from "lucide-react";
import { Row, call, saveBlob, useApi } from "../api";
import { Card, Loading, Stat, money } from "../ui";

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const pad = (n: number) => String(n).padStart(2, "0");
const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Nicosia" }).format(new Date());
const [TY, TM] = today.split("-").map(Number);
const lastDay = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();

function csvCell(v: unknown): string {
  if (typeof v === "number") return String(v);
  let s = String(v ?? "");
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
const csvLine = (cells: unknown[]) => cells.map(csvCell).join(",");

function buildCsv(d: Row): string {
  const s = d.summary;
  const lines = [
    csvLine(["Cinderella company finance report", `${d.from} to ${d.to}`, d.who === "real" ? "Real clients" : d.who === "test" ? "Test accounts" : "All accounts"]),
    "",
    csvLine(["Completed cleanings", s.completed]),
    csvLine(["Booking value (EUR)", s.bookingValue]),
    csvLine(["Commission incl. VAT (EUR)", s.commission]),
    csvLine([`VAT in commission ${Math.round(d.vatRate * 100)}% (EUR)`, s.commissionVat]),
    csvLine(["Commission ex VAT (EUR)", s.commissionNet]),
    csvLine(["Refunds (EUR)", s.refunds]),
    csvLine(["Net = commission - refunds (EUR)", s.net]),
    csvLine(["Paid to cleaners (EUR)", s.cleanerPay]),
    csvLine(["Tips to cleaners (EUR)", s.tips]),
    "",
    csvLine(["Payees (company work is paid to the company)"]),
    csvLine(["Payee", "Type", "Staff", "Account", "Email", "Jobs", "Hours", "Booking value", "Commission", "Cleaner pay", "Tips", "Total to payee", "Not yet paid out", "Payouts on hold"]),
    ...d.cleaners.map((c: Row) => csvLine([c.name, c.type === "company" ? "Company" : "Cleaner", c.staff ?? "", c.account_no ?? "", c.email ?? "", c.jobs, c.hours, c.bookingValue, c.commission, c.cleanerPay, c.tips, c.toCleaner, c.unpaid ?? 0, c.hold ? "yes" : ""])),
    "",
    csvLine(["Bookings"]),
    csvLine(["Date", "Time", "Booking ID", "Status", "Property", "Customer", "Customer account", "Cleaner", "Cleaner account", "Company", "Hours", "Total", "Commission", "VAT in commission", "Cleaner pay", "Tip", "Refund status", "Refunded", "Paid out", "Test"]),
    ...d.rows.map((r: Row) => csvLine([r.date, r.time, r.id, r.status, r.property, r.customer, r.customerAccount, r.cleaner, r.cleanerAccount, r.company ?? "", r.hours, r.total, r.commission, r.commissionVat, r.cleanerPay, r.tip, r.refund, r.refunded, r.paidOut ? "yes" : "", r.test ? "yes" : ""])),
  ];
  return "﻿" + lines.join("\r\n") + "\r\n";
}

function buildDac7Csv(d: Row): string {
  const lines = [
    csvLine([`DAC7 reportable sellers ${d.year}`, "Fees withheld = cleaner commission; the customer service fee is charged to customers"]),
    csvLine(["Seller type", "Account", "Email", "Legal name", "Date of birth", "Registration no.", "TIN", "TIN issued by", "Address", "City", "Postcode", "Country", "VAT number",
      "Q1 consideration", "Q2 consideration", "Q3 consideration", "Q4 consideration", "Total consideration",
      "Q1 activities", "Q2 activities", "Q3 activities", "Q4 activities", "Total activities",
      "Q1 fees", "Q2 fees", "Q3 fees", "Q4 fees", "Tax details missing", "Reminders sent", "Payouts on hold"]),
    ...d.sellers.map((s: Row) => csvLine([s.type === "company" ? "Entity" : "Individual", s.account_no ?? "", s.email ?? "", s.name, s.birth_date ?? "", s.reg_no ?? "", s.tin ?? "", s.tin_country ?? "",
      s.address ?? "", s.city ?? "", s.postcode ?? "", s.country ?? "", s.vat_number ?? "",
      ...s.amount, s.total, ...s.count, s.activities, ...s.fees, s.missing ? "yes" : "", s.missing ? s.reminders : "", s.hold ? "yes" : ""])),
  ];
  return "﻿" + lines.join("\r\n") + "\r\n";
}

function Payouts() {
  const { data, error, loading, reload } = useApi<Row>("payoutsDue");
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);

  async function pay(p: Row) {
    const method = window.prompt(`Pay ${money(p.amount)} to ${p.name} for ${p.count} cleaning${p.count === 1 ? "" : "s"} (${p.from} to ${p.to}).\n\nHow was it sent? (e.g. Bank transfer, Card)`, p.method ? (String(p.method).startsWith("Card") ? "Card" : "Bank transfer") : "Bank transfer");
    if (method === null) return;
    const reference = window.prompt("Payment reference (optional)", "");
    if (reference === null) return;
    setBusy(p.key); setMsg(null);
    try {
      const r = await call<Row>("markPaid", { type: p.type, id: p.id, to: data?.to, method, reference });
      setMsg(`Recorded ${money(r.payout.amount)} to ${p.name}. They have been notified.`);
      reload();
    } catch (e) {
      setMsg((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  async function voidIt(r: Row) {
    if (!window.confirm(`Void the ${money(r.amount)} payout to ${r.name}? Its ${r.bookings_count} cleaning${r.bookings_count === 1 ? "" : "s"} will show as not paid out again. Only do this if the money was not sent or came back.`)) return;
    setBusy(r.id); setMsg(null);
    try {
      await call("voidPayout", { id: r.id });
      setMsg("Payout voided.");
      reload();
    } catch (e) {
      setMsg((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  if (!data) return <Card title="Payouts" className="mb noprint"><Loading error={error} loading={loading} /></Card>;
  const recent: Row[] = showAll ? data.recent : data.recent.slice(0, 8);
  return (
    <Card title={`Payouts due · ${money(data.total)}`} className="mb noprint" right={msg && <span className="muted small">{msg}</span>}>
      <p className="muted small" style={{ marginTop: 0 }}>
        Completed, not refunded cleanings up to {data.to} that have not been paid out yet. Send the money by bank or card, then mark it paid here.
      </p>
      <div className="tablewrap">
        <table>
          <thead><tr><th>Payee</th><th>Period</th><th className="num">Cleanings</th><th>Pay to</th><th className="num">Amount</th><th /></tr></thead>
          <tbody>
            {data.payees.map((p: Row) => (
              <tr key={p.key}>
                <td>
                  <Link to={p.type === "company" ? `/companies/${p.id}` : `/users/${p.id}?tab=money`}>{p.name}</Link>
                  {p.account_no && <span className="muted small mono"> · {p.account_no}</span>}
                  {p.type === "company" && <span className="pill purple" style={{ marginLeft: 6 }}>Company</span>}
                  {p.hold && <span className="pill red" style={{ marginLeft: 6 }}>On hold</span>}
                </td>
                <td className="nowrap small">{p.from === p.to ? p.from : `${p.from} – ${p.to}`}</td>
                <td className="num">{p.count}</td>
                <td className="small">{p.method || <span className="err">No payout details</span>}</td>
                <td className="num"><b>{money(p.amount)}</b></td>
                <td className="num">
                  <button className="btn sm primary" disabled={!!busy || p.hold} title={p.hold ? (p.type === "company" ? "Company registered details missing (DAC7)" : "Tax details missing (DAC7)") : undefined} onClick={() => pay(p)}>
                    {busy === p.key ? "Saving…" : "Mark paid"}
                  </button>
                </td>
              </tr>
            ))}
            {!data.payees.length && <tr><td colSpan={6} className="muted">Nothing to pay right now.</td></tr>}
          </tbody>
        </table>
      </div>
      {data.recent.length > 0 && (
        <>
          <div className="section-title">Recent payouts</div>
          <div className="tablewrap">
            <table>
              <thead><tr><th>Paid</th><th>Payee</th><th>Period</th><th className="num">Cleanings</th><th>Method</th><th>Reference</th><th className="num">Amount</th><th /></tr></thead>
              <tbody>
                {recent.map((r: Row) => (
                  <tr key={r.id} style={r.status === "void" ? { opacity: 0.55 } : undefined}>
                    <td className="nowrap small">{String(r.paid_at).slice(0, 10)}</td>
                    <td>
                      <Link to={r.company_id ? `/companies/${r.company_id}` : `/users/${r.user_id}?tab=money`}>{r.name}</Link>
                      {r.type === "company" && <span className="pill purple" style={{ marginLeft: 6 }}>Company</span>}
                    </td>
                    <td className="nowrap small">{r.period_from === r.period_to ? r.period_from : `${r.period_from} – ${r.period_to}`}</td>
                    <td className="num">{r.bookings_count}</td>
                    <td className="small">{r.method ?? "—"}</td>
                    <td className="small mono">{r.reference ?? "—"}</td>
                    <td className="num">{r.status === "void" ? <s>{money(r.amount)}</s> : <b>{money(r.amount)}</b>}</td>
                    <td className="num">
                      {r.status === "void" ? <span className="pill">void</span>
                        : <button className="btn sm" disabled={!!busy} onClick={() => voidIt(r)}>{busy === r.id ? "…" : "Void"}</button>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {data.recent.length > 8 && <button className="btn sm" style={{ marginTop: 8 }} onClick={() => setShowAll(!showAll)}>{showAll ? "Show less" : `Show all ${data.recent.length}`}</button>}
        </>
      )}
    </Card>
  );
}

export default function Finance() {
  const [kind, setKind] = useState<"month" | "year" | "custom">("month");
  const [year, setYear] = useState(TY);
  const [month, setMonth] = useState(TM);
  const [cFrom, setCFrom] = useState(`${TY}-${pad(TM)}-01`);
  const [cTo, setCTo] = useState(today);
  const [who, setWho] = useState<"real" | "test" | "all">("real");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const from = kind === "month" ? `${year}-${pad(month)}-01` : kind === "year" ? `${year}-01-01` : cFrom;
  const to = kind === "month" ? `${year}-${pad(month)}-${pad(lastDay(year, month))}` : kind === "year" ? `${year}-12-31` : cTo;
  const valid = /^\d{4}-\d{2}-\d{2}$/.test(from) && /^\d{4}-\d{2}-\d{2}$/.test(to) && from <= to;
  const params = { from, to, who };
  const { data, error, loading } = useApi<Row>(valid ? "finance" : "whoami", valid ? params : {});
  const d = valid && data?.summary ? data : null;
  const s = d?.summary;
  const years: number[] = [];
  for (let y = TY; y >= Math.min(2026, TY); y--) years.push(y);

  const [dacYear, setDacYear] = useState(TY - 1);
  const [dacBusy, setDacBusy] = useState(false);
  const [dacInfo, setDacInfo] = useState<string | null>(null);
  async function exportDac7() {
    setDacBusy(true); setDacInfo(null);
    try {
      const r = await call<Row>("dac7", { year: dacYear });
      saveBlob(new Blob([buildDac7Csv(r)], { type: "text/csv;charset=utf-8" }), `cinderella-dac7-${r.year}.csv`);
      setDacInfo(`${r.sellers.length} seller${r.sellers.length === 1 ? "" : "s"}, ${r.missing} missing tax details`);
    } catch (e) {
      setDacInfo((e as Error).message);
    } finally {
      setDacBusy(false);
    }
  }

  async function sendTaxReminders() {
    setDacBusy(true); setDacInfo(null);
    try {
      const p = await call<Row>("dac7Remind", { preview: true });
      if (!p.due) {
        setDacInfo(p.recent ? `No reminders due. ${p.recent} reminded in the last 7 days.` : "No cleaners or companies are missing tax details.");
        return;
      }
      if (!window.confirm(`Send a tax details reminder to ${p.due} seller${p.due === 1 ? "" : "s"} (cleaners and company owners)?`)) return;
      const r = await call<Row>("dac7Remind");
      setDacInfo(`Reminder sent to ${r.sent} seller${r.sent === 1 ? "" : "s"}`);
    } catch (e) {
      setDacInfo((e as Error).message);
    } finally {
      setDacBusy(false);
    }
  }

  async function exportCsv() {
    setBusy(true); setErr(null);
    try {
      const r = await call<Row>("finance", { ...params, export: true });
      saveBlob(new Blob([buildCsv(r)], { type: "text/csv;charset=utf-8" }), `cinderella-finance-${r.from}_${r.to}${r.who === "real" ? "" : `-${r.who}`}.csv`);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <div className="between mb">
        <h1 style={{ margin: 0 }}>Company finance</h1>
        <div className="row noprint">
          {err && <span className="err">{err}</span>}
          <button className="btn" disabled={!d} onClick={() => window.print()}><Printer size={15} /> Print / PDF</button>
          <button className="btn primary" disabled={!d || busy} onClick={exportCsv}><FileSpreadsheet size={15} /> {busy ? "Exporting…" : "Export CSV"}</button>
        </div>
      </div>

      <div className="row mb noprint">
        <select value={kind} onChange={(e) => setKind(e.target.value as typeof kind)}>
          <option value="month">Monthly</option>
          <option value="year">Annual</option>
          <option value="custom">Custom range</option>
        </select>
        {kind === "month" && (
          <select value={month} onChange={(e) => setMonth(Number(e.target.value))}>
            {MONTHS.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}
          </select>
        )}
        {kind !== "custom" && (
          <select value={year} onChange={(e) => setYear(Number(e.target.value))}>
            {years.map((y) => <option key={y} value={y}>{y}</option>)}
          </select>
        )}
        {kind === "custom" && (
          <>
            <label className="row small muted">From <input type="date" value={cFrom} onChange={(e) => setCFrom(e.target.value)} /></label>
            <label className="row small muted">To <input type="date" value={cTo} onChange={(e) => setCTo(e.target.value)} /></label>
          </>
        )}
        <select value={who} onChange={(e) => setWho(e.target.value as typeof who)}>
          <option value="real">Real clients</option>
          <option value="test">Test accounts</option>
          <option value="all">All accounts</option>
        </select>
        {!valid && <span className="err">From must be on or before To.</span>}
      </div>

      <div className="row mb noprint">
        <b className="small">DAC7 report</b>
        <select value={dacYear} onChange={(e) => setDacYear(Number(e.target.value))}>
          {[TY, TY - 1].map((y) => <option key={y} value={y}>{y}</option>)}
        </select>
        <button className="btn" disabled={dacBusy} onClick={exportDac7}><FileSpreadsheet size={15} /> {dacBusy ? "Working…" : "Export DAC7 CSV"}</button>
        <button className="btn" disabled={dacBusy} onClick={sendTaxReminders}>Send tax reminders</button>
        {dacInfo && <span className="muted small">{dacInfo}</span>}
      </div>

      <Payouts />

      <p className="muted small mb printonly">
        Period {from} to {to} · {who === "real" ? "Real clients" : who === "test" ? "Test accounts" : "All accounts"}
      </p>

      {!d && <Loading error={valid ? error : null} loading={valid && loading} />}
      {d && s && (
        <>
          <div className="section-title">Company income</div>
          <div className="grid stats">
            <Stat label="Commission" value={money(s.commission)} sub="incl. VAT" />
            <Stat label={`VAT in commission`} value={money(s.commissionVat)} sub={`${Math.round(d.vatRate * 100)}% of commission`} />
            <Stat label="Commission ex VAT" value={money(s.commissionNet)} />
            <Stat label="Refunds" value={money(s.refunds)} sub={`${s.refundCount} booking${s.refundCount === 1 ? "" : "s"}`} />
            <Stat label="Net" value={money(s.net)} />
          </div>
          <div className="section-title">Volume</div>
          <div className="grid stats">
            <Stat label="Completed cleanings" value={s.completed} />
            <Stat label="Booking value" value={money(s.bookingValue)} />
            <Stat label="Paid to cleaners" value={money(s.cleanerPay)} />
            <Stat label="Tips to cleaners" value={money(s.tips)} />
          </div>

          {d.byMonth.length > 1 && (
            <Card title="By month" className="mb">
              <div className="tablewrap">
                <table>
                  <thead><tr><th>Month</th><th className="num">Cleanings</th><th className="num">Booking value</th><th className="num">Commission</th><th className="num">VAT</th><th className="num">Refunds</th><th className="num">Net</th><th className="num">Cleaner pay</th></tr></thead>
                  <tbody>
                    {d.byMonth.map((m: Row) => {
                      const [y, mo] = m.month.split("-").map(Number);
                      return (
                        <tr key={m.month}>
                          <td className="nowrap">{MONTHS[mo - 1]} {y}</td>
                          <td className="num">{m.completed}</td>
                          <td className="num">{money(m.bookingValue)}</td>
                          <td className="num">{money(m.commission)}</td>
                          <td className="num">{money(m.commissionVat)}</td>
                          <td className="num">{money(m.refunds)}</td>
                          <td className="num"><b>{money(m.net)}</b></td>
                          <td className="num">{money(m.cleanerPay)}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </Card>
          )}

          <Card title={`Earnings by payee (${d.cleaners.length})`} className="mb">
            <p className="muted small" style={{ marginTop: 0 }}>Work done by company staff is paid to the company, not to each staff member.</p>
            <div className="tablewrap">
              <table>
                <thead><tr><th>Payee</th><th className="num">Jobs</th><th className="num">Hours</th><th className="num">Booking value</th><th className="num">Commission</th><th className="num">Cleaner pay</th><th className="num">Tips</th><th className="num">Total to payee</th><th className="num">Not paid out</th></tr></thead>
                <tbody>
                  {d.cleaners.map((c: Row, i: number) => (
                    <tr key={c.key ?? c.id ?? `n${i}`}>
                      <td>
                        {c.id ? <Link to={c.type === "company" ? `/companies/${c.id}` : `/users/${c.id}?tab=money`}>{c.name}</Link> : c.name}
                        {c.account_no && <span className="muted small mono"> · {c.account_no}</span>}
                        {c.type === "company" && <span className="pill purple" style={{ marginLeft: 6 }}>Company{c.staff ? ` · ${c.staff} staff` : ""}</span>}
                        {c.taxMissing && <span className="pill amber" style={{ marginLeft: 6 }}>Tax details missing</span>}
                        {c.hold && <span className="pill red" style={{ marginLeft: 6 }}>On hold</span>}
                      </td>
                      <td className="num">{c.jobs}</td>
                      <td className="num">{c.hours}</td>
                      <td className="num">{money(c.bookingValue)}</td>
                      <td className="num">{money(c.commission)}</td>
                      <td className="num">{money(c.cleanerPay)}</td>
                      <td className="num">{money(c.tips)}</td>
                      <td className="num"><b>{money(c.toCleaner)}</b></td>
                      <td className="num">{c.unpaid ? money(c.unpaid) : <span className="muted">—</span>}</td>
                    </tr>
                  ))}
                  {!d.cleaners.length && <tr><td colSpan={9} className="muted">No completed cleanings in this period.</td></tr>}
                </tbody>
              </table>
            </div>
          </Card>

          <Card title={`Bookings (${d.rows.length})`}>
            <div className="tablewrap">
              <table>
                <thead><tr><th>Date</th><th>Property</th><th>Customer</th><th>Cleaner</th><th className="num">Total</th><th className="num">Commission</th><th className="num">Cleaner pay</th><th className="num">Tip</th><th className="num">Refunded</th></tr></thead>
                <tbody>
                  {d.rows.map((r: Row) => (
                    <tr key={r.id}>
                      <td className="nowrap"><Link to={`/bookings/${r.id}`}>{r.date}</Link> <span className="muted small">{r.time}</span></td>
                      <td>{r.property}</td>
                      <td>{r.customer}{r.test && <span className="pill" style={{ marginLeft: 6 }}>test</span>}</td>
                      <td>{r.cleaner}{r.company && <div className="muted small">{r.company}</div>}</td>
                      <td className="num">{money(r.total)}</td>
                      <td className="num">{money(r.commission)}</td>
                      <td className="num">{money(r.cleanerPay)}{r.paidOut && <span className="pill green" style={{ marginLeft: 6 }}>paid</span>}</td>
                      <td className="num">{r.tip ? money(r.tip) : <span className="muted">—</span>}</td>
                      <td className="num">{r.refunded ? <span className="pill red">{money(r.refunded)}</span> : <span className="muted">—</span>}</td>
                    </tr>
                  ))}
                  {!d.rows.length && <tr><td colSpan={9} className="muted">No bookings in this period.</td></tr>}
                </tbody>
              </table>
            </div>
          </Card>
        </>
      )}
    </>
  );
}
