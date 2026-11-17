import { defineConfig } from 'vite-plus'
import { resolve } from 'path'
const beside = ['./diagram-language', './marker']
export default defineConfig({
  plugins: [{ name: 'entries-beside', enforce: 'pre' as const, resolveId: (id: string) => beside.includes(id) ? { id: `${id}.js`, external: true } : null }],
  build: {
    copyPublicDir: false,
    outDir: 'dist', emptyOutDir: false,
    lib: { entry: resolve(__dirname, 'src/diagram.ts'), formats: ['es'], fileName: () => 'diagram.js' },
    sourcemap: true, target: 'es2022',
    cssTarget: ['chrome123', 'edge123', 'firefox120', 'safari17.5'],
  },
})
