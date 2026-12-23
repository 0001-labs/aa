import { DEFAULT_ATOMS, blockRuns, fencedAtom, linkAround, parseBlocks, readColumns, readTabs, type AtomSyntax, type Block } from './markdown'
import type { CommentRange, TextEdit } from './comments'

export const COMMENT_QUOTE = 1000

export type MarkdownElement = { kind: string; from: number; to: number; source: string }

const BLOCK_NAMES: Partial<Record<Block['kind'], string>> = { bullet: 'list-item', toc: 'contents' }

function blockName(block: Block, atoms: readonly AtomSyntax[]): string {
  if (block.kind !== 'code') return BLOCK_NAMES[block.kind] ?? block.kind
  return fencedAtom(block, atoms)?.name ?? (/^ {0,3}(?:`{3,}|~{3,})[ \t]*diagram\b/.test(block.source) ? 'diagram' : 'code')
}

export function elementsIn(text: string, atoms: readonly AtomSyntax[] = DEFAULT_ATOMS): MarkdownElement[] {
  const found: MarkdownElement[] = []
  const add = (kind: string, from: number, to: number) => { found.push({ kind, from, to, source: text.slice(from, to) }) }
  const blocks = parseBlocks(text)
  blocks.forEach((block, index) => {
    const end = block.start + block.source.length
    if (block.kind === 'bullet' && blocks[index - 1]?.kind !== 'bullet') {
      let last = index
      while (blocks[last + 1]?.kind === 'bullet') last++
      add('list', block.start, blocks[last].start + blocks[last].source.length)
    }
    if (block.source.trim()) add(blockName(block, atoms), block.start, end)
    if (block.kind === 'code' || block.kind === 'equation') return
    if (block.kind === 'columns' || block.kind === 'tabs') {
      let after = 0
      for (const part of block.kind === 'columns' ? readColumns(block.source) : readTabs(block.source).map(tab => tab.content)) {
        const at = part.trim() ? block.source.indexOf(part, after) : -1
        if (at < 0) continue
        after = at + part.length
        for (const inner of elementsIn(part, atoms)) add(inner.kind, block.start + at + inner.from, block.start + at + inner.to)
      }
      return
    }
    const links = new Set<number>()
    for (const run of blockRuns(block, atoms)) {
      if (run.kind === 'atom') add(run.atom!, block.start + run.from, block.start + run.to)
      if (run.kind !== 'text' || !run.href) continue
      const link = linkAround(block.source, run.from, run.to) ?? run
      if (links.has(link.from)) continue
      links.add(link.from)
      add('link', block.start + link.from, block.start + link.to)
    }
  })
  return found
}

export const quoteOf = (text: string, from: number, to: number) => text.slice(from, Math.min(to, from + COMMENT_QUOTE))

export function likeness(a: string, b: string): number {
  const most = Math.max(a.length, b.length), least = Math.min(a.length, b.length)
  let head = 0, tail = 0
  while (head < least && a[head] === b[head]) head++
  while (tail < least - head && a[a.length - 1 - tail] === b[b.length - 1 - tail]) tail++
  return most ? (head + tail) / most : 0
}

export function relocateElement({ from, to, quote }: CommentRange, text: string): { from: number; to: number } | null {
  if (!quote) return null
  const blocks = parseBlocks(text).map(block => ({ from: block.start, to: block.start + block.source.length }))
  const endAt = (at: number) => blocks.filter(block => block.from <= at).at(-1)?.to ?? at
  const reach = (at: number) => quote.length < COMMENT_QUOTE ? at + quote.length : Math.max(endAt(at), endAt(Math.min(text.length, at + quote.length) - 1))
  if (text.startsWith(quote, from) && reach(from) === to) return { from, to }
  const starts = new Set(blocks.map(block => block.from)), ends = new Set(blocks.map(block => block.to))
  let best: { from: number; whole: boolean } | null = null
  for (let at = text.indexOf(quote); at >= 0; at = text.indexOf(quote, at + 1)) {
    const whole = starts.has(at) && ends.has(reach(at))
    if (!best || (whole && !best.whole) || (whole === best.whole && Math.abs(at - from) < Math.abs(best.from - from))) best = { from: at, whole }
  }
  if (best) return { from: best.from, to: reach(best.from) }
  let alike: { from: number; to: number; score: number } | null = null
  const held = parseBlocks(quote).length
  blocks.forEach((block, index) => {
    for (let size = Math.max(1, held - 2); size <= held + 2; size++) {
      const last = blocks[index + size - 1]
      if (!last) return
      const score = likeness(quote, quoteOf(text, block.from, last.to))
      if (score < 0.5 || (alike && (score < alike.score || (score === alike.score && Math.abs(block.from - from) >= Math.abs(alike.from - from))))) continue
      alike = { from: block.from, to: last.to, score }
    }
  })
  const found = alike as { from: number; to: number } | null
  return found && { from: found.from, to: found.to }
}

export function moveElement(range: { from: number; to: number }, mapped: { from: number; to: number } | null, edit: TextEdit, before: string, after: string): { from: number; to: number } | null {
  if (edit.start === range.to && edit.end === range.to && edit.text.startsWith('\n')) return { from: range.from, to: range.to }
  if (!mapped) return null
  const was = parseBlocks(before)
  if (!was.some(block => block.start === range.from) || !was.some(block => block.start + block.source.length === range.to)) return mapped
  const now = parseBlocks(after)
  const last = mapped.to - (/\n*$/.exec(after.slice(mapped.from, mapped.to))?.[0].length ?? 0)
  const first = now.filter(block => block.start <= mapped.from).at(-1), end = now.filter(block => block.start <= Math.max(mapped.from, last - 1)).at(-1)
  const moved = first && end ? { from: first.start, to: end.start + end.source.length } : mapped
  const crosses = (at: number) => edit.start < at && edit.end > at
  return (crosses(range.from) || crosses(range.to)) && likeness(before.slice(range.from, range.to), after.slice(moved.from, moved.to)) < 0.5 ? null : moved
}
