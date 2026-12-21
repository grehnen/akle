// PROTOTYPE (join card layout): the app without the Worker, enough for the throwaway page.
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [react()],
  define: { "import.meta.env.AKLE_PREVIEW_BUILD": "false" },
  optimizeDeps: { exclude: ["maplibre-gl"] },
});
