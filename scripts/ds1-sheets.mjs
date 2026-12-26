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

function tokens() {
  const path = join(here, 'src/ds1/component-tokens.css')
  const sheets = ['aa.css', 'ds1/controls.css', 'ds1/context.css', 'ds1/overlay.css', 'ds1/component-metrics.css', 'ds1/component-appearance.css'].map(name => readFileSync(join(here, 'src', name), 'utf8'))
  const names = text => [...text.matchAll(/--ds-[\w-]+/g)].map(([name]) => name)
  const text = readFileSync(path, 'utf8').replace(/^@import "\.\/(inter-arrows|component-metrics)\.css";\n/gm, '')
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

copy(['component-tokens.css', 'context.css', 'overlay.css', 'inter-arrows.css'], join(here, 'src/ds1'), true)
controls()
tokens()
copy(['one.css', 'prose.css'], join(here, 'public/ds1'), false)
