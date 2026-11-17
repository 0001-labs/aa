import { defineConfig } from "vite-plus";
import { resolve } from "path";
import { lazyFiles, lazyIcons } from "./vite.chunks";


export default defineConfig({
  plugins: [lazyIcons, lazyFiles],
  build: {
    copyPublicDir: false,
    outDir: "dist",
    emptyOutDir: false,
    lib: { entry: resolve(__dirname, "src/index.ts"), formats: ["es"], fileName: () => "aa.js" },
    sourcemap: true,
    rolldownOptions: { output: { codeSplitting: false } },
    target: "es2022",
    cssTarget: ["chrome123", "edge123", "firefox120", "safari17.5"],
  },
});
