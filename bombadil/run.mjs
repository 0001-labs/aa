import { spawn, spawnSync } from 'node:child_process'
import { createServer } from 'node:http'
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { extname, join, normalize } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'vite-plus'
import { api, cli, words } from './static.mjs'

const root = fileURLToPath(new URL('..', import.meta.url))
const system = join(root, '../../System')
const bombadil = join(system, 'node_modules/.bin/bombadil')
const specs = join(system, 'node_modules/.cache/bombadil/aa')
const site = join(root, 'node_modules/.cache/aa-bombadil', String(process.pid))
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.woff': 'font/woff', '.ttf': 'font/ttf' }

export const RUNS = [
  { name: 'sample', spec: 'explore.ts', query: '?doc=sample' },
  { name: 'sample-phone', spec: 'explore.ts', query: '?doc=sample', width: 390, height: 844 },
  { name: 'sample-dark', spec: 'explore.ts', query: '?doc=sample&dark' },
  { name: 'table', spec: 'explore.ts', query: '?doc=table' },
  { name: 'lists', spec: 'explore.ts', query: '?doc=lists' },
  { name: 'nested', spec: 'explore.ts', query: '?doc=nested' },
  { name: 'pictures', spec: 'explore.ts', query: '?doc=pictures' },
  { name: 'pictures-phone', spec: 'explore.ts', query: '?doc=pictures', width: 390, height: 844 },
  { name: 'marks', spec: 'explore.ts', query: '?doc=marks' },
  { name: 'empty', spec: 'explore.ts', query: '?doc=empty&ai' },
  { name: 'keyboard', spec: 'keyboard.ts', query: '?doc=sample' },
  { name: 'keyboard-phone-dark', spec: 'keyboard.ts', query: '?doc=sample&dark', width: 390, height: 844 },
  { name: 'danish', spec: 'explore.ts', query: '?doc=sample&lang=da&ai' },
  { name: 'regressions', spec: 'regressions.ts', query: '?doc=empty' },
]

async function bundle() {
  await build({
    root, configFile: false, logLevel: 'warn', base: '/',
    build: { outDir: site, emptyOutDir: true, target: 'es2022', cssTarget: ['chrome123', 'safari17.5'], rolldownOptions: { input: join(root, 'bombadil/page.html') } },
  })
}

function serve() {
  const server = createServer((request, response) => {
    if (request.method !== 'GET' && request.method !== 'HEAD') { response.writeHead(204).end(); return }
    const path = normalize(decodeURIComponent((request.url ?? '/').replace(/[?#].*$/, '')))
    const file = [join(site, path), join(site, path, 'index.html')].find(candidate => candidate.startsWith(site) && existsSync(candidate) && statSync(candidate).isFile())
    response.writeHead(file ? 200 : 404, { 'content-type': TYPES[extname(file ?? '.html')] ?? 'application/octet-stream' })
    response.end(file ? readFileSync(file) : 'Not here')
  })
  return new Promise(done => server.listen(0, '127.0.0.1', () => done({ origin: 'http://127.0.0.1:' + server.address().port, close: () => server.close() })))
}

const scripted = spec => /(regressions|replay)\.ts$/.test(spec)

function replaySteps(trace, until, skip) {
  const lines = spawnSync(bombadil, ['trace', trace, '--json'], { encoding: 'utf8', maxBuffer: 1 << 30 }).stdout.split('\n').filter(Boolean)
  const steps = []
  for (const [index, line] of lines.entries()) {
    if (index > until) break
    const action = JSON.parse(line).metadata?.action
    if (!action || skip.has(index)) continue
    const custom = (name, ...args) => steps.push({ Custom: { name, args } })
    if (action.TypeText) steps.push({ TypeText: { text: { Regexp: action.TypeText.text.replace(/[\\|*()[\]{}.+?^$]/g, match => '\\' + match) } } })
    else if (action.PressKey || action.SetViewport) steps.push(action)
    else if (action.Custom) custom(action.Custom.name, ...(action.Custom.arguments ?? action.Custom.args))
    else if (action.Click || action.DoubleClick) custom('click_at', (action.Click ?? action.DoubleClick).point.x, (action.Click ?? action.DoubleClick).point.y)
    else if (action.ScrollDown || action.ScrollUp) custom('scroll_by', (action.ScrollDown ? 1 : -1) * (action.ScrollDown ?? action.ScrollUp).distance)
  }
  return steps
}

function test(start, spec, trace, limit, width, height) {
  const command = ['browser', 'test', start, spec, '--headless', ...(scripted(spec) ? ['--exit-on-violation'] : []), '--time-limit', limit, '--output-path', trace, '--output-path-overwrite', '--width', String(width), '--height', String(height), '--allow-url', start.replace(/^(https?:\/\/[^/]+).*$/, '$1/*')]
  return new Promise(done => {
    const child = spawn(bombadil, command, { cwd: tmpdir(), env: { ...process.env, NO_COLOR: '1' } })
    let output = ''
    child.stdout.on('data', chunk => { output += chunk })
    child.stderr.on('data', chunk => { output += chunk })
    child.on('close', code => done({ code, output }))
  })
}

function violations(output) {
  const found = new Set()
  for (const block of output.split(/^(?=\w+ was violated)/m).slice(1)) {
    const property = block.match(/^(\w+) was violated/)[1]
    const body = block.split(/\n\d+:\d+\.\d+ /)[0]
    const items = [...body.matchAll(/^\s+- "(.*)"$/gm)].map(match => match[1].replace(/\\"/g, '"').replace(/\\\\/g, '\\'))
    if (items.length) for (const item of items) found.add(property + ': ' + item.slice(0, 900))
    else if (![...found].some(seen => seen.startsWith(property + ':'))) found.add(property + ': ' + body.trim().split('\n').slice(1, 14).join('\n').slice(0, 900))
  }
  return [...found]
}

async function main() {
  const args = process.argv.slice(2)
  const value = (flag, fallback) => { const i = args.indexOf(flag); return i >= 0 && args[i + 1] ? args[i + 1] : fallback }
  const limit = value('--time-limit', '1m')
  const chosen = args.filter((arg, i) => !arg.startsWith('--') && !/^--(time-limit|parallel|example-limit|replay|until|skip)$/.test(args[i - 1] ?? ''))
  const examples = args.includes('--examples') ? readdirSync(join(root, 'website/src/lib/examples')).filter(name => name !== 'index.ts').flatMap(name => [...readFileSync(join(root, 'website/src/lib/examples', name), 'utf8').matchAll(/^  ['"]?([A-Za-z0-9-]+)['"]?: \{/gm)].map(match => ({ name: 'example-' + match[1], spec: 'explore.ts', query: '?example=' + match[1], limit: value('--example-limit', '20s') }))) : []
  const replay = value('--replay')
  const queue = replay ? [] : [...(args.includes('--examples-only') ? [] : RUNS), ...examples].filter(run => !chosen.length || chosen.some(part => run.name.includes(part)))
  if (replay) {
    const original = RUNS.find(run => run.name === replay) ?? { name: replay, query: '?example=' + replay.replace(/^example-/, '') }
    queue.push({ ...original, name: 'replay-' + replay, spec: 'replay.ts', replay })
  }
  if (!queue.length) { console.error('No run matches ' + chosen.join(', ') + '. Runs: ' + RUNS.map(run => run.name).join(', ')); process.exit(2) }
  const day = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Tokyo' })
  const traces = join(homedir(), 'Library/Caches/0001/bombadil', day, 'aa')
  mkdirSync(traces, { recursive: true })
  mkdirSync(specs, { recursive: true })
  for (const spec of readdirSync(join(root, 'bombadil')).filter(name => name.endsWith('.ts') && name !== 'page.ts' && name !== 'replay-steps.ts')) copyFileSync(join(root, 'bombadil', spec), join(specs, spec))
  if (replay) {
    const skip = new Set(value('--skip', '').split(',').filter(Boolean).flatMap(part => { const [a, b = a] = part.split('-').map(Number); return Array.from({ length: b - a + 1 }, (_, i) => a + i) }))
    const steps = replaySteps(join(traces, replay + '.trace'), Number(value('--until', 'Infinity')), skip)
    writeFileSync(join(specs, 'replay-steps.ts'), 'import type { ActionTemplate } from "@antithesishq/bombadil/browser";\nexport const STEPS: ActionTemplate[] = ' + JSON.stringify(steps) + ';\n')
    console.log('replaying ' + steps.length + ' step(s) of ' + replay)
  }
  if (!args.includes('--no-build')) await bundle()
  const server = await serve()
  const found = [...words(), ...api(), ...cli()].map(detail => ({ run: 'static', detail }))
  for (const { detail } of found) console.log('static: ' + detail)
  const failed = []
  await Promise.all(Array.from({ length: Math.min(Number(value('--parallel', '4')), queue.length) }, async () => {
    for (let run = queue.shift(); run; run = queue.shift()) {
      const trace = join(traces, run.name + '.trace')
      const go = () => test(server.origin + '/bombadil/page.html' + run.query, join(specs, run.spec), trace, run.limit ?? (scripted(run.spec) ? value('--time-limit', '3m') : limit), run.width ?? 1440, run.height ?? 900)
      let { code, output } = await go()
      if (code !== 0 && code !== 2 && /timed out waiting for response/.test(output)) ({ code, output } = await go())
      writeFileSync(join(traces, run.name + '.log'), output)
      const finished = /regressions_done was violated/.test(output)
      const list = code === 2 ? violations(output).filter(line => !line.startsWith('regressions_done: ') || /\|\|/.test(line) || !finished) : []
      if (scripted(run.spec) && !finished && code !== 2) list.push(run.name + ' did not finish within the time limit')
      if (scripted(run.spec) && finished && list.length === 0) code = 0
      if (code !== 0 && code !== 2) failed.push(run.name)
      found.push(...list.map(detail => ({ run: run.name, detail })))
      console.log(run.name + ': ' + (list.length ? list.length + ' violation(s)' : code === 0 || code === 2 ? 'ok' : 'runner error ' + code + ', see ' + join(traces, run.name + '.log')))
      for (const detail of list) console.log('  ' + detail.replace(/\n/g, '\n  '))
    }
  }))
  server.close()
  rmSync(site, { recursive: true, force: true })
  writeFileSync(join(traces, 'findings.json'), JSON.stringify({ limit, found, failed }, null, 2))
  console.log('\n' + found.length + ' violation(s); ' + failed.length + ' run(s) failed. ' + join(traces, 'findings.json'))
  process.exit(failed.length || found.length ? 1 : 0)
}

await main()
