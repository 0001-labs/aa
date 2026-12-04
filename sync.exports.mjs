import ts from 'typescript'

function dependencyRegions(text) {
  if (!text.includes('//#region ')) return text
  const source = ts.createSourceFile('export.js', text, ts.ScriptTarget.Latest, false, ts.ScriptKind.JS)
  const edits = []
  for (const statement of source.statements) {
    for (const range of ts.getLeadingCommentRanges(text, statement.pos) ?? []) {
      if (range.kind !== ts.SyntaxKind.SingleLineCommentTrivia) continue
      const before = text.slice(range.pos, range.end)
      const after = before.replace(/^\/\/#region (?:\.\.\/)+(?:[^\r\n]*?\/)?node_modules\//, '//#region node_modules/').replace(/(node_modules\/\.pnpm\/[^/_]+@[^/_]+)_[^/]+\//, '$1/')
      if (before !== after) edits.push({ ...range, after })
    }
  }
  for (const { pos, end, after } of edits.reverse()) text = text.slice(0, pos) + after + text.slice(end)
  return text
}

const optional = ['collaboration', 'diagram', 'diagram-language', 'marker', 'partial-reader', 'comments-markdown', 'parse']
const script = text => dependencyRegions(text.toString()).replace(/\n?\/\/# sourceMappingURL=\S*\s*$/, '\n').replace(/from\s*["']@0001(?:-labs)?\/aa["']/g, 'from "./aa.js"')
const types = text => text.toString().replace(/from\s*["']@0001(?:-labs)?\/aa["']/g, 'from "./index"')

export default {
  exports: {
    build: {
      owned: true,
      build: ({ run }) => run('vp', ['run', 'build']),
      files({ read, tree, exists, options }) {
        const entries = [...(options.entries ?? [])]
        if (entries.includes('diagram')) for (const part of ['diagram-language', 'marker']) if (!entries.includes(part)) entries.push(part)
        for (const entry of entries) if (!optional.includes(entry)) throw new Error(`Aa has no entry "${entry}"; it has ${optional.join(', ')}`)
        if (!exists('dist/aa.js')) throw new Error('Aa is not built: run vp run build in Aa')
        const files = new Map([
          ['aa.js', script(read('dist/aa.js'))],
          ['aa-icons-extra.js', script(read('dist/aa-icons-extra.js'))],
          ['aa-components.js', script(read('dist/aa-components.js'))],
          ['aa-assist.js', script(read('dist/aa-assist.js'))],
          ['aa-drag.js', script(read('dist/aa-drag.js'))],
          ['aa.css', read('src/aa.css')],
          ['fonts/aa-mono.woff2', read('src/fonts/aa-mono.woff2')],
          ['fonts/inter-arrows.woff2', read('src/fonts/inter-arrows.woff2')],
          ['fonts/LICENSE.md', read('src/fonts/LICENSE.md')],
          ['aa.d.ts', "export * from './index';\n"],
        ])
        for (const [file, content] of tree('src/ds1', { only: /^[^/]+\.css$/ })) files.set(`ds1/${file}`, content)
        for (const entry of entries) files.set(`${entry}.js`, script(read(`dist/${entry}.js`)))
        const skipped = optional.filter(entry => !entries.includes(entry)).map(entry => `${entry}.d.ts`)
        for (const [file, content] of tree('dist', { only: /^[^/]+\.d\.ts$/ })) if (!skipped.includes(file)) files.set(file, types(content))
        if (exists('LICENSE')) files.set('LICENSE', read('LICENSE'))
        return files
      },
    },
  },
}
