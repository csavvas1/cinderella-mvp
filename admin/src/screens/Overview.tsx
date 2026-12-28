import { useEffect, useState, type ReactNode } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Briefcase, Check as CheckIcon, CheckCircle2, ChevronDown, ChevronRight, Info, Minus, Pencil, Plug, Plus, Trash2, Users, Wallet, X } from "lucide-react";
import { Row, call, useApi } from "../api";
import { Card, Loading, Stat, fmtTime, money } from "../ui";
import { Application } from "./Applications";
import { PromoPreview, promoHeadline } from "../previews";

function monthLabel(from: string, to: string) {
  const d = (s: string, o: Intl.DateTimeFormatOptions) => new Date(`${s}T12:00:00Z`).toLocaleDateString("en-GB", { timeZone: "UTC", ...o });
  return `${d(from, { day: "numeric" })}–${d(to, { day: "numeric", month: "short", year: "numeric" })}`;
}

export default function Overview() {
  const nav = useNavigate();
  const { data, error, updatedAt, reload } = useApi<Row>("overview", {}, 10000);
  const [help, setHelp] = useState(false);
  const [resolved, setResolved] = useState<Set<string>>(new Set());
  const [resolveErr, setResolveErr] = useState("");
  const issues: Row[] = (data?.issues ?? []).filter((i: Row) => !resolved.has(i.key));

  const resolveIssue = async (i: Row) => {
    if (!confirm(`Mark as resolved?\n\n${i.title}\n\nIt will be removed from Issues and only comes back if the problem happens again.`)) return;
    setResolveErr("");
    setResolved((s) => new Set(s).add(i.key));
    try {
      await call("resolveIssue", { key: i.key, kind: i.kind, title: i.title });
      reload();
    } catch (e) {
      setResolved((s) => { const n = new Set(s); n.delete(i.key); return n; });
      setResolveErr(e instanceof Error ? e.message : String(e));
    }
  };
  const s = data?.stats;
  const mo = s?.month;
  const monthDone = `/bookings?status=completed&who=real&from=${data?.monthStart}&to=${data?.monthEnd}`;

  return (
    <>
      <div className="between mb">
        <h1 style={{ margin: 0 }}>Overview</h1>
        <span className={`live ${error ? "off" : ""}`}>
          <span className="live-dot" /> {error ? "Reconnecting…" : `Live${updatedAt ? ` · ${updatedAt.toLocaleTimeString("en-GB")}` : ""}`}
        </span>
      </div>
      <div className="grid split even">
        <div className="col">
          {!data && <Loading error={error} loading={!error} />}
          {s && (
            <>
          <div className="section-title">Needs you</div>
          <div className="grid stats">
            <Stat to="/support" label="Customer queries" value={s.support.awaiting} hot={s.support.awaiting > 0} />
            <Stat to="/bookings?refund=pending&who=real" label="Pending refunds" value={s.refundsPending.count} hot={s.refundsPending.count > 0} />
            <Stat to="/reports" label="Chat reports" value={s.openReports} hot={s.openReports > 0} />
          </div>

          <div className="section-title">Monthly Statistics · {monthLabel(data.monthStart, data.monthEnd)}</div>
          <div className="grid stats">
            <Stat to={monthDone} label="Commission" value={money(mo.commission)} />
            <Stat to={`/bookings?refund=approved&who=real&from=${data.monthStart}&to=${data.monthEnd}`} label="Refunded" value={money(mo.refunds)} />
            <Stat label="Net Profit" value={money(mo.net)} />
          </div>
            </>
          )}
        {data ? (
          <Card
            className="grow"
            title={`Issues (${issues.length})`}
            right={<button className="iconbtn" title="What can appear here" aria-label="What can appear here" onClick={() => setHelp(true)}><Info size={18} /></button>}
          >
            {resolveErr && <div className="err small mb">{resolveErr}</div>}
            {issues.length === 0 ? (
              <div className="ok"><CheckCircle2 size={18} /> No issues detected</div>
            ) : (
              issues.map((i: Row) => (
                <div className={`issue ${i.link ? "click" : ""}`} key={i.key} onClick={() => i.link && nav(i.link)}>
                  <span className={`dot ${i.severity}`} />
                  <div style={{ flex: 1 }}>
                    <div style={{ fontWeight: 600 }}>{i.title}</div>
                    <div className="muted small">{[i.who, i.detail].filter(Boolean).join(" · ")}</div>
                  </div>
                  <button className="btn sm issue__resolve" title="Mark as resolved" onClick={(e) => { e.stopPropagation(); resolveIssue(i); }}>
                    <CheckIcon size={14} /> Resolve
                  </button>
                  {i.link && <ChevronRight size={16} className="muted" />}
                </div>
              ))
            )}
          </Card>
        ) : <Card className="grow" title="Issues"><Loading error={error} loading={!error} /></Card>}
        </div>
        <CommissionSettings />
      </div>

      <ApplicationsCard />
      {help && <IssuesHelp onClose={() => setHelp(false)} />}
    </>
  );
}

function ApplicationsCard() {
  const { data, error, loading, reload } = useApi<Row[]>("applications", { status: "all" }, 60_000);
  const [tab, setTab] = useState<"review" | "changes">("review");
  const [openId, setOpenId] = useState<string | null>(null);
  const all = data ?? [];
  const waiting = all.filter((a) => a.agent_status === "review");
  const changes = all.filter((a) => a.agent_status === "changes");
  const rows = tab === "review" ? waiting : changes;
  const open = all.find((a) => a.id === openId);

  return (
    <Card title={`Applications (${waiting.length})`}>
      <div className="tabs">
        <button className={tab === "review" ? "on" : ""} onClick={() => setTab("review")}>Waiting<span className="n">{waiting.length}</span></button>
        <button className={tab === "changes" ? "on" : ""} onClick={() => setTab("changes")}>Changes requested<span className="n">{changes.length}</span></button>
      </div>
      <Loading error={error} loading={loading && !data} />
      {data && !rows.length && (
        tab === "review" ? <div className="ok"><CheckCircle2 size={18} /> Nothing to review</div> : <div className="muted">None.</div>
      )}
      {rows.map((a) => {
        const p: Row = a.agent_profile ?? {};
        return (
          <div className="issue click" key={a.id} onClick={() => setOpenId(a.id)}>
            {p.photoUrl
              ? <img src={p.photoUrl} alt="" style={{ width: 32, height: 32, borderRadius: "50%", objectFit: "cover", flexShrink: 0 }} />
              : <span className="avatar-blank" />}
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontWeight: 600 }}>{a.name || a.email}</div>
              <div className="muted small">{[a.account_no ? `#${a.account_no}` : null, `applied ${fmtTime(a.created_at)}`].filter(Boolean).join(" · ")}</div>
            </div>
            <span className="row small nowrap">
              <Check ok={!!a.idv} label="ID" />
              <Check ok={!!a.tax} label="Tax" />
            </span>
            <ChevronRight size={16} className="muted" style={{ alignSelf: "center" }} />
          </div>
        );
      })}
      {open && (
        <div className="modal-bg" onClick={() => setOpenId(null)}>
          <div className="modal" role="dialog" aria-modal="true" style={{ padding: 0 }} onClick={(e) => e.stopPropagation()}>
            <Application
              a={open}
              onDone={() => { setOpenId(null); reload(); }}
              right={<button className="btn" onClick={() => setOpenId(null)} aria-label="Close"><X size={15} /></button>}
            />
          </div>
        </div>
      )}
    </Card>
  );
}

function Check({ ok, label }: { ok: boolean; label: string }) {
  return (
    <span className={ok ? "okmsg" : "muted"} style={{ display: "inline-flex", alignItems: "center", gap: 3 }}>
      {ok ? <CheckIcon size={14} /> : <Minus size={14} />} {label}
    </span>
  );
}

const ISSUE_TYPES: [string, string, string, string][] = [
  ["high", "Awaiting cleaner reply > 24h", "Booking still awaiting more than 24h after it was created.", "Customer's order"],
  ["high", "Status mismatch", "Booking status and its cleaner job disagree (e.g. booking confirmed, job cancelled).", "Customer's order"],
  ["high", "Not accepted, starting soon / paused cleaner", "Job still pending and the cleaning starts within 2 hours, or the cleaner is paused (no notification device).", "Cleaner's job"],
  ["high", "Cleaner hasn't accepted", "Job still pending and the cleaning is today or tomorrow.", "Cleaner's job"],
  ["high", "Chat report", "A user reported someone in chat and the report is still open.", "Reports"],
  ["medium", "Refund requested", "Customer asked for a refund that is still pending.", "Customer's refunds"],
  ["medium", "Live job with no cleaner account", "Active job with no cleaner account linked.", "Customer's order"],
  ["medium", "Paused — notifications off", "Cleaner has upcoming jobs but no device with notifications on. They're hidden from search and can't accept until they turn them back on.", "Cleaner's profile"],
  ["medium", "Cleaner application waiting", "A solo cleaner applied and is waiting for review (company staff are excluded).", "Cleaner's profile"],
  ["medium", "Company waiting for review", "A company submitted its details. The line shows whether the registry check passed.", "Company"],
  ["medium", "Approved company fails registry check", "An approved company's registry check now shows a mismatch or couldn't run.", "Company"],
  ["low", "Company cleaners paused", "Staff of an approved company with notifications off (and no upcoming jobs). They can't get job alerts.", "Company"],
  ["medium", "Edge function errors", "A server function failed since you last resolved this (or in the last 7 days). Top 5 shown.", "System"],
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
        <p className="muted small" style={{ marginBottom: 0 }}>
          Issues stay until you press <b>Resolve</b> or the problem is fixed. A resolved issue only comes back if the problem clears and then happens again.
        </p>
      </div>
    </div>
  );
}

type Tier = { id: string; label: string; minMonthlyHours: number; rate: number };
type Form = Record<string, { pct: string; hours: string }>;
type FeeView = "customers" | "cleaners" | "business" | "api";

const FEE_GROUPS: Record<FeeView, { title: string; sub: string; Icon: typeof Users }> = {
  customers: { title: "Customers", sub: "added on top", Icon: Users },
  cleaners: { title: "Cleaners & companies", sub: "taken from payout", Icon: Wallet },
  business: { title: "Business customers", sub: "added on top", Icon: Briefcase },
  api: { title: "Channel manager", sub: "per connected property", Icon: Plug },
};

function FeeRow({ title, hint, pct, was, changed, onPct, eur }: {
  title: string; hint?: ReactNode; pct: string; was: number; changed: boolean; onPct: (v: string) => void; eur?: boolean;
}) {
  return (
    <div className={`frow ${changed ? "changed" : ""}`}>
      <div className="frow__main">
        <span className="frow__title">{title}</span>
        {hint && <span className="frow__hint">{hint}</span>}
      </div>
      <span className="frow__in">
        {changed && Number(pct) !== was && <s>{eur ? `€${was.toFixed(2)}` : `${was}%`}</s>}
        {eur ? <>€<input className="pct eur" type="number" min={0} max={999} step={0.01} value={pct} onChange={(e) => onPct(e.target.value)} /></>
          : <><input className="pct" type="number" min={0} max={50} step={0.5} value={pct} onChange={(e) => onPct(e.target.value)} />%</>}
      </span>
    </div>
  );
}

function FeeGroup({ view, children }: { view: FeeView; children: ReactNode }) {
  const g = FEE_GROUPS[view];
  return (
    <section className={`fgroup ${view}`}>
      <div className="fgroup__head">
        <span className="fgroup__ic"><g.Icon size={13} strokeWidth={2.4} /></span>
        <b>{g.title}</b><span className="muted">{g.sub}</span>
      </div>
      <div className="plist">{children}</div>
    </section>
  );
}

function CommissionSettings() {
  const { data, error, loading } = useApi<Row>("settings");
  const [saved, setSaved] = useState<Row | null>(null);
  const [form, setForm] = useState<Form>({});
  const [cleanerPct, setCleanerPct] = useState("0");
  const [proPct, setProPct] = useState("0");
  const [propPrice, setPropPrice] = useState("14.99");
  const [expertPct, setExpertPct] = useState("3.5");
  const [royalPct, setRoyalPct] = useState("1");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [tab, setTab] = useState<"standard" | "promos">("standard");
  const cur = saved ?? data;
  const tiers: Tier[] = cur ? [...cur.commission_tiers.residential, ...cur.commission_tiers.business] : [];
  const asPct = (r: unknown) => +(Number(r ?? 0) * 100).toFixed(2);
  const priceWas = Number(cur?.property_price_eur ?? 14.99);
  const expertWas = asPct(cur?.rewards?.cleanerPerks?.expertReferrerShare ?? 0.035);
  const royalWas = asPct(cur?.rewards?.cleanerPerks?.royalCommissionCut ?? 0.01);

  useEffect(() => {
    if (!cur) return;
    const f: Form = {};
    for (const t of [...cur.commission_tiers.residential, ...cur.commission_tiers.business] as Tier[]) {
      f[t.id] = { pct: String(+(t.rate * 100).toFixed(2)), hours: String(t.minMonthlyHours) };
    }
    setForm(f);
    setCleanerPct(String(asPct(cur.cleaner_commission_rate)));
    setProPct(String(asPct(cur.pro_service_fee_rate)));
    setPropPrice(Number(cur.property_price_eur ?? 14.99).toFixed(2));
    setExpertPct(String(asPct(cur.rewards?.cleanerPerks?.expertReferrerShare ?? 0.035)));
    setRoyalPct(String(asPct(cur.rewards?.cleanerPerks?.royalCommissionCut ?? 0.01)));
  }, [cur]);

  if (!cur) return <Card title="Fees"><Loading error={error} loading={loading} /></Card>;

  const pcts = tiers.map((t) => Number(form[t.id]?.pct ?? 0));
  const willBePaid = pcts.some((p) => p > 0) || Number(cleanerPct) > 0;
  const dirty = tiers.some((t) => Number(form[t.id]?.pct) !== +(t.rate * 100).toFixed(2) || Number(form[t.id]?.hours) !== t.minMonthlyHours)
    || Number(cleanerPct) !== asPct(cur.cleaner_commission_rate) || Number(proPct) !== asPct(cur.pro_service_fee_rate)
    || Number(propPrice) !== priceWas || Number(expertPct) !== expertWas || Number(royalPct) !== royalWas;
  const set = (id: string, k: "pct" | "hours", v: string) => setForm((f) => ({ ...f, [id]: { ...f[id], [k]: v } }));
  const res = [...(cur.commission_tiers.residential as Tier[])].sort((a, b) => a.minMonthlyHours - b.minMonthlyHours);
  const biz = cur.commission_tiers.business as Tier[];
  const tierRow = (t: Tier, v: FeeView) => {
    const was = +(t.rate * 100).toFixed(2);
    const f = form[t.id];
    const hours = t.minMonthlyHours > 0;
    return (
      <FeeRow key={t.id} title={v === "business" ? "Service fee" : t.label}
        hint={v === "business" && !hours ? "customers booking as a business" : hours && <><input className="pct hrs" type="number" min={1} max={744} step={1} value={f?.hours ?? ""} onChange={(e) => set(t.id, "hours", e.target.value)} /> h+ / month</>}
        pct={f?.pct ?? ""} was={was}
        changed={Number(f?.pct) !== was || (hours && Number(f?.hours) !== t.minMonthlyHours)}
        onPct={(x) => set(t.id, "pct", x)} />
    );
  };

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
        propertyPriceEur: Number(propPrice),
        cleanerPerks: { expertReferrerShare: Number(expertPct) / 100, royalCommissionCut: Number(royalPct) / 100 },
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
      <div className="tabs">
        <button className={tab === "standard" ? "on" : ""} onClick={() => setTab("standard")}>Standard</button>
        <button className={tab === "promos" ? "on" : ""} onClick={() => setTab("promos")}>Promos</button>
      </div>
      {tab === "promos" ? <Promos /> : <>
      {!willBePaid && <div className="fnote">All 0% — app is free.</div>}
      <FeeGroup view="customers">
        {res.map((t) => tierRow(t, "customers"))}
        <FeeRow title="Pro" hint="if lower"
          pct={proPct} was={asPct(cur.pro_service_fee_rate)} changed={Number(proPct) !== asPct(cur.pro_service_fee_rate)}
          onPct={setProPct} />
      </FeeGroup>
      <FeeGroup view="cleaners">
        <FeeRow title="Commission" hint="companies too, unless overridden"
          pct={cleanerPct} was={asPct(cur.cleaner_commission_rate)} changed={Number(cleanerPct) !== asPct(cur.cleaner_commission_rate)}
          onPct={setCleanerPct} />
        <FeeRow title="Expert invite bonus" hint="Expert and Royal inviters"
          pct={expertPct} was={expertWas} changed={Number(expertPct) !== expertWas}
          onPct={setExpertPct} />
        <FeeRow title="Royal fee cut" hint="off the commission"
          pct={royalPct} was={royalWas} changed={Number(royalPct) !== royalWas}
          onPct={setRoyalPct} />
      </FeeGroup>
      <FeeGroup view="business">
        {biz.map((t) => tierRow(t, "business"))}
      </FeeGroup>
      <FeeGroup view="api">
        <FeeRow title="Monthly price" eur
          pct={propPrice} was={priceWas} changed={Number(propPrice) !== priceWas}
          onPct={setPropPrice} />
      </FeeGroup>
      <div className="between" style={{ marginTop: 14 }}>
        <span className="muted small">
          Changed {fmtTime(cur.updated_at)}
        </span>
        <div className="row">
          {msg && <span className={msg.ok ? "okmsg" : "err"}>{msg.text}</span>}
          <button className="btn" disabled={busy} onClick={() => { setForm(Object.fromEntries(tiers.map((t) => [t.id, { ...form[t.id], pct: "0" }]))); setCleanerPct("0"); setProPct("0"); }}>Set all to 0%</button>
          <button className="btn primary" disabled={busy || !dirty} onClick={save}>{busy ? "Saving…" : "Save & apply"}</button>
        </div>
      </div>
      </>}
    </Card>
  );
}

type Group = "customers" | "cleaners" | "business";
type Audience = Group | `company:${string}`;
type PromoForm = {
  kind: "promo" | "event"; id?: string; audience: Audience; label: string; startsOn: string; endsOn: string; pct: string;
  alertTitle: string; alertBody: string; saveAsEvent: boolean; repeatYearly: boolean;
};
type Note = { text: string; draft?: boolean } | null;
const AUD: Record<Group, { who: string; group: string; fee: string; tone: string }> = {
  customers: { who: "Customer", group: "Customers", fee: "Service fee", tone: "teal" },
  cleaners: { who: "Cleaner", group: "Cleaners", fee: "Commission", tone: "purple" },
  business: { who: "Company", group: "Companies", fee: "Commission", tone: "amber" },
};
const groupOf = (a: Audience): Group => (a.startsWith("company:") ? "business" : (a as Group));
const coName = (c?: Row) => c?.display_name || c?.legal_name || "Company";
function audLabel(a: Audience, cos: Row[]) {
  if (!a.startsWith("company:")) return AUD[a as Group].group;
  return coName(cos.find((c) => c.id === a.slice(8)));
}

const fmtDay = (d: string) => new Date(`${d}T00:00:00`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
const fmtMonthDay = (d: string) => new Date(`${d}T00:00:00`).toLocaleDateString("en-GB", { day: "numeric", month: "short" });
const addDays = (d: string, n: number) => {
  const x = new Date(`${d}T12:00:00Z`);
  x.setUTCDate(x.getUTCDate() + n);
  return x.toISOString().slice(0, 10);
};
const pctOf = (r: unknown) => String(+(Number(r) * 100).toFixed(2));
const asAudience = (a: unknown): Audience => {
  const s = String(a ?? "");
  return s === "cleaners" || s === "business" || s.startsWith("company:") ? (s as Audience) : "customers";
};
const dayNum = (d: string) => Math.round(Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10)) / 86_400_000);
const spanDays = (a: string, b: string) => dayNum(b) - dayNum(a) + 1;
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;
const fmtRange = (a: string, b: string) => (a.slice(0, 4) === b.slice(0, 4) ? `${fmtMonthDay(a)} – ${fmtDay(b)}` : `${fmtDay(a)} – ${fmtDay(b)}`);

function whenText(p: Row, today: string) {
  const t = dayNum(today);
  if (p.state === "upcoming") {
    const n = dayNum(p.starts_on) - t;
    return n <= 1 ? "Starts tomorrow" : `Starts in ${n} days`;
  }
  if (p.state === "active") {
    const n = dayNum(p.ends_on) - t;
    return n <= 0 ? "Last day today" : n === 1 ? "Ends tomorrow" : `${n} days left`;
  }
  return `Ended ${fmtDay(p.ends_on)}`;
}

function Acts({ busy, onEdit, onDelete }: { busy: boolean; onEdit: () => void; onDelete: () => void }) {
  return (
    <div className="pacts">
      <button className="iconbtn" title="Edit" aria-label="Edit" disabled={busy} onClick={onEdit}><Pencil size={14} /></button>
      <button className="iconbtn" title="Delete" aria-label="Delete" disabled={busy} onClick={onDelete}><Trash2 size={14} /></button>
    </div>
  );
}

function PromoRow({ p, cos, today, busy, onEdit, onDelete }: {
  p: Row; cos: Row[]; today: string; busy: boolean; onEdit: () => void; onDelete: () => void;
}) {
  const aud = asAudience(p.audience);
  const g = groupOf(aud);
  return (
    <div className={`prow ${p.state ?? ""}`}>
      <span className={`prate ${g}`}>{pctOf(p.rate)}%</span>
      <div className="prow__main">
        <div className="prow__title">{p.label}<span className={`ptag ${g}`}>{audLabel(aud, cos)}</span></div>
        <div className="prow__sub">{fmtRange(p.starts_on, p.ends_on)}</div>
      </div>
      <div className="prow__side">
        <span className="pwhen">{whenText(p, today)}</span>
        {p.state !== "upcoming" && <span className="muted">{plural(p.bookings ?? 0, "booking")}</span>}
      </div>
      <Acts busy={busy} onEdit={onEdit} onDelete={onDelete} />
    </div>
  );
}

function EventRow({ e, cos, busy, onEdit, onDelete, onApply, onRepeat }: {
  e: Row; cos: Row[]; busy: boolean; onEdit: () => void; onDelete: () => void; onApply: () => void; onRepeat: () => void;
}) {
  const aud = asAudience(e.audience);
  const g = groupOf(aud);
  const year = e.next.starts_on.slice(0, 4);
  return (
    <div className="prow">
      <span className={`prate ${g} soft`}>{pctOf(e.rate)}%</span>
      <div className="prow__main">
        <div className="prow__title">{e.label}<span className={`ptag ${g}`}>{audLabel(aud, cos)}</span></div>
        <div className="prow__sub">{fmtMonthDay(e.starts_on)} – {fmtMonthDay(e.ends_on)} · {plural(spanDays(e.starts_on, e.ends_on), "day")}</div>
      </div>
      <div className="prow__side row-x">
        <button type="button" role="switch" aria-checked={!!e.auto_yearly} className={`switch ${e.auto_yearly ? "on" : ""}`} disabled={busy} onClick={onRepeat}
          title={e.auto_yearly ? "Added automatically 30 days before it starts. Click to stop." : "Click to add it automatically every year."}>
          <span className="switch__track" /> Yearly
        </button>
        {e.applied
          ? <span className="padded"><CheckIcon size={12} /> {year}</span>
          : <button className="btn primary sm" disabled={busy} onClick={onApply}>Apply {year}</button>}
      </div>
      <Acts busy={busy} onEdit={onEdit} onDelete={onDelete} />
    </div>
  );
}

function Promos() {
  const { data, error, loading, reload } = useApi<Row>("promos");
  const ev = useApi<Row[]>("events");
  const coApi = useApi<Row[]>("companies", { status: "all" });
  const cos: Row[] = (coApi.data ?? []).filter((c) => !c.signup && c.status !== "rejected");
  const today: string = data?.today ?? new Date().toISOString().slice(0, 10);
  const blank = (): PromoForm => ({ kind: "promo", audience: "customers", label: "", startsOn: today, endsOn: addDays(today, 6), pct: "", alertTitle: "", alertBody: "", saveAsEvent: false, repeatYearly: false });
  const [form, setForm] = useState<PromoForm | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [formErr, setFormErr] = useState<string | null>(null);
  const [note, setNote] = useState<Note>(null);
  const [showEnded, setShowEnded] = useState(false);
  const list: Row[] = data?.promos ?? [];
  const events: Row[] = ev.data ?? [];
  const current = list.filter((p) => p.state === "active" || p.state === "upcoming");
  const ended = list.filter((p) => p.state !== "active" && p.state !== "upcoming");
  const liveN = current.filter((p) => p.state === "active").length;

  const close = () => { setForm(null); setFormErr(null); };
  const open = (kind: PromoForm["kind"], r?: Row) => {
    setErr(null); setNote(null); setFormErr(null);
    setForm(r
      ? { kind, id: r.id, audience: asAudience(r.audience), label: r.label, startsOn: r.starts_on, endsOn: r.ends_on, pct: pctOf(r.rate), alertTitle: r.alert_title ?? "", alertBody: r.alert_body ?? "", saveAsEvent: false, repeatYearly: !!r.auto_yearly }
      : blank());
  };

  async function run(fn: () => Promise<Note>) {
    setBusy(true); setErr(null); setNote(null);
    try { setNote(await fn()); }
    catch (e) { setErr((e as Error).message); }
    finally { setBusy(false); }
  }

  const fields = (f: PromoForm) => ({
    id: f.id, audience: f.audience, label: f.label, startsOn: f.startsOn, endsOn: f.endsOn, rate: Number(f.pct) / 100,
    alertTitle: f.alertTitle, alertBody: f.alertBody,
  });

  async function save() {
    const f = form!;
    setBusy(true); setFormErr(null); setErr(null); setNote(null);
    try {
      if (f.kind === "event") {
        await call("saveEvent", { ...fields(f), repeatYearly: f.repeatYearly });
        ev.reload();
        setNote({ text: "Event saved." });
      } else {
        const r = await call<Row>("savePromo", { ...fields(f), saveAsEvent: f.saveAsEvent, repeatYearly: f.saveAsEvent && f.repeatYearly });
        reload();
        if (f.saveAsEvent) ev.reload();
        setNote(r?.draft_id ? { text: f.saveAsEvent ? "Promo added and saved as an event." : "Promo added.", draft: true } : { text: "Promo saved." });
      }
      close();
    } catch (e) { setFormErr((e as Error).message); }
    finally { setBusy(false); }
  }

  const removePromo = (p: Row) => {
    const used = p.bookings ? `\n\n${p.bookings} booking${p.bookings === 1 ? "" : "s"} already made keep their promo fee.` : "";
    if (!confirm(`Delete promo "${p.label}"?${used}`)) return;
    run(async () => { await call("deletePromo", { id: p.id }); reload(); ev.reload(); return null; });
  };

  const apply = (e: Row) => {
    if (!confirm(`Apply "${e.label}" for ${fmtDay(e.next.starts_on)} – ${fmtDay(e.next.ends_on)}?`)) return;
    run(async () => {
      const r = await call<Row>("applyEvent", { id: e.id });
      reload(); ev.reload();
      return { text: `${e.label} applied for ${fmtDay(r.starts_on)} – ${fmtDay(r.ends_on)}.`, draft: true };
    });
  };

  const toggleRepeat = (e: Row) => run(async () => {
    await call("saveEvent", { id: e.id, audience: e.audience, label: e.label, startsOn: e.starts_on, endsOn: e.ends_on, rate: Number(e.rate), alertTitle: e.alert_title, alertBody: e.alert_body, repeatYearly: !e.auto_yearly });
    ev.reload();
    return { text: e.auto_yearly ? `${e.label} no longer repeats.` : `${e.label} now repeats every year — added automatically 30 days before it starts.` };
  });

  const removeEvent = (e: Row) => {
    if (!confirm(`Delete event "${e.label}"?\n\nPromos already created from it stay.`)) return;
    run(async () => { await call("deleteEvent", { id: e.id }); ev.reload(); return null; });
  };

  const set = (k: "audience" | "label" | "startsOn" | "endsOn" | "pct" | "alertTitle" | "alertBody", v: string) => setForm((f) => f && ({ ...f, [k]: v }));
  const setFlag = (k: "saveAsEvent" | "repeatYearly", v: boolean) => setForm((f) => f && ({ ...f, [k]: v }));

  const promoRow = (p: Row) => <PromoRow key={p.id} p={p} cos={cos} today={today} busy={busy} onEdit={() => open("promo", p)} onDelete={() => removePromo(p)} />;

  return (
    <>
      {(err || note) && (
        <div className={`pmsg ${err ? "bad" : ""}`}>
          <span>{err ?? <>{note!.text}{note!.draft && <> Draft added to <Link to="/announcements">Announcements</Link> — review and send it there.</>}</>}</span>
          <button className="iconbtn" aria-label="Dismiss" onClick={() => { setErr(null); setNote(null); }}><X size={14} /></button>
        </div>
      )}

      <div className="ph" style={{ marginTop: 0 }}>
        <h3>Promos {data && <span className="muted">{liveN} live · {current.length - liveN} upcoming</span>}</h3>
        <button className="btn primary sm" disabled={busy} onClick={() => open("promo")}><Plus size={14} /> New promo</button>
      </div>
      <Loading error={error} loading={loading && !data} />
      {data && <div className="plist">
        {current.length ? current.map(promoRow) : <div className="pempty">No promos running or scheduled.</div>}
        {showEnded && ended.map(promoRow)}
      </div>}
      {ended.length > 0 && (
        <button className="linkbtn" onClick={() => setShowEnded((v) => !v)}>
          <ChevronDown size={14} style={{ transform: showEnded ? "rotate(180deg)" : undefined }} /> {showEnded ? "Hide" : "Show"} {plural(ended.length, "past promo")}
        </button>
      )}

      <div className="ph">
        <h3>Saved events <span className="muted">reuse in one click</span></h3>
      </div>
      <Loading error={ev.error} loading={ev.loading && !ev.data} />
      {ev.data && <div className="plist">
        {events.length
          ? events.map((e) => <EventRow key={e.id} e={e} cos={cos} busy={busy} onEdit={() => open("event", e)} onDelete={() => removeEvent(e)} onApply={() => apply(e)} onRepeat={() => toggleRepeat(e)} />)
          : <div className="pempty">None yet. Tick “Save as event” when adding a promo.</div>}
      </div>}

      {form && <PromoEditor form={form} cos={cos} today={today} busy={busy} err={formErr} set={set} setFlag={setFlag} onSave={save} onClose={close} />}
    </>
  );
}

function PromoEditor({ form, cos, today, busy, err, set, setFlag, onSave, onClose }: {
  form: PromoForm; cos: Row[]; today: string; busy: boolean; err: string | null;
  set: (k: "audience" | "label" | "startsOn" | "endsOn" | "pct" | "alertTitle" | "alertBody", v: string) => void;
  setFlag: (k: "saveAsEvent" | "repeatYearly", v: boolean) => void; onSave: () => void; onClose: () => void;
}) {
  const cust = form.audience === "customers";
  const g = groupOf(form.audience);
  const days = /^\d{4}-\d{2}-\d{2}$/.test(form.startsOn) && /^\d{4}-\d{2}-\d{2}$/.test(form.endsOn) && form.endsOn >= form.startsOn
    ? spanDays(form.startsOn, form.endsOn) : 0;
  const suggested = promoHeadline(form.pct === "" ? 0 : Number(form.pct), !cust);
  const showFlags = form.kind === "event" || !form.id;

  return (
    <div className="modal-bg" onClick={onClose}>
      <div className="modal pmodal" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
        <div className="pf-head">
          <h3>{form.kind === "event" ? "Edit event" : form.id ? "Edit promo" : "New promo"}</h3>
          <button className="iconbtn" aria-label="Close" onClick={onClose}><X size={18} /></button>
        </div>

        <div className="pf-grid">
          <label className="field pf-wide">Name
            <input autoFocus value={form.label} maxLength={60} placeholder="e.g. Christmas week" onChange={(e) => set("label", e.target.value)} />
          </label>
          <div className="field">For
            <div className="seg">
              {(["customers", "cleaners", "business"] as const).map((a) => (
                <button key={a} type="button" className={g === a ? "on" : ""} onClick={() => set("audience", a)}>{AUD[a].group}</button>
              ))}
            </div>
            {g === "business" && (
              <select value={form.audience} onChange={(e) => set("audience", e.target.value)} aria-label="Which companies" style={{ marginTop: 6 }}>
                <option value="business">All companies</option>
                {cos.map((c) => <option key={c.id} value={`company:${c.id}`}>{coName(c)}</option>)}
              </select>
            )}
          </div>
          <label className="field">{cust ? "Service fee" : "Commission"}
            <span className="pf-pct"><input className="pct" type="number" min={0} max={50} step={0.5} value={form.pct} placeholder="0" onChange={(e) => set("pct", e.target.value)} />%</span>
          </label>
          <label className="field">From<input type="date" value={form.startsOn} onChange={(e) => set("startsOn", e.target.value)} /></label>
          <label className="field">To<input type="date" value={form.endsOn} min={form.startsOn} onChange={(e) => set("endsOn", e.target.value)} /></label>
          <label className="field pf-wide"><span>{g === "business" ? "Short title" : "Banner title"} <span className="pf-opt">· optional</span></span>
            <input value={form.alertTitle} maxLength={60} placeholder={suggested} onChange={(e) => set("alertTitle", e.target.value)} />
          </label>
        </div>
        <div className="pf-hint">
          {days > 0 && <b>{plural(days, "day")} · </b>}
          Applies to bookings made in this window — the cleaning can be later.
        </div>

        {err && <div className="pmsg bad" style={{ marginTop: 12 }}><span>{err}</span></div>}

        <div className="pf-foot">
          {showFlags && form.kind === "promo" && (
            <label className="chk small"><input type="checkbox" checked={form.saveAsEvent} onChange={(e) => setFlag("saveAsEvent", e.target.checked)} /> Save as event</label>
          )}
          {showFlags && (form.kind === "event" || form.saveAsEvent) && (
            <label className="chk small"><input type="checkbox" checked={form.repeatYearly} onChange={(e) => setFlag("repeatYearly", e.target.checked)} /> Repeat yearly</label>
          )}
          <button className="btn primary" disabled={busy || !form.label.trim() || form.pct === ""} onClick={onSave}>
            {busy ? "Saving…" : form.kind === "event" ? "Save event" : form.id ? "Save" : "Add promo"}
          </button>
        </div>

        <div className="pf-preview">
          <PromoPreview audience={g} label={form.label} pctValue={form.pct === "" ? 0 : Number(form.pct)} alertTitle={form.alertTitle}
              startsOn={form.startsOn} endsOn={form.endsOn} today={today} />
        </div>
      </div>
    </div>
  );
}
