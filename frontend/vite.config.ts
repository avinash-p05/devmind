import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  // Development: run the API on :8000 (uvicorn or docker compose); the UI calls it via /api.
  server: { port: 5173, proxy: { "/api": "http://localhost:8000" } },
});
