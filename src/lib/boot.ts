// Set when the app reloaded itself in the background to pick up a new deploy.
// The user didn't open the app, so that load skips the cold-open intro.
const KEY = "cind-quiet-reload";

function readQuiet(): boolean {
  try {
    const q = sessionStorage.getItem(KEY) === "1";
    sessionStorage.removeItem(KEY);
    return q;
  } catch {
    return false;
  }
}

export const quietBoot = readQuiet();

export function quietReload(): void {
  try { sessionStorage.setItem(KEY, "1"); } catch { /* reload anyway */ }
  window.location.reload();
}
