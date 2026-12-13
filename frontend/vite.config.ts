import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig(({ mode }) => ({
  plugins: [react()],
  server: { port: 5173, proxy: { "/api": "http://localhost:8000" } },
  // The preview build is one self-contained page (see scripts/inline_demo.py), so keep it to one script.
  build: mode === "demo"
    ? { chunkSizeWarningLimit: 4000, rollupOptions: { output: { inlineDynamicImports: true } } }
    : {},
}));
