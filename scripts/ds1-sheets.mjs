import { copyFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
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

const uses = /\.ds-(button|input|tabs|menu|avatar|icon|overlay)(?![a-z])/, leaves = /\.ds-(select|checkbox|radio|switch|range|flag|drop|badge|field)|type="file"/
const within = ':where(.aa-controls, .aa-comments, .aa-sheet, .aa-wall, .aa-writer-bar, .aa-writer-foot, .aa-comments-layer, .aa-comments-tray, .aa-avatar)'
const inside = ':where(&, & *)'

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
    const kept = parts(rule.slice(0, open), ',').filter(selector => selector.endsWith('[hidden]') || uses.test(selector) && !leaves.test(selector))
    if (!kept.length) return []
    if (kept[0].startsWith(':where(.ds-icon')) { free.push(`${kept.join(',\n')} ${rule.slice(open)}`); return [] }
    const drawn = kept.map(selector => selector.includes('::') ? selector.replace('::', `${inside}::`) : `${selector}${inside}`)
    return `${drawn.join(',\n')} ${rule.slice(open)}`
  })
  writeFileSync(join(here, 'src/ds1/controls.css'), `${free.join('\n\n')}\n\n${within} {\n${rules.join('\n\n')}\n}\n`)
}

copy(['component-tokens.css', 'context.css', 'overlay.css', 'inter-arrows.css'], join(here, 'src/ds1'), true)
controls()
copy(['one.css', 'prose.css'], join(here, 'public/ds1'), false)
