import { useEffect, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { ExternalLink, X } from "lucide-react";
import { Row, useApi } from "../api";
import { Card, Loading, Pager, Pill, UserLink, fmtDay, fmtTime, money } from "../ui";
import { LifeTrail } from "./UserDetail";

const STATUSES = ["", "active", "awaiting", "confirmed", "upcoming", "completed", "cancelled", "declined"];
const STATUS_LABEL: Record<string, string> = { "": "All statuses", active: "Active (not cancelled)" };
const PAGE = 50;

export default function Bookings() {
  const nav = useNavigate();
  const [sp] = useSearchParams();
  const userId = sp.get("user") ?? undefined;
  const [text, setText] = useState("");
  const [q, setQ] = useState("");
  const [status, setStatus] = useState(sp.get("status") ?? "");
  const [refund, setRefund] = useState(sp.get("refund") ?? "");
  const [from, setFrom] = useState(sp.get("from") ?? "");
  const [to, setTo] = useState(sp.get("to") ?? "");
  const [who, setWho] = useState(sp.get("who") ?? "");
  const [company, setCompany] = useState(sp.get("company") ?? "");
  const [sort, setSort] = useState("date");
  const [page, setPage] = useState(0);
  const [open, setOpen] = useState<Row | null>(null);

  useEffect(() => {
    setStatus(sp.get("status") ?? "");
    setRefund(sp.get("refund") ?? "");
    setFrom(sp.get("from") ?? "");
    setTo(sp.get("to") ?? "");
    setWho(sp.get("who") ?? "");
    setCompany(sp.get("company") ?? "");
  }, [sp]);
  useEffect(() => {
    const t = setTimeout(() => setQ(text.trim()), 300);
    return () => clearTimeout(t);
  }, [text]);
  useEffect(() => setPage(0), [q, status, refund, from, to, who, company, sort, userId]);

  const filtered = !!(text || status || refund || from || to || who || company || userId);
  const clear = () => { setText(""); setStatus(""); setRefund(""); setFrom(""); setTo(""); setWho(""); setCompany(""); nav("/bookings"); };

  const { data, error, loading } = useApi<Row>("bookings", {
    q: q || undefined, status: status || undefined, refund: refund || undefined, from: from || undefined, to: to || undefined, who: who || undefined, company: company || undefined, sort, userId, page, pageSize: PAGE,
  });
  const { data: comps } = useApi<Row[]>("companies", { status: "all" }, 300_000);
  const companyList = (comps ?? []).filter((c) => !c.signup).sort((a, b) => String(a.display_name ?? "").localeCompare(String(b.display_name ?? "")));

  return (
    <>
      <h1>Bookings</h1>
      <Card>
        <div className="row mb">
          <input type="search" style={{ minWidth: 300 }} placeholder="Search order id, account no, address, customer, cleaner…" value={text} onChange={(e) => setText(e.target.value)} />
          <select value={status} onChange={(e) => setStatus(e.target.value)}>
            {STATUSES.map((s) => <option key={s} value={s}>{STATUS_LABEL[s] ?? s}</option>)}
          </select>
          <select value={who} onChange={(e) => setWho(e.target.value)}>
            <option value="">All accounts</option>
            <option value="real">Real clients</option>
            <option value="test">Test accounts</option>
          </select>
          <select value={company} onChange={(e) => setCompany(e.target.value)}>
            <option value="">Any cleaner type</option>
            <option value="solo">Solo cleaners</option>
            <option value="any">Any company</option>
            {companyList.map((c) => <option key={c.id} value={c.id}>{c.display_name || c.legal_name}</option>)}
          </select>
          <select value={refund} onChange={(e) => setRefund(e.target.value)}>
            <option value="">All refunds</option>
            <option value="any">With refund</option>
            <option value="approved">Refund approved</option>
            <option value="pending">Refund pending</option>
            <option value="declined">Refund declined</option>
          </select>
          <label className="row small muted">From <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></label>
          <label className="row small muted">To <input type="date" value={to} onChange={(e) => setTo(e.target.value)} /></label>
          <select value={sort} onChange={(e) => setSort(e.target.value)}>
            <option value="date">Sort: cleaning date</option>
            <option value="created">Sort: created</option>
          </select>
          {filtered && <button className="btn" onClick={clear}>Clear filters</button>}
        </div>
        <Loading error={error} loading={loading && !data} />
        {data && (
          <>
            <div className="totals">
              <span><b>{data.total}</b> booking{data.total === 1 ? "" : "s"}</span>
              <span>Value <b>{money(data.totals.value)}</b></span>
              <span>Commission <b>{money(data.totals.commission)}</b></span>
              <span>Cleaner pay <b>{money(data.totals.cleanerPay)}</b></span>
              {data.totals.refunded > 0 && <span>Refunded <b>{money(data.totals.refunded)}</b></span>}
            </div>
            <div className="tablewrap">
              <table>
                <thead>
                  <tr>
                    <th>Order</th><th>Date</th><th>Property</th><th>Account</th><th>Customer</th><th>Cleaner</th><th>Company</th>
                    <th className="num">Total</th><th className="num">Commission</th><th>Booking</th><th>Job</th><th>Created</th>
                  </tr>
                </thead>
                <tbody>
                  {data.rows.map((b: Row) => (
                    <tr key={b.id} className="click" onClick={() => setOpen(b)}>
                      <td className="mono small nowrap">#{b.id.slice(0, 8).toUpperCase()}</td>
                      <td className="nowrap">{fmtDay(b.date, b.time)}</td>
                      <td>{b.address_nickname || b.address}{b.urgent && <span className="pill red" style={{ marginLeft: 6 }}>urgent</span>}{b.recurring && <span className="pill purple" style={{ marginLeft: 6 }}>recurring</span>}{b.test && <span className="pill" style={{ marginLeft: 6 }}>test</span>}</td>
                      <td className="mono small nowrap">{b.customer?.account_no ? `#${b.customer.account_no}` : <span className="muted">—</span>}</td>
                      <td><UserLink u={b.customer} id={b.user_id} /></td>
                      <td>{b.cleaner ? <UserLink u={b.cleaner} /> : b.cleaner_name || <span className="muted">—</span>}</td>
                      <td>{b.company ? <Link to={`/companies/${b.company.id}`} onClick={(e) => e.stopPropagation()}>{b.company.name}</Link> : <span className="muted">—</span>}</td>
                      <td className="num">{money(b.total)}</td>
                      <td className="num">{money(b.commission)}</td>
                      <td><Pill s={b.status} /></td>
                      <td><Pill s={b.job?.status} /></td>
                      <td className="nowrap muted small">{fmtTime(b.created_at)}</td>
                    </tr>
                  ))}
                  {!data.rows.length && <tr><td colSpan={12} className="muted">No bookings match.</td></tr>}
                </tbody>
              </table>
            </div>
            <Pager page={page} pageSize={PAGE} total={data.total} onPage={setPage} />
          </>
        )}
      </Card>
      {open && <OrderModal b={open} onClose={() => setOpen(null)} />}
    </>
  );
}

function OrderModal({ b, onClose }: { b: Row; onClose: () => void }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [onClose]);

  return (
    <div className="modal-bg" onClick={onClose}>
      <div className="modal" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
        <div className="between mb">
          <div>
            <div style={{ fontWeight: 700, fontSize: 16 }}>{b.address_nickname || b.address}</div>
            <div className="muted small">
              <span className="mono">#{b.id.slice(0, 8).toUpperCase()}</span>
              {b.customer?.account_no && <> · account <span className="mono">#{b.customer.account_no}</span></>}
              {" · "}{fmtDay(b.date, b.time)}
            </div>
          </div>
          <div className="row">
            <Pill s={b.status} />
            {b.job?.status && <Pill s={b.job.status} />}
            <Link to={`/bookings/${b.id}`} className="btn" title="Open full page"><ExternalLink size={15} /></Link>
            <button className="btn" onClick={onClose} aria-label="Close"><X size={15} /></button>
          </div>
        </div>
        <LifeTrail bookingId={b.id} />
      </div>
    </div>
  );
}
