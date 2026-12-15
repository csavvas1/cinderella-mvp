import { useEffect, useState } from "react";
import { ArrowRight, Check, ChevronDown, CreditCard, Compass, House, X } from "lucide-react";
import { useStore } from "../context/AppStore";
import Mascot from "./Mascot";
import AddCardSheet from "./AddCardSheet";
import AppTour from "./AppTour";
import { t } from "../lib/i18n";

type Saved = { hidden?: boolean; cardSkipped?: boolean; tourDone?: boolean; min?: boolean };
type StepId = "home" | "card" | "tour";

function useSaved(key: string): [Saved, (p: Partial<Saved>) => void] {
  const read = (): Saved => { try { return JSON.parse(localStorage.getItem(key) || "{}"); } catch { return {}; } };
  const [s, setS] = useState<Saved>(read);
  useEffect(() => { setS(read()); }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  const patch = (p: Partial<Saved>) => setS((cur) => {
    const n = { ...cur, ...p };
    try { localStorage.setItem(key, JSON.stringify(n)); } catch { /* private mode */ }
    return n;
  });
  return [s, patch];
}

function Ring({ done, total, size = 46 }: { done: number; total: number; size?: number }) {
  const r = size / 2 - 4, c = 2 * Math.PI * r;
  return (
    <span className="sg-ring" style={{ width: size, height: size }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true">
        <circle cx={size / 2} cy={size / 2} r={r} className="sg-ring__bg" />
        <circle cx={size / 2} cy={size / 2} r={r} className="sg-ring__fg"
          strokeDasharray={c} strokeDashoffset={c * (1 - done / total)} transform={`rotate(-90 ${size / 2} ${size / 2})`} />
      </svg>
      <b>{done}/{total}</b>
    </span>
  );
}

// First-run guide on the customer home: gets a new customer to the point where
// they can book (home → optional card → quick tour), then gets out of the way.
export default function SetupGuide({ onAddHome, onStartBooking }: { onAddHome: () => void; onStartBooking: () => void }) {
  const { addresses, cards, bookings, userEmail, userName } = useStore();
  const [saved, patch] = useSaved(`cind-guide:${userEmail || "guest"}`);
  const [open, setOpen] = useState<StepId | null>(null);
  const [cardOpen, setCardOpen] = useState(false);
  const [touring, setTouring] = useState(false);

  const done: Record<StepId, boolean> = {
    home: addresses.length > 0,
    card: cards.length > 0 || !!saved.cardSkipped,
    tour: !!saved.tourDone,
  };
  const order: StepId[] = ["home", "card", "tour"];
  const count = order.filter((s) => done[s]).length;
  const current = order.find((s) => !done[s]) ?? null;
  const active = open && !done[open] ? open : current;
  const allDone = count === order.length;

  if (saved.hidden || bookings.length > 0) return null;

  const first = (userName || "").trim().split(/\s+/)[0];
  const steps: Record<StepId, { Icon: typeof House; title: string; tag?: string; body: string; doneNote: string }> = {
    home: { Icon: House, title: t("Add your home"), body: t("Where should we clean? Add the address and a few details so cleaners know the size of the job."), doneNote: addresses[0]?.nickname ?? t("Added") },
    card: { Icon: CreditCard, title: t("Add a card"), tag: t("Optional"), body: t("Save a card for one-tap booking. The price is only charged after the clean."),
      doneNote: cards.length ? `${cards[0].brand} •••• ${cards[0].last4}` : t("Skipped. You can add one when you book.") },
    tour: { Icon: Compass, title: t("Take a quick tour"), tag: t("20 sec"), body: t("See where your bookings, chats and settings live."), doneNote: t("Done") },
  };

  const tour = touring && <AppTour onClose={() => { setTouring(false); patch({ tourDone: true }); }} />;

  if (saved.min && !allDone) {
    return (
      <>
        <button type="button" className="sg-mini" data-testid="setup-guide-mini" onClick={() => patch({ min: false })}>
          <Ring done={count} total={3} size={34} />
          <span className="sg-mini__txt"><b>{t("Finish setting up")}</b><small>{current ? steps[current].title : ""}</small></span>
          <ChevronDown size={18} strokeWidth={2.4} />
        </button>
        {tour}
      </>
    );
  }

  return (
    <section className={"sg" + (allDone ? " sg--done" : "")} data-testid="setup-guide" aria-label={t("Getting started")}>
      <div className="sg-hero">
        <span className="sg-hero__glow" aria-hidden="true" />
        <div className="sg-hero__top">
          <Ring done={count} total={3} />
          <div className="sg-hero__txt">
            <small>{allDone ? t("All set") : t("Getting started")}</small>
            <b>{allDone ? t("You're ready to book!") : first ? t("Welcome, {name}! Let's get you ready", { name: first }) : t("Let's get you ready to book")}</b>
          </div>
          {!allDone && <button type="button" className="sg-hero__min" aria-label={t("Minimise")} onClick={() => patch({ min: true })}><ChevronDown size={18} strokeWidth={2.4} /></button>}
          <button type="button" className="sg-hero__min" aria-label={t("Hide guide")} data-testid="setup-guide-hide" onClick={() => patch({ hidden: true })}><X size={16} strokeWidth={2.4} /></button>
        </div>
        <span className="sg-hero__buddy" aria-hidden="true"><Mascot mood={allDone ? "happy" : "wave"} size={58} shadow={false} /></span>
      </div>

      {allDone ? (
        <div className="sg-ready">
          <p>{t("Pick a date and time below and we'll show you the cleaners who are free.")}</p>
          <button type="button" className="btn" data-testid="setup-guide-book" onClick={() => { patch({ hidden: true }); onStartBooking(); }}>
            {t("Book your first clean")} <ArrowRight size={16} style={{ verticalAlign: -3 }} />
          </button>
        </div>
      ) : (
        <ol className="sg-steps">
          {order.map((id, n) => {
            const s = steps[id];
            const isDone = done[id];
            const isOn = active === id;
            return (
              <li key={id} className={"sg-step" + (isDone ? " is-done" : "") + (isOn ? " is-on" : "")} data-testid={`setup-step-${id}`}>
                <button type="button" className="sg-step__head" disabled={isDone && id !== "tour"} onClick={() => (id === "tour" && isDone ? setTouring(true) : setOpen(id))}>
                  <span className="sg-step__dot">{isDone ? <Check size={14} strokeWidth={3} /> : <s.Icon size={15} strokeWidth={2.2} />}</span>
                  <span className="sg-step__t">
                    <span className="sg-step__n">{t("Step {n}", { n: n + 1 })}</span>
                    <b>{s.title}{s.tag && !isDone && <em>{s.tag}</em>}</b>
                    {isDone && <small>{s.doneNote}</small>}
                  </span>
                </button>
                {isOn && (
                  <div className="sg-step__body">
                    <p>{s.body}</p>
                    <div className="sg-step__acts">
                      {id === "home" && <button type="button" className="btn sg-btn" data-testid="setup-add-home" onClick={onAddHome}>{t("Add home")}</button>}
                      {id === "card" && <>
                        <button type="button" className="btn sg-btn" data-testid="setup-add-card" onClick={() => setCardOpen(true)}>{t("Add card")}</button>
                        <button type="button" className="sg-skip" data-testid="setup-skip-card" onClick={() => { patch({ cardSkipped: true }); setOpen(null); }}>{t("Skip for now")}</button>
                      </>}
                      {id === "tour" && <>
                        <button type="button" className="btn sg-btn" data-testid="setup-start-tour" onClick={() => setTouring(true)}>{t("Start tour")}</button>
                        <button type="button" className="sg-skip" onClick={() => { patch({ tourDone: true }); setOpen(null); }}>{t("Skip")}</button>
                      </>}
                    </div>
                  </div>
                )}
              </li>
            );
          })}
        </ol>
      )}
      {cardOpen && <AddCardSheet onClose={() => setCardOpen(false)} onAdded={() => setOpen(null)} />}
      {tour}
    </section>
  );
}
