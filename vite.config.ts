import { cloudflare } from "@cloudflare/vite-plugin";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [react(), cloudflare()],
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
        // Each page is built for real, so /fri, /resplan and /integritet never rely on a fallback
        // to index.html.
        rollupOptions: { input: ["index.html", "fri.html", "resplan.html", "integritet.html"] },
      },
    },
  },
});
