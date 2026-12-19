import { useStore } from "../context/AppStore";
import Login from "../screens/Login";

export default function GuestGate() {
  const { gateReason, closeGate, guestPick } = useStore();
  if (!gateReason) return null;
  return (
    <div className="modal__backdrop guestgate" role="dialog" aria-modal="true">
      <div className="modal guestgate__sheet">
        <Login initialMode={gateReason === "signin" ? "in" : "up"} onBack={closeGate} pick={gateReason === "book" ? guestPick : null} />
      </div>
    </div>
  );
}
