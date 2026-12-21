/// <reference types="vitest/config" />
import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig(({ mode }) => {
  const target = loadEnv(mode, ".", "API_").API_ORIGIN || "http://127.0.0.1:8000";
  return {
    plugins: [react()],
    test: {
      environment: "jsdom",
      globals: true,
      setupFiles: ["./src/test/setup.ts"],
      css: false,
    },
    server: {
      host: "127.0.0.1",
      strictPort: true,
      port: 5173,
      proxy: {
        "/api": { target, ws: true },
        "/media": { target },
      },
    },
  };
});
