import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { VitePWA } from "vite-plugin-pwa";

export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      registerType: "autoUpdate",
      // Custom service worker (injectManifest) so we can add Web Push handlers
      // (push + notificationclick) alongside the workbox precache.
      strategies: "injectManifest",
      srcDir: "src",
      filename: "sw.ts",
      // injectManifest does NOT auto-inject the registration script — without
      // this the SW never registers and navigator.serviceWorker.ready hangs,
      // so the push toggle does nothing.
      injectRegister: "auto",
      injectManifest: {
        globPatterns: ["**/*.{js,css,html,png,svg,ico,webmanifest}"],
        // Rive runtime loads on demand; the SVG mascot covers offline.
        globIgnores: ["mascot/**"],
      },
      // enable the SW in `vite dev` so push can be tested on the desktop dev
      // server (default is prod-build only).
      devOptions: { enabled: true, type: "module" },
      includeAssets: ["favicon.png", "apple-touch-icon.png"],
      manifest: {
        name: "Σιντερέλλα",
        short_name: "Σιντερέλλα",
        description: "Find a trusted cleaner in a few taps. Or earn as one.",
        theme_color: "#f6f4ef",
        background_color: "#073a3b",
        display: "standalone",
        orientation: "portrait",
        scope: "/",
        start_url: "/",
        icons: [
          { src: "pwa-192.png", sizes: "192x192", type: "image/png" },
          { src: "pwa-512.png", sizes: "512x512", type: "image/png" },
          { src: "pwa-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
        ],
      },
    }),
  ],
  server: { host: true },
});
