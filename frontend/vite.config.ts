import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { fileURLToPath, URL } from "node:url";

export default defineConfig({
  plugins: [react()],
  // "@/api/client" -> src/api/client (same alias in tsconfig.json)
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  // Development: run the API on :8000 (either backend, or docker compose); the UI calls it via /api.
  server: { port: 5173, proxy: { "/api": "http://localhost:8000" } },
});
