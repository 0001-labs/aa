import { blockRuns, fencedAtom, DEFAULT_ATOMS, type AtomSyntax, type Block, type Run } from './markdown'
import { NARROWEST, tableAlignments, tableRows, tableWidths } from './table'
import { word } from './words'
import { iconMask } from './icons'
import { initialOf } from './comments'
import { navigationUrl } from './urls'

export type Decoration = { from: number; to: number; className: string; label?: string; attributes?: Record<string, string> }

export type AtomDrawer = (name: string, source: string) => HTMLElement

export function atomElement(name: string, source: string, document: Document = globalThis.document): HTMLElement {
  const element = document.createElement('span')
  element.className = 'aa-atom'
  element.contentEditable = 'false'
  element.dataset.atom = name
  element.dataset.source = source
  return element
}

const isElement = (node: Node): node is HTMLElement => node.nodeType === 1
const isAtom = (node: Node): boolean => isElement(node) && node.classList.contains('aa-atom')

export type Reveal = { from: number; to: number } | null

const touches = (reveal: Reveal, from: number, to: number) => !!reveal && reveal.from <= to && reveal.to >= from

const ADDRESS_LENGTH = 56
const ADDRESS_FADE = 6

export function addressFold(run: Run, text: string): { shown: number; end: number; more: boolean } | null {
  if (!run.href || run.code || /\s/.test(text)) return null
  const lead = /^(?:https?:\/\/(?:www\.)?|www\.)/.exec(text)?.[0].length ?? 0
  if (!lead || lead === text.length) return null
  const last = text.endsWith('/') ? text.length - 1 : text.length
  if (last - lead <= ADDRESS_LENGTH) return { shown: lead, end: last, more: false }
  const near = text.slice(lead, lead + ADDRESS_LENGTH).search(/[-_/.?&=#][^-_/.?&=#]*$/)
  return { shown: lead, end: lead + (near > ADDRESS_LENGTH / 2 ? near : ADDRESS_LENGTH), more: true }
}

export function revealKey(block: Block, reveal: Reveal, atoms: readonly AtomSyntax[] = DEFAULT_ATOMS): string {
  if (!reveal || fencedAtom(block, atoms)) return ''
  const groups: string[] = []
  let addresses = 0
  for (const run of blockRuns(block, atoms)) {
    if (run.kind === 'text' && addressFold(run, block.source.slice(run.from, run.to)) && ++addresses && touches(reveal, run.from, run.to)) groups.push(`address ${addresses}`)
    if (run.kind !== 'atom' || !run.group) continue
    if (reveal.from <= run.group[1] && reveal.to >= run.group[0]) groups.push(`${run.group[0]}-${run.group[1]}`)
  }
  const body = block.kind === 'callout' && block.source.includes('\n') && reveal.to > block.source.indexOf('\n')
  return groups.length || body ? `on:${groups.join(',')}${body ? ':body' : ''}` : ''
}


const lookOf = (run: Run) => `${run.href ?? ''}|${run.title ?? ''}|${run.bold ? 'b' : ''}${run.italic ? 'i' : ''}${run.strike ? 's' : ''}${run.underline ? 'u' : ''}${run.code ? 'c' : ''}${run.highlight ? 'h' : ''}|${run.color ?? ''}|${run.background ?? ''}`
const looks = new WeakMap<Node, string>()

function wordsOf(document: Document, run: Run, text: string, decorations: readonly Decoration[], base = 0, fold: ReturnType<typeof addressFold> = null): HTMLElement {
  const href = run.href ? navigationUrl(run.href) : null
  const node = href ? document.createElement('a') : document.createElement('span')
  if (href) { (node as HTMLAnchorElement).href = href; node.className = 'aa-link'; (node as HTMLAnchorElement).rel = 'noopener'; node.title = run.title ?? href }
  if (run.bold) node.classList.add('aa-b')
  if (run.italic) node.classList.add('aa-i')
  if (run.strike) node.classList.add('aa-s')
  if (run.underline) node.classList.add('aa-u')
  if (run.color) node.dataset.color = run.color
  if (run.background) { node.classList.add('aa-bg'); node.dataset.fill = run.background }
  if (run.code) { node.classList.add('aa-c'); node.spellcheck = false }
  if (run.highlight) node.classList.add('aa-highlight')
  node.textContent = text
  looks.set(node, lookOf(run))
  decorateNode(node, base + run.from, decorations)
  if (fold && node.childNodes.length === 1 && node.firstChild!.nodeType === 3) {
    const fade = fold.more ? fold.end - ADDRESS_FADE : fold.end
    node.replaceChildren(hiddenSyntax(document, text.slice(0, fold.shown)), text.slice(fold.shown, fade))
    if (fold.more) { const end = document.createElement('span'); end.className = 'aa-link-fade'; end.textContent = text.slice(fade, fold.end); node.append(end) }
    if (fold.end < text.length) node.append(hiddenSyntax(document, text.slice(fold.end)))
  }
  return node
}

function data(element: HTMLElement, name: string, value: string | undefined) {
  if (value === undefined) delete element.dataset[name]
  else element.dataset[name] = value
}
function property(element: HTMLElement, name: string, value: string | undefined) {
  if (value === undefined) element.style.removeProperty(name)
  else element.style.setProperty(name, value)
}

function hiddenSyntax(document: Document, text: string): HTMLElement {
  const span = document.createElement('span')
  span.className = 'aa-syntax'
  span.setAttribute('data-hidden', '')
  span.textContent = text
  return span
}

export function stillShows(element: HTMLElement, was: Block, block: Block, atoms: readonly AtomSyntax[] = DEFAULT_ATOMS): boolean {
  if (block.kind !== was.kind || block.kind === 'table' || block.kind === 'callout' || block.prefix !== was.prefix || block.level !== was.level || block.checked !== was.checked || block.number !== was.number || block.depth !== was.depth) return false
  if (block.kind === 'heading' && !block.source.slice(block.prefix).trim() !== !was.source.slice(was.prefix).trim()) return false
  if (block.kind === 'code' && !!fencedAtom(block, atoms) !== !!fencedAtom(was, atoms)) return false
  let child = element.firstChild as ChildNode | null
  let visible = false, lastBreak = false
  for (const run of blockRuns(block, atoms)) {
    lastBreak = run.kind === 'break'
    if (run.kind === 'atom') return false
    if (run.kind === 'break') {
      if (!child || (child as HTMLElement).tagName !== 'BR' || !('line' in (child as HTMLElement).dataset)) return false
      child = child.nextSibling
      continue
    }
    const text = block.source.slice(run.from, run.to)
    if (!text) continue
    if (run.kind === 'text') visible = true
    const folded = run.kind === 'text' && !!(child as HTMLElement | null)?.querySelector?.(':scope > .aa-syntax')
    if (!child || (folded ? child.textContent !== text : child.childNodes.length !== 1 || child.firstChild!.nodeType !== 3 || (child.firstChild as Text).data !== text)) return false
    if (run.kind === 'syntax' ? !(child as HTMLElement).classList?.contains('aa-syntax') : looks.get(child) !== lookOf(run)) return false
    child = child.nextSibling
  }
  if (!visible || lastBreak) return !!child && (child as HTMLElement).tagName === 'BR' && 'filler' in (child as HTMLElement).dataset && !child.nextSibling
  return !child
}

export function renderBlock(element: HTMLElement, block: Block, reveal: Reveal, atoms: readonly AtomSyntax[] = DEFAULT_ATOMS, draw?: AtomDrawer, decorations: readonly Decoration[] = []) {
  const document = element.ownerDocument
  draw ??= (name, source) => { const atom = atomElement(name, source, document); atom.textContent = source; return atom }
  element.className = 'aa-block'
  element.dataset.kind = block.kind
  for (const name of ['spellcheck', 'autocorrect', 'autocapitalize']) {
    if (block.kind === 'code') element.setAttribute(name, name === 'spellcheck' ? 'false' : 'off')
    else element.removeAttribute(name)
  }
  data(element, 'level', block.level ? String(block.level) : undefined)
  data(element, 'checked', block.checked === undefined ? undefined : String(block.checked))
  element.toggleAttribute('data-active', !!reveal)
  element.toggleAttribute('data-empty', block.kind === 'heading' && !block.source.slice(block.prefix).trim())
  element.dataset.reveal = revealKey(block, reveal, atoms)
  element.style.setProperty('--aa-depth', String(block.depth ?? 0))
  data(element, 'number', block.number === undefined ? undefined : String(block.number))
  const callout = block.kind === 'callout', box = callout && !!block.box
  const picture = box && block.icon && /^https?:\/\//i.test(block.icon) ? block.icon : undefined
  element.toggleAttribute('data-box', box)
  data(element, 'icon', box && !picture ? block.icon : undefined)
  element.toggleAttribute('data-picture', !!picture)
  property(element, '--aa-callout-picture', picture && `url("${picture.replace(/["\\\s]/g, char => encodeURIComponent(char))}")`)
  data(element, 'fill', box ? block.color : undefined)
  property(element, '--aa-callout-icon', callout && !box ? iconMask(block.folded ? 'toggle' : block.callout === 'tip' ? 'check' : block.callout === 'warning' || block.callout === 'caution' ? 'callout' : 'note') : undefined)
  data(element, 'callout', callout ? block.callout : undefined)
  element.toggleAttribute('data-folded', callout && !!block.folded)
  element.toggleAttribute('data-body-active', callout && !!reveal && reveal.to > block.source.indexOf('\n') && block.source.includes('\n'))
  if (block.kind === 'table') { renderTable(element, block, reveal, decorations, atoms); renderCarets(element, decorations); return }
  const fenced = fencedAtom(block, atoms)
  element.toggleAttribute('data-drawn', !!fenced || block.kind === 'columns' || block.kind === 'tabs' || block.kind === 'toc')
  data(element, 'fence', fenced?.name)
  if (block.kind === 'code' && !fenced) {
    element.style.setProperty('--aa-copy-icon', iconMask('copy'))
    element.style.setProperty('--aa-copied-icon', iconMask('check'))
  } else {
    element.style.removeProperty('--aa-copy-icon')
    element.style.removeProperty('--aa-copied-icon')
  }

  const kept = new Map<string, HTMLElement[]>()
  for (const atom of element.querySelectorAll<HTMLElement>('.aa-atom')) {
    const key = `${atom.dataset.atom}\u0000${atom.dataset.source}`
    kept.set(key, [...(kept.get(key) ?? []), atom])
  }

  const fragment = document.createDocumentFragment()
  const body = document.createElement('span')
  body.className = 'aa-callout-body'
  let destination: DocumentFragment | HTMLElement = fragment
  let visible = false
  let lastBreak = false
  for (const run of blockRuns(block, atoms)) {
    if (block.kind === 'callout' && run.from >= block.source.indexOf('\n') && block.source.includes('\n') && destination === fragment) { fragment.append(body); destination = body }
    lastBreak = run.kind === 'break'
    if (run.kind === 'break') { const line = document.createElement('br'); line.dataset.line = ''; destination.append(line); continue }
    const text = block.source.slice(run.from, run.to)
    if (!text) continue
    if (run.kind === 'atom') {
      if (run.group && reveal && !fenced && reveal.from <= run.to && reveal.to >= run.from) destination.append(document.createTextNode(text))
      else destination.append(kept.get(`${run.atom}\u0000${text}`)?.shift() ?? draw(run.atom!, text))
      visible = true
      continue
    }
    if (run.kind === 'syntax') { destination.append(hiddenSyntax(document, text)); continue }
    visible = true
    destination.append(wordsOf(document, run, text, decorations, 0, touches(reveal, run.from, run.to) ? null : addressFold(run, text)))
  }
  if (!visible || lastBreak) {
    const filler = document.createElement('br')
    filler.dataset.filler = ''
    fragment.append(filler)
  }
  element.replaceChildren(fragment)
  renderCarets(element, decorations)
}

function decorateNode(node: HTMLElement, offset: number, decorations: readonly Decoration[]) {
  const document = node.ownerDocument
  const text = node.textContent ?? ''
  const ranges = decorations.filter(range => range.from < offset + text.length && range.to > offset)
  if (!ranges.length) return
  const points = [...new Set([0, text.length, ...ranges.flatMap(range => [Math.max(0, range.from - offset), Math.min(text.length, range.to - offset)])])].sort((a, b) => a - b)
  node.replaceChildren()
  for (let i = 1; i < points.length; i++) {
    const start = points[i - 1], end = points[i]
    const span = document.createElement('span')
    span.textContent = text.slice(start, end)
    for (const range of ranges) if (range.from < offset + end && range.to > offset + start) {
      span.classList.add(...range.className.split(/\s+/).filter(Boolean))
      if (range.label) span.title = range.label
      for (const [name, value] of Object.entries(range.attributes ?? {})) span.setAttribute(name, span.hasAttribute(name) ? `${span.getAttribute(name)} ${value}` : value)
    }
    node.append(span)
  }
}

function renderCarets(element: HTMLElement, decorations: readonly Decoration[]) {
  const document = element.ownerDocument
  for (const caret of decorations.filter(range => range.from === range.to && range.from >= 0 && range.from <= readBlock(element).length)) {
    const marker = document.createElement('span'); marker.className = `${caret.className} aa-peer-caret`; marker.contentEditable = 'false'; marker.dataset.label = caret.label ?? ''; if (caret.label) marker.dataset.initial = initialOf(caret.label); marker.title = caret.label ?? ''
    const point = pointAt(element, caret.from)
    const range = document.createRange(); range.setStart(point.node, point.offset); range.collapse(true); range.insertNode(marker)
  }
}

function hidePipeEscapes(element: HTMLElement): HTMLElement {
  if (!element.textContent?.includes('\\|')) return element
  const walker = element.ownerDocument.createTreeWalker(element, NodeFilter.SHOW_TEXT)
  const texts: Text[] = []
  for (let node = walker.nextNode(); node; node = walker.nextNode()) if ((node as Text).data.includes('\\|') && !isHidden(node)) texts.push(node as Text)
  for (const text of texts) {
    const parts = text.data.split('\\|')
    text.replaceWith(...parts.flatMap((part, index) => index ? [hiddenSyntax(element.ownerDocument, '\\'), element.ownerDocument.createTextNode('|' + part)] : [element.ownerDocument.createTextNode(part)]))
  }
  return element
}

function renderTable(element: HTMLElement, block: Block, reveal: Reveal, decorations: readonly Decoration[], atoms: readonly AtomSyntax[]) {
  const document = element.ownerDocument
  element.contentEditable = 'false'
  const rows = tableRows(block.source), alignments = tableAlignments(block.source), widths = tableWidths(block.source)
  if (widths.some(width => width !== null)) element.style.setProperty('--aa-table-columns', widths.map(width => width === null ? 'minmax(0, 1fr)' : `calc(${width} * var(--aa-unit))`).join(' '))
  else element.style.removeProperty('--aa-table-columns')
  const columns = Math.max(1, rows[0]?.length ?? 1)
  element.style.setProperty('--aa-table-auto', `${columns > 1 ? `repeat(${columns - 1}, round(down, calc(100% / ${columns}), var(--aa-unit))) ` : ''}minmax(0, 1fr)`)
  const fragment = document.createDocumentFragment()
  let offset = 0
  rows.forEach((cells, row) => {
    const line = document.createElement('span')
    line.className = 'aa-table-row'
    line.style.setProperty('--aa-columns', String(cells.length))
    cells.forEach((cell, column) => {
      const node = document.createElement('span')
      node.className = 'aa-table-cell'
      node.dataset.cell = `${row}:${column}`
      if (alignments[column]) node.dataset.align = alignments[column]!
      node.dataset.from = String(cell.from)
      node.dataset.to = String(cell.to)
      node.contentEditable = element.dataset.readonly === 'true' ? 'false' : 'true'
      const leading = hiddenSyntax(document, block.source.slice(offset, cell.from))
      const content = document.createElement('span')
      if (row === 0 && !cell.text && element.dataset.readonly !== 'true') content.dataset.tablePlaceholder = word('Header')
      const filler = () => { const br = document.createElement('br'); br.dataset.filler = ''; return br }
      let at = 0
      for (const part of cell.text.split(/(<br\s*\/?>)/i)) {
        const base = cell.from + at
        at += part.length
        if (/^<br\s*\/?>$/i.test(part)) { content.append(filler(), hiddenSyntax(document, part)); continue }
        for (const run of blockRuns({ kind: 'paragraph', source: part, prefix: 0 }, atoms)) {
          const text = part.slice(run.from, run.to)
          if (!text) continue
          if (run.kind === 'syntax') content.append(hiddenSyntax(document, text))
          else if (run.kind === 'text') content.append(hidePipeEscapes(wordsOf(document, run, text, decorations, base, touches(reveal, base + run.from, base + run.to) ? null : addressFold(run, text))))
          else content.append(document.createTextNode(text))
        }
      }
      if (!cell.text || /<br\s*\/?>$/i.test(cell.text)) content.append(filler())
      if (row === 0) {
        const handle = document.createElement('span')
        handle.className = 'ds-table-column-resize'
        handle.contentEditable = 'false'
        handle.tabIndex = 0
        handle.setAttribute('data-aa-interactive', '')
        handle.setAttribute('role', 'separator')
        handle.setAttribute('aria-orientation', 'vertical')
        handle.setAttribute('aria-label', word('Column width'))
        handle.setAttribute('aria-valuemin', String(NARROWEST))
        handle.setAttribute('aria-valuenow', String(widths[column] ?? NARROWEST))
        node.append(handle)
      }
      node.append(leading, content)
      line.append(node)
      offset = cell.to
    })
    fragment.append(line)
  })
  fragment.append(hiddenSyntax(document, block.source.slice(offset)))
  element.replaceChildren(fragment)
}

export function readBlock(element: HTMLElement): string {
  let out = ''
  let breaks = 0, hidden = ''
  const settle = () => { out += '\n'.repeat(breaks) + hidden; breaks = 0; hidden = '' }
  const walk = (node: Node) => {
    for (let child = node.firstChild; child; child = child.nextSibling) {
      if (child.nodeType === Node.TEXT_NODE) {
        const text = (child as Text).data
        if (!text) continue
        if (breaks && isHidden(child)) { hidden += text; continue }
        settle()
        out += text.includes('\u00a0') ? text.replace(/\u00a0/g, ' ') : text
        continue
      }
      if (!(isElement(child))) continue
      if (isAtom(child)) { settle(); out += child.dataset.source ?? ''; continue }
      if (child.tagName === 'BR') {
        if ('filler' in child.dataset) settle()
        else if ('line' in child.dataset) { settle(); out += '\n' }
        else breaks++
        continue
      }
      if ((child.tagName === 'DIV' || child.tagName === 'P') && out && !out.endsWith('\n')) out += '\n'
      walk(child)
    }
  }
  walk(element)
  breaks = Math.max(0, breaks - 1)
  settle()
  return out
}

function isHidden(node: Node): boolean {
  const parent = node.parentElement
  return !!parent && !!parent.closest('.aa-syntax[data-hidden]')
}

export function offsetIn(element: HTMLElement, node: Node, nodeOffset: number): number {
  let count = 0
  let found = -1
  const walk = (parent: Node): boolean => {
    let index = 0
    for (let child = parent.firstChild; child; child = child.nextSibling, index++) {
      if (parent === node && index === nodeOffset) { found = count; return true }
      if (child === node && child.nodeType === Node.TEXT_NODE) { found = count + nodeOffset; return true }
      if (child.nodeType === Node.TEXT_NODE) { count += (child as Text).length; continue }
      if (!(isElement(child))) continue
      if (isAtom(child)) {
        const length = (child.dataset.source ?? '').length
        if (child === node || child.contains(node)) { found = child === node && nodeOffset === 0 ? count : count + length; return true }
        count += length
        continue
      }
      if (child.tagName === 'BR') { count += 'filler' in child.dataset ? 0 : 1; continue }
      if (walk(child)) return true
    }
    if (parent === node && nodeOffset >= index) { found = count; return true }
    return false
  }
  if (node === element || element.contains(node)) walk(element)
  return found < 0 ? count : found
}

export function pointAt(element: HTMLElement, offset: number): { node: Node; offset: number } {
  if (element.dataset.kind === 'table') {
    const cell = Array.from(element.querySelectorAll<HTMLElement>('[data-cell]')).find(cell => offset >= Number(cell.dataset.from) && offset <= Number(cell.dataset.to))
    if (cell?.lastElementChild) return pointAt(cell.lastElementChild as HTMLElement, offset - Number(cell.dataset.from))
  }

  let count = 0
  let result: { node: Node; offset: number } | null = null
  const walk = (parent: Node): boolean => {
    const children = Array.from(parent.childNodes)
    for (let index = 0; index < children.length; index++) {
      const child = children[index]
      if (child.nodeType === Node.TEXT_NODE) {
        const length = (child.textContent ?? '').length
        if (!isHidden(child) && offset <= count + length) { result = { node: child, offset: Math.max(0, offset - count) }; return true }
        count += length
        continue
      }
      if (!(isElement(child))) continue
      if (isAtom(child)) {
        const length = (child.dataset.source ?? '').length
        if (offset === count) { result = { node: parent, offset: index }; return true }
        if (offset <= count + length) { result = { node: parent, offset: index + 1 }; return true }
        count += length
        continue
      }
      if (child.tagName === 'BR') {
        if ('filler' in child.dataset) { if (offset <= count) { result = { node: parent, offset: index }; return true }; continue }
        if (offset === count) { result = { node: parent, offset: index }; return true }
        count += 1
        if (offset === count && index === children.length - 1) { result = { node: parent, offset: index + 1 }; return true }
        continue
      }
      if (walk(child)) return true
    }
    return false
  }
  walk(element)
  return result ?? { node: element, offset: element.childNodes.length }
}
