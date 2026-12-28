import { useEffect } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { Row, useApi } from "../api";
import { Card, Loading } from "../ui";
import SearchBox from "../SearchBox";

const tone: Record<string, string> = {
  Customer: "teal", Cleaner: "purple", Booking: "green", Job: "amber", Payment: "red", Property: "", "Beds24 booking": "",
  Business: "purple", Staff: "teal", "Company admin": "teal",
};

export default function Search() {
  const [params] = useSearchParams();
  const q = (params.get("q") ?? "").trim();
  const nav = useNavigate();
  const { data, error, loading } = useApi<Row>("search", { q });
  const hits: Row[] = data?.hits ?? [];

  useEffect(() => {
    if (q && !loading && hits.length === 1) nav(hits[0].link, { replace: true });
  }, [q, loading, hits, nav]);

  return (
    <>
      <SearchBox initial={q} className="page" autoFocus={!q} />
      <h1>Search{q && <>: <span className="mono" style={{ fontSize: 18 }}>{q}</span></>}</h1>
      {!q ? <div className="muted">Type an account no., email, phone, name, booking/job ID, address or company.</div>
        : !data ? <Loading error={error} loading={loading} /> : (
        <Card>
          {!hits.length ? (
            <div className="muted">
              Nothing found. Try an account no. (e.g. 1001), email, phone, name, booking/job ID (full or first 8 characters),
              Stripe ref, referral/share code, Beds24 booking ID, address, or company name / reg. no. / VAT no.
            </div>
          ) : (
            <div className="tablewrap">
              <table>
                <thead><tr><th>Type</th><th>Match</th><th>ID</th></tr></thead>
                <tbody>
                  {hits.map((h) => (
                    <tr key={`${h.kind}${h.id}`} className="click" onClick={() => nav(h.link)}>
                      <td><span className={`pill ${tone[h.kind] ?? ""}`}>{h.kind}</span></td>
                      <td><Link to={h.link} onClick={(e) => e.stopPropagation()}><b>{h.label}</b></Link>{h.sub && <div className="muted small">{h.sub}</div>}</td>
                      <td className="mono nowrap">{String(h.id).slice(0, 8)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      )}
    </>
  );
}
