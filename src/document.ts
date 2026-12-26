import { parseBlocks, serialize, codeClosed, FENCE, QUOTE, readCallout, writeCallout, DEFAULT_ATOMS, type AtomSyntax, type Block, type CalloutColor } from './markdown'
import { cellRange, cellSource, inOneCell, tableRows } from './table'
import { backgroundMark, colorMark, editBlock, HIGHLIGHT, isWritten, joinBlocks, markOf, markRange, partBlock, rangeWears, sliceBlock, type Carry } from './rich'

export type Pos = { block: number; offset: number }

export type Change = { blocks: Block[]; caret: Pos; carry?: Carry }

export function fromMarkdown(text: string): Block[] {
  return parseBlocks(text).map(({ start: _start, ...block }) => block)
}

const EMPTY: Block = { kind: 'paragraph', source: '', prefix: 0 }

function blocksOf(text: string): Block[] {
  return text.trim() ? fromMarkdown(text.replace(/^\n+|\n+$/g, '')) : [EMPTY]
}

export const toMarkdown = serialize

export function comparePos(a: Pos, b: Pos): number {
  return a.block - b.block || a.offset - b.offset
}

export function order(a: Pos, b: Pos): [Pos, Pos] {
  return comparePos(a, b) <= 0 ? [a, b] : [b, a]
}

function rewrite(blocks: readonly Block[], first: number, last: number, joined: string, caretAt: number): Change {
  const placed = parseBlocks(joined)
  const replacement = placed.map(({ start: _start, ...block }) => block)
  const next = [...blocks.slice(0, first), ...replacement, ...blocks.slice(last + 1)]
  let caret: Pos = { block: first + placed.length - 1, offset: replacement[replacement.length - 1].source.length }
  for (let i = 0; i < placed.length; i++) {
    const block = placed[i]
    if (caretAt < block.start) { caret = { block: first + i, offset: 0 }; break }
    if (caretAt <= block.start + block.source.length) { caret = { block: first + i, offset: caretAt - block.start }; break }
  }
  return { blocks: next, caret }
}

export function replaceRange(blocks: readonly Block[], from: Pos, to: Pos, text: string, atoms: readonly AtomSyntax[] = DEFAULT_ATOMS): Change {
  const [a, b] = order(from, to)
  const cells = a.block === b.block && overCells(blocks[a.block], a.offset, b.offset)
  if (cells) { const { source, caret } = clearCells(blocks[a.block], a.offset, b.offset, text, atoms); return rewrite(blocks, a.block, a.block, source, caret) }
  if (a.block === b.block && blocks[a.block].kind === 'table' && inOneCell(blocks[a.block].source, a.offset, b.offset)) text = cellSource(text)
  const first = blocks[a.block], last = blocks[b.block]
  if (text && a.block === b.block && a.offset === b.offset && first.kind !== 'table' && WHOLE.has(first.kind)) {
    if (!a.offset) return rewrite(blocks, a.block, a.block - 1, text, text.length)
    if (a.offset === first.source.length && (first.kind !== 'code' || codeClosed(first))) return rewrite(blocks, a.block + 1, a.block, text, text.length)
  }
  const keepFirst = a.block !== b.block && first.kind === 'table' && a.offset > 0
  const keepLast = a.block !== b.block && last.kind === 'table' && b.offset < last.source.length
  if (keepFirst || keepLast) {
    const head = keepFirst ? clearCells(first, a.offset, first.source.length, text, atoms) : null
    const before = head ? { blocks: [{ ...first, source: head.source }], caret: { block: 0, offset: head.caret } } : replaceRange([first], { block: 0, offset: a.offset }, { block: 0, offset: first.source.length }, text, atoms)
    const after = keepLast ? [{ ...last, source: clearCells(last, 0, b.offset, '', atoms).source }] : b.offset >= last.source.length ? [] : replaceRange([last], { block: 0, offset: 0 }, { block: 0, offset: b.offset }, '', atoms).blocks
    return { blocks: [...blocks.slice(0, a.block), ...before.blocks, ...after, ...blocks.slice(b.block + 1)], caret: { block: a.block + before.caret.block, offset: before.caret.offset } }
  }
  const edit = a.block === b.block
    ? editBlock(blocks[a.block], a.offset, b.offset, text, atoms)
    : joinBlocks(blocks[a.block], a.offset, blocks[b.block], b.offset, text, atoms)
  if (edit) return { ...rewrite(blocks, a.block, b.block, edit.source, edit.caret), ...(edit.carry ? { carry: edit.carry } : {}) }
  const head = blocks[a.block].source.slice(0, a.offset)
  const tail = blocks[b.block].source.slice(b.offset)
  return rewrite(blocks, a.block, b.block, head + text + tail, head.length + text.length)
}

const overCells = (block: Block, from: number, to: number) => block.kind === 'table' && !(from === 0 && to === block.source.length) && !inOneCell(block.source, from, to)

function clearCells(block: Block, from: number, to: number, text: string, atoms: readonly AtomSyntax[]) {
  const range = cellRange(block.source, from, to)
  const cells = range ? range.flat() : tableRows(block.source).flat().filter(cell => cell.to > from && cell.from < to)
  const words = cellSource(text)
  let source = block.source, caret = from
  for (let index = cells.length - 1; index >= 0; index--) {
    const start = range ? cells[index].from : Math.max(from, cells[index].from), end = range ? cells[index].to : Math.min(to, cells[index].to), put = index ? '' : words
    const edit = editBlock({ ...block, source }, start, end, put, atoms)
    source = edit?.source ?? source.slice(0, start) + put + source.slice(end)
    caret = edit?.caret ?? start + put.length
  }
  return { source, caret }
}

export function setSource(blocks: readonly Block[], index: number, source: string, caret = source.length): Change {
  return rewrite(blocks, index, index, source, caret)
}

export function sliceMarkdown(blocks: readonly Block[], from: Pos, to: Pos, atoms: readonly AtomSyntax[] = DEFAULT_ATOMS): string {
  const [a, b] = order(from, to)
  const piece = (block: Block, start: number, end: number) => sliceBlock(block, start, end, atoms) ?? block.source.slice(start, end)
  if (a.block === b.block) return piece(blocks[a.block], a.offset, b.offset)
  const first = blocks[a.block], last = blocks[b.block]
  const parts: Block[] = [
    { ...first, source: piece(first, a.offset, first.source.length) },
    ...blocks.slice(a.block + 1, b.block),
    { ...last, source: piece(last, 0, b.offset) },
  ]
  return serialize(parts)
}

function nextMarker(block: Block): string {
  const prefix = block.source.slice(0, block.prefix)
  const box = block.checked === undefined ? '' : '[ ] '
  if (block.number !== undefined) return prefix.replace(/\d+/, String(block.number + 1)).replace(/\[[ xX]\][ \t]+$/, '') + box
  return prefix.replace(/\[[ xX]\][ \t]+$/, '') + box
}

export function splitAt(blocks: readonly Block[], pos: Pos, atoms: readonly AtomSyntax[] = DEFAULT_ATOMS): Change {
  const block = blocks[pos.block]
  if (block.kind === 'table') {
    const next = [...blocks], after = pos.block + 1
    if (next[after]?.kind !== 'paragraph') next.splice(after, 0, EMPTY)
    return { blocks: next, caret: { block: after, offset: 0 } }
  }
  const source = block.source
  const parted = block.kind === 'quote' ? null : partBlock(block, pos.offset, atoms)
  let head = parted ? parted[0] : source.slice(0, pos.offset)
  let tail = parted ? parted[1] : source.slice(pos.offset)
  if (block.kind === 'code') {
    if (!(pos.offset === source.length && codeClosed(block))) return replaceRange(blocks, pos, pos, '\n', atoms)
  } else if (block.kind === 'bullet') {
    if (!source.slice(block.prefix).trim()) {
      if (block.depth) return indentBlocks(blocks, { anchor: pos.block, focus: pos.block }, -1)!
      return replaceRange(blocks, { block: pos.block, offset: 0 }, { block: pos.block, offset: source.length }, '')
    }
    tail = nextMarker(block) + tail
  } else if (block.kind === 'quote') {
    const lineStart = source.lastIndexOf('\n', pos.offset - 1) + 1
    const line = source.slice(lineStart, pos.offset).replace(QUOTE, '')
    if (!line.trim() && !tail.trim()) { head = source.slice(0, Math.max(0, lineStart - 1)); tail = '' }
    else return replaceRange(blocks, pos, pos, '\n> ', atoms)
  }
  if (block.kind !== 'code') head = head.replace(/\n[ \t>]*$/, '')
  const before = blocksOf(head)
  const after = blocksOf(tail)
  const next = [...blocks.slice(0, pos.block), ...before, ...after, ...blocks.slice(pos.block + 1)]
  const landing = after[0]
  const offset = landing.kind === 'bullet' || landing.kind === 'quote' ? landing.prefix : 0
  return { blocks: next, caret: { block: pos.block + before.length, offset } }
}

export function liftPrefix(blocks: readonly Block[], index: number): Change | null {
  const block = blocks[index]
  if (!block.prefix || block.kind === 'code' || block.kind === 'divider') return null
  return replaceRange(blocks, { block: index, offset: 0 }, { block: index, offset: block.prefix }, '')
}

const WHOLE = new Set<Block['kind']>(['code', 'table', 'equation', 'columns', 'tabs', 'toc'])
const blank = (block: Block) => !block.source.slice(block.prefix).trim()
export const isEmptyLine = (block: Block | undefined) => block?.kind === 'paragraph' && blank(block)

export function joinWithPrevious(blocks: readonly Block[], index: number, atoms: readonly AtomSyntax[] = DEFAULT_ATOMS): Change | null {
  if (index === 0) return null
  const previous = blocks[index - 1], current = blocks[index]
  const end = { block: index - 1, offset: previous.source.length }
  if (isEmptyLine(current) && isEmptyLine(blocks[index + 1]) && !isEmptyLine(previous)) return { blocks: blocks.filter((_, at) => at !== index), caret: { block: index, offset: 0 } }
  if (previous.kind === 'divider') return replaceRange(blocks, { block: index - 1, offset: 0 }, { block: index, offset: 0 }, '', atoms)
  if (WHOLE.has(current.kind) && !WHOLE.has(previous.kind) && blank(previous)) return { blocks: blocks.filter((_, at) => at !== index - 1), caret: { block: index - 1, offset: 0 } }
  if (WHOLE.has(previous.kind) && !WHOLE.has(current.kind) && blank(current)) return { blocks: blocks.filter((_, at) => at !== index), caret: end }
  if (WHOLE.has(previous.kind) || WHOLE.has(current.kind)) return null
  const prefix = ['heading', 'bullet', 'quote', 'callout'].includes(blocks[index].kind) ? blocks[index].prefix : 0
  const change = replaceRange(blocks, end, { block: index, offset: prefix }, '', atoms)
  return { ...change, caret: end }
}

export function joinWithNext(blocks: readonly Block[], index: number, atoms: readonly AtomSyntax[] = DEFAULT_ATOMS): Change | null {
  if (index + 1 >= blocks.length) return null
  const next = blocks[index + 1]
  if (next.kind === 'divider') return replaceRange(blocks, { block: index, offset: blocks[index].source.length }, { block: index + 1, offset: next.source.length }, '', atoms)
  if (WHOLE.has(next.kind) && !WHOLE.has(blocks[index].kind) && blank(blocks[index])) return { blocks: blocks.filter((_, at) => at !== index), caret: { block: index, offset: 0 } }
  if (WHOLE.has(next.kind) || WHOLE.has(blocks[index].kind)) return null
  const change = joinWithPrevious(blocks, index + 1, atoms)
  return change && { ...change, caret: { block: index, offset: blocks[index].source.length } }
}

export type Wrapped = { blocks: Block[]; anchor: Pos; focus: Pos }

export function wrapSelection(blocks: readonly Block[], from: Pos, to: Pos, delimiter: string, closing = delimiter, atoms: readonly AtomSyntax[] = DEFAULT_ATOMS): Wrapped | null {
  const [a, b] = order(from, to)
  const mark = markOf(delimiter, closing)
  if (!mark || comparePos(a, b) === 0) return wrapText(blocks, from, to, delimiter, closing)
  const ends = (index: number): [number, number] => [index === a.block ? Math.max(a.offset, blocks[index].prefix) : blocks[index].prefix, index === b.block ? b.offset : blocks[index].source.length]
  let words = false, all = true
  for (let index = a.block; index <= b.block; index++) {
    const block = blocks[index]
    if (!isWritten(block)) continue
    const [start, end] = ends(index)
    const wears = rangeWears(block, start, end, mark.key, atoms)
    if (!wears.words) continue
    words = true
    all &&= wears.all
  }
  if (!words) return { blocks: [...blocks], anchor: a, focus: b }
  return paintSelection(blocks, a, b, all ? { remove: mark.family } : { add: mark }, atoms) ?? { blocks: [...blocks], anchor: a, focus: b }
}

function wrapText(blocks: readonly Block[], from: Pos, to: Pos, delimiter: string, closing: string): Wrapped | null {
  const [a, b] = order(from, to)
  if (a.block !== b.block) {
    let next = [...blocks]
    let anchor = a, focus = b
    for (let index = b.block; index >= a.block; index--) {
      let start = index === a.block ? Math.max(a.offset, blocks[index].prefix) : blocks[index].prefix
      let end = index === b.block ? b.offset : blocks[index].source.length
      const source = blocks[index].source
      if (index === a.block && source.slice(start - delimiter.length, start) === delimiter && source.endsWith(closing)) end -= closing.length
      if (index === b.block && source.slice(end, end + closing.length) === closing && source.slice(start, start + delimiter.length) === delimiter) start += delimiter.length
      if (end <= start || blocks[index].kind === 'code' || blocks[index].kind === 'divider' || blocks[index].kind === 'table') continue
      const wrapped = wrapText(next, { block: index, offset: start }, { block: index, offset: end }, delimiter, closing)!
      next = wrapped.blocks
      if (index === a.block) anchor = wrapped.anchor
      if (index === b.block) focus = wrapped.focus
    }
    return { blocks: next, anchor, focus }
  }
  const source = blocks[a.block].source
  if (blocks[a.block].kind === 'table' && !inOneCell(source, a.offset, b.offset)) return null
  const inner = source.slice(a.offset, b.offset)
  const d = delimiter.length, c = closing.length
  const at = (offset: number): Pos => ({ block: a.block, offset })
  if (source.slice(a.offset - d, a.offset) === delimiter && source.slice(b.offset, b.offset + c) === closing) {
    const change = replaceRange(blocks, at(a.offset - d), at(b.offset + c), inner)
    return { blocks: change.blocks, anchor: at(a.offset - d), focus: at(b.offset - d) }
  }
  if (inner.length > d + c && inner.startsWith(delimiter) && inner.endsWith(closing)) {
    const change = replaceRange(blocks, a, b, inner.slice(d, inner.length - c))
    return { blocks: change.blocks, anchor: a, focus: at(b.offset - d - c) }
  }
  const change = replaceRange(blocks, a, b, delimiter + inner + closing)
  return { blocks: change.blocks, anchor: at(a.offset + d), focus: at(a.offset + d + inner.length) }
}

export function colorSelection(blocks: readonly Block[], from: Pos, to: Pos, color: string | null, atoms: readonly AtomSyntax[] = DEFAULT_ATOMS): Wrapped | null {
  return paintSelection(blocks, from, to, color ? { add: colorMark(color) } : { remove: 'color' }, atoms)
}

export function backgroundSelection(blocks: readonly Block[], from: Pos, to: Pos, color: string | null, atoms: readonly AtomSyntax[] = DEFAULT_ATOMS): Wrapped | null {
  if (!color) return paintSelection(blocks, from, to, { remove: ['background', 'highlight'] }, atoms)
  return paintSelection(blocks, from, to, color === 'yellow' ? { add: HIGHLIGHT, remove: 'background' } : { add: backgroundMark(color), remove: 'highlight' }, atoms)
}

function paintSelection(blocks: readonly Block[], from: Pos, to: Pos, change: Parameters<typeof markRange>[3], atoms: readonly AtomSyntax[]): Wrapped | null {
  const [a, b] = order(from, to)
  let next = [...blocks], anchor = a, focus = b, changed = false
  for (let index = b.block; index >= a.block; index--) {
    const block = blocks[index]
    if (!isWritten(block)) continue
    const start = index === a.block ? Math.max(a.offset, block.prefix) : block.prefix
    const end = index === b.block ? b.offset : block.source.length
    if (end <= start) continue
    const marked = markRange(block, start, end, change, atoms)
    if (marked.source === block.source) continue
    next = setSource(next, index, marked.source).blocks
    changed = true
    if (index === a.block) anchor = { block: index, offset: marked.from }
    if (index === b.block) focus = { block: index, offset: marked.to }
  }
  return changed ? { blocks: next, anchor, focus } : null
}

export function toggleBox(blocks: readonly Block[], index: number): Change | null {
  const block = blocks[index]
  if (block.kind !== 'bullet' || block.checked === undefined) return null
  const box = block.source.indexOf('[') + 1
  return replaceRange(blocks, { block: index, offset: box }, { block: index, offset: box + 1 }, block.checked ? ' ' : 'x')
}

export type TurnKind = 'paragraph' | 'h1' | 'h2' | 'h3' | 'todo' | 'bullet' | 'numbered' | 'quote' | 'code' | 'divider' | 'callout' | 'toggle' | 'toggle-h1' | 'toggle-h2' | 'toggle-h3' | 'table' | 'equation'
export type BlockSelection = { anchor: number; focus: number }

export function select(blocks: readonly Block[], anchor: number, focus = anchor): BlockSelection {
  const clamp = (index: number) => Math.max(0, Math.min(blocks.length - 1, index))
  return { anchor: clamp(anchor), focus: clamp(focus) }
}

export function turnInto(blocks: readonly Block[], selection: BlockSelection, kind: TurnKind): Change {
  const first = Math.min(selection.anchor, selection.focus), last = Math.max(selection.anchor, selection.focus)
  const next = blocks.flatMap((block, index) => {
    if (index < first || index > last) return [block]
    let text = block.source.slice(block.prefix)
    if (block.kind === 'code') {
      const lines = block.source.split('\n').slice(1)
      if (codeClosed(block)) lines.pop()
      text = lines.join('\n')
    } else if (block.kind === 'quote' || block.kind === 'callout') text = block.source.split('\n').map((line, i) => i === 0 ? line.slice(block.prefix) : line.replace(QUOTE, '')).join('\n')
    else if (block.kind === 'divider') text = ''
    const prefix = { paragraph: '', h1: '# ', h2: '## ', h3: '### ', todo: '- [ ] ', bullet: '- ', numbered: `${index - first + 1}. `, quote: '> ', code: '', divider: '', callout: '> [!💡] ', toggle: '> [!note]- ', 'toggle-h1': '> [!note]- # ', 'toggle-h2': '> [!note]- ## ', 'toggle-h3': '> [!note]- ### ', table: '', equation: '' }[kind]
    const fence = '`'.repeat(Math.max(3, ...Array.from(text.matchAll(/`+/g), match => match[0].length + 1)))
    const source = kind === 'code' ? `${fence}\n${text}\n${fence}` : kind === 'divider' ? '---' : kind === 'equation' ? `$$\n${text}\n$$` : kind === 'table' ? '|  |  |\n| --- | --- |\n|  |  |' : kind === 'callout' || kind.startsWith('toggle') ? prefix + text.split('\n').join('\n> ') : text.split('\n').map(line => prefix + line).join('\n')
    return parseBlocks(source).map(({ start: _start, ...converted }) => converted)
  })
  return { blocks: next, caret: { block: first, offset: next[first].prefix } }
}

export function deleteBlocks(blocks: readonly Block[], selection: BlockSelection): Change {
  const first = Math.min(selection.anchor, selection.focus), last = Math.max(selection.anchor, selection.focus)
  const next = [...blocks.slice(0, first), ...blocks.slice(last + 1)]
  if (!next.length) next.push({ ...EMPTY })
  const index = Math.min(first, next.length - 1)
  return { blocks: next, caret: { block: index, offset: next[index].prefix } }
}

export function duplicateBlocks(blocks: readonly Block[], selection: BlockSelection): Change {
  const first = Math.min(selection.anchor, selection.focus), last = Math.max(selection.anchor, selection.focus)
  const copies = blocks.slice(first, last + 1).map(block => ({ ...block }))
  return { blocks: [...blocks.slice(0, last + 1), ...copies, ...blocks.slice(last + 1)], caret: { block: last + 1, offset: copies[0].prefix } }
}

export function moveBlocks(blocks: readonly Block[], selection: BlockSelection, direction: -1 | 1): Change | null {
  const first = Math.min(selection.anchor, selection.focus), last = Math.max(selection.anchor, selection.focus)
  if (direction < 0 ? first === 0 : last === blocks.length - 1) return null
  const next = [...blocks], moved = next.splice(first, last - first + 1)
  next.splice(first + direction, 0, ...moved)
  return { blocks: next, caret: { block: first + direction, offset: moved[0].prefix } }
}

function sealed(block: Block): Block {
  const lines = block.source.split('\n')
  if (block.kind === 'code' && !codeClosed(block)) return { ...block, source: `${block.source}\n${FENCE.exec(lines[0])![1]}` }
  if (block.kind === 'equation' && !(lines.length > 1 && lines[lines.length - 1].trim() === '$$')) return { ...block, source: `${block.source}\n$$` }
  return block
}

export function renumber(blocks: readonly Block[]): Block[] {
  const counters = new Map<number, number>()
  return blocks.map((block, index) => {
    if (index < blocks.length - 1) block = sealed(block)
    if (block.kind !== 'bullet') { counters.clear(); return block }
    const depth = block.indent ?? 0
    for (const key of counters.keys()) if (key > depth) counters.delete(key)
    if (block.number === undefined) { counters.delete(depth); return block }
    const number = counters.has(depth) ? counters.get(depth)! + 1 : block.number
    counters.set(depth, number)
    if (number === block.number) return block
    const source = block.source.replace(/^( *)(\d+)/, `$1${number}`)
    return { ...block, source, number, prefix: block.prefix + String(number).length - String(block.number).length }
  })
}

export function indentBlocks(blocks: readonly Block[], selection: BlockSelection, direction: -1 | 1): Change | null {
  const first = Math.min(selection.anchor, selection.focus), last = Math.max(selection.anchor, selection.focus)
  const current = blocks[first]
  if (current.kind !== 'bullet') return null
  if (direction === 1 && (first === 0 || blocks[first - 1].kind !== 'bullet')) return null
  if (direction === -1 && !(current.indent ?? 0)) return null
  const previous = blocks[first - 1]
  const parentIndent = previous?.indent ?? 0
  const spaces = direction === 1 ? Math.max(0, parentIndent + (previous.number === undefined ? 2 : 3) - (current.indent ?? 0)) : -Math.min(current.indent ?? 0, current.number === undefined ? 2 : 3)
  if (!spaces) return null
  const next = blocks.map((block, index) => {
    if (index < first || index > last || block.kind !== 'bullet') return block
    const source = spaces > 0 ? ' '.repeat(spaces) + block.source : block.source.slice(Math.min(-spaces, block.indent ?? 0))
    return { ...block, source, prefix: block.prefix + source.length - block.source.length, indent: Math.max(0, (block.indent ?? 0) + spaces), depth: Math.max(0, (block.depth ?? 0) + direction) }
  })
  return { blocks: renumber(next), caret: { block: first, offset: next[first].prefix } }
}

export function toggleCallout(blocks: readonly Block[], index: number, open?: boolean): Change | null {
  const block = blocks[index]
  if (block.kind !== 'callout') return null
  const folded = open === undefined ? !block.folded : !open
  const source = block.source.replace(/^(>\s*\[![^\]\n]*\])-?/, `$1${folded ? '-' : ''}`)
  const next = [...blocks]
  next[index] = { ...block, source, folded, prefix: block.prefix + source.length - block.source.length }
  return { blocks: next, caret: { block: index, offset: next[index].prefix } }
}

export function setCallout(blocks: readonly Block[], index: number, head: { icon?: string | null; color?: CalloutColor | null }): Change | null {
  const block = blocks[index]
  if (block.kind !== 'callout') return null
  const current = readCallout(block.source)
  if (!current) return null
  const icon = head.icon === undefined ? current.icon : head.icon ?? undefined
  const color = head.color === undefined ? current.color : head.color ?? undefined
  const kind = icon !== undefined || color !== undefined ? '' : current.kind
  const written = writeCallout({ kind, icon, color, folded: current.folded })
  const rest = block.source.slice(current.length)
  const tail = /[ \t]*$/.exec(block.source.slice(0, current.length))![0] || (rest && !rest.startsWith('\n') ? ' ' : '')
  const source = written + tail + rest
  const next = [...blocks]
  next[index] = parseBlocks(source).map(({ start: _start, ...parsed }) => parsed)[0]
  return { blocks: next, caret: { block: index, offset: next[index].prefix } }
}
