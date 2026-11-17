import { defineConfig } from "vite-plus";

export default defineConfig({
  server: { port: 5195 },
  build: { outDir: "site", cssTarget: ["chrome123", "edge123", "firefox120", "safari17.5"] },
  test: {
    clearMocks: false,
    environment: "happy-dom",
    css: { include: [/\/aa\.css/] },
    include: ["tests/**/*.test.ts"],
  },
});
