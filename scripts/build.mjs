import { readFileSync } from 'node:fs'
import { readDirectory } from '@0001-labs/id-1'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { build } from 'vite-plus'

const root = fileURLToPath(new URL('..', import.meta.url))
const directory = readDirectory(readFileSync(root + '.id', 'utf8'))
const toolbar = directory.allocations.find(entry => entry.namespace === 'AA' && entry.key === 'aa-toolbar')
const cssTarget = ['chrome123', 'edge123', 'firefox120', 'safari17.5']
const beside = map => ({ name: 'aa-beside', enforce: 'pre', resolveId: id => map[id] ? { id: map[id], external: true } : null })
const lazyIcons = { name: 'aa-lazy-icons', enforce: 'pre', resolveId: id => /generated\/icons-extra(\.js)?$/.test(id) ? { id: './aa-icons-extra.js', external: true } : null }
const lazyFiles = beside({ './components': './aa-components.js', './correction': './aa-correction.js', './drag': './aa-drag.js', './carry-message': './aa-carry-message.js' })
const shareCore = beside({ './markdown': './aa.js' })
const single = { output: { codeSplitting: false } }
const css = { cssTarget }
const hostPackages = {
  name: 'aa-host-packages', enforce: 'pre',
  resolveId: id => /\/own-language$/.test(id) ? '\0aa-host-language'
    : /^@0001-labs\/(?:design-system-1|drag)\//.test(id) && !/\?(?:raw|inline)$/.test(id) ? { id, external: true } : null,
  load: id => id === '\0aa-host-language' ? '' : null,
}
const shared = (entry, file, plugins) => [entry, 'shared/' + file, { plugins: [hostPackages, ...plugins], rolldownOptions: single, ...css }]

const fileBeside = { plugins: [lazyIcons, shareCore], rolldownOptions: single, ...css }
const entries = [
  ['src/index.ts', 'aa.js', { plugins: [lazyIcons, lazyFiles], rolldownOptions: single, ...css }],
  ['src/components.ts', 'aa-components.js', fileBeside],
  ['src/correction.ts', 'aa-correction.js', fileBeside],
  ['src/drag.ts', 'aa-drag.js', fileBeside],
  ['src/carry-message.ts', 'aa-carry-message.js', fileBeside],
  ['src/comments-view.ts', 'comments-view.js', { plugins: [lazyIcons, lazyFiles], rolldownOptions: single, ...css }],
  [createRequire(import.meta.url).resolve('@0001-labs/design-system-1/ds1/2-core/generated/icons-extra'), 'aa-icons-extra.js', {}],
  ['src/collaboration.ts', 'collaboration.js', { rolldownOptions: { external: ['yjs'] } }],
  ['src/diagram.ts', 'diagram.js', { plugins: [beside({ './diagram-language': './diagram-language.js', './diagram-tools': './aa-diagram-tools.js', './marker': './marker.js' })], ...css }],
  ['src/diagram-tools.ts', 'aa-diagram-tools.js', { plugins: [lazyIcons], rolldownOptions: single, ...css }],
  ['src/diagram-language.ts', 'diagram-language.js', {}],
  ['src/diagram-language.ts', 'diagram-language.script.js', { script: 'AaDiagramLanguage' }],
  ['src/marker.ts', 'marker.js', {}],
  ['src/partial-reader.ts', 'partial-reader.js', { plugins: [lazyIcons], rolldownOptions: single }],
  shared('src/index.ts', 'aa.js', [lazyFiles]),
  shared('src/components.ts', 'aa-components.js', [shareCore]),
  shared('src/correction.ts', 'aa-correction.js', [shareCore]),
  shared('src/drag.ts', 'aa-drag.js', [shareCore]),
  shared('src/carry-message.ts', 'aa-carry-message.js', []),
  shared('src/comments-view.ts', 'comments-view.js', [lazyFiles]),
  shared('src/diagram.ts', 'diagram.js', [beside({ './diagram-language': '../diagram-language.js', './diagram-tools': './aa-diagram-tools.js', './marker': '../marker.js' })]),
  shared('src/diagram-tools.ts', 'aa-diagram-tools.js', []),
  shared('src/partial-reader.ts', 'partial-reader.js', []),
  ['src/comments-markdown.ts', 'comments-markdown.js', { rolldownOptions: single }],
  ['src/parse.ts', 'parse.js', { rolldownOptions: single }],
]

const only = process.argv.slice(2)
for (const [entry, file, { plugins = [], script, ...options }] of entries) {
  if (only.length && !only.includes(file)) continue
  await build({
    root,
    configFile: false,
    define: { __AA_TOOLBAR_ID__: JSON.stringify(`AA ${toolbar.code}`) },
    plugins,
    build: {
      copyPublicDir: false,
      outDir: 'dist',
      emptyOutDir: false,
      lib: { entry: entry.startsWith('/') ? entry : root + entry, ...(script ? { name: script, formats: ['iife'] } : { formats: ['es'] }), fileName: () => file },
      target: 'es2022',
      ...options,
    },
  })
}
