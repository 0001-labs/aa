import { DIAGRAM_BOX_WIDTH, DIAGRAM_COLORS, DIAGRAM_MAX_WIDTH, DIAGRAM_POST_IT_SIZE, diagramBoxWidth, type Diagram, type DiagramColor, type DiagramGroup } from './diagram-language'

export type DiagramTarget = { group: number; box?: number } | { join: number }

const PLACE = /[ \t]+@[ \t]*(\d{1,3})(?:[ \t]*,[ \t]*|[ \t]+)(\d{1,3})(?=[ \t]|$)/
const WIDTH = /[ \t]+[wh](\d{1,2})(?=[ \t]|$)/gi
const BOX_COLOR = new RegExp(`^(.*\\S)[ \\t]+(${DIAGRAM_COLORS.join('|')})$`, 'i')
const JOIN_SPLIT = /[ \t]+(<->|->|<-|--)[ \t]+/
const JOIN = /[ \t]+(?:<->|->|<-|--)[ \t]+/
const BOX_LINE = /^(\s*(?:[-*+][ \t]+)?)(.*)$/

const key = (name: string) => name.trim().toLowerCase()
const lines = (source: string) => source.replace(/\r\n?/g, '\n').split('\n')

function names(diagram: Diagram): Set<string> {
  const all = new Set<string>()
  for (const group of diagram.groups) {
    if (group.name) all.add(key(group.name))
    for (const box of group.boxes) all.add(key(box.text))
  }
  return all
}

export function freeName(diagram: Diagram, base: string): string {
  const taken = names(diagram)
  if (!taken.has(key(base))) return base
  for (let count = 2; ; count++) if (!taken.has(key(`${base} ${count}`))) return `${base} ${count}`
}

export function referenceOf(diagram: Diagram, target: DiagramTarget): string | undefined {
  if ('join' in target) return undefined
  const group = diagram.groups[target.group]
  if (!group) return undefined
  if (target.box === undefined || group.kind === 'box') return group.name ?? group.boxes[0]?.text
  const box = group.boxes[target.box]
  if (!box) return undefined
  const twice = diagram.groups.flatMap(other => [other.name, ...other.boxes.map(each => each.text)]).filter(name => name !== undefined && key(name) === key(box.text)).length > 1
  return twice && group.name ? `${group.name}.${box.text}` : box.text
}

function isJoin(raw: string): boolean {
  return !/^\s/.test(raw) && !/^[-*+][ \t]/.test(raw) && !raw.trim().startsWith('//') && JOIN.test(raw.trim())
}

type Pair = { from: string; op: string; to: string }

function pairsOf(raw: string): Pair[] {
  const parts = raw.trim().split(JOIN_SPLIT)
  const pairs: Pair[] = []
  for (let at = 0; at + 2 < parts.length; at += 2) pairs.push({ from: parts[at].trim(), op: parts[at + 1], to: parts[at + 2].trim() })
  return pairs
}

function writePairs(pairs: Pair[]): string[] {
  const out: string[] = []
  let chain = ''
  let last: string | undefined
  for (const pair of pairs) {
    if (chain && last !== undefined && key(last) === key(pair.from)) chain += ` ${pair.op} ${pair.to}`
    else {
      if (chain) out.push(chain)
      chain = `${pair.from} ${pair.op} ${pair.to}`
    }
    last = pair.to
  }
  if (chain) out.push(chain)
  return out
}

function reaches(name: string, gone: Set<string>): boolean {
  const said = key(name)
  if (gone.has(said)) return true
  const dot = said.indexOf('.')
  return dot > 0 && (gone.has(said.slice(0, dot)) || gone.has(said))
}

function dropJoins(all: string[], gone: Set<string>): string[] {
  return all.flatMap(raw => {
    if (!isJoin(raw)) return [raw]
    const pairs = pairsOf(raw)
    const kept = pairs.filter(pair => !reaches(pair.from, gone) && !reaches(pair.to, gone))
    return kept.length === pairs.length ? [raw] : writePairs(kept)
  })
}

function header(raw: string, group: DiagramGroup, change: { name?: string; x?: number; y?: number; w?: number; color?: DiagramColor | null }): string {
  if (group.kind === 'month' || group.kind === 'grid' || group.kind === 'chart') {
    if (change.x === undefined || change.y === undefined) return raw
    const place = ` @ ${change.x} ${change.y}`
    return PLACE.test(` ${raw}`) ? ` ${raw}`.replace(PLACE, place).slice(1) : `${raw.trimEnd()}${place}`
  }
  const unwritten = group.kind === 'post-it' ? DIAGRAM_POST_IT_SIZE : DIAGRAM_BOX_WIDTH
  const sizes = change.w === undefined ? (raw.match(WIDTH) ?? []).join('') : change.w === unwritten ? '' : ` w${change.w}`
  const name = change.name ?? (group.kind === 'box' ? group.boxes[0]?.text : group.name) ?? ''
  const word = group.kind === 'box' ? `[${name}]` : group.kind === 'post-it' ? `{${name}}` : name
  const x = change.x ?? group.x, y = change.y ?? group.y
  const placed = change.x !== undefined || group.placed
  const color = change.color === null ? undefined : change.color ?? group.color
  return `${word}${placed ? ` @ ${x} ${y}` : ''}${sizes}${color ? ` ${color}` : ''}`.trim()
}

function boxLine(raw: string, change: { name?: string; color?: DiagramColor | null }): string {
  const [, lead = '', said = ''] = BOX_LINE.exec(raw) ?? []
  const tinted = BOX_COLOR.exec(said.trim())
  const text = change.name ?? (tinted ? tinted[1] : said.trim())
  const color = change.color === null ? undefined : change.color ?? (tinted ? tinted[2].toLowerCase() : undefined)
  return `${lead}${text}${color ? ` ${color}` : ''}`
}

export function moveGroup(source: string, diagram: Diagram, index: number, x: number, y: number): string {
  const group = diagram.groups[index]
  if (!group) return source
  const all = lines(source)
  all[group.line - 1] = header(all[group.line - 1], group, { x: Math.max(0, Math.round(x)), y: Math.max(0, Math.round(y)) })
  return all.join('\n')
}

export function resizeGroup(source: string, diagram: Diagram, index: number, w: number): string {
  const group = diagram.groups[index]
  if (!group || (group.kind !== 'box' && group.kind !== 'stack' && group.kind !== 'post-it')) return source
  const size = group.kind === 'post-it'
    ? Math.max(DIAGRAM_BOX_WIDTH, Math.min(DIAGRAM_MAX_WIDTH, Math.round(w / DIAGRAM_BOX_WIDTH) * DIAGRAM_BOX_WIDTH))
    : diagramBoxWidth(Math.round(w / DIAGRAM_BOX_WIDTH) * DIAGRAM_BOX_WIDTH)
  if (size === group.w) return source
  const all = lines(source)
  all[group.line - 1] = header(all[group.line - 1], group, { w: size })
  return all.join('\n')
}

export function addGroup(source: string, diagram: Diagram, kind: 'box' | 'post-it', name: string, x: number, y: number): string {
  const all = source.trim() ? lines(source) : []
  const line = kind === 'post-it' ? `{${name}} @ ${x} ${y} w8` : `[${name}] @ ${x} ${y}`
  const after = Math.max(0, ...diagram.groups.map(group => group.end))
  const at = after || (all.length && /^#{1,4}[ \t]/.test(all[0].trim()) ? 1 : 0)
  all.splice(at, 0, line)
  return all.join('\n')
}

export function addJoin(source: string, from: string, to: string, op: '--' | '->' = '->'): string {
  const text = source.replace(/\s+$/, '')
  return `${text}${text ? '\n' : ''}${from} ${op} ${to}`
}

export function joinKind(source: string, diagram: Diagram, target: DiagramTarget, op: '--' | '->'): string {
  if (!('join' in target)) return source
  const join = diagram.joins[target.join]
  if (!join) return source
  const all = lines(source)
  const pairs = pairsOf(all[join.line - 1])
  const at = pairs.findIndex(pair => (key(pair.from) === key(join.from) && key(pair.to) === key(join.to)) || (key(pair.from) === key(join.to) && key(pair.to) === key(join.from)))
  if (at < 0 || (op === '--') === (pairs[at].op === '--')) return source
  pairs[at] = { ...pairs[at], op }
  all.splice(join.line - 1, 1, ...writePairs(pairs))
  return all.join('\n')
}

export function renameTarget(source: string, diagram: Diagram, target: DiagramTarget, name: string): string {
  if ('join' in target) return source
  const group = diagram.groups[target.group]
  const word = name.replace(/[\n\r]+/g, ' ').replace(/[[\]{}]/g, '').trim()
  if (!group || !word) return source
  if (group.kind === 'month' || group.kind === 'grid' || group.kind === 'chart') return source
  let all = lines(source)
  let before: string | undefined
  if (target.box !== undefined && group.kind === 'stack') {
    const box = group.boxes[target.box]
    if (!box) return source
    before = box.text
    all[box.line - 1] = boxLine(all[box.line - 1], { name: word })
  } else {
    before = group.kind === 'box' ? group.boxes[0]?.text : group.name
    all[group.line - 1] = header(all[group.line - 1], group, { name: word })
  }
  if (before === undefined || key(before) === key(word)) return all.join('\n')
  const old = key(before)
  const rename = (said: string) => {
    const lower = key(said)
    if (lower === old) return word
    const dot = said.indexOf('.')
    if (dot > 0 && key(said.slice(0, dot)) === old) return `${word}${said.slice(dot)}`
    if (dot > 0 && key(said.slice(dot + 1)) === old) return `${said.slice(0, dot + 1)}${word}`
    return said
  }
  all = all.map(raw => isJoin(raw) ? writePairs(pairsOf(raw).map(pair => ({ ...pair, from: rename(pair.from), to: rename(pair.to) }))).join('\n') : raw)
  return all.join('\n')
}

export function colorTarget(source: string, diagram: Diagram, target: DiagramTarget, color: DiagramColor | null): string {
  if ('join' in target) return source
  const group = diagram.groups[target.group]
  if (!group || group.kind === 'month' || group.kind === 'grid' || group.kind === 'chart') return source
  const all = lines(source)
  if (target.box !== undefined && group.kind === 'stack') {
    const box = group.boxes[target.box]
    if (!box) return source
    all[box.line - 1] = boxLine(all[box.line - 1], { color })
  } else {
    if (group.kind === 'stack') for (const box of group.boxes) if (box.color) all[box.line - 1] = boxLine(all[box.line - 1], { color: null })
    all[group.line - 1] = header(all[group.line - 1], group, { color })
  }
  return all.join('\n')
}

export function deleteTarget(source: string, diagram: Diagram, target: DiagramTarget): string {
  let all = lines(source)
  if ('join' in target) {
    const join = diagram.joins[target.join]
    if (!join) return source
    const raw = all[join.line - 1]
    const pairs = pairsOf(raw)
    const at = pairs.findIndex(pair => (key(pair.from) === key(join.from) && key(pair.to) === key(join.to)) || (key(pair.from) === key(join.to) && key(pair.to) === key(join.from)))
    if (at < 0) return source
    all.splice(join.line - 1, 1, ...writePairs(pairs.filter((_, index) => index !== at)))
    return all.join('\n')
  }
  const group = diagram.groups[target.group]
  if (!group) return source
  const gone = new Set<string>()
  if (target.box !== undefined && group.kind === 'stack') {
    const box = group.boxes[target.box]
    if (!box) return source
    gone.add(key(box.text))
    if (group.name) gone.add(key(`${group.name}.${box.text}`))
    all[box.line - 1] = '\u0000'
  } else {
    if (group.name) gone.add(key(group.name))
    for (const box of group.boxes) gone.add(key(box.text))
    for (let line = group.line; line <= group.end; line++) all[line - 1] = '\u0000'
  }
  for (const [index, other] of diagram.groups.entries()) {
    if (index === target.group) continue
    if (other.name) gone.delete(key(other.name))
    for (const box of other.boxes) gone.delete(key(box.text))
  }
  all = dropJoins(all.filter(raw => raw !== '\u0000'), gone)
  return all.join('\n')
}
