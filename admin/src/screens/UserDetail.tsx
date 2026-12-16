import { FormEvent, Fragment, ReactNode, useEffect, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { ArrowLeft, AtSign, Ban, ChevronDown, ChevronRight, Copy, Download, KeyRound, Link2, LogOut, Mail, Send, ShieldCheck } from "lucide-react";
import { Row, call, downloadStatement, useApi } from "../api";
import { Trail, describe, parseUA, place } from "../events";
import { Card, DateRange, KV, Loading, Pill, Stat, UserLink, fmtDay, fmtTime, inRange, money, uniq } from "../ui";

const stars = (n: unknown) => (Number(n) > 0 ? <span className="stars">{Number(n).toFixed(1)}★</span> : <span className="muted">—</span>);
const today = new Date().toISOString().slice(0, 10);
const refundOf = (b: Row): Row | null => (b.refund && typeof b.refund === "object" ? b.refund : null);
const mask = (s: unknown) => (s ? `•••• ${String(s).replace(/\s/g, "").slice(-4)}` : null);
const ref = (id: unknown) => (id ? `#${String(id).slice(0, 8).toUpperCase()}` : "—");
const idMatch = (q: string, ...ids: unknown[]) => {
  const t = q.trim().replace(/^#/, "").toLowerCase();
  return !t || ids.some((v) => !!v && String(v).toLowerCase().startsWith(t));
};
const refundStage = (r: Row): [string, string] =>
  r.status === "approved" ? ["Approved", "green"]
    : r.status === "declined" ? ["Declined", ""]
    : r.agentResponse?.stance === "accept" ? ["Cleaner accepted", "amber"]
    : r.agentResponse?.stance === "dispute" ? ["Cleaner disputed", "red"]
    : ["Requested", "amber"];
function IdSearch({ q, setQ }: { q: string; setQ: (s: string) => void }) {
  return <input type="search" className="mono" placeholder="Order ID" value={q} onChange={(e) => setQ(e.target.value)} style={{ width: 130 }} />;
}

type Tab = { key: string; label: string };

export default function UserDetail() {
  const { id } = useParams();
  const [sp, setSp] = useSearchParams();
  const { data, error, loading, reload } = useApi<Row>("user", { id });

  if (!data) return <Loading error={error} loading={loading} />;
  if (!data.profile) return <div className="muted">User not found.</div>;
  const u = data.profile;
  const isAgent = !!u.is_agent || data.jobs.length > 0;
  const isCustomer = data.bookings.length > 0 || !u.is_agent;
  const role = isAgent && isCustomer ? "Customer + Cleaner" : isAgent ? "Cleaner" : "Customer";

  const refundRows = data.bookings.filter((b: Row) => refundOf(b));
  const cancelled = data.bookings.filter((b: Row) => b.status === "cancelled");
  const cleanerCancelled = data.jobs.filter((j: Row) => j.cleaner_cancelled_at);

  const tabs: Tab[] = [
    { key: "profile", label: "Profile" },
    ...(isCustomer ? [{ key: "orders", label: "Orders" }] : []),
    ...(isAgent ? [{ key: "jobs", label: "Jobs" }] : []),
    { key: "money", label: "Money" },
    { key: "refunds", label: "Refunds & cancellations" },
    { key: "reviews", label: "Reviews" },
    { key: "activity", label: "Activity" },
    { key: "referrals", label: `Referrals${data.referrals.length ? ` (${data.referrals.length})` : ""}` },
    ...(data.addresses.length + data.shared.length ? [{ key: "properties", label: "Properties" }] : []),
  ];
  const tab = tabs.some((t) => t.key === sp.get("tab")) ? sp.get("tab")! : "profile";
  const order = sp.get("order");
  const go = (t: string, o?: string | null) => setSp(o ? { tab: t, order: o } : { tab: t }, { replace: true });

  return (
    <>
      <div className="row mb">
        <Link to="/users" className="row small"><ArrowLeft size={15} /> Users</Link>
      </div>
      <div className="between mb">
        <div>
          <h1 style={{ margin: 0 }}>{u.name || u.email}</h1>
          <div className="muted small">#{u.account_no ?? "—"} · {u.email}</div>
          <BizLine biz={data.business} />
        </div>
        <span className="row">
          <span className={`pill ${isAgent ? "teal" : ""}`}>{role}</span>
          <BizPills biz={data.business} />
          {u.email_verified ? <span className="pill green">verified</span> : <span className="pill amber">unverified</span>}
          {u.pro && <span className="pill purple">pro</span>}
          {data.auth?.suspended && <span className="pill red">suspended</span>}
        </span>
      </div>

      <div className="utabs">
        {tabs.map((t) => (
          <button key={t.key} className={tab === t.key ? "on" : ""} onClick={() => go(t.key)}>{t.label}</button>
        ))}
      </div>

      {tab === "profile" && <ProfileTab data={data} isAgent={isAgent} isCustomer={isCustomer} reload={reload} />}
      {tab === "orders" && <OrdersTab data={data} order={order} onOpen={(o) => go("orders", o)} />}
      {tab === "jobs" && <JobsTab data={data} order={order} onOpen={(o) => go("jobs", o)} />}
      {tab === "money" && <MoneyTab data={data} isAgent={isAgent} isCustomer={isCustomer} />}
      {tab === "refunds" && <RefundsTab refunds={refundRows} cancelled={cancelled} cleanerCancelled={cleanerCancelled} order={order} go={go} reload={reload} />}
      {tab === "reviews" && <ReviewsTab data={data} />}
      {tab === "activity" && <ActivityTab data={data} go={go} />}
      {tab === "referrals" && <ReferralsTab data={data} />}
      {tab === "properties" && <PropertiesTab data={data} reload={reload} />}
    </>
  );
}

// ---------------------------------------------------------------- profile
function ProfileTab({ data, isAgent, isCustomer, reload }: { data: Row; isAgent: boolean; isCustomer: boolean; reload: () => void }) {
  const u = data.profile, v = data.verification, ap: Row | null = u.agent_profile ?? null;
  const s0: Row | undefined = data.sessions[0];
  const lastSeen = s0 ? [parseUA(s0.user_agent), place(data.geo, s0.ip)].filter(Boolean).join(" · ") : "";
  const r = data.ratings, m = data.money;
  const expired = v?.expiry && String(v.expiry) < today;

  return (
    <>
      <div className="grid stats">
        {isAgent && <Stat label="Rating as cleaner" value={stars(r.asCleaner.avg)} sub={`${r.asCleaner.count} review${r.asCleaner.count === 1 ? "" : "s"} from customers`} />}
        {isCustomer && <Stat label="Rating as customer" value={stars(r.asCustomer.avg)} sub={`${r.asCustomer.count} from cleaners · ${u.customer_cancellations ?? 0} cancellations`} />}
        {isCustomer && <Stat label="Orders" value={m.customer.completed} sub={`completed of ${data.bookings.length}`} />}
        {isAgent && <Stat label="Jobs done" value={m.cleaner.completed} sub={`of ${data.jobs.length} received`} />}
      </div>

      <div className="grid two">
        <Card title="Details">
          <KV items={[
            ["Name", u.name],
            ["Account no.", u.account_no != null ? `#${u.account_no}` : null],
            ["Email", <>{u.email} {u.email_verified ? <span className="pill green">verified</span> : <span className="pill amber">unverified</span>}</>],
            ["Phone", u.phone],
            ["Joined", fmtTime(u.created_at)],
            ["Last sign-in", data.lastSignIn ? <>{fmtTime(data.lastSignIn)}{lastSeen && <span className="muted small"> · {lastSeen}</span>}</> : null],
            ["Opens app as", u.launch_side],
            ["Subscription", u.subscription_status || u.pro ? <>{u.subscription_status && <Pill s={u.subscription_status} />} {u.pro && <span className="pill purple">pro</span>}</> : null],
            ["Referral code", u.referral_code],
            ["Referred by", data.referrer ? <UserLink u={data.referrer} /> : u.referred_by_code],
            ["Notifications", `email ${u.email_notifications === false ? "off" : "on"} · push ${u.push_notifications === false ? "off" : "on"}`],
            ["Push devices", data.pushSubs.length ? data.pushSubs.map((p: Row) => p.host).join(", ") : <span className="err">none — gets no push alerts</span>],
            ["Availability", u.is_agent ? (data.pushSubs.length ? <span className="pill green">active</span> : <><span className="pill amber">paused — notifications off</span>{u.push_paused_at && <span className="muted small"> since {fmtTime(u.push_paused_at)}</span>}</>) : null],
            ["Face ID / passkeys", data.passkeys.length ? data.passkeys.map((p: Row) => p.device_label || "device").join(", ") : "none"],
          ]} />
        </Card>

        <div className="grid" style={{ alignContent: "start" }}>
          <BusinessCards biz={data.business} />
          <AccountHelp data={data} reload={reload} />
          <MessageUser data={data} />
          <Card title="ID verification" right={v && <Pill s={v.status} />}>
            {!v ? <div className="muted">Not submitted.</div> : (
              <>
                <KV items={[
                  ["Document", [v.doc_type, v.doc_number].filter(Boolean).join(" · ") || null],
                  ["Expiry", v.expiry ? <>{v.expiry} {expired && <span className="pill red">expired</span>}</> : null],
                  ["Submitted", fmtTime(v.submitted_at)],
                ]} />
                {v.photos.length > 0 ? (
                  <div className="thumbs">
                    {v.photos.map((url: string, i: number) => (
                      <a key={i} href={url} target="_blank" rel="noreferrer"><img src={url} alt={`ID photo ${i + 1}`} /></a>
                    ))}
                  </div>
                ) : <div className="muted small" style={{ marginTop: 8 }}>No photos.</div>}
              </>
            )}
          </Card>

          {ap && (
            <Card title="Cleaner profile">
              <KV items={[
                ["Base city", ap.city],
                ["Service areas", Array.isArray(ap.serviceCities) && ap.serviceCities.length ? ap.serviceCities.join(", ") : null],
                ["Rates", ap.rateWeekday != null || ap.rateWeekend != null ? `${money(ap.rateWeekday)}/h weekday · ${money(ap.rateWeekend)}/h weekend` : null],
                ["Payout", ap.payoutType ? [ap.payoutType, ap.payoutName, mask(ap.payoutNumber)].filter(Boolean).join(" · ") : null],
                ["Bio", ap.bio ? <span className="small">{ap.bio}</span> : null],
              ]} />
            </Card>
          )}
        </div>
      </div>
    </>
  );
}

// ---------------------------------------------------------------- business
// A company has no account number of its own; its business account number is the owner's.
const coName = (c?: Row | null) => c?.display_name || c?.legal_name || "Unnamed company";
const acctOf = (c?: Row | null) => (c?.owner?.account_no != null ? `#${c.owner.account_no}` : "—");
const staffRole = (r?: string) => (r === "admin" ? "Company admin" : "Cleaner");

function BizLine({ biz }: { biz?: Row }) {
  const m: Row | null = biz?.membership ?? null, o: Row | null = biz?.owned ?? null;
  const c = o ?? (m?.status === "active" ? m.company : null);
  if (!c) return null;
  return (
    <div className="small" style={{ marginTop: 2 }}>
      {o ? "Owner of " : `${staffRole(m?.role)} at `}
      <Link to={`/companies/${c.id}`}><b>{coName(c)}</b></Link>
      <span className="muted"> · business acct <span className="mono">{acctOf(c)}</span></span>
    </div>
  );
}

function BizPills({ biz }: { biz?: Row }) {
  const m: Row | null = biz?.membership ?? null;
  return (
    <>
      {biz?.owned && <span className="pill purple">business owner</span>}
      {m?.status === "active" && <span className="pill purple">{m.role === "admin" ? "company admin" : "company staff"}</span>}
      {m?.status === "removed" && <span className="pill">ex-staff</span>}
      {!m && biz?.kind === "staff" && <span className="pill amber">staff · no company</span>}
      {biz?.customer?.company_name && <span className="pill">business customer</span>}
    </>
  );
}

function CompanyRows(c: Row): [string, ReactNode][] {
  return [
    ["Company", <><Link to={`/companies/${c.id}`}><b>{coName(c)}</b></Link>{c.legal_name && c.legal_name !== c.display_name && <span className="muted small"> · {c.legal_name}</span>}</>],
    ["Business acct no.", <><span className="mono">{acctOf(c)}</span> <span className="muted small">(owner's account)</span></>],
    ["Owner", <UserLink u={c.owner} />],
    ["Company status", <Pill s={c.status} />],
    ["Reg / VAT no.", [c.reg_no, c.vat_no].filter(Boolean).join(" · ") || null],
    ["Active staff", c.activeStaff],
  ];
}

function BusinessCards({ biz }: { biz?: Row }) {
  if (!biz) return null;
  const m: Row | null = biz.membership, o: Row | null = biz.owned, invites: Row[] = biz.invites ?? [], bc: Row | null = biz.customer;
  const rate = m?.rate_override && typeof m.rate_override === "object" ? m.rate_override : null;
  return (
    <>
      {m && m.company && (
        <Card title={m.status === "active" ? "Works at" : "Former company"} right={<span className={`pill ${m.status === "active" ? "purple" : ""}`}>{m.status === "active" ? staffRole(m.role) : "left"}</span>}>
          <KV items={[
            ...CompanyRows(m.company),
            ["Role", staffRole(m.role)],
            ["Joined team", fmtTime(m.joined_at)],
            ...(m.removed_at ? [["Left team", fmtTime(m.removed_at)] as [string, ReactNode]] : []),
            ...(m.alerts_locked ? [["Job alerts", <span className="pill amber">locked on by company</span>] as [string, ReactNode]] : []),
            ...(rate ? [["Rate override", `${money(rate.weekday)}/h weekday · ${money(rate.weekend)}/h weekend`] as [string, ReactNode]] : []),
          ]} />
          {m.status === "active" && <div className="muted small" style={{ marginTop: 8 }}>Jobs, rates and payouts run through the company — this person's own cleaner payout details aren't used.</div>}
        </Card>
      )}
      {!m && biz.kind === "staff" && (
        <Card title="Business staff"><div className="muted">Marked as staff but not linked to any company.</div></Card>
      )}
      {o && (
        <Card title="Owns business" right={<Pill s={o.status} />}>
          <KV items={[
            ...CompanyRows(o).filter(([k]) => k !== "Owner" && k !== "Company status"),
            ["Commission", o.commission_override != null ? `${Math.round(Number(o.commission_override) * 1000) / 10}% (override)` : "default"],
            ["Approved", o.approved_at ? fmtTime(o.approved_at) : null],
          ]} />
        </Card>
      )}
      {invites.length > 0 && (
        <Card title="Pending team invites">
          {invites.map((i) => (
            <div key={i.id} className="small">
              Invited to <Link to={`/companies/${i.company_id}`}>{coName(i.company)}</Link> as {staffRole(i.role).toLowerCase()} · expires {fmtTime(i.expires_at)}
            </div>
          ))}
        </Card>
      )}
      {(bc?.company_name || bc?.vat_no) && (
        <Card title="Signed up as a business" right={!o ? <span className="pill amber">not registered</span> : undefined}>
          <KV items={[["Company", bc.company_name || null], ["VAT no.", bc.vat_no || null]]} />
          {!o && <div className="muted small" style={{ marginTop: 8 }}>No company yet — they haven't tapped "Get started" on the Business tab. Listed under Companies → Not registered yet.</div>}
        </Card>
      )}
    </>
  );
}

// ---------------------------------------------------------------- referrals
function ReferralsTab({ data }: { data: Row }) {
  const u = data.profile, by: Row | null = data.referrer, refs: Row[] = data.referrals;
  return (
    <>
      <Card title="Referred by" className="mb">
        {by ? (
          <KV items={[
            ["Account", <UserLink u={by} />],
            ["Account no.", by.account_no != null ? `#${by.account_no}` : null],
            ["Role", by.is_agent ? "Cleaner" : "Customer"],
            ["Code used", u.referred_by_code],
            ["Joined", fmtTime(by.created_at)],
          ]} />
        ) : u.referred_by_code ? (
          <KV items={[["Code used", <>{u.referred_by_code} <span className="pill amber">no matching account</span></>]]} />
        ) : <div className="muted">Not referred.</div>}
      </Card>
      <Card title={`Referred (${refs.length})`}>
        <div className="tablewrap">
          <table>
            <thead><tr><th>Account</th><th>Account no.</th><th>Role</th><th>Joined</th></tr></thead>
            <tbody>
              {!refs.length && <tr><td colSpan={4} className="muted">No referrals.</td></tr>}
              {refs.map((r) => (
                <tr key={r.id}>
                  <td><UserLink u={r} /><div className="muted small">{r.email}</div></td>
                  <td className="mono nowrap">{r.account_no != null ? `#${r.account_no}` : "—"}</td>
                  <td>{r.is_agent ? "Cleaner" : "Customer"}</td>
                  <td className="nowrap small">{fmtTime(r.created_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </>
  );
}

// ---------------------------------------------------------------- account help
const PROVIDER: Record<string, string> = { email: "Email", google: "Google", apple: "Apple", phone: "Phone" };

function tempPassword(): string {
  const abc = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789";
  return Array.from(crypto.getRandomValues(new Uint32Array(12)), (n) => abc[n % abc.length]).join("");
}

function AccountHelp({ data, reload }: { data: Row; reload: () => void }) {
  const u = data.profile, a: Row | null = data.auth, locked = !!data.isAdmin;
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [link, setLink] = useState<string | null>(null);
  const [form, setForm] = useState<"password" | "email" | null>(null);
  const [val, setVal] = useState("");

  async function run(action: string, params: Row, ok: (r: Row) => string) {
    setBusy(true); setMsg(null);
    try {
      const r = await call<Row>(action, { id: u.id, ...params });
      setMsg({ ok: true, text: ok(r) });
      return r;
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message });
      return null;
    } finally {
      setBusy(false);
    }
  }

  const open = (f: "password" | "email") => { setForm(form === f ? null : f); setVal(f === "password" ? tempPassword() : ""); setLink(null); setMsg(null); };
  const sendEmail = () => {
    if (!confirm(`Email a password reset link to ${u.email}?`)) return;
    run("sendPasswordReset", {}, (r) => `Reset email sent to ${r.email}.`);
  };
  const makeLink = async () => {
    setForm(null);
    const r = await run("resetLink", {}, () => "One-time link ready. Send it to the customer directly.");
    setLink(r?.link ?? null);
  };
  const signOut = () => {
    if (!confirm(`Sign ${u.email} out on every device?`)) return;
    run("signOutEverywhere", {}, (r) => `Ended ${r.sessions} session${r.sessions === 1 ? "" : "s"}.`).then(reload);
  };
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (form === "password") {
      const pw = val;
      const r = await run("setPassword", { password: pw }, () => `Password set. Give the customer: ${pw}`);
      if (r) setForm(null);
    } else if (form === "email") {
      if (!confirm(`Change sign-in email from ${u.email} to ${val.trim()}?`)) return;
      const r = await run("changeEmail", { email: val.trim() }, (x) => `Email changed to ${x.to}.`);
      if (r) { setForm(null); reload(); }
    }
  };
  const copy = (s: string) => navigator.clipboard.writeText(s).then(() => setMsg({ ok: true, text: "Copied." }), () => setMsg({ ok: false, text: "Copy failed. Select the text and copy it." }));
  const suspend = () => {
    if (a?.suspended) {
      if (!confirm(`Lift the suspension on ${u.email}?`)) return;
      run("setSuspended", { suspended: false }, () => "Suspension lifted.").then(reload);
      return;
    }
    const reason = prompt(`Suspend ${u.email}? They are signed out and cannot sign in.\n\nReason:`);
    if (reason === null) return;
    run("setSuspended", { suspended: true, reason }, () => "Account suspended.").then(reload);
  };

  const providers: string[] = a?.providers ?? [];
  return (
    <Card title="Account help">
      <KV items={[
        ...(a?.suspended ? [["Suspended", <>{fmtTime(a.suspendedAt)}{a.suspendedReason && <span className="muted small"> · {a.suspendedReason}</span>}</>] as [string, ReactNode]] : []),
        ["Signs in with", [...providers.map((p) => PROVIDER[p] ?? p), ...(data.passkeys.length ? ["Face ID / passkey"] : [])].join(", ") || null],
        ["Email confirmed", a?.emailConfirmedAt ? fmtTime(a.emailConfirmedAt) : <span className="pill amber">no</span>],
        ["Last sign-in", a?.lastSignIn ? fmtTime(a.lastSignIn) : "never"],
        ["Last reset email", a?.recoverySentAt ? fmtTime(a.recoverySentAt) : null],
        ["Signed-in devices", String(data.sessions.length)],
      ]} />
      <div className="row helpbtns">
        <button className="btn" disabled={busy} onClick={sendEmail} title="Forgot password: emails them a reset link"><Mail size={15} /> Send reset email</button>
        {!locked && <>
          <button className="btn" disabled={busy} onClick={makeLink} title="Email not arriving: copy a one-time link and send it by WhatsApp or SMS"><Link2 size={15} /> Get reset link</button>
          <button className={`btn ${form === "password" ? "on" : ""}`} disabled={busy} onClick={() => open("password")} title="Set a temporary password and tell them by phone"><KeyRound size={15} /> Set password</button>
          <button className={`btn ${form === "email" ? "on" : ""}`} disabled={busy} onClick={() => open("email")} title="Lost access to their email: move the account to a new one"><AtSign size={15} /> Change email</button>
          <button className="btn" disabled={busy} onClick={signOut} title="Lost phone or someone else signed in"><LogOut size={15} /> Sign out everywhere</button>
          <button className="btn" disabled={busy} onClick={suspend}>{a?.suspended ? <><ShieldCheck size={15} /> Unsuspend</> : <><Ban size={15} /> Suspend</>}</button>
        </>}
      </div>
      {locked && <div className="muted small">Admin account: only the reset email is available here.</div>}
      {form && (
        <form className="row helpform" onSubmit={submit}>
          {form === "password"
            ? <input value={val} onChange={(e) => setVal(e.target.value)} minLength={8} maxLength={72} required className="mono" aria-label="New password" />
            : <input type="email" value={val} onChange={(e) => setVal(e.target.value)} required placeholder="New email" aria-label="New email" />}
          <button className="btn primary" disabled={busy} type="submit">Save</button>
          <button className="btn" type="button" onClick={() => setForm(null)}>Cancel</button>
        </form>
      )}
      {link && (
        <div className="row helpform">
          <input readOnly value={link} className="mono" onFocus={(e) => e.target.select()} aria-label="Reset link" />
          <button className="btn" onClick={() => copy(link)}><Copy size={15} /> Copy</button>
        </div>
      )}
      {msg && <div className={`small ${msg.ok ? "okmsg" : "err"}`} style={{ marginTop: 8 }}>{msg.text}</div>}
    </Card>
  );
}

function MessageUser({ data }: { data: Row }) {
  const u = data.profile;
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [push, setPush] = useState(true);
  const [email, setEmail] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const send = async (e: FormEvent) => {
    e.preventDefault();
    if (!confirm(`Send this message to ${u.name || u.email}?`)) return;
    setBusy(true); setMsg(null);
    try {
      const r = await call<Row>("messageUser", { id: u.id, title: title.trim(), body: body.trim(), push, email });
      const parts = ["In-app sent"];
      if (push) parts.push(r.pushed ? `push sent to ${r.pushed} device${r.pushed === 1 ? "" : "s"}` : "push not delivered (no devices or push off)");
      if (email) parts.push(`email: ${r.emailed}`);
      setMsg({ ok: true, text: parts.join(" · ") + "." });
      setTitle(""); setBody("");
    } catch (err) {
      setMsg({ ok: false, text: (err as Error).message });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card title="Message user">
      <form onSubmit={send} style={{ display: "grid", gap: 8 }}>
        <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Title" maxLength={120} required aria-label="Title" />
        <textarea value={body} onChange={(e) => setBody(e.target.value)} placeholder="Message" maxLength={1000} rows={3} required aria-label="Message" />
        <div className="row" style={{ gap: 14 }}>
          <label className="row small"><input type="checkbox" checked={push} onChange={(e) => setPush(e.target.checked)} /> Push</label>
          <label className="row small"><input type="checkbox" checked={email} onChange={(e) => setEmail(e.target.checked)} disabled={!u.email} /> Email</label>
          <button className="btn primary" disabled={busy} type="submit" style={{ marginLeft: "auto" }}><Send size={15} /> Send</button>
        </div>
      </form>
      {msg && <div className={`small ${msg.ok ? "okmsg" : "err"}`} style={{ marginTop: 8 }}>{msg.text}</div>}
    </Card>
  );
}

// ---------------------------------------------------------------- orders / jobs
function useScrollTo(order: string | null) {
  useEffect(() => {
    if (!order) return;
    const t = setTimeout(() => document.getElementById(`o-${order}`)?.scrollIntoView({ behavior: "smooth", block: "center" }), 50);
    return () => clearTimeout(t);
  }, [order]);
}

function OrdersTab({ data, order, onOpen }: { data: Row; order: string | null; onOpen: (id: string | null) => void }) {
  useScrollTo(order);
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [status, setStatus] = useState("");
  const [refund, setRefund] = useState("");
  const [q, setQ] = useState("");
  if (!data.bookings.length) return <div className="muted">No orders.</div>;
  const rows = (data.bookings as Row[]).filter((b) =>
    idMatch(q, b.id) && inRange(b.date, from, to) && (!status || b.status === status) &&
    (!refund || (refund === "any" ? !!refundOf(b) : refundOf(b)?.status === refund)));
  const filtered = !!(q || from || to || status || refund);
  return (
    <Card>
      <div className="row mb">
        <IdSearch q={q} setQ={setQ} />
        <DateRange from={from} to={to} setFrom={setFrom} setTo={setTo} />
        <select value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="">All statuses</option>
          {uniq(data.bookings.map((b: Row) => b.status)).map((s) => <option key={s} value={s}>{s}</option>)}
        </select>
        <select value={refund} onChange={(e) => setRefund(e.target.value)}>
          <option value="">All refunds</option>
          <option value="any">With refund</option>
          <option value="approved">Refund approved</option>
          <option value="pending">Refund pending</option>
          <option value="declined">Refund declined</option>
        </select>
        {filtered && <button className="btn" onClick={() => { setQ(""); setFrom(""); setTo(""); setStatus(""); setRefund(""); }}>Clear filters</button>}
      </div>
      <div className="tablewrap">
        <table>
          <thead><tr><th /><th>Order</th><th>Date</th><th>Property</th><th>Cleaner</th><th className="num">Hours</th><th className="num">Total</th><th>Status</th><th>Placed</th></tr></thead>
          <tbody>
            {!rows.length && <tr><td colSpan={9} className="muted">No orders match.</td></tr>}
            {rows.map((b: Row) => {
              const open = order === b.id;
              const r = refundOf(b);
              return (
                <Fragment key={b.id}>
                  <tr id={`o-${b.id}`} className={`click ${open ? "open" : ""}`} onClick={() => onOpen(open ? null : b.id)}>
                    <td>{open ? <ChevronDown size={15} /> : <ChevronRight size={15} />}</td>
                    <td className="mono nowrap">{ref(b.id)}</td>
                    <td className="nowrap">{fmtDay(b.date, b.time?.slice(0, 5))}</td>
                    <td>{b.address_nickname || b.address}</td>
                    <td>{b.cleaner_id && data.people[b.cleaner_id] ? <UserLink u={data.people[b.cleaner_id]} /> : b.cleaner_name}</td>
                    <td className="num">{b.duration_hours ?? "—"}</td>
                    <td className="num">{money(b.total)}</td>
                    <td className="nowrap"><Pill s={b.status} />{r && <> <span className={`pill ${refundStage(r)[1]}`}>refund: {refundStage(r)[0].toLowerCase()}</span></>}</td>
                    <td className="nowrap small muted">{fmtTime(b.created_at)}</td>
                  </tr>
                  {open && <tr className="expand"><td colSpan={9}><LifeTrail bookingId={b.id} /></td></tr>}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

function JobsTab({ data, order, onOpen }: { data: Row; order: string | null; onOpen: (id: string | null) => void }) {
  useScrollTo(order);
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [status, setStatus] = useState("");
  const [q, setQ] = useState("");
  if (!data.jobs.length) return <div className="muted">No jobs.</div>;
  const rows = (data.jobs as Row[]).filter((j) =>
    idMatch(q, j.booking_id, j.id) && inRange(j.date, from, to) &&
    (!status || (status === "cleaner_cancelled" ? !!j.cleaner_cancelled_at : j.status === status)));
  const filtered = !!(q || from || to || status);
  return (
    <Card>
      <div className="row mb">
        <IdSearch q={q} setQ={setQ} />
        <DateRange from={from} to={to} setFrom={setFrom} setTo={setTo} />
        <select value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="">All statuses</option>
          {uniq(data.jobs.map((j: Row) => j.status)).map((s) => <option key={s} value={s}>{s}</option>)}
          <option value="cleaner_cancelled">Cancelled by cleaner</option>
        </select>
        {filtered && <button className="btn" onClick={() => { setQ(""); setFrom(""); setTo(""); setStatus(""); }}>Clear filters</button>}
      </div>
      <div className="tablewrap">
        <table>
          <thead><tr><th /><th>Order</th><th>Date</th><th>Customer</th><th className="num">Hours</th><th className="num">Pay</th><th>Status</th><th>Rated customer</th></tr></thead>
          <tbody>
            {!rows.length && <tr><td colSpan={8} className="muted">No jobs match.</td></tr>}
            {rows.map((j: Row) => {
              const key = j.booking_id ?? j.id;
              const open = order === key;
              return (
                <Fragment key={j.id}>
                  <tr id={`o-${key}`} className={`click ${open ? "open" : ""}`} onClick={() => onOpen(open ? null : key)}>
                    <td>{open ? <ChevronDown size={15} /> : <ChevronRight size={15} />}</td>
                    <td className="mono nowrap">{ref(key)}</td>
                    <td className="nowrap">{fmtDay(j.date, j.time?.slice(0, 5))}</td>
                    <td>{j.customer_uid ? <UserLink u={data.people[j.customer_uid]} id={j.customer_uid} /> : j.customer_name}<div className="muted small">{j.address}</div></td>
                    <td className="num">{j.duration_hours ?? "—"}</td>
                    <td className="num">{money(j.cleaner_pay)}</td>
                    <td className="nowrap"><Pill s={j.status} />{j.cleaner_cancelled_at && <> <span className="pill red">cancelled by cleaner</span></>}</td>
                    <td>{j.agent_rating_of_customer ? stars(j.agent_rating_of_customer) : <span className="muted">—</span>}</td>
                  </tr>
                  {open && (
                    <tr className="expand"><td colSpan={8}>
                      {j.booking_id ? <LifeTrail bookingId={j.booking_id} /> : <div className="muted">No linked order.</div>}
                    </td></tr>
                  )}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

export function LifeTrail({ bookingId }: { bookingId: string }) {
  const { data, error, loading } = useApi<Row>("booking", { id: bookingId });
  const [minor, setMinor] = useState(false);
  if (!data) return <Loading error={error} loading={loading} />;
  if (!data.booking) return <div className="muted">Order not found.</div>;
  const b = data.booking, r = refundOf(b);
  const roles: Record<string, string> = { [b.user_id]: "customer" };
  if (data.cleaner?.id) roles[data.cleaner.id] = "cleaner";
  return (
    <div className="grid" style={{ gridTemplateColumns: "minmax(220px, 300px) 1fr", gap: 18 }}>
      <div>
        <KV items={[
          ["Order", <span className="mono">{ref(b.id)}</span>],
          ["Hours", b.duration_hours != null ? `${b.duration_hours} h` : null],
          ["Rate", b.rate_per_hour != null ? `${money(b.rate_per_hour)}/h` : null],
          ["Total", money(b.total)],
          ["Commission", money(b.commission)],
          ["Cleaner pay", money(b.cleaner_pay)],
          ["Tip", b.tip ? money(b.tip) : undefined],
          ["Customer", <UserLink u={data.customer} id={b.user_id} />],
          ["Cleaner", data.cleaner ? <UserLink u={data.cleaner} /> : b.cleaner_name || null],
          ["Placed", fmtTime(b.created_at)],
          ["Confirmed", b.confirmed_at ? fmtTime(b.confirmed_at) : undefined],
          ["Cancelled", b.cancelled_at ? `${fmtTime(b.cancelled_at)} by ${b.cancelled_by ?? "?"}` : undefined],
          ["Refund", r ? `${refundStage(r)[0]}${r.reason ? ` · ${r.reason}` : ""}` : undefined],
        ]} />
        <div style={{ marginTop: 10 }}><Link to={`/bookings/${b.id}`} className="small">Full order details →</Link></div>
      </div>
      <div>
        <div className="between" style={{ marginBottom: 4 }}>
          <b className="small">Life trail</b>
          <label className="chk small"><input type="checkbox" checked={minor} onChange={(e) => setMinor(e.target.checked)} /> Show minor events</label>
        </div>
        <Trail audit={data.audit} notifications={data.notifications} geo={data.geo} roles={roles} showMinor={minor} />
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- money
function MoneyTab({ data, isAgent, isCustomer }: { data: Row; isAgent: boolean; isCustomer: boolean }) {
  const c = data.money.customer, cl = data.money.cleaner;
  return (
    <>
      {isCustomer && (
        <>
          <div className="section-title">As customer</div>
          <div className="grid stats">
            <Stat label="Spent" value={money(c.spent)} sub={`${c.completed} completed cleanings`} />
            <Stat label="Refunded" value={money(c.refunded)} />
            <Stat label="Tips given" value={money(c.tipsGiven)} />
            <Stat label="Commission from them" value={money(c.commission)} sub={`${c.cancelled} cancelled orders`} />
          </div>
        </>
      )}
      {isAgent && (
        <>
          <div className="section-title">As cleaner</div>
          <div className="grid stats">
            <Stat label="Earned" value={money(cl.earned)} sub={`${cl.completed} completed jobs`} />
            <Stat label="Tips received" value={money(cl.tipsReceived)} />
            <Stat label="Commission on their jobs" value={money(cl.commission)} />
            <Stat label="Cancelled by them" value={cl.cancelledByCleaner} />
          </div>
        </>
      )}
      <Statements u={data.profile} isAgent={isAgent} isCustomer={isCustomer} />
      <Billing rows={data.billing} />
    </>
  );
}

function Billing({ rows: all }: { rows: Row[] }) {
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [kind, setKind] = useState("");
  const rows = all.filter((e) => inRange(e.created_at, from, to) && (!kind || e.kind === kind));
  return (
    <Card title={`Billing events (${all.length})`}>
        {!all.length ? <div className="muted">None.</div> : (
          <>
          <div className="row mb">
            <DateRange from={from} to={to} setFrom={setFrom} setTo={setTo} />
            <select value={kind} onChange={(e) => setKind(e.target.value)}>
              <option value="">All kinds</option>
              {uniq(all.map((e) => e.kind)).map((k) => <option key={k} value={k}>{k}</option>)}
            </select>
            {(from || to || kind) && <button className="btn" onClick={() => { setFrom(""); setTo(""); setKind(""); }}>Clear filters</button>}
          </div>
          <div className="tablewrap">
            <table>
              <thead><tr><th>When</th><th>Kind</th><th className="num">Amount</th><th>Ref</th></tr></thead>
              <tbody>
                {!rows.length && <tr><td colSpan={4} className="muted">No billing events match.</td></tr>}
                {rows.map((e: Row) => (
                  <tr key={e.id}>
                    <td className="nowrap small">{fmtTime(e.created_at)}</td><td>{e.kind}</td>
                    <td className="num">{money(e.amount)}</td><td className="mono">{e.stripe_ref}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          </>
        )}
    </Card>
  );
}

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

function Statements({ u, isAgent, isCustomer }: { u: Row; isAgent: boolean; isCustomer: boolean }) {
  const now = new Date();
  const prev = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  const first = Math.min(2026, now.getFullYear());
  const years = Array.from({ length: now.getFullYear() - first + 1 }, (_, i) => now.getFullYear() - i);
  const [type, setType] = useState<"expenses" | "earnings">(isCustomer ? "expenses" : "earnings");
  const [kind, setKind] = useState<"month" | "year">("month");
  const [month, setMonth] = useState(prev.getMonth() + 1);
  const [year, setYear] = useState(prev.getFullYear());
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  async function go() {
    setBusy(true); setErr("");
    try {
      await downloadStatement(u.id, type, kind === "month" ? { kind, month, year } : { kind, year }, u.account_no ? `${u.account_no}-` : "");
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card title="Statements" className="mb">
      <div className="row">
        {isCustomer && isAgent && (
          <select value={type} onChange={(e) => setType(e.target.value as "expenses" | "earnings")}>
            <option value="expenses">Expenses (customer)</option>
            <option value="earnings">Earnings (cleaner)</option>
          </select>
        )}
        <select value={kind} onChange={(e) => setKind(e.target.value as "month" | "year")}>
          <option value="month">Monthly</option>
          <option value="year">Annual</option>
        </select>
        {kind === "month" && (
          <select value={month} onChange={(e) => setMonth(Number(e.target.value))}>
            {MONTHS.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}
          </select>
        )}
        <select value={year} onChange={(e) => setYear(Number(e.target.value))}>
          {years.map((y) => <option key={y} value={y}>{y}</option>)}
        </select>
        <button className="btn primary" disabled={busy} onClick={go}><Download size={15} /> {busy ? "Preparing…" : `Download ${type === "earnings" ? "earnings" : "expenses"} PDF`}</button>
      </div>
      {err && <div className="small err" style={{ marginTop: 8 }}>{err}</div>}
    </Card>
  );
}

// ---------------------------------------------------------------- refunds
function RefundsTab({ refunds: allRefunds, cancelled: allCancelled, cleanerCancelled: allCleanerCancelled, order, go, reload }: {
  refunds: Row[]; cancelled: Row[]; cleanerCancelled: Row[]; order: string | null; go: (t: string, o?: string | null) => void; reload: () => void;
}) {
  useScrollTo(order);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const decide = async (b: Row, status: "approved" | "declined") => {
    const note = prompt(`${status === "approved" ? "Approve" : "Decline"} refund for order ${ref(b.id)}?\n\nNote to customer:`);
    if (note === null) return;
    setBusy(true); setErr(null);
    try {
      await call("decideRefund", { id: b.id, status, note: note.trim() });
      reload();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [status, setStatus] = useState("");
  const [q, setQ] = useState("");
  const empty = !allRefunds.length && !allCancelled.length && !allCleanerCancelled.length;
  if (empty) return <div className="muted">No refunds or cancellations.</div>;
  const refundFilter = status && status !== "cancelled";
  const refunds = status === "cancelled" ? [] : allRefunds.filter((b) => {
    const r = refundOf(b)!, stage = refundStage(r)[0];
    return idMatch(q, b.id) && inRange(r.date, from, to) &&
      (!status || (status === "unresolved" ? r.status === "pending" : status === "resolved" ? r.status !== "pending" : stage === status));
  });
  const cancelled = refundFilter ? [] : allCancelled.filter((b) => idMatch(q, b.id) && inRange(b.cancelled_at, from, to));
  const cleanerCancelled = refundFilter ? [] : allCleanerCancelled.filter((j) => idMatch(q, j.booking_id, j.id) && inRange(j.cleaner_cancelled_at, from, to));
  const none = !refunds.length && !cancelled.length && !cleanerCancelled.length;
  const reply = (a: Row | undefined) => !a ? <span className="muted">—</span> : (
    <>
      <b>{a.stance === "accept" ? "Accepted" : a.stance === "dispute" ? "Disputed" : a.stance}</b>
      {a.date && <span className="muted"> · {fmtTime(a.date)}</span>}
      {a.note && <div>{a.note}</div>}
      {a.hasProof && <div className="muted">proof attached</div>}
    </>
  );
  return (
    <>
      <div className="row mb">
        <IdSearch q={q} setQ={setQ} />
        <DateRange from={from} to={to} setFrom={setFrom} setTo={setTo} />
        <select value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="">All</option>
          <option value="unresolved">Refunds unresolved</option>
          <option value="resolved">Refunds resolved</option>
          <option value="Requested">Requested</option>
          <option value="Cleaner accepted">Cleaner accepted</option>
          <option value="Cleaner disputed">Cleaner disputed</option>
          <option value="Approved">Approved</option>
          <option value="Declined">Declined</option>
          <option value="cancelled">Cancellations</option>
        </select>
        {(q || from || to || status) && <button className="btn" onClick={() => { setQ(""); setFrom(""); setTo(""); setStatus(""); }}>Clear filters</button>}
      </div>
      {none && <div className="muted">Nothing matches.</div>}
      {err && <div className="small err mb">{err}</div>}
      {refunds.length > 0 && (
        <Card title={`Refund requests (${refunds.length})`} className="mb">
          <div className="tablewrap">
            <table>
              <thead><tr><th>Order</th><th>Requested</th><th>Property</th><th className="num">Amount</th><th>Stage</th><th>Reason</th><th>Cleaner reply</th><th>Decision</th></tr></thead>
              <tbody>
                {refunds.map((b) => {
                  const r = refundOf(b)!, [stage, tone] = refundStage(r);
                  return (
                    <tr key={b.id} id={`o-${b.id}`} className={`click ${order === b.id ? "open" : ""}`} onClick={() => go("orders", b.id)}>
                      <td className="mono nowrap">{ref(b.id)}</td>
                      <td className="nowrap small">{r.date ? fmtTime(r.date) : "—"}</td>
                      <td>{b.address_nickname || b.address}<div className="muted small">{fmtDay(b.date)}</div></td>
                      <td className="num">{money(b.total)}</td>
                      <td className="nowrap"><span className={`pill ${tone}`}>{stage}</span></td>
                      <td>{r.reason}{r.note && <div className="muted small">{r.note}</div>}{r.hasPhoto && <div className="muted small">photo attached</div>}</td>
                      <td className="small">{reply(r.agentResponse)}</td>
                      <td className="small" onClick={(e) => e.stopPropagation()}>
                        {r.status === "approved" || r.status === "declined"
                          ? <>{r.decidedAt ? fmtTime(r.decidedAt) : "—"}{r.adminNote && <div>{r.adminNote}</div>}</>
                          : <div className="row nowrap">
                              <button className="btn" disabled={busy} onClick={() => decide(b, "approved")}>Approve</button>
                              <button className="btn" disabled={busy} onClick={() => decide(b, "declined")}>Decline</button>
                            </div>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>
      )}
      {cancelled.length > 0 && (
        <Card title={`Cancelled orders (${cancelled.length})`} className="mb">
          <div className="tablewrap">
            <table>
              <thead><tr><th>Order</th><th>Cancelled</th><th>By</th><th>Property</th><th className="num">Total</th></tr></thead>
              <tbody>
                {cancelled.map((b) => (
                  <tr key={b.id} className="click" onClick={() => go("orders", b.id)}>
                    <td className="mono nowrap">{ref(b.id)}</td>
                    <td className="nowrap small">{fmtTime(b.cancelled_at)}</td>
                    <td>{b.cancelled_by ?? "—"}</td>
                    <td>{b.address_nickname || b.address}<div className="muted small">{fmtDay(b.date, b.time?.slice(0, 5))}</div></td>
                    <td className="num">{money(b.total)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}
      {cleanerCancelled.length > 0 && (
        <Card title={`Jobs they cancelled as cleaner (${cleanerCancelled.length})`}>
          <div className="tablewrap">
            <table>
              <thead><tr><th>Order</th><th>Cancelled</th><th>Customer</th><th>Job date</th></tr></thead>
              <tbody>
                {cleanerCancelled.map((j) => (
                  <tr key={j.id} className="click" onClick={() => go("jobs", j.booking_id ?? j.id)}>
                    <td className="mono nowrap">{ref(j.booking_id ?? j.id)}</td>
                    <td className="nowrap small">{fmtTime(j.cleaner_cancelled_at)}</td>
                    <td>{j.customer_name}</td>
                    <td className="nowrap">{fmtDay(j.date, j.time?.slice(0, 5))}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}
    </>
  );
}

// ---------------------------------------------------------------- reviews
function Review({ rating, text, who, when, rel = "by" }: { rating: unknown; text?: string; who: ReactNode; when?: string; rel?: string }) {
  return (
    <div className="review">
      <div className="between"><span>{stars(rating)} <span className="small">{rel} {who}</span></span><span className="muted small">{when}</span></div>
      {text && <div style={{ marginTop: 4 }}>{text}</div>}
    </div>
  );
}

function ReviewsTab({ data }: { data: Row }) {
  const p = data.people;
  const given = data.reviewsGiven.length ? null : data.bookings.filter((b: Row) => b.rating);
  const name = data.profile.name || data.profile.email || "this user";
  return (
    <div className="grid two">
      <Card title={`Customers' reviews of ${name} as cleaner (${data.reviewsReceived.length})`}>
        {!data.reviewsReceived.length ? <div className="muted">None.</div> : data.reviewsReceived.map((r: Row) => (
          <Review key={r.id} rating={r.rating} text={r.text} when={r.date || fmtTime(r.created_at)}
            who={r.author_id ? <UserLink u={p[r.author_id]} id={r.author_id} /> : r.author || "customer"} />
        ))}
      </Card>
      <Card title={`Cleaners' reviews of ${name} as customer (${data.ratedAsCustomer.length})`}>
        {!data.ratedAsCustomer.length ? <div className="muted">None.</div> : data.ratedAsCustomer.map((r: Row) => (
          <Review key={r.id} rating={r.agent_rating_of_customer} text={r.agent_rating_note} when={r.date}
            who={<UserLink u={p[r.cleaner_uid]} id={r.cleaner_uid} />} />
        ))}
      </Card>
      <Card title={`${name}'s reviews of cleaners (${data.reviewsGiven.length || given?.length || 0})`}>
        {data.reviewsGiven.length > 0 ? data.reviewsGiven.map((r: Row) => (
          <Review key={r.id} rating={r.rating} text={r.text} when={r.date || fmtTime(r.created_at)} rel="for"
            who={<UserLink u={p[r.cleaner_id]} id={r.cleaner_id} />} />
        )) : given && given.length > 0 ? given.map((b: Row) => (
          <Review key={b.id} rating={b.rating} text={b.review_text} when={fmtDay(b.date)} rel="for"
            who={b.cleaner_id && p[b.cleaner_id] ? <UserLink u={p[b.cleaner_id]} /> : b.cleaner_name} />
        )) : <div className="muted">None.</div>}
      </Card>
    </div>
  );
}

// ---------------------------------------------------------------- activity
function ActivityTab({ data, go }: { data: Row; go: (t: string, o?: string | null) => void }) {
  const [minor, setMinor] = useState(false);
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const uid = data.profile.id;
  const rows = (data.audit as Row[])
    .filter((r) => inRange(r.at, from, to))
    .map((r) => ({ r, ev: describe(r) }))
    .filter((x) => x.ev && (minor || !x.ev.minor));
  const target = (r: Row): (() => void) | null => {
    const d: Row = r.new_data ?? r.old_data ?? {};
    if (r.entity_type === "booking") return () => go("orders", r.entity_id);
    if (r.entity_type === "job" && d.booking_id) return () => go(d.cleaner_uid === uid ? "jobs" : "orders", d.booking_id);
    return null;
  };
  return (
    <Card right={<label className="chk small"><input type="checkbox" checked={minor} onChange={(e) => setMinor(e.target.checked)} /> Show minor events</label>}
      title={`Activity (${rows.length})`}>
      <div className="row mb">
        <DateRange from={from} to={to} setFrom={setFrom} setTo={setTo} />
        {(from || to) && <button className="btn" onClick={() => { setFrom(""); setTo(""); }}>Clear filters</button>}
      </div>
      {!rows.length ? <div className="muted">No activity.</div> : (
        <div className="tablewrap">
          <table>
            <thead><tr><th>When</th><th>Event</th><th>Device</th><th>Location</th><th>IP</th></tr></thead>
            <tbody>
              {rows.map(({ r, ev }) => {
                const onClick = target(r);
                return (
                  <tr key={r.id} className={onClick ? "click" : ""} onClick={onClick ?? undefined}>
                    <td className="nowrap small">{fmtTime(r.at)}</td>
                    <td>
                      <b>{ev!.title}</b>
                      {ev!.detail && <div className="muted small">{ev!.detail}</div>}
                      {r.actor_uid !== uid && <div className="muted small">by {r.actor_uid ? <UserLink u={r.actor} id={r.actor_uid} /> : "system"}</div>}
                    </td>
                    <td className="small nowrap">{parseUA(r.user_agent) || <span className="muted">—</span>}</td>
                    <td className="small nowrap">{place(data.geo, r.ip) || <span className="muted">—</span>}</td>
                    <td className="mono small">{r.ip ?? ""}</td>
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

// ---------------------------------------------------------------- properties
function PropertiesTab({ data, reload }: { data: Row; reload: () => void }) {
  const [editing, setEditing] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  return (
    <Card right={msg && <span className={`small ${msg.ok ? "okmsg" : "err"}`}>{msg.text}</span>}>
      <div className="tablewrap">
        <table>
          <thead><tr><th>Name</th><th>Address</th><th>Type</th><th>Rooms</th><th>Auto-book on checkout</th><th>Access</th><th /></tr></thead>
          <tbody>
            {data.addresses.map((a: Row) => (
              <Fragment key={a.id}>
                <tr>
                  <td><b>{a.nickname || "—"}</b></td>
                  <td>{a.address}{(a.apartment_number || a.floor) && <div className="muted small">{[a.apartment_number && `Apt ${a.apartment_number}`, a.floor && `Floor ${a.floor}`].filter(Boolean).join(" · ")}</div>}</td>
                  <td>{a.property_type}</td>
                  <td className="nowrap">{a.bedrooms ?? "?"} bed · {a.bathrooms ?? "?"} bath{a.kitchens || a.common_rooms ? ` · ${a.kitchens ?? 0} kitchen · ${a.common_rooms ?? 0} living` : ""}</td>
                  <td>{a.auto_dispatch ? "on" : "off"}</td><td>owner</td>
                  <td><button className={`btn ${editing === a.id ? "on" : ""}`} onClick={() => { setEditing(editing === a.id ? null : a.id); setMsg(null); }}>Edit</button></td>
                </tr>
                {editing === a.id && (
                  <tr className="expand"><td colSpan={7}>
                    <PropertyForm a={a} onCancel={() => setEditing(null)} onSaved={(text) => { setEditing(null); setMsg({ ok: true, text }); reload(); }} />
                  </td></tr>
                )}
              </Fragment>
            ))}
            {data.shared.map((a: Row) => {
              const m = data.memberships.find((x: Row) => x.address_id === a.id);
              return (
                <tr key={a.id}>
                  <td><b>{a.nickname || "—"}</b></td><td>{a.address}</td>
                  <td colSpan={3} className="muted">owner: <UserLink id={a.user_id} /></td>
                  <td>{m?.role ?? "member"}</td><td />
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

const ROOMS = [["bedrooms", "Bedrooms"], ["bathrooms", "Bathrooms"], ["kitchens", "Kitchens"], ["common_rooms", "Living rooms"]] as const;

function PropertyForm({ a, onCancel, onSaved }: { a: Row; onCancel: () => void; onSaved: (text: string) => void }) {
  const [f, setF] = useState<Row>({
    nickname: a.nickname ?? "", address: a.address ?? "", property_type: a.property_type ?? "apartment",
    apartment_number: a.apartment_number ?? "", floor: a.floor ?? "",
    bedrooms: String(a.bedrooms ?? 0), bathrooms: String(a.bathrooms ?? 0), kitchens: String(a.kitchens ?? 0), common_rooms: String(a.common_rooms ?? 0),
    auto_dispatch: !!a.auto_dispatch,
  });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const set = (k: string, v: unknown) => setF((x) => ({ ...x, [k]: v }));

  async function submit(e: FormEvent) {
    e.preventDefault();
    const fields: Row = {
      ...f,
      apartment_number: f.apartment_number.trim() || null, floor: f.floor.trim() || null,
      ...Object.fromEntries(ROOMS.map(([k]) => [k, Number(f[k])])),
    };
    setBusy(true); setErr(null);
    try {
      const r = await call<Row>("updateAddress", { id: a.id, fields });
      const n = Object.keys(r.changed ?? {}).length;
      onSaved(n ? `Saved ${r.address.nickname || r.address.address}.` : "No changes.");
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit}>
      <div className="row mb">
        <input placeholder="Name" maxLength={80} value={f.nickname} onChange={(e) => set("nickname", e.target.value)} aria-label="Name" />
        <input placeholder="Address" required maxLength={300} value={f.address} onChange={(e) => set("address", e.target.value)} aria-label="Address" style={{ minWidth: 320 }} />
        <select value={f.property_type} onChange={(e) => set("property_type", e.target.value)} aria-label="Type">
          <option value="apartment">apartment</option>
          <option value="house">house</option>
        </select>
        <input placeholder="Apt no." maxLength={20} value={f.apartment_number} onChange={(e) => set("apartment_number", e.target.value)} aria-label="Apartment number" style={{ width: 90 }} />
        <input placeholder="Floor" maxLength={20} value={f.floor} onChange={(e) => set("floor", e.target.value)} aria-label="Floor" style={{ width: 80 }} />
      </div>
      <div className="row">
        {ROOMS.map(([k, label]) => (
          <label key={k} className="chk small">{label} <input className="pct" type="number" min={0} max={50} step={1} required value={f[k]} onChange={(e) => set(k, e.target.value)} /></label>
        ))}
        <label className="chk small"><input type="checkbox" checked={f.auto_dispatch} onChange={(e) => set("auto_dispatch", e.target.checked)} /> Auto-book on checkout</label>
        <button className="btn primary" disabled={busy} type="submit">{busy ? "Saving…" : "Save"}</button>
        <button className="btn" type="button" onClick={onCancel}>Cancel</button>
        {err && <span className="err small">{err}</span>}
      </div>
    </form>
  );
}
