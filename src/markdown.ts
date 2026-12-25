import { tableRows } from './table'

export type BlockKind = 'paragraph' | 'heading' | 'bullet' | 'quote' | 'code' | 'divider' | 'callout' | 'table' | 'equation' | 'columns' | 'tabs' | 'toc'

export type Block = {
  kind: BlockKind
  source: string
  prefix: number
  level?: number
  checked?: boolean
  number?: number
  depth?: number
  indent?: number
  callout?: string
  icon?: string
  color?: CalloutColor
  box?: boolean
  folded?: boolean
}

export type Placed = Block & { start: number }

export const HEADING = /^ {0,3}(#{1,6})[ \t]+/
export const BULLET = /^ *(?:([-*+])|(\d{1,9})[.)])[ \t]+(?:\[([ xX])\][ \t]+)?/
export const QUOTE = /^ {0,3}>[ \t]?/
export const FENCE = /^ {0,3}(`{3,}|~{3,})/
export const DIVIDER = /^ {0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$/

export const CALLOUT_COLORS = ['gray', 'brown', 'orange', 'yellow', 'green', 'blue', 'purple', 'pink', 'red', 'white'] as const
export type CalloutColor = (typeof CALLOUT_COLORS)[number]
export type CalloutHead = { kind: string; icon?: string; color?: CalloutColor; folded: boolean }
export const CALLOUT = /^>\s*\[!([^\]\n]*)\](-)?[ \t]*/

export function readCallout(line: string): (CalloutHead & { length: number }) | null {
  const match = CALLOUT.exec(line)
  if (!match) return null
  let kind = '', icon: string | undefined, color: CalloutColor | undefined
  for (const word of match[1].trim().split(/\s+/).filter(Boolean)) {
    const lower = word.toLowerCase()
    if ((CALLOUT_COLORS as readonly string[]).includes(lower)) color = lower as CalloutColor
    else if (/^[a-z]+$/i.test(word)) kind = lower
    else icon = word
  }
  return { kind, icon, color, folded: !!match[2], length: match[0].length }
}

export function writeCallout(head: CalloutHead): string {
  return `> [!${[head.kind, head.icon, head.color].filter(Boolean).join(' ')}]${head.folded ? '-' : ''}`
}

export function calloutIsBox(head: { kind: string; icon?: string; color?: string }): boolean {
  return head.icon !== undefined || head.color !== undefined || !head.kind
}

export const COLUMNS_OPEN = /^\s*<columns>\s*$/
const COLUMNS_CLOSE = /^\s*<\/columns>\s*$/
const COLUMN_OPEN = /^\s*<column>\s*$/
const COLUMN_CLOSE = /^\s*<\/column>\s*$/

export function readColumns(source: string, exact = false): string[] {
  const columns = readSections(source, [COLUMNS_OPEN, COLUMNS_CLOSE], COLUMN_OPEN, COLUMN_CLOSE, exact).map(section => section.text)
  return columns.length ? columns : ['', '']
}

function readSections(source: string, around: readonly RegExp[], open: RegExp, close: RegExp, exact: boolean): { open: RegExpExecArray; text: string }[] {
  const sections: { open: RegExpExecArray; lines: string[] }[] = []
  let current: string[] | null = null
  for (const line of source.replace(/\r\n?/g, '\n').split('\n')) {
    if (around.some(each => each.test(line))) continue
    const opened = open.exec(line)
    if (opened) { current = []; sections.push({ open: opened, lines: current }); continue }
    if (close.test(line)) { current = null; continue }
    if (current) current.push(line.replace(/^\t{1,2}/, ''))
  }
  return sections.map(section => { const text = section.lines.join('\n'); return { open: section.open, text: exact ? text : text.replace(/^\n+|\n+$/g, '') } })
}

export function writeColumns(columns: readonly string[]): string {
  return ['<columns>', ...columns.flatMap(column => ['<column>', ...(column ? [column] : []), '</column>']), '</columns>'].join('\n')
}

export const TOC = /^\s*<table_of_contents\s*\/>\s*$/

export const TABS_OPEN = /^\s*<tabs>\s*$/
const TABS_CLOSE = /^\s*<\/tabs>\s*$/
const TAB_OPEN = /^\s*<tab\b([^>]*)>\s*$/
const TAB_CLOSE = /^\s*<\/tab>\s*$/

export type Tab = { name: string; icon?: string; content: string }

const unescapeAttribute = (value: string) => value.replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')
const escapeAttribute = (value: string) => value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\n/g, ' ')

export function readTabs(source: string, exact = false): Tab[] {
  const tabs = readSections(source, [TABS_OPEN, TABS_CLOSE], TAB_OPEN, TAB_CLOSE, exact).map(({ open, text }) => {
    const attributes: Record<string, string> = {}
    for (const match of open[1].matchAll(/([a-z]+)="([^"]*)"/g)) attributes[match[1]] = unescapeAttribute(match[2])
    return { name: attributes.name ?? '', ...(attributes.icon ? { icon: attributes.icon } : {}), content: text }
  })
  return tabs.length ? tabs : [{ name: '', content: '' }]
}

export function writeTabs(tabs: readonly Tab[]): string {
  return ['<tabs>', ...tabs.flatMap(tab => [`<tab name="${escapeAttribute(tab.name)}"${tab.icon ? ` icon="${escapeAttribute(tab.icon)}"` : ''}>`, ...(tab.content ? [tab.content] : []), '</tab>']), '</tabs>'].join('\n')
}

export function besideChange(text: string, from: number, to: number, at: 'start' | 'end'): { start: number; end: number; text: string } | null {
  const placed = parseBlocks(text)
  const carried = placed[from], target = placed[to]
  if (from === to || !carried || !target || carried.kind === 'columns') return null
  const columns = target.kind === 'columns' ? readColumns(target.source) : [target.source]
  if (at === 'start') columns.unshift(carried.source)
  else columns.push(carried.source)
  const next: Block[] = placed
    .filter((_, index) => index !== from)
    .map(block => (block === target ? { ...block, kind: 'columns' as const, prefix: '<columns>'.length, source: writeColumns(columns) } : block))
  const first = Math.min(from, to), last = Math.max(from, to)
  return { start: placed[first].start, end: placed[last].start + placed[last].source.length, text: serialize(next.slice(first, last)) }
}

function closesFence(line: string, fence: string): boolean {
  const close = FENCE.exec(line)
  return !!close && close[1][0] === fence[0] && close[1].length >= fence.length && !line.slice(close[0].length).trim()
}

function itemIndent(line: string): number {
  const bullet = BULLET.exec(line)
  if (!bullet) return 0
  return /^ */.exec(line)![0].length + (bullet[1] ? 1 : bullet[2].length + 1) + 1
}

export function lineBreakIn(block: Block): string | null {
  switch (block.kind) {
    case 'paragraph': case 'code': return '\n'
    case 'quote': case 'callout': return '\n> '
    case 'bullet': return '\n' + ' '.repeat(itemIndent(block.source.split('\n')[0]))
    default: return null
  }
}

function continues(line: string): boolean {
  return !!line.trim() && !FENCE.test(line) && !DIVIDER.test(line) && !HEADING.test(line) && !BULLET.test(line) && !QUOTE.test(line) && !COLUMNS_OPEN.test(line) && !TABS_OPEN.test(line) && !TOC.test(line)
}

export function parseBlocks(text: string): Placed[] {
  text = text.replace(/\r\n?/g, '\n')
  const lines = text.split('\n')
  const starts: number[] = []
  let at = 0
  for (const line of lines) { starts.push(at); at += line.length + 1 }
  const blocks: Placed[] = []
  const push = (kind: BlockKind, from: number, to: number, extra: Partial<Block> = {}) => {
    blocks.push({ kind, source: lines.slice(from, to + 1).join('\n'), prefix: 0, ...extra, start: starts[from] })
  }
  let i = 0
  const fenced = (kind: BlockKind, closes: (line: string) => boolean) => {
    let j = i + 1
    while (j < lines.length && !closes(lines[j])) j++
    push(kind, i, Math.min(j, lines.length - 1), { prefix: lines[i].length })
    i = j + 1
  }
  while (i < lines.length) {
    const line = lines[i]
    if (line.trim() === '$$') { fenced('equation', each => each.trim() === '$$'); continue }
    if (i + 1 < lines.length && line.includes('|') && /^\s*\|?\s*:?-{3,}:?\s*(?:\|\s*:?-{3,}:?\s*)*\|?\s*$/.test(lines[i + 1])) {
      let j = i + 1
      while (j + 1 < lines.length && lines[j + 1].trim() && lines[j + 1].includes('|')) j++
      push('table', i, j)
      i = j + 1
      continue
    }
    if (COLUMNS_OPEN.test(line)) { fenced('columns', each => COLUMNS_CLOSE.test(each)); continue }
    if (TOC.test(line)) { push('toc', i, i); i++; continue }
    if (TABS_OPEN.test(line)) { fenced('tabs', each => TABS_CLOSE.test(each)); continue }
    const fence = FENCE.exec(line)
    if (fence) { fenced('code', each => closesFence(each, fence[1])); continue }
    if (!line && (!i || lines[i - 1] === '') && (i + 1 === lines.length || lines[i + 1] === '')) {
      push('paragraph', i, i)
      i += 2
      continue
    }
    if (!line.trim()) { i++; continue }
    if (DIVIDER.test(line)) { push('divider', i, i, { prefix: line.length }); i++; continue }
    const heading = HEADING.exec(line)
    if (heading) { push('heading', i, i, { level: heading[1].length, prefix: heading[0].length }); i++; continue }
    const bullet = BULLET.exec(line)
    if (bullet) {
      const indent = /^ */.exec(line)![0].length
      const previous = blocks[blocks.length - 1]
      let depth = 0
      if (indent && previous?.kind === 'bullet') {
        if (indent > (previous.indent ?? 0)) depth = (previous.depth ?? 0) + 1
        else {
          depth = 1
          for (let k = blocks.length - 1; k >= 0; k--) {
            const sibling = blocks[k]
            if (sibling.kind === 'bullet' && (sibling.indent ?? 0) <= indent) { depth = sibling.depth ?? 1; break }
          }
        }
      } else if (indent) depth = Math.floor(indent / (bullet[2] ? 3 : 2))
      const words = ' '.repeat(itemIndent(line))
      let j = i
      while (j + 1 < lines.length && lines[j + 1].startsWith(words) && !BULLET.test(lines[j + 1])) j++
      push('bullet', i, j, { prefix: bullet[0].length, indent, depth, checked: bullet[3] === undefined ? undefined : bullet[3] !== ' ', number: bullet[2] ? Number(bullet[2]) : undefined })
      i = j + 1
      continue
    }
    if (QUOTE.test(line)) {
      let j = i
      while (j + 1 < lines.length && QUOTE.test(lines[j + 1])) j++
      const callout = readCallout(line)
      const titleHeading = callout ? /^(#{1,6})\s+/.exec(line.slice(callout.length)) : null
      push(callout ? 'callout' : 'quote', i, j, callout
        ? { level: titleHeading?.[1].length, prefix: callout.length + (titleHeading?.[0].length ?? 0), callout: callout.kind, folded: callout.folded, ...(callout.icon !== undefined ? { icon: callout.icon } : {}), ...(callout.color ? { color: callout.color } : {}), ...(calloutIsBox(callout) ? { box: true } : {}) }
        : { prefix: QUOTE.exec(line)![0].length })
      i = j + 1
      continue
    }
    let j = i
    while (j + 1 < lines.length && continues(lines[j + 1])) j++
    const previous = blocks.at(-1)
    const leadingBreak = lines[i - 1] === '' && (!previous || starts[i] > previous.start + previous.source.length + 2)
    push('paragraph', leadingBreak ? i - 1 : i, j)
    i = j + 1
  }
  if (!blocks.length) blocks.push({ kind: 'paragraph', source: '', prefix: 0, start: 0 })
  const last = blocks[blocks.length - 1]
  if (last.kind === 'paragraph' && text.endsWith('\n') && last.start + last.source.length < text.length) last.source += '\n'
  return blocks
}

export function serialize(blocks: readonly Block[]): string {
  let out = ''
  blocks.forEach((block, index) => {
    if (index) out += blocks[index - 1].kind === 'bullet' && block.kind === 'bullet' ? '\n' : '\n\n'
    out += block.source
  })
  return out
}

export function codeBody(block: Block): { start: number; end: number } | null {
  if (block.kind !== 'code' || !codeClosed(block)) return null
  const start = block.source.indexOf('\n') + 1
  return { start, end: Math.max(start, block.source.lastIndexOf('\n')) }
}

export function codeClosed(block: Block): boolean {
  const lines = block.source.split('\n')
  return lines.length > 1 && closesFence(lines[lines.length - 1], FENCE.exec(lines[0])![1])
}

export type RunKind = 'text' | 'syntax' | 'break' | 'atom'

export type Run = {
  kind: RunKind
  from: number
  to: number
  bold?: true
  italic?: true
  strike?: true
  underline?: true
  code?: true
  highlight?: true
  color?: string
  background?: string
  href?: string
  title?: string
  linkSource?: string
  group?: [number, number]
  prefix?: true
  atom?: string
  autolink?: true
  escape?: true
  lone?: true
}

export type AtomSyntax = {
  name: string
  match(line: string, at: number): number
  fence?: string
}

export function fencedAtom<T extends AtomSyntax>(block: Block, atoms: readonly T[]): T | undefined {
  if (block.kind !== 'code' || !codeClosed(block)) return undefined
  const language = block.source.slice(0, block.prefix).replace(/^ {0,3}(`{3,}|~{3,})/, '').trim().toLowerCase().split(/\s+/)[0]
  return language ? atoms.find(atom => atom.fence?.toLowerCase() === language) : undefined
}

export function atomPattern(name: string, pattern: RegExp, accept?: (match: RegExpExecArray) => boolean): AtomSyntax {
  const sticky = new RegExp(pattern.source, pattern.flags.replace(/[gy]/g, '') + 'y')
  return {
    name,
    match(line, at) {
      sticky.lastIndex = at
      const found = sticky.exec(line)
      return found && found[0].length && (!accept || accept(found)) ? found[0].length : 0
    },
  }
}

export const IMAGE = atomPattern('image', /!\[[^\]\n]*\]\([^\s()]+(?: "w\d+(?:\.5)?")?\)/)

export function readPicture(source: string): { alt: string; src: string; width: number | null } {
  const [, alt = '', src = '', width] = /^!\[([^\]]*)\]\(([^\s)]*)(?: "w(\d+(?:\.5)?)")?\)$/.exec(source) ?? []
  return { alt, src, width: width ? Number(width) : null }
}

export function writePicture(alt: string, src: string, width: number | null): string {
  return `![${alt}](${src}${width ? ` "w${width}"` : ''})`
}
export const EQUATION = atomPattern('equation', /\$(?![\s$])(?:\\.|[^$\\\n])*(?:\\.|[^\s$\\])\$(?!\d)/)

export const DEFAULT_ATOMS: readonly AtomSyntax[] = [IMAGE, EQUATION]

type Marks = Pick<Run, 'bold' | 'italic' | 'strike' | 'underline' | 'code' | 'href' | 'title' | 'linkSource' | 'highlight' | 'color' | 'background' | 'autolink'>

export const TEXT_COLORS = ['gray', 'red', 'orange', 'green', 'blue', 'purple'] as const
export type TextColor = (typeof TEXT_COLORS)[number]
export const BACKGROUND_COLORS = ['gray', 'yellow', 'orange', 'green', 'blue', 'purple', 'red'] as const
export type BackgroundColor = (typeof BACKGROUND_COLORS)[number]
const BACKGROUND = /_background$/
const TAG = /<u>|<span color="([a-z_]+)">/y

const LINK_SOURCE = String.raw`\[((?:\\.|[^[\]\\])*)\]\(\s*(<(?:\\.|[^<>\\\n])*>|(?:\\.|[^\s()\\]|\((?:\\.|[^\s()\\])*\))*)(?:\s+("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\((?:\\.|[^()\\])*\)))?\s*\)`
const LINK = new RegExp(LINK_SOURCE, 'y')
const EMPTY_TITLE = /^[\s\u200b-\u200d\u2060\ufeff]*$/u
const AUTOLINK = /(?:https?:\/\/|www\.)[^\s<>()]*[^\s<>().,;:!?'"]/g
const ESCAPABLE = /[!-/:-@[-`{-~]/
const plain = (value: string) => value.replace(/\\([!-/:-@[-`{-~])/g, '$1')

type LinkParts = { words: string; href: string; title?: string; linkSource?: string; close: number; end: number }

function linkParts(found: RegExpExecArray, at: number): LinkParts {
  const [whole, words, address, written] = found
  const title = written ? plain(written.slice(1, -1)) : ''
  const said = !EMPTY_TITLE.test(title)
  const href = plain(address.replace(/^<([^]*)>$/, '$1'))
  const tail = `(${address}${said ? ` ${written}` : ''})`
  return { words, href, close: at + 1 + words.length, end: at + whole.length, ...(said ? { title } : {}), ...(tail === `(${href})` ? {} : { linkSource: tail }) }
}

export function linkAround(source: string, from: number, to: number): { from: number; to: number; words: string; href: string } | null {
  for (const found of source.matchAll(new RegExp(LINK_SOURCE, 'g'))) {
    const at = found.index!
    if (from < at || to > at + found[0].length) continue
    const parts = linkParts(found, at)
    return { from: at, to: parts.end, words: parts.words, href: parts.href }
  }
  for (const found of source.matchAll(AUTOLINK)) {
    const at = found.index!
    if (from >= at && to <= at + found[0].length) return { from: at, to: at + found[0].length, words: found[0], href: found[0].startsWith('www.') ? `https://${found[0]}` : found[0] }
  }
  return null
}

const isWord = (char: string | undefined) => !!char && (/[A-Za-z0-9]/.test(char) || char > '\u007f' && /[\p{L}\p{N}]/u.test(char))
const isSpace = (char: string | undefined) => !char || /\s/.test(char)

const EMPHASIS: Record<string, { one?: 'bold' | 'italic'; two: 'bold' | 'strike' | 'highlight' }> = {
  '*': { one: 'italic', two: 'bold' }, _: { one: 'italic', two: 'bold' }, '~': { two: 'strike' }, '=': { two: 'highlight' },
}

type Delimiters = {
  at: number
  length: number
  char: string
  left: number
  right: number
  opens: boolean
  closes: boolean
  looseOpen: boolean
  looseClose: boolean
  used: { at: number; length: number; mark: 'bold' | 'italic' | 'strike' | 'highlight'; opening: boolean; group: [number, number] }[]
}

type Token =
  | { type: 'break'; at: number; prefix: number }
  | { type: 'code'; at: number; ticks: number; close: number }
  | { type: 'atom'; at: number; length: number; name: string }
  | { type: 'escape'; at: number }
  | { type: 'delimiters'; run: Delimiters }
  | { type: 'tag'; at: number; length: number; mark: 'underline' | 'color'; color?: string; closing: boolean; group: [number, number]; lone: boolean; id: number }
  | ({ type: 'link'; at: number; group: [number, number] } & Omit<LinkParts, 'words'>)
  | { type: 'link-end'; at: number; end: number; group: [number, number] }

type LinePrefix = (at: number) => number

function scan(text: string, start: number, end: number, atoms: readonly AtomSyntax[], linePrefix?: LinePrefix): Token[] {
  const tokens: Token[] = []
  let i = start
  let lineStart = text.lastIndexOf('\n', start - 1) + 1
  let line: string | null = null
  let linkText = -1, linkEnd = -1
  let link: Extract<Token, { type: 'link' }> | null = null
  const lineOf = () => {
    if (line === null) { const next = text.indexOf('\n', lineStart); line = text.slice(lineStart, next < 0 ? text.length : next) }
    return line
  }
  while (i < end) {
    if (i === linkText) {
      tokens.push({ type: 'link-end', at: i, end: linkEnd, group: link!.group })
      i = linkEnd
      linkText = -1; link = null
      continue
    }
    const char = text[i]
    const limit = linkText >= 0 ? linkText : end
    if (char === '\n') {
      const prefix = linePrefix?.(i + 1) ?? 0
      tokens.push({ type: 'break', at: i, prefix })
      i += 1 + prefix
      lineStart = text.lastIndexOf('\n', i - 1) + 1
      line = null
      continue
    }
    if (char === '\\' && i + 1 < limit && ESCAPABLE.test(text[i + 1])) {
      tokens.push({ type: 'escape', at: i })
      i += 2
      continue
    }
    if (char === '`') {
      let n = 1
      while (text[i + n] === '`') n++
      const ticks = '`'.repeat(n)
      let close = text.indexOf(ticks, i + n)
      while (close >= 0 && close + n < limit && text[close + n] === '`') {
        let m = close
        while (text[m] === '`') m++
        close = text.indexOf(ticks, m)
      }
      if (close >= 0 && close + n <= limit && !(linePrefix && text.slice(i, close).includes('\n'))) {
        tokens.push({ type: 'code', at: i, ticks: n, close })
        i = close + n
        continue
      }
      i += n
      continue
    }
    if (linkText < 0 && atoms.length) {
      let length = 0, name = ''
      for (const atom of atoms) { length = atom.match(lineOf(), i - lineStart); if (length && i + length <= end) { name = atom.name; break }; length = 0 }
      if (length) {
        tokens.push({ type: 'atom', at: i, length, name })
        i += length
        continue
      }
    }
    if (char === '[' && linkText < 0) {
      LINK.lastIndex = i
      const found = LINK.exec(text)
      if (found && i + found[0].length <= end) {
        const { words: _words, ...parts } = linkParts(found, i)
        link = { type: 'link', at: i, ...parts, group: [i, parts.end] }
        tokens.push(link)
        linkText = link.close; linkEnd = link.end
        i++
        continue
      }
    }
    if (char === '<') {
      TAG.lastIndex = i
      const tag = TAG.exec(text)
      if (tag && i + tag[0].length <= limit) {
        tokens.push({ type: 'tag', at: i, length: tag[0].length, mark: tag[1] ? 'color' : 'underline', color: tag[1], closing: false, group: [i, end], lone: true, id: tokens.length })
        i += tag[0].length
        continue
      }
      const closing = text.startsWith('</span>', i) ? 7 : text.startsWith('</u>', i) ? 4 : 0
      if (closing && i + closing <= limit) {
        tokens.push({ type: 'tag', at: i, length: closing, mark: closing === 7 ? 'color' : 'underline', closing: true, group: [i, i + closing], lone: true, id: tokens.length })
        i += closing
        continue
      }
    }
    if (EMPHASIS[char]) {
      let r = 1
      while (i + r < limit && text[i + r] === char) r++
      const double = r >= 2
      if (double || EMPHASIS[char].one) {
        const previous = tokens[tokens.length - 1]
        const atLineStart = i === lineStart || text[i - 1] === '\n' || previous?.type === 'break' && previous.at + 1 + previous.prefix === i
        const before = i === start ? undefined : atLineStart ? '\n' : text[i - 1]
        const after = i + r < limit ? text[i + r] : undefined
        const lineClose = atLineStart && i > start && !isSpace(text[text.lastIndexOf('\n', i - 1) - 1]) && (!after || after === '\n')
        const opens = !isSpace(after) && !(char === '_' && isWord(before))
        const closes = (!isSpace(before) || lineClose) && !(char === '_' && isWord(after))
        tokens.push({ type: 'delimiters', run: { at: i, length: r, char, left: 0, right: 0, opens, closes, looseOpen: double && !opens && !!after && isSpace(before), looseClose: double && !closes && !!before && isSpace(after), used: [] } })
      }
      i += r
      continue
    }
    i++
  }
  if (linkText >= 0) tokens.push({ type: 'link-end', at: linkText, end: linkEnd, group: link!.group })
  return tokens
}

function pairDelimiters(tokens: Token[]) {
  const runs = tokens.flatMap(token => token.type === 'delimiters' ? [token.run] : [])
  const free = (run: Delimiters) => run.length - run.left - run.right
  for (let c = 0; c < runs.length; c++) {
    const closer = runs[c]
    if (!closer.closes && !closer.looseClose) continue
    while (free(closer) > 0) {
      let found = -1, use = 0
      for (let o = c - 1; o >= 0; o--) {
        const opener = runs[o]
        if (opener.char !== closer.char || !free(opener) || !(opener.opens || opener.looseOpen)) continue
        if (!opener.opens && !closer.closes) continue
        const either = opener.opens && opener.closes || closer.opens && closer.closes
        const a = free(opener), b = free(closer)
        if (either && (a + b) % 3 === 0 && (a % 3 || b % 3) && (a % 2 || b % 2)) continue
        const both = Math.min(free(opener), free(closer))
        use = both >= 2 ? 2 : EMPHASIS[closer.char].one ? 1 : 0
        if (!use) continue
        found = o
        break
      }
      if (found < 0) break
      const opener = runs[found]
      const open = opener.at + opener.length - opener.right - use, close = closer.at + closer.left
      const mark = use === 2 ? EMPHASIS[closer.char].two : EMPHASIS[closer.char].one!
      const group: [number, number] = [open, close + use]
      opener.used.push({ at: open, length: use, mark, opening: true, group })
      closer.used.push({ at: close, length: use, mark, opening: false, group })
      opener.right += use
      closer.left += use
    }
  }
}

function pairTags(tokens: Token[]) {
  const open: Record<'underline' | 'color', Extract<Token, { type: 'tag' }>[]> = { underline: [], color: [] }
  for (const token of tokens) {
    if (token.type !== 'tag') continue
    if (!token.closing) { open[token.mark].push(token); continue }
    const opener = open[token.mark].pop()
    if (!opener) continue
    opener.lone = token.lone = false
    opener.group = token.group = [opener.at, token.at + token.length]
    token.id = opener.id
  }
}

function pushText(text: string, from: number, to: number, base: number, marks: Marks, out: Run[]) {
  if (to <= from) return
  if (marks.href || marks.code) { out.push({ kind: 'text', from: base + from, to: base + to, ...marks }); return }
  const slice = text.slice(from, to)
  let last = 0
  for (const match of slice.matchAll(AUTOLINK)) {
    const index = match.index!
    if (index > last) out.push({ kind: 'text', from: base + from + last, to: base + from + index, ...marks })
    const url = match[0]
    out.push({ kind: 'text', from: base + from + index, to: base + from + index + url.length, ...marks, autolink: true, href: url.startsWith('www.') ? `https://${url}` : url })
    last = index + url.length
  }
  if (last < slice.length) out.push({ kind: 'text', from: base + from + last, to: base + to, ...marks })
}

function inline(text: string, start: number, end: number, base: number, out: Run[], atoms: readonly AtomSyntax[], linePrefix?: LinePrefix) {
  const tokens = scan(text, start, end, atoms, linePrefix)
  pairDelimiters(tokens)
  pairTags(tokens)
  const count = { bold: 0, italic: 0, strike: 0, highlight: 0, underline: 0 }
  const colors: { id: number; color: string }[] = []
  let href: string | undefined, title: string | undefined, linkSource: string | undefined
  let from = start
  const marks = (): Marks => {
    const on: Marks = {}
    if (count.bold) on.bold = true
    if (count.italic) on.italic = true
    if (count.strike) on.strike = true
    if (count.highlight) on.highlight = true
    if (count.underline) on.underline = true
    for (const { color } of colors) { if (BACKGROUND.test(color)) on.background = color.replace(BACKGROUND, ''); else on.color = color }
    if (href !== undefined) on.href = href
    if (title !== undefined) on.title = title
    if (linkSource !== undefined) on.linkSource = linkSource
    return on
  }
  const flush = (to: number) => pushText(text, from, to, base, marks(), out)
  const syntax = (at: number, to: number, group: [number, number], lone = false) => {
    flush(at)
    out.push({ kind: 'syntax', from: base + at, to: base + to, group: [base + group[0], base + group[1]], ...(lone ? { lone: true as const } : {}) })
    from = to
  }
  for (const token of tokens) {
    switch (token.type) {
      case 'break':
        flush(token.at)
        out.push({ kind: 'break', from: base + token.at, to: base + token.at + 1 })
        if (token.prefix) out.push({ kind: 'syntax', from: base + token.at + 1, to: base + token.at + 1 + token.prefix, prefix: true })
        from = token.at + 1 + token.prefix
        break
      case 'code': {
        const group: [number, number] = [token.at, token.close + token.ticks]
        syntax(token.at, token.at + token.ticks, group)
        if (token.close > from) out.push({ kind: 'text', from: base + from, to: base + token.close, ...marks(), code: true })
        from = token.close
        syntax(token.close, token.close + token.ticks, group)
        break
      }
      case 'atom':
        flush(token.at)
        out.push({ kind: 'atom', atom: token.name, from: base + token.at, to: base + token.at + token.length, ...marks(), ...(token.name === 'equation' ? { group: [base + token.at, base + token.at + token.length] as [number, number] } : {}) })
        from = token.at + token.length
        break
      case 'escape':
        flush(token.at)
        out.push({ kind: 'syntax', from: base + token.at, to: base + token.at + 1, escape: true })
        from = token.at + 1
        break
      case 'delimiters':
        for (const use of [...token.run.used].sort((a, b) => a.at - b.at)) {
          if (!use.opening) { flush(use.at); count[use.mark]--; from = use.at }
          syntax(use.at, use.at + use.length, use.group)
          if (use.opening) count[use.mark]++
        }
        break
      case 'tag':
        syntax(token.at, token.at + token.length, token.group, token.lone)
        if (token.closing) {
          if (token.lone) break
          if (token.mark === 'underline') count.underline--
          else colors.splice(colors.findIndex(each => each.id === token.id), 1)
        } else if (token.mark === 'underline') count.underline++
        else colors.push({ id: token.id, color: token.color! })
        break
      case 'link':
        syntax(token.at, token.at + 1, token.group)
        ;({ href, title, linkSource } = token)
        break
      case 'link-end':
        flush(token.at)
        from = token.at
        href = title = linkSource = undefined
        syntax(token.at, token.end, token.group)
        break
    }
  }
  flush(end)
}

export function blockRuns(block: Block, atoms: readonly AtomSyntax[] = DEFAULT_ATOMS): readonly Run[] {
  let read = readBlocks.get(block)
  if (!read) readBlocks.set(block, read = new WeakMap())
  let runs = read.get(atoms)
  if (!runs) {
    const same = latest && latest.atoms === atoms && latest.source === block.source && latest.kind === block.kind && latest.prefix === block.prefix
    runs = same ? latest!.runs : readRuns(block, atoms)
    read.set(atoms, runs)
    latest = { atoms, source: block.source, kind: block.kind, prefix: block.prefix, runs }
  }
  return runs
}
const readBlocks = new WeakMap<Block, WeakMap<readonly AtomSyntax[], readonly Run[]>>()
let latest: { atoms: readonly AtomSyntax[]; source: string; kind: Block['kind']; prefix: number; runs: readonly Run[] } | null = null

function readRuns(block: Block, atoms: readonly AtomSyntax[]): Run[] {
  const runs: Run[] = []
  const lines = block.source.split('\n')
  const closed = block.kind === 'code' && codeClosed(block)
  if (block.kind === 'equation') return [{ kind: 'atom', atom: 'equation-block', from: 0, to: block.source.length, group: [0, block.source.length] }]
  if (block.kind === 'columns') return [{ kind: 'atom', atom: 'columns', from: 0, to: block.source.length }]
  if (block.kind === 'toc') return [{ kind: 'atom', atom: 'toc', from: 0, to: block.source.length }]
  if (block.kind === 'tabs') return [{ kind: 'atom', atom: 'tabs', from: 0, to: block.source.length }]
  const fenced = fencedAtom(block, atoms)
  if (fenced) return [{ kind: 'atom', atom: fenced.name, from: 0, to: block.source.length, group: [0, block.source.length] }]
  if (block.kind === 'paragraph') {
    inline(block.source, 0, block.source.length, 0, runs, atoms)
    return runs
  }
  if (block.kind === 'quote' || block.kind === 'callout') {
    const first = block.kind === 'callout' ? block.prefix : QUOTE.exec(lines[0])?.[0].length ?? 0
    if (first) runs.push({ kind: 'syntax', from: 0, to: first, prefix: true })
    inline(block.source, first, block.source.length, 0, runs, atoms, at => {
      const next = block.source.indexOf('\n', at)
      return QUOTE.exec(block.source.slice(at, next < 0 ? block.source.length : next))?.[0].length ?? 0
    })
    return runs
  }
  if (block.kind === 'bullet' && lines.length > 1) {
    runs.push({ kind: 'syntax', from: 0, to: block.prefix, prefix: true })
    inline(block.source, block.prefix, block.source.length, 0, runs, atoms, at => /^ */.exec(block.source.slice(at))![0].length)
    return runs
  }
  if (block.kind === 'table') {
    let at = 0
    for (const cell of tableRows(block.source).flat()) {
      if (cell.from > at) runs.push({ kind: 'syntax', from: at, to: cell.from, prefix: true })
      inline(cell.text, 0, cell.text.length, cell.from, runs, atoms)
      at = cell.to
    }
    if (at < block.source.length) runs.push({ kind: 'syntax', from: at, to: block.source.length, prefix: true })
    return runs
  }
  let at = 0
  lines.forEach((line, index) => {
    if (index) runs.push({ kind: 'break', from: at - 1, to: at })
    if (block.kind === 'code') {
      if (index === 0 || (closed && index === lines.length - 1)) runs.push({ kind: 'syntax', from: at, to: at + line.length, prefix: true })
      else if (line) runs.push({ kind: 'text', from: at, to: at + line.length, code: true })
    } else if (block.kind === 'divider') {
      runs.push({ kind: 'syntax', from: at, to: at + line.length, prefix: true })
    } else {
      const prefix = index === 0 && (block.kind === 'heading' || block.kind === 'bullet') ? block.prefix : 0
      if (prefix) runs.push({ kind: 'syntax', from: at, to: at + prefix, prefix: true })
      inline(line, prefix, line.length, at, runs, atoms)
    }
    at += line.length + 1
  })
  return runs
}
