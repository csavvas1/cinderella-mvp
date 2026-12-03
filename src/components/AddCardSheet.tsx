import { useState } from "react";
import { createPortal } from "react-dom";
import { ArrowRight, Lock, X } from "lucide-react";
import { useStore } from "../context/AppStore";
import type { Card } from "../types";
import { t } from "../lib/i18n";

// The card number is typed on the processor's hosted page (JCC / Stripe), never
// in our app. We only keep the returned token + brand + last4 (PCI SAQ-A).
export default function AddCardSheet({ onClose, onAdded }: { onClose: () => void; onAdded?: (c: Card) => void }) {
  const { addCard } = useStore();
  const [nickname, setNickname] = useState("");

  function continueToProcessor() {
    const name = nickname.trim() || t("My card");
    // mock of the hosted-page round trip until the JCC merchant account is live
    const c: Card = {
      id: crypto.randomUUID(),
      nickname: name,
      last4: String(Math.floor(1000 + Math.random() * 9000)),
      brand: Math.random() > 0.5 ? "Mastercard" : "Visa",
      jccToken: "jcc_tok_" + Math.random().toString(36).slice(2, 14),
    };
    addCard(c);
    onAdded?.(c);
    onClose();
  }

  const ui = (
    <div className="modal__backdrop" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="between" style={{ marginBottom: 12 }}>
          <b style={{ fontSize: 17 }}>{t("Add a card")}</b>
          <button className="iconbtn" onClick={onClose} aria-label={t("Close")}><X size={16} /></button>
        </div>
        <div className="label">{t("Card nickname")}</div>
        <input className="input" value={nickname} placeholder={t("e.g. Personal")} onChange={(e) => setNickname(e.target.value)} />
        <div className="securenote">
          <Lock size={15} aria-hidden="true" />
          <span>{t("You'll enter your card details on our payment partner's secure page. Cinderella never sees or stores your card number.")}</span>
        </div>
        <button className="btn" onClick={continueToProcessor}>{t("Continue to secure checkout")} <ArrowRight size={16} style={{ verticalAlign: "-3px" }} /></button>
      </div>
    </div>
  );
  const host = document.querySelector(".phone");
  return host ? createPortal(ui, host) : ui;
}
