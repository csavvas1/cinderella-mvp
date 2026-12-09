import React from "react";
import ReactDOM from "react-dom/client";
import { HashRouter } from "react-router-dom";
import App from "./App";
import { AppStoreProvider } from "./context/AppStore";
import { PLATFORM_CONFIG_EVENT, applyCachedPlatformConfig, refreshPlatformConfig } from "./lib/platformConfig";
import { quietReload } from "./lib/boot";
import "./theme.css";

// When a new service worker takes control (a fresh deploy), reload once so the
// installed PWA picks up the update without a manual kill/reopen. This usually
// fires a second after launch, so reloading on the spot restarted the splash
// intro; swap builds the next time the app is backgrounded instead.
function signedOut(): boolean {
  try { return !JSON.parse(localStorage.getItem("cinderella-state-v11") ?? "{}").loggedIn; } catch { return true; }
}

if ("serviceWorker" in navigator) {
  let pending = false;
  navigator.serviceWorker.addEventListener("controllerchange", () => {
    if (pending) return;
    pending = true;
    // signed out: nothing to lose, swap now so a broken login screen can't stick around
    if (document.visibilityState === "hidden" || signedOut()) return quietReload();
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "hidden") quietReload();
    });
  });
  // a PWA resumed from the background never re-navigates, so check for a new deploy on resume
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") {
      navigator.serviceWorker.getRegistration().then((r) => r?.update()).catch(() => {});
    }
  });
}

// iOS home-screen apps can be drawn a status bar short of the screen (873 of 932),
// which leaves the home indicator outside the app; theme.css then drops the bottom inset.
function markShortViewport() {
  const ios = (navigator as { standalone?: boolean }).standalone === true;
  const short = ios && innerWidth === screen.width && screen.height - document.documentElement.clientHeight >= 40;
  document.documentElement.toggleAttribute("data-shortvp", short);
}
markShortViewport();
addEventListener("resize", markShortViewport);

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
// render at once and re-render in place if the admin changed something since;
// on the very first launch we wait briefly so the first screen shows the right prices.
const fresh = refreshPlatformConfig().catch(() => false);
if (applyCachedPlatformConfig()) {
  render();
  fresh.then((changed) => { if (changed) window.dispatchEvent(new Event(PLATFORM_CONFIG_EVENT)); });
} else {
  Promise.race([fresh, new Promise((r) => setTimeout(r, 800))]).then(render);
}
