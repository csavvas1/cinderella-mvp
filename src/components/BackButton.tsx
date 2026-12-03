import { useNavigate } from "react-router-dom";
import { t } from "../lib/i18n";

export default function BackButton({ to, label = t("Back"), iconOnly }: { to?: string | number; label?: string; iconOnly?: boolean }) {
  const nav = useNavigate();
  function go() {
    if (typeof to === "string") nav(to);
    else nav(-1);
  }
  if (iconOnly) {
    return (
      <button className="backbtn backbtn--icon" onClick={go} aria-label={label}>
        <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
          <path d="M15 4 L7 12 L15 20" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>
    );
  }
  return (
    <button className="backbtn" onClick={go}>
      <span className="backbtn__ic">
        <svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true">
          <path d="M15 4 L7 12 L15 20" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </span>
      <span>{label}</span>
    </button>
  );
}
