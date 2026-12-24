import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// The page calls /api on its own origin and Vite forwards it to the chat
// server, so the server needs no CORS rules.
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      "/api": {
        target: process.env.CHAT_URL || "http://127.0.0.1:3000",
        rewrite: (path) => path.replace(/^\/api/, ""),
      },
    },
  },
});
