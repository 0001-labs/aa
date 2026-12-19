// Every module, entry point, export, element, event and command of Aa has an ID in .id.
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'
import { directoryHealth, hardcodedCodes, readDirectory, recordHealth, writeDirectory } from '@0001-labs/id-1'

const NS = 'AA'
const root = fileURLToPath(new URL('..', import.meta.url))
const read = path => readFileSync(join(root, path), 'utf8')
const files = (folder, pattern) => existsSync(join(root, folder)) ? readdirSync(join(root, folder)).filter(name => pattern.test(name)).sort().map(name => folder === '.' ? name : `${folder}/${name}`) : []

const directory = readDirectory(read('.id'))
const pattern = new Map(directory.taxonomies.map(entry => [entry.name, entry.pattern]))
const wanted = []
const want = (key, taxonomy, parent) => wanted.push({ key, pattern: pattern.get(taxonomy), parent })

// Modules: the library, the CLI, the scripts, Bombadil and the playground. A file that is a named module keeps that name.
const NAMED = { plain: 'plain-editor', controls: 'toolbar' }
const library = [...files('src', /^[^.]+\.ts$/), ...files('src/translations', /\.ts$/)]
const sources = [...library, ...files('bin', /\.mjs$/), ...files('scripts', /\.mjs$/), ...files('bombadil', /\.m?ts$|\.mjs$/), ...files('.', /^(playground-.+\.ts|sync\.exports\.mjs)$/)]
const moduleKey = path => path.startsWith('src/') && !path.includes('/', 4) ? NAMED[basename(path, '.ts')] ?? basename(path, '.ts') : path.replace(/\.[^.]+$/, '').replaceAll(/[/.]/g, '-')
for (const path of sources) want(moduleKey(path), 'Module')

// Entry points: what a product imports, each holding the module it builds from.
const manifest = JSON.parse(read('package.json'))
const entries = Object.keys(manifest.exports)
const entryFile = name => `src/${name === '.' ? 'index' : name.slice(2)}.ts`
for (const name of entries) want(manifest.name + name.slice(1), 'Entry', existsSync(join(root, entryFile(name))) ? moduleKey(entryFile(name)) : undefined)

// Custom elements, by the tag each define function registers.
const tags = new Map(library.flatMap(path => {
  const source = read(path)
  return [...source.matchAll(/customElements\.define\(\s*(?:'([a-z-]+)'|(\w+))\s*,\s*(?:\w+ === '[a-z-]+' \? )?(\w+)/g)]
    .map(match => [match[3], match[1] ?? source.match(new RegExp(`\\b${match[2]} = '([a-z-]+)'`))?.[1]])
}))

// The public API: what the entry points export, held by the module that declares it.
const config = ts.parseJsonConfigFileContent(ts.readConfigFile(join(root, 'tsconfig.json'), ts.sys.readFile).config, ts.sys, root)
const program = ts.createProgram(entries.map(entryFile).filter(path => existsSync(join(root, path))).map(path => join(root, path)), config.options)
const checker = program.getTypeChecker()
const seen = new Set()
for (const name of entries) {
  const file = program.getSourceFile(join(root, entryFile(name)))
  if (!file) continue
  for (const exported of checker.getExportsOfModule(checker.getSymbolAtLocation(file))) {
    const symbol = exported.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(exported) : exported
    const node = symbol.declarations?.[0]
    if (!node || seen.has(node)) continue
    seen.add(node)
    const owner = moduleKey(`src/${basename(node.getSourceFile().fileName)}`)
    const key = exported.getName()
    if (ts.isClassDeclaration(node) && tags.has(symbol.getName())) want(tags.get(symbol.getName()), 'Component', owner)
    else if (ts.isFunctionDeclaration(node) || (ts.isVariableDeclaration(node) && checker.getTypeOfSymbolAtLocation(symbol, node).getCallSignatures().length)) want(key, 'Function', owner)
    else if (ts.isVariableDeclaration(node)) want(key, 'Constant', owner)
    else if (ts.isTypeAliasDeclaration(node) || ts.isInterfaceDeclaration(node) || ts.isClassDeclaration(node)) want(key, 'Type', owner)
    else throw new Error(`${key} in ${owner}: give its kind a taxonomy in scripts/check-id.mjs`)
  }
}

// The events Aa dispatches, held by the module that dispatches them.
for (const path of library) {
  const names = new Set([...read(path).matchAll(/new (?:Custom)?Event(?:<[^>]*>)?\(\s*'(aa-[a-z0-9-]+)'/g)].map(match => match[1]))
  for (const name of names) if (!wanted.some(entry => entry.key === name)) want(name, 'Event', moduleKey(path))
}

// Commands: the aa CLI's, held by bin/aa.mjs, and the package scripts.
const cli = read('bin/aa.mjs')
const commands = [...(cli.match(/const declarations = \{([\s\S]*?)\n\}/)?.[1] ?? '').matchAll(/^\s*'?([a-z ]+)'?:/gm)].map(match => match[1])
for (const name of [...commands, ...(cli.includes("'completion' && args[1] === 'bash'") ? ['completion bash'] : [])]) want(`aa-${name.replaceAll(' ', '-')}`, 'Command', 'bin-aa')
for (const name of Object.keys(manifest.scripts)) want(`run-${name}`, 'Command')

// Compare with .id.
const claims = new Map(directory.allocations.filter(entry => entry.namespace === NS).map(entry => [entry.key, entry.code]))
const problems = [...directoryHealth(directory), ...(directory.unread ?? []).map(line => `Unread line in .id: ${line}`)]
if (read('.id') !== writeDirectory(directory)) problems.push('.id holds five shape lines, then namespaces, taxonomies, IDs and junctions, without blank lines')
const keys = new Set()
for (const { key } of wanted) if (keys.has(key)) problems.push(`Two things want the key ${key}: rename one in scripts/check-id.mjs`); else keys.add(key)
problems.push(...wanted.filter(({ key }) => !claims.has(key)).map(({ key, pattern }) => `Run system id allocate ${NS} ${key} ${pattern}`))
problems.push(...recordHealth(directory, wanted.filter(({ key }) => claims.has(key)).map(({ key, pattern }) => ({ key, code: claims.get(key), namespace: NS, pattern }))))
const junctions = new Set((directory.junctions ?? []).filter(entry => entry.namespace === NS).map(entry => entry.chain.join(' ')))
for (const { key, parent } of wanted) {
  const line = parent && claims.has(key) && claims.has(parent) ? `${claims.get(parent)} ${claims.get(key)}` : undefined
  if (line && !junctions.has(line)) problems.push(`Add the junction line ${NS} ${line} to .id (${parent} holds ${key})`)
}
const code = Object.fromEntries(sources.map(path => [path, read(path)]))
problems.push(...hardcodedCodes(code).map(found => `${found.path}:${found.line} writes ${found.code} into source: read it from .id`))

if (problems.length) {
  console.error(problems.join('\n'))
  process.exit(1)
}
console.log(`.id: ${wanted.length} modules, entry points, exports, elements, events and commands have IDs; healthy.`)
