import { defineConfig } from "vite-plus";
import { resolve } from "path";

export default defineConfig({
  build: {
    copyPublicDir: false,
    outDir: "dist",
    emptyOutDir: false,
    lib: { entry: resolve(__dirname, "src/vendor/ds1/2-core/generated/icons-extra.ts"), formats: ["es"], fileName: () => "aa-icons-extra.js" },
    target: "es2022",
  },
});
