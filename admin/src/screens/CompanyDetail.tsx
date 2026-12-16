import { useState, type ReactNode } from "react";
import { Link, useParams } from "react-router-dom";
import { ArrowLeft } from "lucide-react";
import { Row, call, useApi } from "../api";
import { Card, KV, Loading, Pill, Stat, UserLink, fmtDay, fmtTime, money } from "../ui";
import { pct } from "./Companies";

export default function CompanyDetail() {
  const { id = "" } = useParams();
  const { data: c, error, loading, reload } = useApi<Row>("companyDetail", { id });
  const [note, setNote] = useState("");
  const [rate, setRate] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  async function run(action: string, params: Row) {
    setBusy(true); setErr(null);
    try { await call(action, { id, ...params }); setNote(""); setRate(null); reload(); }
    catch (e) { setErr(e instanceof Error ? e.message : String(e)); }
    finally { setBusy(false); }
  }

  if (!c) return <Loading error={error} loading={loading} />;
  const rateVal = rate ?? pct(c.commission_override);
  const iban = String(c.payout?.iban ?? "");
  const locked = busy || loading;
  const rateNum = rate === null || rate === "" ? NaN : Number(rate);
  const rateOk = Number.isFinite(rateNum) && rateNum >= 0 && rateNum <= 100;
  const reviewable = c.status === "review" || c.status === "changes_requested";
  const regOk = ["verified", "manual"].includes(c.verification?.status);

  function suspend() {
    const reason = prompt(`Suspend ${c!.display_name}? Its team stops being bookable.\n\nReason (sent to the owner):`);
    if (!reason?.trim()) return;
    run("setCompanySuspended", { suspended: true, reason });
  }

  return (
    <>
      <Link to="/companies" className="row small"><ArrowLeft size={15} /> Companies</Link>
      <div className="between mb">
        <div className="row" style={{ gap: 12 }}>
          {c.logo_url && <img src={c.logo_url} alt="" style={{ width: 48, height: 48, borderRadius: 10, objectFit: "cover" }} />}
          <h1 style={{ margin: 0 }}>{c.display_name || c.legal_name || "Company"}</h1>
        </div>
        <Pill s={c.status} />
      </div>
      {(err || error) && <div className="err mb">{err || error}</div>}

      {c.money && (
        <div className="grid stats mb">
          <Stat label="Bookings" value={c.money.bookings} sub={`${c.money.completed} completed · ${c.money.cancelled} cancelled`} />
          <Stat label="Gross (completed)" value={money(c.money.gross)} />
          <Stat label="Platform income" value={money(c.money.income)} />
          <Stat label="Owed to company" value={money(c.money.toCompany)} sub={`+ ${money(c.money.tips)} tips`} />
          <Stat label="Refunded" value={money(c.money.refunded)} />
          <Stat label="Not paid out" value={money(c.money.unpaid ?? 0)} sub={`${money(c.money.paidOut ?? 0)} paid out so far`} to="/finance" hot={(c.money.unpaid ?? 0) > 0} />
        </div>
      )}

      <Card title="Details">
        <KV items={[
          ["Business acct no.", c.owner?.account_no != null ? <span className="mono">#{c.owner.account_no} <span className="muted small">(owner's account)</span></span> : "—"],
          ["Owner", <><UserLink u={c.owner} id={c.owner_id} />{c.owner?.email && <span className="muted small"> · {c.owner.email}</span>}{c.owner?.phone && <span className="muted small"> · {c.owner.phone}</span>}</>],
          ["Legal name", c.legal_name || "—"],
          ["Display name", c.display_name || "—"],
          ["Registration no.", c.reg_no || "—"],
          ["VAT no.", c.vat_no || "—"],
          ["TIN", c.tin || <span className="muted">same as registration no.</span>],
          ["Registered address", [c.reg_address, c.reg_city, c.reg_postcode].filter(Boolean).join(", ") || "—"],
          ["DAC7 seller details", c.taxMissing ? <span className="pill amber">missing — payouts on hold once they earn</span> : <span className="pill green">complete</span>],
          ["Cities", (c.cities ?? []).join(", ") || "—"],
          ["Rate card", c.rate_card?.weekday ? `€${c.rate_card.weekday}/h weekday · €${c.rate_card.weekend}/h weekend` : "—"],
          ["Payout", c.payout?.type === "card" && c.payout?.card?.last4
            ? `${c.payout?.holder ?? ""} · ${c.payout.card.brand ?? "Card"} ••••${c.payout.card.last4} (card)${iban ? ` · bank ••••${iban.slice(-4)} on file` : ""}`
            : iban ? `${c.payout?.holder ?? ""} · ••••${iban.slice(-4)}` : "—"],
          ["Service Provider Agreement", c.agreement
            ? <span>Accepted v{c.agreement.version} · {fmtTime(c.agreement.accepted_at)}</span>
            : <span className="pill amber">not accepted</span>],
          ["Insurance", c.insurance_url ? <a href={c.insurance_url} target="_blank" rel="noreferrer">Open document</a> : "—"],
          ["Created", fmtTime(c.created_at)],
          ["Approved", c.approved_at ? fmtTime(c.approved_at) : "—"],
          ["Last note", c.review_note || "—"],
        ]} />
      </Card>

      <Registry c={c} locked={locked} run={run} />

      <Team c={c} locked={locked} run={run} />
      <Invites rows={c.invites ?? []} locked={locked} run={run} />
      <Requests rows={c.requests ?? []} people={c.people ?? {}} />
      <Jobs rows={c.jobs ?? []} people={c.people ?? {}} />
      <Payouts rows={c.payouts ?? []} />

      {reviewable && (
        <Card title="Review">
          <textarea className="mb" rows={2} maxLength={600} value={note} placeholder="Note to the company (required for changes)"
            onChange={(e) => setNote(e.target.value)} style={{ width: "100%" }} />
          {!c.agreement && <div className="small muted mb">Can't approve yet — the owner hasn't accepted the Service Provider Agreement. They'll be asked when they submit.</div>}
          {!regOk && <div className="small muted mb">Can't approve yet — the registry check hasn't passed. Re-check it or mark it verified manually above.</div>}
          <div className="row">
            <button className="btn primary" disabled={locked || !c.agreement || !regOk} title={!c.agreement ? "Owner hasn't accepted the Service Provider Agreement" : !regOk ? "Registry check not passed" : ""} onClick={() => run("decideCompany", { decision: "approve", note })}>Approve</button>
            <button className="btn" disabled={locked || !note.trim() || c.status !== "review"} onClick={() => run("decideCompany", { decision: "changes", note })}>Request changes</button>
          </div>
        </Card>
      )}

      <Card title="Commission override">
        <div className="small muted mb">Commission taken from this company's jobs. Empty = the standard cleaner commission (Fees → Cleaners) applies.</div>
        <div className="row">
          <input className="pct" inputMode="decimal" value={rateVal} placeholder="12.5"
            onChange={(e) => setRate(e.target.value.replace(/[^\d.]/g, ""))} /> %
          <button className="btn primary" disabled={locked || !rateOk}
            onClick={() => run("setCompanyCommission", { value: rateNum / 100 })}>Save</button>
          <button className="btn" disabled={locked || c.commission_override == null}
            onClick={() => run("setCompanyCommission", { value: null })}>Clear</button>
        </div>
      </Card>

      <Card title="Suspension">
        {c.status === "suspended"
          ? <button className="btn" disabled={locked} onClick={() => { if (confirm(`Lift the suspension on ${c.display_name}?`)) run("setCompanySuspended", { suspended: false }); }}>Unsuspend</button>
          : <button className="btn" disabled={locked} onClick={suspend}>Suspend company</button>}
      </Card>

    </>
  );
}

function Payouts({ rows }: { rows: Row[] }) {
  if (!rows.length) return null;
  return (
    <Card title={`Payouts (${rows.length})`} right={<Link to="/finance" className="small">Pay or void in Finance</Link>}>
      <div className="tablewrap">
        <table>
          <thead><tr><th>Paid</th><th>Period</th><th className="num">Cleanings</th><th>Method</th><th>Reference</th><th className="num">Amount</th></tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} style={r.status === "void" ? { opacity: 0.55 } : undefined}>
                <td className="nowrap small">{fmtTime(r.paid_at)}</td>
                <td className="nowrap small">{r.period_from === r.period_to ? r.period_from : `${r.period_from} – ${r.period_to}`}</td>
                <td className="num">{r.bookings_count}</td>
                <td className="small">{r.method ?? "—"}</td>
                <td className="small mono">{r.reference ?? "—"}</td>
                <td className="num">{r.status === "void" ? <><s>{money(r.amount)}</s> <span className="pill">void</span></> : <b>{money(r.amount)}</b>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

export const VERIF: Record<string, [string, string]> = {
  verified: ["green", "registry ✓"], manual: ["purple", "verified manually"],
  mismatch: ["red", "registry mismatch"], unavailable: ["amber", "registry unavailable"],
};
export function VerifPill({ v }: { v: Row | null | undefined }) {
  const [cls, label] = VERIF[v?.status] ?? ["", "not checked"];
  return <span className={`pill ${cls}`}>{label}</span>;
}

function Registry({ c, locked, run }: { c: Row; locked: boolean; run: (a: string, p: Row) => void }) {
  const v: Row | null = c.verification ?? null;
  const r: Row | null = v?.registry ?? null;
  function manual() {
    const note = prompt("Mark as verified manually.\n\nHow did you verify it? (e.g. checked certificate of incorporation)");
    if (note?.trim()) run("setCompanyVerified", { note });
  }
  return (
    <Card title="Registry check">
      <div className="small muted mb">Cyprus Registrar of Companies (data.gov.cy) + EU VIES for VAT. Runs automatically when the owner saves their details.</div>
      <KV items={[
        ["Result", <><VerifPill v={v} />{v?.checked_at && <span className="muted small"> · {fmtTime(v.checked_at)}</span>}</>],
        ["Registry record", r ? <span>{r.name} · {r.reg_no} · {r.type} · <b>{r.status}</b>{r.registered_on && <span className="muted small"> · reg. {r.registered_on}</span>}</span> : "—"],
        ["VAT (VIES)", v?.vat ? <span>{v.vat.valid ? <span className="pill green">valid</span> : <span className="pill red">not valid</span>}{v.vat.name && <span className="muted small"> · {v.vat.name}</span>}</span> : c.vat_no ? "not checked" : "no VAT no."],
        ...(v?.issues?.length ? [["Issues", <ul style={{ margin: 0, paddingLeft: 18 }}>{v.issues.map((s: string, i: number) => <li key={i} className="err">{s}</li>)}</ul>] as [string, ReactNode]] : []),
        ...(v?.warnings?.length ? [["Warnings", <ul style={{ margin: 0, paddingLeft: 18 }}>{v.warnings.map((s: string, i: number) => <li key={i}>{s}</li>)}</ul>] as [string, ReactNode]] : []),
        ...(v?.suggestion ? [["Registry suggests", `${v.suggestion.name} · ${v.suggestion.reg_no}`] as [string, ReactNode]] : []),
        ...(v?.status === "manual" && v?.note ? [["Manual note", v.note] as [string, ReactNode]] : []),
        ["Check manually", <CheckLinks c={c} />],
      ]} />
      <div className="row" style={{ marginTop: 10 }}>
        <button className="btn" disabled={locked} onClick={() => run("recheckCompany", {})}>Re-check now</button>
        {v?.status !== "manual" && <button className="btn" disabled={locked} onClick={manual}>Mark verified manually</button>}
      </div>
    </Card>
  );
}

// Official sources, pre-filled with the company's own numbers where the site allows it.
function CheckLinks({ c }: { c: Row }) {
  const reg = String(c.reg_no ?? "").replace(/\D/g, "").replace(/^0+/, "");
  const vat = String(c.vat_no ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "").replace(/^CY/, "");
  const name = String(c.legal_name || c.display_name || "").trim();
  const links: [string, string][] = [];
  if (reg) {
    links.push(["Registrar of Companies", `https://efiling.drcor.mcit.gov.cy/DrcorPublic/SearchResults.aspx?name=%25&number=${reg}&searchtype=optStartMatch&index=1&tname=%25&sc=0`]);
    links.push(["Registry record (data.gov.cy)", `https://www.data.gov.cy/api/action/datastore/search.json?resource_id=b48bf3b6-51f2-4368-8eaa-63d61836aaa9&filters[registration_no]=${reg}`]);
  } else if (name) {
    links.push(["Registry name search (data.gov.cy)", `https://www.data.gov.cy/api/action/datastore/search.json?resource_id=b48bf3b6-51f2-4368-8eaa-63d61836aaa9&q=${encodeURIComponent(name)}&limit=20`]);
  }
  if (vat) links.push(["VAT in VIES", `https://ec.europa.eu/taxation_customs/vies/rest-api/ms/CY/vat/${encodeURIComponent(vat)}`]);
  if (!links.length) return <span className="muted">No registration or VAT number entered</span>;
  return (
    <span className="row" style={{ gap: 14, flexWrap: "wrap" }}>
      {links.map(([label, href]) => <a key={label} href={href} target="_blank" rel="noreferrer">{label}</a>)}
    </span>
  );
}

const eur = (n: unknown) =>(Number.isInteger(Number(n)) ? String(n) : Number(n).toFixed(2));

function Team({ c, locked, run }: { c: Row; locked: boolean; run: (a: string, p: Row) => void }) {
  const members: Row[] = c.members ?? [];
  const active = members.filter((m) => m.status === "active");
  const rc = c.rate_card ?? {};
  return (
    <Card title={`Team (${active.length} active${members.length > active.length ? `, ${members.length - active.length} left` : ""})`}>
      {!members.length ? <div className="muted">No staff yet.</div> : (
        <div className="tablewrap">
          <table>
            <thead>
              <tr>
                <th className="num">Acct</th><th>Name</th><th>Email</th><th>Phone</th><th>Role</th><th>Status</th><th title="The company vouches for its staff; the Platform may run a light ID check and block someone">ID</th>
                <th>Rate €/h</th><th>Alerts</th><th className="num">Push</th><th>Joined</th><th>Left</th><th></th>
              </tr>
            </thead>
            <tbody>
              {members.map((m) => {
                const u: Row = m.user ?? {};
                const ro = m.rate_override;
                return (
                  <tr key={m.id} className={m.status === "removed" ? "muted" : ""}>
                    <td className="num mono">{u.account_no ?? "—"}</td>
                    <td><UserLink u={m.user} id={m.user_id} /></td>
                    <td>{u.email ?? "—"}</td>
                    <td className="nowrap">{u.phone || <span className="muted">—</span>}</td>
                    <td><span className={`pill ${m.role === "admin" ? "purple" : ""}`}>{m.role === "admin" ? "co. admin" : "cleaner"}</span></td>
                    <td><span className={`pill ${m.status === "active" ? "green" : ""}`}>{m.status === "active" ? "active" : "left"}</span></td>
                    <td className="nowrap">{m.user_id === c.owner_id ? <span className="muted small">owner</span> : <IdCell v={m.idv} />}</td>
                    <td className="nowrap">{ro
                      ? <span title="Own rate (fixed)">€{eur(ro.weekday)}/€{eur(ro.weekend)} <span className="muted small">own</span></span>
                      : <span className="muted">{rc.weekday ? `€${eur(rc.weekday)}/€${eur(rc.weekend)} general` : "general"}</span>}</td>
                    <td>{m.alerts_locked ? <span className="pill amber" title="Company controls this person's job alerts">locked</span> : <span className="muted">—</span>}</td>
                    <td className="num">{m.pushSubs || <span className={m.status === "active" ? "err" : "muted"}>0</span>}</td>
                    <td className="nowrap muted small">{fmtTime(m.joined_at)}</td>
                    <td className="nowrap muted small">{m.removed_at ? fmtTime(m.removed_at) : "—"}</td>
                    <td className="nowrap">{m.status === "active" && m.user_id !== c.owner_id && (<>
                      {m.idv?.status !== "verified" && m.idv?.status !== "rejected" && (
                        <button className="btn sm" disabled={locked} title="Light ID check passed" onClick={() => {
                          if (confirm(`Mark ${u.name || u.email || "this person"}'s ID as checked?`)) run("setStaffIdCheck", { companyId: c.id, userId: m.user_id, decision: "verified" });
                        }}>ID ok</button>
                      )}{" "}
                      {m.idv?.status === "rejected"
                        ? <button className="btn sm" disabled={locked} onClick={() => {
                            const note = prompt(`Unblock ${u.name || u.email || "this person"}? They can take bookings again.

Note (optional):`);
                            if (note !== null) run("setStaffIdCheck", { companyId: c.id, userId: m.user_id, decision: "clear", note });
                          }}>Unblock</button>
                        : <button className="btn sm" disabled={locked} onClick={() => {
                            const note = prompt(`Block ${u.name || u.email || "this person"}? They stop being bookable until unblocked. The owner is told.

Reason (sent to both):`);
                            if (note?.trim()) run("setStaffIdCheck", { companyId: c.id, userId: m.user_id, decision: "rejected", note });
                          }}>Block</button>}{" "}
                      <button className="btn sm" disabled={locked} onClick={() => {
                        if (confirm(`Remove ${u.first_name || u.email || "this person"} from ${c.display_name}?

Their login is blocked and their push alerts are cleared. Upcoming jobs must be moved first.`))
                          run("removeCompanyMember", { companyId: c.id, userId: m.user_id });
                      }}>Remove</button>
                    </>)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}

function IdCell({ v }: { v: Row | null }) {
  if (!v) return <span className="pill" title="No own ID on file — the company vouches">vouched</span>;
  const vouched = v.doc_type === "company_vouched";
  const [cls, label] = v.status === "rejected" ? ["red", "blocked"]
    : v.status === "verified" ? ["green", vouched ? "checked" : "ID ✓"]
    : ["amber", "ID sent"];
  const photos: string[] = (v.photos ?? []).filter(Boolean);
  return (
    <span title={[v.doc_type && !vouched ? `${v.doc_type} ${v.doc_number ?? ""}` : "", v.review_note ?? ""].filter(Boolean).join(" · ")}>
      <span className={`pill ${cls}`}>{label}</span>
      {photos.map((p, i) => <a key={i} href={p} target="_blank" rel="noreferrer" className="small" style={{ marginLeft: 6 }}>doc{photos.length > 1 ? i + 1 : ""}</a>)}
    </span>
  );
}

function inviteState(i: Row): string {
  if (i.accepted_at) return "accepted";
  if (i.revoked_at) return "revoked";
  if (new Date(i.expires_at).getTime() < Date.now()) return "expired";
  return "pending";
}
const INVITE_TONE: Record<string, string> = { accepted: "green", pending: "amber", revoked: "", expired: "" };

function Invites({ rows, locked, run }: { rows: Row[]; locked: boolean; run: (a: string, p: Row) => void }) {
  if (!rows.length) return null;
  const open = rows.filter((i) => inviteState(i) === "pending").length;
  return (
    <Card title={`Invites (${open} pending)`}>
      <div className="tablewrap">
        <table>
          <thead><tr><th>Name</th><th>Email</th><th>Phone</th><th>Role</th><th>State</th><th>Sent</th><th>Expires / done</th><th></th></tr></thead>
          <tbody>
            {rows.map((i) => {
              const s = inviteState(i);
              return (
                <tr key={i.id}>
                  <td>{[i.first_name, i.last_name].filter(Boolean).join(" ") || "—"}</td>
                  <td>{i.email}</td>
                  <td className="nowrap">{i.phone || <span className="muted">—</span>}</td>
                  <td>{i.role === "admin" ? "co. admin" : "cleaner"}</td>
                  <td><span className={`pill ${INVITE_TONE[s]}`}>{s}</span></td>
                  <td className="nowrap muted small">{fmtTime(i.created_at)}</td>
                  <td className="nowrap muted small">{fmtTime(i.accepted_at ?? i.revoked_at ?? i.expires_at)}</td>
                  <td>{!i.accepted_at && !i.revoked_at && (
                    <button className="btn sm" disabled={locked} onClick={() => { if (confirm(`Revoke the invite to ${i.email}?`)) run("revokeCompanyInvite", { inviteId: i.id }); }}>Revoke</button>
                  )}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

function reqWhat(r: Row): string {
  const p: Row = r.payload ?? {};
  if (r.kind === "time_off") return `Time off ${p.from ?? "?"} → ${p.to ?? "?"}${p.note ? ` · “${p.note}”` : ""}`;
  return `New weekly hours${p.note ? ` · “${p.note}”` : ""}`;
}

function Requests({ rows, people }: { rows: Row[]; people: Record<string, Row> }) {
  if (!rows.length) return null;
  const pending = rows.filter((r) => r.status === "pending").length;
  return (
    <Card title={`Schedule requests (${pending} pending)`}>
      <div className="tablewrap">
        <table>
          <thead><tr><th>When</th><th>Staff</th><th>Request</th><th>Status</th><th>Decided by</th><th>Decided</th></tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id}>
                <td className="nowrap muted small">{fmtTime(r.created_at)}</td>
                <td><UserLink u={people[r.user_id]} id={r.user_id} /></td>
                <td>{reqWhat(r)}</td>
                <td><Pill s={r.status} /></td>
                <td>{r.decided_by ? <UserLink u={people[r.decided_by]} id={r.decided_by} /> : <span className="muted">—</span>}</td>
                <td className="nowrap muted small">{r.decided_at ? fmtTime(r.decided_at) : "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

function Jobs({ rows, people }: { rows: Row[]; people: Record<string, Row> }) {
  return (
    <Card title={`Recent jobs (${rows.length}${rows.length === 100 ? "+" : ""})`}>
      {!rows.length ? <div className="muted">No jobs yet.</div> : (
        <div className="tablewrap">
          <table>
            <thead><tr><th>Date</th><th>Customer</th><th>Address</th><th>Cleaner</th><th className="num">Hours</th><th className="num">Pay</th><th>Status</th></tr></thead>
            <tbody>
              {rows.map((j) => (
                <tr key={j.id}>
                  <td className="nowrap">{j.booking_id ? <Link to={`/bookings/${j.booking_id}`}>{fmtDay(j.date, j.time)}</Link> : fmtDay(j.date, j.time)}</td>
                  <td>{j.customer_uid ? <UserLink u={{ id: j.customer_uid, name: j.customer_name }} /> : j.customer_name || "—"}</td>
                  <td className="small">{j.address || "—"}</td>
                  <td>{j.cleaner_uid ? <UserLink u={people[j.cleaner_uid]} id={j.cleaner_uid} /> : <span className="muted">unassigned</span>}</td>
                  <td className="num">{j.duration_hours ?? "—"}</td>
                  <td className="num">{money(j.cleaner_pay)}</td>
                  <td><Pill s={j.status} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}
