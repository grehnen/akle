import { cloudflare } from "@cloudflare/vite-plugin";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";

/** The files `cloudflare.config.ts` shares with the app and the Worker: public constants only. */
const SHARED_WITH_CLOUDFLARE_CONFIG = ["/src/siteUrl.ts", "/src/accounts/loginEmailSender.ts"];

/**
 * The Cloudflare plugin makes the dev server refuse every file the Cloudflare config imports, in
 * case it holds secrets. The app needs these, so they are let through. Dev server only.
 */
const serveSharedConstants = (): Plugin => ({
  name: "akle:serve-shared-constants",
  enforce: "post",
  config(config) {
    const fs = config.server?.fs;
    if (!fs?.deny) return;
    fs.deny = fs.deny.filter(
      (path) => !SHARED_WITH_CLOUDFLARE_CONFIG.some((shared) => path.endsWith(shared)),
    );
  },
});

export default defineConfig({
  plugins: [react(), cloudflare(), serveSharedConstants()],
  // `cf previews deploy` builds PR previews with this set; global stats show there before launch.
  define: {
    "import.meta.env.AKLE_PREVIEW_BUILD": JSON.stringify(
      process.env.CLOUDFLARE_PREVIEW_BUILD === "true",
    ),
  },
  // MapLibre ships a prebuilt bundle with its own web worker; pre-bundling it breaks the worker.
  optimizeDeps: { exclude: ["maplibre-gl"] },
  // MapLibre (~1.1 MB) is code-split and loaded only when the map mounts.
  build: { chunkSizeWarningLimit: 1200 },
  environments: {
    // Only the app's pages: the Worker environment takes its entry from cloudflare.config.ts.
    client: {
      build: {
        // Each page is built for real, so /fri, /resplan, /integritet, /konto with its tabs and /profil
        // never rely on a fallback to index.html.
        rollupOptions: {
          input: [
            "index.html",
            "fri.html",
            "resplan.html",
            "integritet.html",
            "konto.html",
            "konto/vanner.html",
            "konto/installningar.html",
            "profil.html",
          ],
        },
      },
    },
  },
});
