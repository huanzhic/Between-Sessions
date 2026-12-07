import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  server: {
    fs: { deny: [".env", ".env.*", "*.{crt,pem}", "**/.git/**", "**/.local/**"] },
    proxy: {
      "/api": {
        target: `http://127.0.0.1:${process.env.CONNECTIONS_API_PORT ?? "3000"}`,
        rewrite: (path) => path.replace(/^\/api/, ""),
      },
    },
  },
});
