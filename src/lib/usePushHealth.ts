import { useEffect, useState } from "react";
import { getPushHealth, refreshPushHealth, subscribePushHealth, type PushHealth } from "./push";

// Live push status for this device. Re-checked on mount, when the app comes back
// to the foreground and on window focus, so turning notifications off in system
// settings is noticed on the next open/resume.
export function usePushHealth(enabled = true): PushHealth {
  const [health, setHealth] = useState<PushHealth>(getPushHealth());
  useEffect(() => {
    if (!enabled) return;
    const off = subscribePushHealth(setHealth);
    void refreshPushHealth();
    const onVis = () => { if (document.visibilityState === "visible") void refreshPushHealth(); };
    const onFocus = () => { void refreshPushHealth(); };
    document.addEventListener("visibilitychange", onVis);
    window.addEventListener("focus", onFocus);
    return () => {
      off();
      document.removeEventListener("visibilitychange", onVis);
      window.removeEventListener("focus", onFocus);
    };
  }, [enabled]);
  return health;
}
