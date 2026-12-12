import { copyFileSync, mkdirSync, readFileSync, rmSync } from 'node:fs'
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
    copyFileSync(file, target)
    if (!file.endsWith('.css')) return
    const text = readFileSync(file, 'utf8')
    for (const [, next] of text.matchAll(/@import\s+["'](\.\/[^"']+\.css)["']/g)) take(join(dirname(file), next))
    if (!flat) for (const [, next] of text.matchAll(/url\(\s*["']?(\.\/[^"')]+)["']?\s*\)/g)) take(join(dirname(file), next))
  }
  for (const entry of entries) take(join(root, entry))
}

copy(['context.css', 'overlay.css', 'inter-arrows.css'], join(here, 'src/ds1'), true)
copy(['one.css', 'prose.css'], join(here, 'public/ds1'), false)
