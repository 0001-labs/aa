import { copyFileSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'

const require = createRequire(import.meta.url)
const root = dirname(require.resolve('@0001-labs/design-system-1/ds1/1-root/one.css'))
const here = fileURLToPath(new URL('..', import.meta.url))

function copy(entries, to, flat) {
  rmSync(to, { recursive: true, force: true })
  const seen = new Set()
  const take = file => {
    if (seen.has(file)) return
    seen.add(file)
    const target = join(to, flat ? file.slice(file.lastIndexOf('/') + 1) : relative(root, file))
    mkdirSync(dirname(target), { recursive: true })
    if (!file.endsWith('.css')) return copyFileSync(file, target)
    const text = readFileSync(file, 'utf8')
    const inline = flat && file.endsWith('/inter-arrows.css') && text.includes('data:font/woff2;')
    writeFileSync(target, inline ? text.replace(/,\s*url\(["']\.\/fonts\/Inter-Arrows\.woff2[^"']*["']\)\s*format\(["']woff2["']\)/, '') : text)
    for (const [, next] of text.matchAll(/@import\s+["'](\.\/[^"']+\.css)["']/g)) take(join(dirname(file), next))
    if (!flat) for (const [, next] of text.matchAll(/url\(\s*["']?(\.\/[^"')]+)["']?\s*\)/g)) take(join(dirname(file), next.split(/[?#]/, 1)[0]))
  }
  for (const entry of entries) take(join(root, entry))
}

const source = readdirSync(join(here, 'src')).filter(name => name.endsWith('.ts')).map(name => readFileSync(join(here, 'src', name), 'utf8')).join('\n')
const worn = name => new RegExp(`(?<![\\w-])${name}(?![\\w-])`).test(source)
const camel = name => name.replace(/-(\w)/g, (_, letter) => letter.toUpperCase())
const drawn = selector => !/(^|[\s>(])ds-|^a\./.test(selector)
  && [...selector.matchAll(/\.(ds-[\w-]+)/g)].every(([, name]) => worn(name))
  && [...selector.matchAll(/\[data-([\w-]+)(?:="([^"]*)")?/g)].every(([, name, value]) => [`dataset.${camel(name)} = '`, `data-${name}', '`].some(set => source.includes(value ? `${set}${value}'` : set.slice(0, -4))))
const narrowed = selector => selector.replace(/:is\(((?:[^()]|\((?:[^()]|\([^()]*\))*\))*)\)/g, (_, list) => {
  const kept = parts(list, ',').filter(drawn)
  return kept.length ? `:is(${kept.join(', ')})` : '.ds-unused'
})
const uses = /\.ds-(button|input|tabs|menu|avatar|icon|overlay)(?![a-z])/, leaves = /\.ds-(select|checkbox|radio|switch|range|flag|drop|badge|field)|type="file"/
const inside = ':where(.aa-ui, .aa-ui *)'

function parts(text, mark) {
  const found = ['']
  let depth = 0
  for (const letter of text) {
    depth += Number(letter === '(' || letter === '{') - Number(letter === ')' || letter === '}')
    if (letter !== ',' || mark !== ',' || depth) found[found.length - 1] += letter
    if (letter === mark && !depth) found.push('')
  }
  return found.map(part => part.trim()).filter(Boolean)
}

function controls() {
  const free = []
  const rules = parts(readFileSync(join(root, 'native-controls.css'), 'utf8').replace(/^@import[^;]*;/gm, ''), '}').flatMap(rule => {
    if (rule.startsWith('@')) return []
    const open = rule.indexOf('{')
    const kept = parts(rule.slice(0, open), ',').filter(selector => selector.endsWith('[hidden]') || uses.test(selector) && !leaves.test(selector)).map(narrowed).filter(drawn)
    if (!kept.length) return []
    if (kept[0].startsWith(':where(.ds-icon')) { free.push(`${kept.join(',\n')} ${rule.slice(open)}`); return [] }
    const placed = kept.map(selector => selector.includes('::') ? selector.replace('::', `${inside}::`) : `${selector}${inside}`)
    return `${placed.join(',\n')} ${rule.slice(open)}`
  })
  writeFileSync(join(here, 'src/ds1/controls.css'), `${free.join('\n\n')}\n\n${rules.join('\n\n')}\n`)
}

const text = {
  ':where(.aa, aa-editor)': [['.ds-text, [data-ds-text]'], { 'font-family': '--aa-typeface', 'font-feature-settings': '--aa-font-features', 'font-size': '--aa-size', 'font-weight': '--aa-weight', 'line-height': '--aa-line', 'letter-spacing': '--aa-letterspacing' }],
  '.aa-b': [[':where(strong, b, th)'], { 'font-family': '--aa-typeface-bold', 'font-weight': '--aa-weight-bold' }],
  '.aa-c': [[':where(code, kbd, samp, pre)', ':where(:not(pre) > code, kbd, samp)'], { 'font-family': '--aa-typeface-mono', 'font-size': '--aa-code-size', 'line-height': '--aa-line', background: '--aa-code-fill' }],
  'a.aa-link': [[':where(a)']],
  '.aa-block[data-kind="heading"]': [[':where(h1, h2, h3, h4, h5, h6)'], { 'font-family': '--aa-typeface-heading', 'font-size': '--aa-size', 'font-weight': '--aa-weight-heading', 'line-height': '--aa-line', 'letter-spacing': '--aa-letterspacing' }],
  '.aa-block[data-kind="heading"][data-level="1"]': [[':where(h1)'], { 'font-size': '--aa-h1' }],
  '.aa-block[data-kind="heading"][data-level="2"]': [[':where(h2)'], { 'font-size': '--aa-h2' }],
  '.aa-block[data-kind="heading"][data-level="3"]': [[':where(h3)'], { 'font-size': '--aa-h3' }],
  '.aa-block[data-kind="bullet"]': [[':where(ul, ol)'], { 'padding-left': '--aa-indent' }],
  '.aa-block[data-kind="quote"]': [[':where(blockquote)'], { '--ds-text-color-muted': '--aa-quote-rule' }],
  '.aa-block[data-kind="code"]': [[':where(code, kbd, samp, pre)', ':where(pre)'], { 'font-family': '--aa-typeface-mono', 'font-size': '--aa-code-size', 'line-height': '--aa-line', background: '--aa-code-paper' }],
  '.aa-block[data-kind="code"] .aa-c': [[':where(pre > code)']],
  '.aa-block[data-kind="table"]': [[':where(table)'], { '--ds-border-color': '--aa-table-rule' }],
  '.aa-table-cell': [[':where(th, td)'], { '--ds-border-color': '--aa-table-rule' }],
  '.aa-table-cell:last-child': [[':where(th, td):where(:last-child)'], { '--ds-border-color': '--aa-table-rule' }],
  '.aa-table-row:nth-last-child(2) .aa-table-cell': [[':where(tr:last-child > :is(th, td))'], { '--ds-border-color': '--aa-table-rule' }],
  '.aa-table-row:nth-last-child(2) .aa-table-cell:last-child': [[':where(tr:last-child > :is(th, td):last-child)']],
  '.aa-table-cell .aa-c': [[':where(th, td) :where(code, kbd, samp)']],
}

function writeText() {
  const values = new Map()
  for (const name of ['component-tokens.css', 'component-metrics.css']) for (const [, token, value] of readFileSync(join(root, name), 'utf8').matchAll(/(--ds-[\w-]+):([^;]+);/g)) if (!values.has(token)) values.set(token, value.trim().replace(/\s+/g, ' '))
  const filled = value => value.replace(/var\((--ds-[\w-]+)\)/g, (whole, name) => values.has(name) ? `var(${name}, ${filled(values.get(name))})` : whole)
  const rules = new Map()
  for (const rule of parts(readFileSync(join(root, 'text.css'), 'utf8').replace(/^@import[^;]*;/gm, ''), '}')) {
    const open = rule.indexOf('{')
    rules.set(rule.slice(0, open).trim().replace(/\s+/g, ' ').replace(/^\[data-ds-text\] /, '').replace(/:not\(:where\(\[data-ds-not-text\] \*\)\)$/, ''), [...rule.slice(open).matchAll(/([\w-]+):\s*([^;]+);/g)])
  }
  const written = Object.entries(text).map(([selector, [from, own = {}]]) => {
    const kept = new Map()
    for (const source of from) {
      if (!rules.has(source)) throw new Error(`Design system 1's text.css no longer has "${source}": name the rule that draws ${selector} in scripts/ds1-sheets.mjs`)
      for (const [, property, value] of rules.get(source)) {
        if (!/^(font|line-height|letter-spacing|padding|border-radius|box-shadow|background|text-decoration|text-underline)/.test(property)) continue
        const name = property.replace('-inline-start', '-left')
        let drawn = value
        for (const [token, mine] of Object.entries(own)) if (token.startsWith('--')) drawn = drawn.replaceAll(`var(${token})`, `var(${mine}, var(${token}))`)
        drawn = filled(drawn.replaceAll('var(--ds-unit)', 'var(--aa-unit)').replaceAll('var(--ds-sf, 1)', 'var(--aa-sf)').replaceAll('var(--ds-border-color)', 'var(--aa-rule-color)'))
        const face = property === 'font-family' && drawn.indexOf(', ') + 2
        kept.set(name, face ? `${drawn.slice(0, face)}var(${own[name]}, ${drawn.slice(face)}), ${drawn.includes('mono') ? 'ui-monospace, monospace' : 'system-ui, sans-serif'}` : own[name] ? `var(${own[name]}, ${drawn})` : drawn)
      }
    }
    return `${selector} {\n${[...kept].map(([name, value]) => `  ${name}: ${value};\n`).join('')}}`
  })
  writeFileSync(join(here, 'src/ds1/text.css'), `${written.join('\n\n')}\n`)
}

function mono() {
  const face = parts(readFileSync(join(root, 'fonts.css'), 'utf8').replace(/^@import[^;]*;/gm, ''), '}').find(rule => rule.includes('Iosevka-Regular-latin'))
  if (!face) throw new Error('Design system 1 no longer ships Iosevka-Regular-latin: name its code font in scripts/ds1-sheets.mjs')
  writeFileSync(join(here, 'src/ds1/mono.css'), `${face}\n`)
  mkdirSync(join(here, 'src/ds1/fonts'), { recursive: true })
  for (const name of ['Iosevka-Regular-latin.woff2', 'Iosevka-LICENSE.md', 'Inter-LICENSE.md']) copyFileSync(join(root, 'fonts', name), join(here, 'src/ds1/fonts', name))
}

function tokens() {
  const path = join(here, 'src/ds1/component-tokens.css')
  const sheets = ['aa.css', 'ds1/text.css', 'ds1/controls.css', 'ds1/ds-overlay.css', 'ds1/overlay.css', 'ds1/component-metrics.css', 'ds1/component-appearance.css'].map(name => readFileSync(join(here, 'src', name), 'utf8'))
  for (const name of ['../2-core/styles/ds-button-host.css', '../2-core/styles/ds-button.css', '../3-unit/styles/ds-menu.css']) sheets.push(readFileSync(join(root, name), 'utf8'))
  const names = text => [...text.matchAll(/--ds-[\w-]+/g)].map(([name]) => name)
  const text = readFileSync(path, 'utf8').replace(/^@import "\.\/inter-arrows\.css";\n/gm, '')
  const declared = /[ \t]*(--ds-[\w-]+):([^;]+);\n/g
  const values = Map.groupBy([...text.matchAll(declared)], ([, name]) => name)
  const needed = new Set(), queue = names([...sheets, source].join('\n'))
  while (queue.length) {
    const name = queue.pop()
    if (needed.has(name)) continue
    needed.add(name)
    for (const [, , value] of values.get(name) ?? []) queue.push(...names(value))
  }
  writeFileSync(path, text.replace(declared, (line, name) => needed.has(name) ? line : ''))
}

copy(['component-tokens.css', '../4-page/styles/ds-overlay.css', 'overlay.css', 'inter-arrows.css'], join(here, 'src/ds1'), true)
controls()
writeText()
mono()
tokens()
copy(['one.css'], join(here, 'public/ds1'), false)
