import { useState } from "react";
import { Check } from "lucide-react";
import { useStore } from "../../context/AppStore";
import { setStaffRate, type TeamStaff } from "../../lib/team";
import { Avatar, Sheet, teamChanged, useTeam } from "./shared";
import { t } from "../../lib/i18n";

type Row = { own: boolean; wd: string; we: string };

const num = (s: string) => Number(s.replace(",", "."));
const okRate = (n: number) => Number.isFinite(n) && n >= 5 && n <= 200;
const fmt = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(2));
export const UPCHARGES = [1, 2, 3, 5];

export function upchargeOf(own: { weekday: number; weekend: number }, base: { weekday?: number; weekend?: number }) {
  const a = own.weekday - (base.weekday ?? 0);
  const b = own.weekend - (base.weekend ?? 0);
  return Math.abs(a - b) < 0.001 ? a : null;
}

export function upchargeLabel(n: number) {
  return n > 0 ? `+€${fmt(n)}` : n < 0 ? `−€${fmt(-n)}` : "±€0";
}

// General rate + who follows it. Ticked people use the company rate; unticked
// people keep their own fixed rate (stored as company_members.rate_override).
export default function RateCardSheet({ onClose }: { onClose: () => void }) {
  const { company, saveCompany, isDemo } = useStore();
  const { data, err: teamErr } = useTeam();
  const rc = company?.rateCard ?? {};
  const [wkday, setWkday] = useState(rc.weekday ? String(rc.weekday) : "");
  const [wkend, setWkend] = useState(rc.weekend ? String(rc.weekend) : "");
  const [rows, setRows] = useState<Record<string, Row>>({});
  const [open, setOpen] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  const gwd = num(wkday), gwe = num(wkend);
  const generalOk = Number.isFinite(gwd) && gwd > 0 && Number.isFinite(gwe) && gwe > 0;
  const staff = (data?.staff ?? []).filter((s) => s.state !== "removed");

  const rowOf = (s: TeamStaff): Row => rows[s.userId] ?? (s.rateOverride
    ? { own: true, wd: String(s.rateOverride.weekday), we: String(s.rateOverride.weekend) }
    : { own: false, wd: "", we: "" });
  const patch = (id: string, s: TeamStaff, p: Partial<Row>) => setRows((m) => ({ ...m, [id]: { ...rowOf(s), ...p } }));
  const bump = (n: number) => ({ wd: fmt((generalOk ? gwd : rc.weekday ?? 0) + n), we: fmt((generalOk ? gwe : rc.weekend ?? 0) + n) });

  const toggle = (s: TeamStaff) => {
    const r = rowOf(s);
    if (r.own) { patch(s.userId, s, { own: false }); if (open === s.userId) setOpen(null); }
    else { patch(s.userId, s, r.wd ? { own: true } : { own: true, ...bump(2) }); setOpen(s.userId); }
  };
  const selected = staff.filter((s) => !rowOf(s).own);
  const allOn = staff.length > 0 && selected.length === staff.length;
  const setAll = (on: boolean) => {
    const m: Record<string, Row> = { ...rows };
    for (const s of staff) {
      const r = rowOf(s);
      m[s.userId] = on ? { ...r, own: false } : { own: true, ...(r.wd ? { wd: r.wd, we: r.we } : bump(2)) };
    }
    setRows(m); setOpen(null);
  };

  const badRow = staff.find((s) => { const r = rowOf(s); return r.own && !(okRate(num(r.wd)) && okRate(num(r.we))); });

  async function save() {
    if (!generalOk) return;
    if (badRow) { setErr(t("{name}: rates must be between €5 and €200 an hour.", { name: badRow.name.split(" ")[0] })); setOpen(badRow.userId); return; }
    setErr(""); setBusy(true);
    const res = await saveCompany({ rateCard: { weekday: gwd, weekend: gwe } });
    if (res.error) { setErr(res.error); setBusy(false); return; }
    try {
      for (const s of staff) {
        const r = rowOf(s);
        const want = r.own ? { weekday: num(r.wd), weekend: num(r.we) } : null;
        const cur = s.rateOverride;
        const same = want === null ? cur === null : !!cur && cur.weekday === want.weekday && cur.weekend === want.weekend;
        if (!same) await setStaffRate(isDemo, s.userId, want);
      }
    } catch (e) { setErr((e as Error).message); setBusy(false); teamChanged(); return; }
    setBusy(false); teamChanged(); onClose();
  }

  return (
    <Sheet title={t("Team rate card")} onClose={onClose} tall>
      <div className="label" style={{ marginTop: 0 }}>{t("General rate")}</div>
      <div className="row" style={{ gap: 8 }}>
        <div className="grow">
          <div className="tiny muted" style={{ marginBottom: 4 }}>{t("Weekday €/h")}</div>
          <input className="input" inputMode="decimal" value={wkday} onChange={(e) => setWkday(e.target.value)} placeholder="15" />
        </div>
        <div className="grow">
          <div className="tiny muted" style={{ marginBottom: 4 }}>{t("Weekend €/h")}</div>
          <input className="input" inputMode="decimal" value={wkend} onChange={(e) => setWkend(e.target.value)} placeholder="18" />
        </div>
      </div>

      {staff.length > 0 ? <>
        <div className="between" style={{ marginTop: 18 }}>
          <div className="label" style={{ margin: 0 }}>{t("Who gets the general rate")}</div>
          <button className="linklike tiny" onClick={() => setAll(!allOn)}>{allOn ? t("Clear all") : t("Select all")}</button>
        </div>
        <p className="tiny muted" style={{ margin: "4px 0 2px" }}>{t("Untick someone to give them their own rate, e.g. an upcharge for your most experienced people.")}</p>
        {staff.map((s) => {
          const r = rowOf(s);
          const wd = r.own ? num(r.wd) : gwd, we = r.own ? num(r.we) : gwe;
          const up = r.own && generalOk && okRate(wd) && okRate(we) ? upchargeOf({ weekday: wd, weekend: we }, { weekday: gwd, weekend: gwe }) : null;
          const expanded = r.own && open === s.userId;
          return (
            <div key={s.userId} className={"rateperson" + (r.own ? " own" : "")}>
              <div className="rateperson__top">
                <button className={"ratecheck" + (!r.own ? " on" : "")} onClick={() => toggle(s)} aria-pressed={!r.own}
                  aria-label={t("General rate for {name}", { name: s.name })}>{!r.own && <Check size={14} strokeWidth={3} />}</button>
                <button className="rateperson__who" onClick={() => (r.own ? setOpen(expanded ? null : s.userId) : toggle(s))}>
                  <Avatar name={s.name} photo={s.photoUrl} />
                  <span className="grow">
                    <b style={{ fontSize: 14 }}>{s.name}</b>
                    <span className="tiny" style={{ display: "block", color: r.own ? "var(--indigo-ink)" : "var(--muted)" }}>
                      {!r.own ? t("General rate") : up !== null && up !== 0 ? t("Own rate · {u}/h", { u: upchargeLabel(up) }) : t("Own rate")}
                    </span>
                  </span>
                  <span className="rateperson__price">
                    {Number.isFinite(wd) && wd > 0 ? `€${fmt(wd)}` : "–"}<i>/{Number.isFinite(we) && we > 0 ? `€${fmt(we)}` : "–"}</i>
                  </span>
                </button>
              </div>
              {expanded && (
                <div className="rateperson__edit">
                  <div className="tiny muted" style={{ marginBottom: 6 }}>{t("Upcharge on the general rate")}</div>
                  <div className="chips" style={{ marginBottom: 10 }}>
                    {UPCHARGES.map((n) => <button key={n} className={"chip" + (up === n ? " active" : "")} disabled={!generalOk} onClick={() => patch(s.userId, s, bump(n))}>+€{n}</button>)}
                  </div>
                  <div className="tiny muted" style={{ marginBottom: 6 }}>{t("Or set it by hand")}</div>
                  <div className="row" style={{ gap: 8 }}>
                    <div className="grow"><input className="input" inputMode="decimal" value={r.wd} onChange={(e) => patch(s.userId, s, { wd: e.target.value })} aria-label={t("Weekday €/h")} placeholder={t("Weekday €/h")} /></div>
                    <div className="grow"><input className="input" inputMode="decimal" value={r.we} onChange={(e) => patch(s.userId, s, { we: e.target.value })} aria-label={t("Weekend €/h")} placeholder={t("Weekend €/h")} /></div>
                  </div>
                </div>
              )}
            </div>
          );
        })}
        <p className="tiny muted" style={{ marginTop: 10 }}>{t("People on the general rate follow it when you change it. Own rates stay fixed until you edit them.")}</p>
      </> : !teamErr && data ? (
        <p className="tiny muted" style={{ marginTop: 14 }}>{t("Once you add staff, you can give each person their own rate here.")}</p>
      ) : null}

      {err && <div className="loginerr" style={{ marginTop: 10 }}>{err}</div>}
      <div style={{ height: 14 }} />
      <button className="btn" disabled={busy || !generalOk} onClick={save}>{busy ? t("Saving…") : t("Save rates")}</button>
    </Sheet>
  );
}
