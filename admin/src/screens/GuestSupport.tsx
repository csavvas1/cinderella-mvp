import { Row, useApi } from "../api";
import { Card, Loading, fmtTime } from "../ui";

const EMAIL_RE = /^[^@\s<>"'()\\,;:]+@[^@\s<>"'()\\,;:]+\.[^@\s<>"'()\\,;:]+$/;

const mailto = (email: string) =>
  `mailto:${encodeURIComponent(email)}?subject=${encodeURIComponent("Cinderella support")}`;

export default function GuestSupport() {
  const { data, error, loading } = useApi<{ rows: Row[] }>("guestSupport", {}, 30_000);
  const rows = data?.rows ?? [];
  return (
    <>
      <h1>Guest support</h1>
      <Card>
        <Loading error={error} loading={loading && !data} />
        {data && rows.length === 0 && <p className="muted">No messages yet.</p>}
        {rows.length > 0 && (
          <div className="tablewrap">
            <table>
              <thead><tr><th>When</th><th>Email</th><th>Message</th><th /></tr></thead>
              <tbody>
                {rows.map((r) => {
                  const email = String(r.email ?? "");
                  return (
                    <tr key={String(r.id)}>
                      <td className="nowrap muted small">{fmtTime(r.created_at)}</td>
                      <td>{email}</td>
                      <td style={{ whiteSpace: "pre-wrap", maxWidth: 520 }}>{String(r.body ?? "")}</td>
                      <td>{EMAIL_RE.test(email) && <a className="btn sm" href={mailto(email)}>Reply</a>}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </>
  );
}
