import { useState } from "react";
import { payoutIsCard, type CompanyPayout } from "../lib/company";
import { Check, Plus } from "lucide-react";
import type { Card } from "../types";
import { useClickOutside } from "../hooks/useClickOutside";
import AddCardSheet from "./AddCardSheet";
import { t } from "../lib/i18n";

export type WalletId = "applepay" | "googlepay";

// Apple Pay only exists on Apple devices; everywhere else offer Google Pay.
export function walletId(): WalletId {
  if (typeof window === "undefined") return "applepay";
  const w = window as unknown as { ApplePaySession?: unknown };
  const ua = navigator.userAgent;
  const apple = !!w.ApplePaySession || /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && !/Android/.test(ua));
  return apple ? "applepay" : "googlepay";
}

export const WALLET_LABEL: Record<WalletId, string> = { applepay: "Apple Pay", googlepay: "Google Pay" };

// A saved wallet choice from another device maps to this device's wallet.
export function normalizePayId(id: string | undefined): string | undefined {
  return id === "applepay" || id === "googlepay" ? walletId() : id;
}

export function cardLabel(c: Card): string {
  return `${c.brand} •••• ${c.last4}`;
}

export function cardExpiry(c: Card): string | undefined {
  if (!c.expMonth || !c.expYear) return undefined;
  return t("Exp {date}", { date: `${String(c.expMonth).padStart(2, "0")}/${String(c.expYear).slice(-2)}` });
}

export function cardMMYY(c: Card): string {
  if (!c.expMonth || !c.expYear) return "";
  return `${String(c.expMonth).padStart(2, "0")}/${String(c.expYear).slice(-2)}`;
}

// Payouts store no card id, so "same card I pay with" is matched by masked number + expiry.
export function cardAsPayout(c: Card, holder: string) {
  return { payoutType: "card" as const, payoutName: holder, payoutNumber: "•••• " + c.last4, payoutExpiry: cardMMYY(c) };
}

export function payoutCardOf(cards: Card[], p: { payoutType: string; payoutNumber: string; payoutExpiry?: string }): Card | undefined {
  if (p.payoutType !== "card") return undefined;
  return cards.find((c) => "•••• " + c.last4 === p.payoutNumber && cardMMYY(c) === (p.payoutExpiry ?? ""));
}

export function cardAsCompanyPayout(c: Card, prev: CompanyPayout | null | undefined, holder: string): CompanyPayout {
  return { iban: prev?.iban ?? "", holder: prev?.holder?.trim() || holder, type: "card", card: { last4: c.last4, brand: c.brand, expiry: cardMMYY(c) } };
}

export function companyPayoutCard(cards: Card[], p?: CompanyPayout | null): Card | undefined {
  if (!p || !payoutIsCard(p)) return undefined;
  return cards.find((c) => c.last4 === p.card!.last4 && cardMMYY(c) === p.card!.expiry);
}

export function BrandIcon({ brand }: { brand: string }) {
  if (brand === "applepay") {
    return (
      <span className="paybrand paybrand--apple">
         Pay
      </span>
    );
  }
  if (brand === "googlepay") {
    return (
      <span className="paybrand paybrand--gpay" aria-label="Google Pay">
        <svg viewBox="0 0 24 24" width="11" height="11" aria-hidden="true">
          <path fill="#4285F4" d="M23.5 12.3c0-.8-.1-1.6-.2-2.3H12v4.4h6.5a5.6 5.6 0 0 1-2.4 3.6v3h3.9c2.2-2.1 3.5-5.1 3.5-8.7z" />
          <path fill="#34A853" d="M12 24c3.2 0 6-1.1 7.9-2.9l-3.9-3c-1 .7-2.4 1.1-4 1.1-3.1 0-5.7-2.1-6.7-4.9H1.3v3.1A12 12 0 0 0 12 24z" />
          <path fill="#FBBC05" d="M5.3 14.3a7.2 7.2 0 0 1 0-4.6V6.6h-4a12 12 0 0 0 0 10.8l4-3.1z" />
          <path fill="#EA4335" d="M12 4.8c1.8 0 3.3.6 4.6 1.8l3.4-3.4A12 12 0 0 0 1.3 6.6l4 3.1C6.3 6.9 8.9 4.8 12 4.8z" />
        </svg>
        Pay
      </span>
    );
  }
  if (brand === "Mastercard") {
    return (
      <svg className="paybrand" viewBox="0 0 36 24" width="32" height="22" aria-label="Mastercard">
        <rect width="36" height="24" rx="4" fill="#fff" stroke="#e7e8ee" />
        <circle cx="15" cy="12" r="6.5" fill="#EB001B" />
        <circle cx="21" cy="12" r="6.5" fill="#F79E1B" fillOpacity="0.9" />
      </svg>
    );
  }
  // Visa default
  return (
    <svg className="paybrand" viewBox="0 0 36 24" width="32" height="22" aria-label="Visa">
      <rect width="36" height="24" rx="4" fill="#fff" stroke="#e7e8ee" />
      <text x="18" y="16" textAnchor="middle" fontFamily="Arial, sans-serif" fontWeight="700" fontStyle="italic" fontSize="9" fill="#1A1F71">VISA</text>
    </svg>
  );
}

interface Option {
  id: string;
  brand: string;
  label: string;
  sub?: string;
}

export default function PaymentPicker({
  cards,
  value,
  onChange,
  allowAdd = false,
}: {
  cards: Card[];
  value: string;
  onChange: (id: string) => void;
  allowAdd?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [adding, setAdding] = useState(false);
  const ref = useClickOutside<HTMLDivElement>(open, () => setOpen(false));

  const wallet = walletId();
  const options: Option[] = [
    { id: wallet, brand: wallet, label: WALLET_LABEL[wallet] },
    ...cards.map((c) => ({ id: c.id, brand: c.brand, label: cardLabel(c), sub: cardExpiry(c) })),
  ];
  const sel = options.find((o) => o.id === normalizePayId(value)) ?? options[0];

  return (
    <div className="paypick" ref={ref}>
      <button type="button" className="paypick__btn" onClick={() => setOpen((o) => !o)}>
        <BrandIcon brand={sel.brand} />
        <span className="paypick__txt">
          {sel.label}
          {sel.sub && <span className="muted tiny" style={{ marginLeft: 6 }}>{sel.sub}</span>}
        </span>
        <span className="paypick__chev">{open ? "▲" : "▼"}</span>
      </button>
      {open && (
        <div className="paypick__menu">
          {options.map((o) => (
            <button
              key={o.id}
              type="button"
              className={"paypick__opt" + (o.id === sel.id ? " sel" : "")}
              onClick={() => { onChange(o.id); setOpen(false); }}
            >
              <BrandIcon brand={o.brand} />
              <span className="paypick__txt">
                {o.label}
                {o.sub && <span className="muted tiny" style={{ marginLeft: 6 }}>{o.sub}</span>}
              </span>
              {o.id === sel.id && <span className="paypick__tick"><Check size={16} /></span>}
            </button>
          ))}
          {allowAdd && (
            <button type="button" className="paypick__opt paypick__add" onClick={() => { setOpen(false); setAdding(true); }}>
              <span className="paybrand paybrand--add"><Plus size={14} strokeWidth={2.6} /></span>
              <span className="paypick__txt">{t("Add debit or credit card")}</span>
            </button>
          )}
        </div>
      )}
      {adding && <AddCardSheet onClose={() => setAdding(false)} onAdded={(c) => onChange(c.id)} />}
    </div>
  );
}
