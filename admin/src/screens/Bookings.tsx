import { useEffect, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { Row, useApi } from "../api";
import { Card, Loading, Pager, Pill, UserLink, fmtDay, fmtTime, money } from "../ui";

const STATUSES = ["", "awaiting", "confirmed", "upcoming", "completed", "cancelled", "declined"];
const PAGE = 50;

export default function Bookings() {
  const nav = useNavigate();
  const [sp] = useSearchParams();
  const userId = sp.get("user") ?? undefined;
  const [text, setText] = useState("");
  const [q, setQ] = useState("");
  const [status, setStatus] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [sort, setSort] = useState("date");
  const [page, setPage] = useState(0);

  useEffect(() => {
    const t = setTimeout(() => setQ(text.trim()), 300);
    return () => clearTimeout(t);
  }, [text]);
  useEffect(() => setPage(0), [q, status, from, to, sort, userId]);

  const { data, error, loading } = useApi<Row>("bookings", {
    q: q || undefined, status: status || undefined, from: from || undefined, to: to || undefined, sort, userId, page, pageSize: PAGE,
  });

  return (
    <>
      <h1>Bookings</h1>
      <Card>
        <div className="row mb">
          <input type="search" placeholder="Search address, customer, cleaner, id…" value={text} onChange={(e) => setText(e.target.value)} />
          <select value={status} onChange={(e) => setStatus(e.target.value)}>
            {STATUSES.map((s) => <option key={s} value={s}>{s || "All statuses"}</option>)}
          </select>
          <label className="row small muted">From <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></label>
          <label className="row small muted">To <input type="date" value={to} onChange={(e) => setTo(e.target.value)} /></label>
          <select value={sort} onChange={(e) => setSort(e.target.value)}>
            <option value="date">Sort: cleaning date</option>
            <option value="created">Sort: created</option>
          </select>
          {userId && <button className="btn" onClick={() => nav("/bookings")}>Clear user filter</button>}
        </div>
        <Loading error={error} loading={loading && !data} />
        {data && (
          <>
            <div className="tablewrap">
              <table>
                <thead>
                  <tr>
                    <th>Date</th><th>Property</th><th>Customer</th><th>Cleaner</th>
                    <th className="num">Total</th><th>Booking</th><th>Job</th><th>Created</th>
                  </tr>
                </thead>
                <tbody>
                  {data.rows.map((b: Row) => (
                    <tr key={b.id} className="click" onClick={() => nav(`/bookings/${b.id}`)}>
                      <td className="nowrap">{fmtDay(b.date, b.time)}</td>
                      <td>{b.address_nickname || b.address}{b.urgent && <span className="pill red" style={{ marginLeft: 6 }}>urgent</span>}{b.recurring && <span className="pill purple" style={{ marginLeft: 6 }}>recurring</span>}</td>
                      <td><UserLink u={b.customer} id={b.user_id} /></td>
                      <td>{b.cleaner ? <UserLink u={b.cleaner} /> : b.cleaner_name || <span className="muted">—</span>}</td>
                      <td className="num">{money(b.total)}</td>
                      <td><Pill s={b.status} /></td>
                      <td><Pill s={b.job?.status} /></td>
                      <td className="nowrap muted small">{fmtTime(b.created_at)}</td>
                    </tr>
                  ))}
                  {!data.rows.length && <tr><td colSpan={8} className="muted">No bookings match.</td></tr>}
                </tbody>
              </table>
            </div>
            <Pager page={page} pageSize={PAGE} total={data.total} onPage={setPage} />
          </>
        )}
      </Card>
    </>
  );
}
