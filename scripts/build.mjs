import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { build } from 'vite-plus'

const root = fileURLToPath(new URL('..', import.meta.url))
const cssTarget = ['chrome123', 'edge123', 'firefox120', 'safari17.5']
const beside = map => ({ name: 'aa-beside', enforce: 'pre', resolveId: id => map[id] ? { id: map[id], external: true } : null })
const lazyIcons = { name: 'aa-lazy-icons', enforce: 'pre', resolveId: id => /generated\/icons-extra(\.js)?$/.test(id) ? { id: './aa-icons-extra.js', external: true } : null }
const lazyFiles = beside({ './components': './aa-components.js', './assist': './aa-assist.js', './drag': './aa-drag.js' })
const shareCore = beside({ './markdown': './aa.js' })
const single = { output: { codeSplitting: false } }
const css = { cssTarget }

const fileBeside = { plugins: [lazyIcons, shareCore], rolldownOptions: single, ...css }
const entries = [
  ['src/index.ts', 'aa.js', { plugins: [lazyIcons, lazyFiles], rolldownOptions: single, ...css }],
  ['src/components.ts', 'aa-components.js', fileBeside],
  ['src/assist.ts', 'aa-assist.js', fileBeside],
  ['src/drag.ts', 'aa-drag.js', fileBeside],
  [createRequire(import.meta.url).resolve('@0001-labs/design-system-1/ds1/2-core/generated/icons-extra'), 'aa-icons-extra.js', { sourcemap: false }],
  ['src/collaboration.ts', 'collaboration.js', { rolldownOptions: { external: ['yjs'] } }],
  ['src/diagram.ts', 'diagram.js', { plugins: [beside({ './diagram-language': './diagram-language.js', './marker': './marker.js' })], ...css }],
  ['src/diagram-language.ts', 'diagram-language.js', {}],
  ['src/marker.ts', 'marker.js', {}],
  ['src/partial-reader.ts', 'partial-reader.js', { rolldownOptions: single }],
  ['src/comments-markdown.ts', 'comments-markdown.js', { rolldownOptions: single }],
  ['src/parse.ts', 'parse.js', { rolldownOptions: single }],
]

const only = process.argv.slice(2)
for (const [entry, file, { plugins = [], ...options }] of entries) {
  if (only.length && !only.includes(file)) continue
  await build({
    root,
    configFile: false,
    plugins,
    build: {
      copyPublicDir: false,
      outDir: 'dist',
      emptyOutDir: false,
      lib: { entry: entry.startsWith('/') ? entry : root + entry, formats: ['es'], fileName: () => file },
      sourcemap: true,
      target: 'es2022',
      ...options,
    },
  })
}
