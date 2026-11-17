import { defineConfig } from "vite-plus";
import { resolve } from "path";

export const lazyIcons = {
  name: "aa-lazy-icons",
  enforce: "pre" as const,
  resolveId(id: string) { return id.endsWith("generated/icons-extra") ? { id: "./aa-icons-extra.js", external: true } : null },
};

export const lazyFiles = {
  name: "aa-lazy-files",
  enforce: "pre" as const,
  resolveId(id: string) {
    if (id === "./components") return { id: "./aa-components.js", external: true };
    if (id === "./assist") return { id: "./aa-assist.js", external: true };
    if (id === "./drag") return { id: "./aa-drag.js", external: true };
    return null;
  },
};

const shareCore = {
  name: "aa-share-core",
  enforce: "pre" as const,
  resolveId(id: string) { return id === "./markdown" ? { id: "./aa.js", external: true } : null; },
};

export const fileBeside = (entry: string, name: string) => defineConfig({
  plugins: [lazyIcons, shareCore],
  build: {
    copyPublicDir: false,
    outDir: "dist",
    emptyOutDir: false,
    lib: { entry: resolve(__dirname, entry), formats: ["es"], fileName: () => name },
    sourcemap: true,
    rolldownOptions: { output: { codeSplitting: false } },
    target: "es2022",
    cssTarget: ["chrome123", "edge123", "firefox120", "safari17.5"],
  },
});
