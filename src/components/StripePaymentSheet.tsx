import { useEffect, useState } from "react";
import { X } from "lucide-react";
import { loadStripe } from "@stripe/stripe-js";
import { Elements, PaymentElement, useStripe, useElements } from "@stripe/react-stripe-js";
import { useStore } from "../context/AppStore";
import { startCheckout } from "../data/beds24";
import { t } from "../lib/i18n";
import { getConfig } from "../data/platform";

// Collect a card to activate the subscription. Called on the FIRST property
// connect (when the user has no active subscription yet). Uses the clientSecret
// returned by the stripe-checkout Edge Function + Stripe PaymentElement.
// Subsequent property connects don't need this (quantity bump auto-prorates).

const PK = import.meta.env.VITE_STRIPE_PUBLISHABLE_KEY as string | undefined;
const stripePromise = PK ? loadStripe(PK) : null;

function PayForm({ onDone, onClose }: { onDone: () => void; onClose: () => void }) {
  const stripe = useStripe();
  const elements = useElements();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  async function pay() {
    if (!stripe || !elements) return;
    setErr(null); setBusy(true);
    const { error } = await stripe.confirmPayment({ elements, redirect: "if_required" });
    setBusy(false);
    if (error) { setErr(error.message ?? t("Payment failed.")); return; }
    onDone();
  }

  return (
    <>
      <PaymentElement />
      {err && <div className="note amber" style={{ marginTop: 10 }}>{err}</div>}
      <button className="btn" style={{ marginTop: 14, opacity: busy ? 0.5 : 1 }}
        disabled={busy} onClick={pay}>
        {busy ? t("Processing…") : t("Confirm & pay")}
      </button>
      <button className="btn secondary sm" style={{ marginTop: 8 }} onClick={onClose}>{t("Cancel")}</button>
    </>
  );
}

export default function StripePaymentSheet({
  onDone, onClose,
}: {
  onDone: () => void;   // payment succeeded
  onClose: () => void;
}) {
  const { userId } = useStore();
  const [clientSecret, setClientSecret] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        if (!userId) throw new Error(t("Please sign in first."));
        const { clientSecret } = await startCheckout();
        if (!alive) return;
        if (!clientSecret) throw new Error(t("Could not start payment. Try again."));
        setClientSecret(clientSecret);
      } catch (e) {
        if (alive) setErr((e as Error).message);
      }
    })();
    return () => { alive = false; };
  }, [userId]);

  return (
    <div className="modal__backdrop" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="between" style={{ marginBottom: 8 }}>
          <b style={{ fontSize: 18 }}>{t("Add a payment method")}</b>
          <button className="iconbtn" onClick={onClose} aria-label={t("Close")}><X size={16} /></button>
        </div>
        <p className="sub" style={{ marginTop: 0, fontSize: 12 }}>
          {t("€{price}/mo per connected property. Cancel anytime.", { price: getConfig().propertyPriceEur.toFixed(2) })}
        </p>
        {!PK && <div className="note amber">{t("Payments not configured.")}</div>}
        {err && <div className="note amber">{err}</div>}
        {PK && clientSecret && stripePromise && (
          <Elements stripe={stripePromise} options={{ clientSecret }}>
            <PayForm onDone={onDone} onClose={onClose} />
          </Elements>
        )}
        {PK && !clientSecret && !err && <div className="tiny muted">{t("Loading…")}</div>}
      </div>
    </div>
  );
}
