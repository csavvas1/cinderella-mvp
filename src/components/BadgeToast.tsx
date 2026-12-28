import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useLocation } from "react-router-dom";
import { useStore } from "../context/AppStore";
import { badgeDef, type BadgeId } from "../data/levels";
import { t } from "../lib/i18n";
import AchievementsSheet from "./AchievementsSheet";

const SHOW_MS = 3000;

export default function BadgeToast() {
  const { cleanerStats, achievements, markBadgesSeen } = useStore();
  const { pathname } = useLocation();
  const [cur, setCur] = useState<BadgeId | null>(null);
  const [sheet, setSheet] = useState(false);
  const [tick, setTick] = useState(0);

  const head = achievements.filter((a) => !a.seenAt).sort((a, b) => a.earnedAt - b.earnedAt)[0]?.badge ?? null;
  const levelUpDue = !!cleanerStats && cleanerStats.level > cleanerStats.levelSeen;
  const quietPath = pathname.startsWith("/agent/job/") || pathname.startsWith("/confirmed");

  // Sheets and chats are DOM-only state here, so re-check once a second while a badge waits.
  useEffect(() => {
    if (!head || cur || sheet) return;
    const id = setInterval(() => setTick((n) => n + 1), 1000);
    return () => clearInterval(id);
  }, [head, cur, sheet]);

  useEffect(() => {
    if (!head || cur || sheet || levelUpDue || quietPath) return;
    if (document.querySelector(".chatview, .modal__backdrop")) return;
    setCur(head);
  }, [head, cur, sheet, levelUpDue, quietPath, tick]);

  useEffect(() => {
    if (!cur) return;
    const id = setTimeout(() => { markBadgesSeen([cur]); setCur(null); }, SHOW_MS);
    return () => clearTimeout(id);
  }, [cur]);

  const host = document.querySelector(".phone") ?? document.body;
  const d = cur ? badgeDef(cur) : undefined;
  const Icon = d?.icon;
  return createPortal(
    <>
      {d && Icon && (
        <button key={cur} type="button" className="btoast" role="status"
          onClick={() => { markBadgesSeen([cur!]); setCur(null); setSheet(true); }}>
          <span className="bmed sm"><Icon size={16} /></span>
          <span className="btoast__txt">
            <span className="btoast__kick">{t("New badge")}</span>
            <b>{t(d.name)}</b>
            <span className="btoast__desc">{t(d.desc)}</span>
          </span>
        </button>
      )}
      {sheet && <AchievementsSheet onClose={() => setSheet(false)} />}
    </>,
    host,
  );
}
