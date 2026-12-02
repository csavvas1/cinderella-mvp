import React from "react";
import ReactDOM from "react-dom/client";
import { HashRouter } from "react-router-dom";
import App from "./App";
import { AppStoreProvider } from "./context/AppStore";
import { applyCachedPlatformConfig, refreshPlatformConfig } from "./lib/platformConfig";
import "./theme.css";

// When a new service worker takes control (a fresh deploy), reload once so the
// installed PWA on the phone picks up the update without a manual kill/reopen.
if ("serviceWorker" in navigator) {
  let reloaded = false;
  navigator.serviceWorker.addEventListener("controllerchange", () => {
    if (reloaded) return;
    reloaded = true;
    window.location.reload();
  });
}

// iOS Safari ignores user-scalable=no; block pinch-zoom on the app shell (the map keeps its own pinch).
const onMap = (t: EventTarget | null) => t instanceof Element && !!t.closest(".leaflet-container");
document.addEventListener("gesturestart", (e) => { if (!onMap(e.target)) e.preventDefault(); }, { passive: false });
document.addEventListener("touchmove", (e) => { if (e.touches.length > 1 && !onMap(e.target)) e.preventDefault(); }, { passive: false });

function render() {
  ReactDOM.createRoot(document.getElementById("root")!).render(
    <React.StrictMode>
      <HashRouter>
        <AppStoreProvider>
          <App />
        </AppStoreProvider>
      </HashRouter>
    </React.StrictMode>
  );
}

// Commission tiers + paid mode come from the admin dashboard. With a cache we
// render at once and reload only if the admin changed something since; on the
// very first launch we wait briefly so the first screen shows the right prices.
const fresh = refreshPlatformConfig().catch(() => false);
if (applyCachedPlatformConfig()) {
  render();
  fresh.then((changed) => { if (changed) window.location.reload(); });
} else {
  Promise.race([fresh, new Promise((r) => setTimeout(r, 2000))]).then(render);
}
