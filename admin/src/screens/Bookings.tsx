import { useEffect, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { ExternalLink, X } from "lucide-react";
import { Row, useApi } from "../api";
import { Card, Loading, Pager, Pill, UserLink, fmtDay, fmtTime, money } from "../ui";
import { LifeTrail } from "./UserDetail";

const STATUSES = ["", "awaiting", "confirmed", "upcoming", "completed", "cancelled", "declined"];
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
  const [sort, setSort] = useState("date");
  const [page, setPage] = useState(0);
  const [open, setOpen] = useState<Row | null>(null);

  useEffect(() => {
    setStatus(sp.get("status") ?? "");
    setRefund(sp.get("refund") ?? "");
    setFrom(sp.get("from") ?? "");
    setTo(sp.get("to") ?? "");
  }, [sp]);
  useEffect(() => {
    const t = setTimeout(() => setQ(text.trim()), 300);
    return () => clearTimeout(t);
  }, [text]);
  useEffect(() => setPage(0), [q, status, refund, from, to, sort, userId]);

  const filtered = !!(text || status || refund || from || to || userId);
  const clear = () => { setText(""); setStatus(""); setRefund(""); setFrom(""); setTo(""); nav("/bookings"); };

  const { data, error, loading } = useApi<Row>("bookings", {
    q: q || undefined, status: status || undefined, refund: refund || undefined, from: from || undefined, to: to || undefined, sort, userId, page, pageSize: PAGE,
  });

  return (
    <>
      <h1>Bookings</h1>
      <Card>
        <div className="row mb">
          <input type="search" style={{ minWidth: 300 }} placeholder="Search order id, account no, address, customer, cleaner…" value={text} onChange={(e) => setText(e.target.value)} />
          <select value={status} onChange={(e) => setStatus(e.target.value)}>
            {STATUSES.map((s) => <option key={s} value={s}>{s || "All statuses"}</option>)}
          </select>
          <select value={refund} onChange={(e) => setRefund(e.target.value)}>
            <option value="">All refunds</option>
            <option value="any">With refund</option>
            <option value="approved">Refund approved</option>
            <option value="pending">Refund pending</option>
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
            <div className="tablewrap">
              <table>
                <thead>
                  <tr>
                    <th>Order</th><th>Date</th><th>Property</th><th>Account</th><th>Customer</th><th>Cleaner</th>
                    <th className="num">Total</th><th>Booking</th><th>Job</th><th>Created</th>
                  </tr>
                </thead>
                <tbody>
                  {data.rows.map((b: Row) => (
                    <tr key={b.id} className="click" onClick={() => setOpen(b)}>
                      <td className="mono small nowrap">#{b.id.slice(0, 8)}</td>
                      <td className="nowrap">{fmtDay(b.date, b.time)}</td>
                      <td>{b.address_nickname || b.address}{b.urgent && <span className="pill red" style={{ marginLeft: 6 }}>urgent</span>}{b.recurring && <span className="pill purple" style={{ marginLeft: 6 }}>recurring</span>}</td>
                      <td className="mono small nowrap">{b.customer?.account_no ? `#${b.customer.account_no}` : <span className="muted">—</span>}</td>
                      <td><UserLink u={b.customer} id={b.user_id} /></td>
                      <td>{b.cleaner ? <UserLink u={b.cleaner} /> : b.cleaner_name || <span className="muted">—</span>}</td>
                      <td className="num">{money(b.total)}</td>
                      <td><Pill s={b.status} /></td>
                      <td><Pill s={b.job?.status} /></td>
                      <td className="nowrap muted small">{fmtTime(b.created_at)}</td>
                    </tr>
                  ))}
                  {!data.rows.length && <tr><td colSpan={10} className="muted">No bookings match.</td></tr>}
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
              <span className="mono">#{b.id.slice(0, 8)}</span>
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
