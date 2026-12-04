import { defineConfig } from "vite-plus";

export default defineConfig({
  test: {
    clearMocks: false,
    environment: "happy-dom",
    css: { include: [/\/aa\.css/] },
    server: { deps: { inline: [/@0001-labs\/design-system-1/] } },
    include: ["tests/**/*.test.ts"],
  },
});
