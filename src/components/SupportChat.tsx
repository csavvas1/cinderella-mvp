import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AlertCircle, LifeBuoy } from "lucide-react";
import { useStore, type SupportMessage } from "../context/AppStore";
import { t, LOCALE } from "../lib/i18n";

function timeLabel(at: number) { return new Date(at).toLocaleTimeString(LOCALE, { hour: "2-digit", minute: "2-digit" }); }
function dayLabel(at: number) { return new Date(at).toLocaleDateString(LOCALE, { weekday: "long", day: "numeric", month: "short", year: "numeric" }); }

function SupportAvatar({ size }: { size: number }) {
  return <span className="supportav" style={{ width: size, height: size }}><LifeBuoy size={size * 0.55} /></span>;
}

export default function SupportChat({ onClose }: { onClose: () => void }) {
  const { supportMessages, sendSupport, markSupportRead } = useStore();
  const [draft, setDraft] = useState("");
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const [kbInset, setKbInset] = useState(0);
  const msgs = supportMessages;

  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    const onVV = () => {
      const inset = Math.max(0, window.innerHeight - vv.height - vv.offsetTop);
      setKbInset(inset > 80 ? inset : 0);
      const el = scrollRef.current;
      if (el) el.scrollTop = el.scrollHeight;
    };
    vv.addEventListener("resize", onVV);
    vv.addEventListener("scroll", onVV);
    return () => { vv.removeEventListener("resize", onVV); vv.removeEventListener("scroll", onVV); };
  }, []);

  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
    markSupportRead();
  }, [msgs.length]); // eslint-disable-line react-hooks/exhaustive-deps

  function send(text: string) {
    if (!text.trim()) return;
    void sendSupport(text);
    setDraft("");
  }

  const host = document.querySelector(".phone") || document.body;
  let lastDay = "";
  const mine = (m: SupportMessage) => !m.fromAdmin;

  return createPortal(
    <div className="chatview chatview--support" style={kbInset ? { bottom: kbInset } : undefined}
      role="dialog" aria-modal="true" aria-label={t("Chat with support")}>
      <div className="chathead">
        <button className="chathead__back" onClick={onClose} aria-label={t("Back")}>
          <svg viewBox="0 0 24 24" width="20" height="20"><path d="M15 4 L7 12 L15 20" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" /></svg>
        </button>
        <span className="chathead__av"><SupportAvatar size={40} /></span>
        <div className="chathead__meta">
          <b className="chathead__name">{t("Cinderella support")}</b>
          <div className="chathead__sub">{t("We usually reply within a few hours")}</div>
        </div>
      </div>

      <div className="chatscroll chatview__scroll" ref={scrollRef}>
        <div className="supportintro">
          <SupportAvatar size={52} />
          <b>{t("How can we help?")}</b>
          {t("Ask us anything about bookings, payments or your account. Our team will reply here and we'll notify you.")}
        </div>
        {msgs.map((m, i) => {
          const day = dayLabel(m.at);
          const sep = day !== lastDay; lastDay = day;
          const me = mine(m);
          const next = msgs[i + 1];
          const lastOfRun = !next || mine(next) !== me || dayLabel(next.at) !== day;
          return (
            <div key={m.id}>
              {sep && <div className="msgdaysep">{day}</div>}
              <div className={"msgrow " + (me ? "msgrow--me" : "msgrow--them")}>
                {!me && <span className="msgrow__av">{lastOfRun ? <SupportAvatar size={28} /> : null}</span>}
                <div className={"bubble " + (me ? "me" : "them") + (m.status ? " bubble--" + m.status : "")}>
                  <span style={{ whiteSpace: "pre-wrap" }}>{m.body}</span>
                  <div className="bubble__t">{m.status === "sending" ? t("Sending…") : timeLabel(m.at)}</div>
                </div>
              </div>
              {m.status === "failed" && (
                <button className="msgfail" onClick={() => send(m.body)}>
                  <AlertCircle size={14} /> {t("Not sent. Tap to retry")}
                </button>
              )}
            </div>
          );
        })}
      </div>

      <div className="chatbar chatview__bar">
        <input className="input" placeholder={t("Message…")} value={draft} maxLength={2000}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(draft); } }} />
        <button className="chatbar__send" onClick={() => send(draft)} disabled={!draft.trim()} aria-label={t("Send")}>
          <svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor"><path d="M3.4 20.6 21 12 3.4 3.4 3 10l12 2-12 2Z" /></svg>
        </button>
      </div>
    </div>,
    host,
  );
}
