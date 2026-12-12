import { spawnSync } from 'node:child_process'
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))

export function words() {
  const problems = []
  const used = new Map()
  for (const name of readdirSync(join(root, 'src')).filter(name => name.endsWith('.ts'))) {
    for (const match of readFileSync(join(root, 'src', name), 'utf8').matchAll(/\bword\(\s*(['"`])((?:\\.|(?!\1).)*)\1\s*[,)]/g)) if (!match[2].includes('${')) used.set(match[2], name)
  }
  for (const table of readdirSync(join(root, 'src/translations'))) {
    const keys = new Set([...readFileSync(join(root, 'src/translations', table), 'utf8').matchAll(/^\s*(['"`])((?:\\.|(?!\1).)*)\1\s*:/gm)].map(match => match[2]))
    for (const [key, name] of used) if (!keys.has(key)) problems.push(`words: "${key}" (src/${name}) has no entry in src/translations/${table}`)
  }
  return problems
}

export function api() {
  const problems = []
  const read = name => readFileSync(join(root, 'src', name), 'utf8')
  const index = read('index.ts')
  const named = new Set([...index.matchAll(/\b([A-Za-z_][A-Za-z0-9_]*)\b(?=\s*[,}])/g)].map(match => match[1]))
  const defined = new Map()
  for (const name of readdirSync(join(root, 'src')).filter(name => name.endsWith('.ts'))) {
    for (const match of read(name).matchAll(/^export (?:type|interface|class) ([A-Z][A-Za-z0-9]*)/gm)) defined.set(match[1], name)
  }
  for (const shape of [...named].filter(name => defined.has(name))) {
    const source = read(defined.get(shape))
    const start = source.search(new RegExp('^export (?:type ' + shape + '(?:<[^=]*>)? = \\{|interface ' + shape + '\\b[^{]*\\{)', 'm'))
    if (start < 0) continue
    const line = source.slice(start, source.indexOf('\n', start))
    const body = line.split('{').length === line.split('}').length ? line : source.slice(start, source.indexOf('\n}', start))
    for (const [, type] of body.replace(/\/\/.*$/gm, '').replace(/'[^']*'/g, '').matchAll(/\b([A-Z][A-Za-z0-9]*)\b/g)) {
      if (defined.has(type) && !named.has(type)) problems.push(`api: ${shape} uses ${type} (src/${defined.get(type)}), which src/index.ts does not export`)
    }
  }
  return [...new Set(problems)]
}

export function cli() {
  const folder = mkdtempSync(join(tmpdir(), 'aa-cli-'))
  const file = join(folder, 'a.md')
  writeFileSync(file, 'Hello world.\n\nSecond paragraph.\n')
  const version = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).version
  const cases = [
    [[], 0, /^aa comments list FILE/],
    [['--version'], 0, new RegExp('^' + version.replace(/\./g, '\\.') + '\\n$')],
    [['comments'], 2, /^aa: Name a comments command\. Use list, add/],
    [['frob', file], 2, /^aa: Unknown command frob\. Use comments or export/],
    [['comments', 'list', join(folder, 'missing.md')], 1, /^aa: No file at .*missing\.md\.\n$/],
    [['comments', 'list', file], 0, /^No comments\.\n$/],
    [['comments', 'add', file, '--author', 'Jo4712', '--from', 'x', '--to', '5', '--body', 'hi'], 2, /^aa: --from and --to take whole numbers\.\n$/],
    [['comments', 'add', file, '--author', 'Jo4712', '--from', '10', '--to', '2', '--body', 'hi'], 2, /^aa: A comment range must end after it starts \(from 10, to 2\)\.\n$/],
    [['comments', 'add', file, '--author', 'Jo4712', '--from', '0', '--to', '500', '--body', 'hi'], 2, /^aa: A comment range ends past the Markdown \(to 500, length \d+\)\.\n$/],
    [['comments', 'add', file, '--author', 'Jo4712', '--from', '0', '--to', '5', '--body', 'hi'], 0, /^add: /],
    [['comments', 'list', file], 0, /open {2}"Hello"/],
  ]
  const problems = []
  for (const [args, status, output] of cases) {
    const run = spawnSync(process.execPath, [join(root, 'bin/aa.mjs'), ...args], { encoding: 'utf8', env: { ...process.env, AA_AUTHOR: '' } })
    const said = run.stdout + run.stderr
    if (run.status !== status || !output.test(said)) problems.push(`cli: aa ${args.join(' ').replaceAll(folder, '…')} gave ${run.status} ${JSON.stringify(said.replaceAll(folder, '…').slice(0, 200))}, expected ${status} ${output}`)
  }
  rmSync(folder, { recursive: true, force: true })
  return problems
}

if (import.meta.main) {
  const problems = [...words(), ...api(), ...cli()]
  for (const problem of problems) console.log(problem)
  console.log(problems.length ? problems.length + ' static problem(s)' : 'static checks: ok')
  process.exit(problems.length ? 1 : 0)
}
