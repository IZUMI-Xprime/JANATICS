import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

const BACKEND = "http://127.0.0.1:8000";

export default defineConfig({
  plugins: [react()],
  server: {
    host: "0.0.0.0",
    port: 5173,
    proxy: {
      "/ws": { target: "ws://127.0.0.1:8000", ws: true },
      "/cmd": BACKEND,
      "/manual": BACKEND,
      "/recipes": BACKEND,
      "/config": BACKEND,
      "/logs": BACKEND,
      "/alarms": BACKEND,
      "/production": BACKEND,
      "/vision": BACKEND,
      "/diagnostics": BACKEND,
      "/auth": BACKEND,
      "/health": BACKEND,
      "/img": BACKEND,
      "/sim": BACKEND,
    },
  },
  build: {
    outDir: "dist",
    assetsInlineLimit: 0,
    chunkSizeWarningLimit: 900,
  },
});
