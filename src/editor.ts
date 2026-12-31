import { createSourceEditor, type SourceCommentsOptions } from './comments-editor'
import { exportMarkdown, hasCommentSource } from './comments-markdown'

import { EQUATION, blockRuns, codeBody, codeClosed, fencedAtom, linkAround, parseBlocks, readPicture, writeColumns, writeTabs, type Block, type TextColor, type BackgroundColor, type CalloutColor } from './markdown'
import { lineBreakIn } from './markdown'
import { fromMarkdown, toMarkdown, replaceRange, setSource, splitAt, liftPrefix, joinWithPrevious, joinWithNext, wrapSelection, colorSelection, backgroundSelection, toggleBox, sliceMarkdown, order, comparePos, select, turnInto, moveBlocks, duplicateBlocks, deleteBlocks, type BlockSelection, type TurnKind, type Pos } from './document'
import { History, oneStep, type ChangeKind, type Snapshot } from './history'
import { BOLD, CODE, HIGHLIGHT, ITALIC, STRIKE, isWritten, markOf, wordEdges, wornAt, editBlock, type Carry } from './rich'
import { renderBlock, readBlock, offsetIn, pointAt, revealKey, stillShows, atomElement, type Reveal, type Decoration } from './render'
import { indentBlocks, isEmptyLine, renumber, toggleCallout, setCallout } from './document'
import { morePasted, htmlToMarkdown, type PastedPicture } from './paste'
import { cellAt, cellIndex, cellRange, cellSource, editTable, fromTSV, inOneCell, setTableWidths, tableAlignments, tableRows, tableWidths, writeTable, type Cell, type TableAction } from './table'
import { resizeColumns } from './table-resize'
import { createControls, type Command, type ToolbarAction } from './controls'
import { paintSelection } from './selection'
import { holdingAcross, releaseAcross, selectAcrossBlocks, selectFromTo } from './span'
import type { Correction, Corrector } from './correction'
import { shimmer } from './shimmer'
import { drawStyles } from './styles'
import { buttonMentions, buttonPartialAtom, createTableOfContents } from './partials'
import { createMentionMenu, mentionAtom, mentionCommand, type Mentions } from './mentions'
import { lazy } from './lazy'
import { createCommentsView, type CommentsView } from './comments-view'
import type { AnchoredThread, CommentKind, CommentStore } from './comments'
import { word } from './words'
import { imageAtom, squareIn, type Atom } from './atoms'
import { caretAt } from './placement'
import { createNesting, followChange } from './nesting'

export type EditorOptions = {
  value?: string
  readOnly?: boolean
  placeholder?: string
  blockPlaceholder?: string
  onChange?: (value: string) => void
  onSubmit?: () => void
  atoms?: readonly Atom[]
  partials?: boolean
  mentions?: Mentions
  onFiles?: (files: File[]) => void
  onPastedPictures?: (pictures: PastedPicture[]) => string
  nonModalSheets?: boolean
  toolbar?: boolean | readonly ToolbarAction[]
  commands?: readonly Command[]
  blockCommands?: readonly Command[]
  menus?: boolean
  colors?: boolean
  reordering?: boolean
  placing?: boolean
  marquee?: boolean
  drawEquation?: (element: HTMLElement, source: string, display: boolean) => void | (() => void)
  correct?: Corrector
  correcting?: boolean
  comments?: CommentStore
  sourceComments?: SourceCommentsOptions
}

export type EditorComments = {
  open(threadId: string): void
  start(kind?: CommentKind, at?: { x: number; y: number }): boolean
  close(): boolean
  readonly threads: readonly AnchoredThread[]
}

export type Editor = {
  readonly element: HTMLElement
  value: string
  exportMarkdown(): string
  readOnly: boolean
  placeholder: string
  focus(): void
  blur(): void
  dismiss(): void
  selection(): { start: number; end: number } | null
  replace(start: number, end: number, text: string): void
  undo(): boolean
  redo(): boolean
  activeBlock(): { index: number; start: number; end: number; block: Block } | null
  selectBlocks(anchor: number, focus?: number): void
  format(mark: 'bold' | 'italic' | 'strike' | 'underline' | 'code' | 'link' | 'equation' | 'highlight'): void
  color(color: TextColor | null): void
  background(color: BackgroundColor | null): void
  turnInto(kind: TurnKind): void
  blockAction(action: 'delete' | 'duplicate' | 'up' | 'down'): void
  moveBlock(from: number, to: number, count?: number): void
  reordering: boolean
  placing: boolean
  indent(direction: -1 | 1): void
  toggle(open?: boolean): void
  callout(head: { icon?: string | null; color?: CalloutColor | null }, index?: number): void
  table(action: TableAction): void
  insertFile(file: File): void
  decorate(ranges: readonly Decoration[], layer?: string): void
  stats(): { words: number; characters: number; blocks: number }
  find(query: string, caseSensitive?: boolean): { start: number; end: number }[]
  selectRange(start: number, end?: number): void
  rangeOf(start: number, end: number): Range | null
  transaction(action: () => void): void
  setHistoryProvider(provider: { undo(): boolean; redo(): boolean } | null): void
  correcting: boolean
  readonly comments?: EditorComments
  destroy(): void
}

type Selection2 = { anchor: Pos; focus: Pos }

export function textChange(before: string, after: string, caret: number): { from: number; to: number; text: string } {
  let tail = 0
  const tailMost = Math.min(before.length, after.length - Math.min(caret, after.length))
  while (tail < tailMost && before[before.length - 1 - tail] === after[after.length - 1 - tail]) tail++
  let head = 0
  const headMost = Math.min(before.length - tail, after.length - tail)
  while (head < headMost && before[head] === after[head]) head++
  return { from: head, to: before.length - tail, text: after.slice(head, after.length - tail) }
}

const corrections = lazy(() => import('./correction'))

const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform)
const DELIMITER = /^[*_~=`]+$/

export function createEditor(host: HTMLElement, options: EditorOptions = {}): Editor {
  drawStyles(host)
  if (options.sourceComments || hasCommentSource(options.value ?? '')) return createSourceEditor(host, options, createCoreEditor)
  return createCoreEditor(host, options)
}

function createCoreEditor(host: HTMLElement, options: EditorOptions = {}): Editor {
  const listening = new AbortController(), { signal } = listening
  const document = host.ownerDocument, window = document.defaultView!
  let blocks: Block[] = fromMarkdown(options.value ?? '')
  let readOnly = !!options.readOnly
  let reordering = options.reordering !== false, placing = options.placing !== false
  let placeholder = options.placeholder ?? ''
  const blockPlaceholder = options.menus === false ? '' : options.blockPlaceholder ?? ''
  let composing: HTMLElement | null = null
  let destroyed = false
  let selected: BlockSelection | null = null
  let plainPaste = false
  let decorations: readonly Decoration[] = []
  const decorationLayers = new Map<string, readonly Decoration[]>()
  let stopControls = () => {}
  let stopMentions = () => {}
  let transactionDepth = 0
  let historyProvider: { undo(): boolean; redo(): boolean } | null = null
  const contents = new Map<HTMLElement, () => void>()
  const atoms: readonly Atom[] = [...(options.mentions ? [mentionAtom(options.mentions)] : []), ...(options.atoms ?? [imageAtom]), ...(options.partials ? [buttonPartialAtom(() => !readOnly)] : []), { ...EQUATION, draw: (element, source) => options.drawEquation ? options.drawEquation(element, source.slice(1, -1), false) : void (element.textContent = source.slice(1, -1)) }, { name: 'equation-block', match: () => 0, draw: (element, source) => options.drawEquation ? options.drawEquation(element, source.replace(/^\$\$\n?|\n?\$\$$/g, ''), true) : void (element.textContent = source.replace(/^\$\$\n?|\n?\$\$$/g, '')) }, { name: 'columns', match: () => 0, draw: (element, source) => drawColumns(element, source), insert: { label: 'Columns', icon: 'column', keywords: 'side by side layout pictures images', source: writeColumns(['', '']) } }, { name: 'toc', match: () => 0, draw: element => drawContents(element), insert: { label: 'Table of contents', icon: 'bullet', keywords: 'toc outline headings navigation', source: '<table_of_contents/>' } }, { name: 'tabs', match: () => 0, draw: (element, source) => drawTabs(element, source), insert: { label: 'Tabs', icon: 'tabs', keywords: 'tab pages sections panels', source: writeTabs([{ name: word('Tab {number}', { number: 1 }), content: '' }, { name: word('Tab {number}', { number: 2 }), content: '' }]) } }]
  function drawContents(element: HTMLElement) {
    const update = createTableOfContents(element, () => blocks, host, index => {
      const target = elements()[index]
      if (!target) return
      target.scrollIntoView({ block: 'start', behavior: 'instant' })
      if (readOnly) target.tabIndex = -1
      target.focus({ preventScroll: true })
      if (!readOnly) {
        const pos = { block: index, offset: blocks[index].prefix }
        setSelection(pos)
        applyReveal({ anchor: pos, focus: pos })
      }
    })
    contents.set(element, update)
    return () => { contents.delete(element) }
  }
  const updateContents = () => { for (const update of contents.values()) update() }

  const { columnEditors, drawColumns, drawTabs, updateNested } = createNesting((target, value, onChange) => {
    const nested = createCoreEditor(target, {
      value, readOnly, reordering, placing, atoms: options.atoms, partials: options.partials, mentions: options.mentions, drawEquation: options.drawEquation, blockPlaceholder: '', onChange,
    })
    nested.setHistoryProvider({ undo, redo })
    return nested
  }, () => ({ readOnly, placing }))

  const drawn = new Map<HTMLElement, (() => void) | void>()
  const drawAtom = (name: string, source: string) => {
    const element = atomElement(name, source, document)
    const atom = atoms.find(candidate => candidate.name === name)
    if (atom?.draw) drawn.set(element, atom.draw(element, source))
    else element.textContent = source
    element.querySelectorAll<HTMLElement>('.aa-caption').forEach(caption => caption.contentEditable = readOnly ? 'false' : 'true')
    return element
  }
  const sweep = (all = false) => {
    for (const [element, stop] of drawn) {
      if (!all && host.contains(element)) continue
      drawn.delete(element)
      stop?.()
    }
  }
  const revealed = new Set<HTMLElement>()
  const trackReveal = (element: HTMLElement, reveal: Reveal) => {
    if (reveal) revealed.add(element); else revealed.delete(element)
  }
  const draw = (element: HTMLElement, block: Block, reveal: Reveal) => {
    trackReveal(element, reveal)
    element.dataset.readonly = String(readOnly)
    renderBlock(element, block, reveal, atoms, drawAtom, decorationsFor(block))
  }
  const decorationsFor = (block: Block): Decoration[] => {
    if (!decorations.length) return []
    const index = blocks.indexOf(block)
    const offset = index < 0 ? 0 : offsetOf({ block: index, offset: 0 })
    return decorations.map(range => ({ ...range, from: range.from - offset, to: range.to - offset }))
  }
  const history = new History({ blocks, anchor: { block: 0, offset: 0 }, focus: { block: 0, offset: 0 } })

  host.classList.add('aa')
  host.toggleAttribute('data-block-hints', !!blockPlaceholder)
  host.toggleAttribute('data-colorless', options.colors === false)
  if (word('Heading') !== 'Heading') host.style.setProperty('--aa-heading-word', JSON.stringify(word('Heading')))
  host.setAttribute('role', 'textbox')
  host.setAttribute('aria-multiline', 'true')
  let named = ''
  const describe = () => {
    host.setAttribute('aria-readonly', String(readOnly))
    if (placeholder) host.setAttribute('aria-placeholder', placeholder)
    else host.removeAttribute('aria-placeholder')
    if (!host.hasAttribute('aria-labelledby') && (host.getAttribute('aria-label') ?? '') === named) host.setAttribute('aria-label', named = placeholder || word('Text'))
  }
  describe()

  let children: HTMLElement[] | null = null
  const elements = () => children ??= (Array.from(host.children) as HTMLElement[]).flatMap(element => element.classList.contains('aa-bundle') ? Array.from(element.children) as HTMLElement[] : [element])
  const blockChanges = new window.MutationObserver(() => { children = null })
  blockChanges.observe(host, { childList: true })

  const makeElement = (block: Block, previous?: HTMLElement): HTMLElement => {
    const element = document.createElement('div')
    element.contentEditable = readOnly ? 'false' : 'true'
    if (previous) element.append(...Array.from(previous.querySelectorAll<HTMLElement>(':scope > .aa-atom[data-aa-interactive]')))
    draw(element, block, null)
    return element
  }

  let saying: HTMLElement | null = null
  const showPlaceholder = (selection?: Selection2 | null) => {
    if (selection === undefined) selection = readSelection()
    const caret = selection && !selected && !readOnly && comparePos(selection.anchor, selection.focus) === 0 ? selection.focus.block : -1
    const index = blocks.length === 1 ? 0 : caret
    const block = blocks[index]
    const text = !block || block.source ? '' : blocks.length === 1 && placeholder ? placeholder : index === caret && block.kind === 'paragraph' ? blockPlaceholder : ''
    const element = text ? host.children[index] as HTMLElement | undefined : undefined
    if (saying && saying !== element) delete saying.dataset.placeholder
    saying = element ?? null
    if (element && element.dataset.placeholder !== text) element.dataset.placeholder = text
  }

  const spaceBlocks = (from: number, to: number) => {
    const els = elements()
    for (let index = from; index <= to && index < els.length; index++) {
      const after = blocks[index - 1]?.kind ?? ''
      if (els[index].dataset.after !== after) els[index].dataset.after = after
    }
  }
  const renderAll = () => {
    host.replaceChildren(...blocks.map(block => makeElement(block)))
    children = null
    spaceBlocks(0, blocks.length - 1)
    updateContents()
    showPlaceholder()
    sweep()
  }

  const syncDom = (next: Block[]): boolean => {
    const old = blocks
    const els = elements()
    const carried = host.querySelector(':scope > .aa-bundle')
    carried?.replaceWith(...carried.children)
    let start = 0
    while (start < old.length && start < next.length && old[start] === next[start]) start++
    let endOld = old.length, endNew = next.length
    while (endOld > start && endNew > start && old[endOld - 1] === next[endNew - 1]) { endOld--; endNew-- }
    blocks = next
    const same = endOld - start === endNew - start
    let untouched = same
    const selection = document.getSelection()
    const focused = document.activeElement as HTMLElement | null
    const saved = same && focused && host.contains(focused) && focused.closest('.aa-atom')
      ? { focused, ...(selection?.rangeCount ? { anchorNode: selection.anchorNode, anchorOffset: selection.anchorOffset, focusNode: selection.focusNode, focusOffset: selection.focusOffset } : {}) }
      : null
    if (same) {
      const range = old.slice(start, endOld), used = new Set<number>()
      const kept = next.slice(start, endNew).map(block => { const at = range.findIndex((was, index) => was === block && !used.has(index)); if (at >= 0) used.add(at); return at })
      const spare = range.map((_, index) => index).filter(index => !used.has(index))
      const order = kept.map(at => at >= 0 ? at : spare.shift()!)
      if (order.some((at, index) => at !== index)) {
        const anchor = els[endOld] ?? null
        for (const at of order) host.insertBefore(els[start + at], anchor)
        children = null
        untouched = false
      }
      for (let i = 0; i < endNew - start; i++) {
        const element = els[start + order[i]], was = range[order[i]], block = next[start + i]
        if (!decorations.length && stillShows(element, was, block, atoms)) continue
        untouched = false
        if (was.kind === block.kind && updateNested(element, block.source)) continue
        const staying = block.kind !== 'table' && was.kind !== 'table'
        if (staying) draw(element, block, null)
        else { element.replaceWith(makeElement(block, element)); children = null }
      }
    } else {
      const fresh = next.slice(start, endNew).map(block => makeElement(block))
      const anchor = els[endOld] ?? null
      for (let i = start; i < endOld; i++) els[i].remove()
      for (const element of fresh) host.insertBefore(element, anchor)
      children = null
    }
    spaceBlocks(start, endNew)
    if (saved && host.contains(saved.focused) && !host.contains(document.activeElement)) {
      saved.focused.focus({ preventScroll: true })
      if (saved.anchorNode && saved.focusNode && saved.focused.contains(saved.focusNode)) {
        try { selection!.setBaseAndExtent(saved.anchorNode, saved.anchorOffset!, saved.focusNode, saved.focusOffset!) } catch {}
      }
    }
    updateContents()
    showPlaceholder()
    sweep()
    return untouched
  }

  const blockIndexOf = (node: Node | null): number => {
    const element = node?.nodeType === 1 ? node as HTMLElement : node?.parentElement ?? null
    const block = element?.closest('.aa-block')
    if (!block || block.parentElement !== host) return -1
    return elements().indexOf(block as HTMLElement)
  }

  const ownControl = () => { const own = document.activeElement?.closest?.('.aa-caption, [data-aa-interactive]'); return !!own && own !== host && host.contains(own) }
  let lastRead: { blocks: readonly Block[]; anchorNode: Node; anchorOffset: number; focusNode: Node; focusOffset: number; read: Selection2 } | null = null
  const readSelection = (): Selection2 | null => {
    if (ownControl()) return null
    if (selected) {
      const first = Math.min(selected.anchor, selected.focus), last = Math.max(selected.anchor, selected.focus)
      return { anchor: { block: first, offset: 0 }, focus: { block: last, offset: blocks[last].source.length } }
    }
    const selection = window.getSelection()
    if (!selection || !selection.rangeCount || !selection.anchorNode || !selection.focusNode) return null
    const { anchorNode, anchorOffset, focusNode, focusOffset } = selection
    if (lastRead && lastRead.blocks === blocks && lastRead.anchorNode === anchorNode && lastRead.anchorOffset === anchorOffset && lastRead.focusNode === focusNode && lastRead.focusOffset === focusOffset) return lastRead.read
    const a = blockIndexOf(anchorNode), f = blockIndexOf(focusNode)
    if (a < 0 || f < 0) return null
    const els = elements()
    const whole = (block: number, node: Node, nodeOffset: number) => {
      const cell = (node.nodeType === 1 ? node as Element : node.parentElement)?.closest<HTMLElement>('[data-cell]')
      const raw = offsetIn(els[block], node, nodeOffset)
      const offset = cell ? Math.min(Math.max(raw, Number(cell.dataset.from)), Number(cell.dataset.to)) : raw
      return blockRuns(blocks[block], atoms).find(run => run.escape && run.to === offset)?.from ?? offset
    }
    const read = {
      anchor: { block: a, offset: whole(a, anchorNode, anchorOffset) },
      focus: { block: f, offset: whole(f, focusNode, focusOffset) },
    }
    lastRead = { blocks, anchorNode, anchorOffset, focusNode, focusOffset, read }
    return read
  }

  let settingSelection = false
  const setSelection = (anchor: Pos, focus: Pos = anchor) => {
    const els = elements()
    const a = pointAt(els[anchor.block], Math.min(anchor.offset, blocks[anchor.block].source.length))
    const f = pointAt(els[focus.block], Math.min(focus.offset, blocks[focus.block].source.length))
    const selection = window.getSelection()
    if (!selection) return
    settingSelection = true
    try {
      if (anchor.block === focus.block && holdingAcross(host)) { releaseAcross(host); els[focus.block].focus({ preventScroll: true }) }
      selectFromTo(host, selection, a, f)
    } finally { settingSelection = false }
  }

  const revealFor = (index: number, selection: Selection2 | null): Reveal => {
    if (!selection || selected) return null
    const [a, b] = order(selection.anchor, selection.focus)
    if (index < a.block || index > b.block) return null
    return { from: index === a.block ? a.offset : 0, to: index === b.block ? b.offset : blocks[index].source.length }
  }

  const applyReveal = (selection?: Selection2 | null) => {
    if (selection === undefined) selection = readSelection()
    if (composing) return
    const els = elements()
    let changed = false
    const refresh = (index: number) => {
      const element = els[index], block = blocks[index], reveal = revealFor(index, selection)
      if (element.dataset.reveal === revealKey(block, reveal, atoms)) {
        trackReveal(element, reveal)
        if (element.hasAttribute('data-active') !== !!reveal) element.toggleAttribute('data-active', !!reveal)
        return
      }
      draw(element, block, reveal)
      changed = true
    }
    const [from, to] = selection ? order(selection.anchor, selection.focus) : []
    const first = from?.block ?? 0, last = to?.block ?? -1
    for (const element of [...revealed]) {
      const index = els.indexOf(element)
      if (index < 0) revealed.delete(element)
      else if ((index < first || index > last) && (selection || !element.contains(document.activeElement))) refresh(index)
    }
    for (let index = first; index <= last; index++) refresh(index)
    if (changed) {
      sweep()
      if (selection) setSelection(selection.anchor, selection.focus)
    }
    handToAtom(selection)
  }

  const handToAtom = (selection: Selection2 | null) => {
    if (!selection || readOnly || selected || comparePos(selection.anchor, selection.focus) !== 0) return
    const index = selection.focus.block
    if (!fencedAtom(blocks[index], atoms)) return
    elements()[index]?.querySelector<HTMLElement>('[data-aa-interactive]')?.focus({ preventScroll: true })
  }

  const gap = (index: number) => blocks[index].kind === 'bullet' && blocks[index + 1]?.kind === 'bullet' ? 1 : 2
  const offsetOf = (pos: Pos) => {
    let at = 0
    for (let i = 0; i < pos.block; i++) at += blocks[i].source.length + gap(i)
    return at + pos.offset
  }
  const posOf = (offset: number): Pos => {
    let at = 0
    for (let i = 0; i < blocks.length; i++) {
      const end = at + blocks[i].source.length
      if (offset <= end || i === blocks.length - 1) return { block: i, offset: Math.max(0, Math.min(offset - at, blocks[i].source.length)) }
      if (offset < end + gap(i)) return { block: i, offset: blocks[i].source.length }
      at = end + gap(i)
    }
    return { block: 0, offset: 0 }
  }

  const snapshot = (anchor: Pos, focus: Pos): Snapshot => ({ blocks, anchor, focus })

  const recorded = (anchor: Pos, focus: Pos, kind: ChangeKind) => {
    history.record(snapshot(anchor, focus), kind)
    oneStep(() => options.onChange?.(toMarkdown(blocks)), history.step)
    host.dispatchEvent(new Event('aa-change'))
  }

  const writeBlock = (index: number, next: Block[]) => {
    clearBlocks()
    syncDom(renumber(next))
    const at = { block: index, offset: 0 }
    recorded(at, at, 'edit')
  }
  const apply = (change: { blocks: Block[]; caret: Pos } | null | undefined) => { if (change) commit(change.blocks, change.caret, change.caret, 'edit') }
  const commit = (next: Block[], anchor: Pos, focus: Pos, kind: ChangeKind) => {
    const before = blocks, focused = host.contains(document.activeElement)
    clearBlocks()
    const numbered = renumber(next)
    const adjust = (pos: Pos) => ({ ...pos, offset: Math.max(0, pos.offset + numbered[pos.block].prefix - next[pos.block].prefix) })
    anchor = adjust(anchor); focus = adjust(focus)
    const drawn = !syncDom(numbered)
    const now = drawn ? null : readSelection()
    if (drawn || !now || comparePos(now.anchor, anchor) !== 0 || comparePos(now.focus, focus) !== 0) setSelection(anchor, focus)
    applyReveal({ anchor, focus })
    showPlaceholder({ anchor, focus })
    if (focused) holdFocus(focus)
    if (drawn) keepCaretInView(focused)
    if (!transactionDepth) {
      recorded(anchor, focus, kind)
      correction?.written(before, kind !== 'edit')
    }
  }

  const holdFocus = (pos: Pos) => {
    if (host.contains(document.activeElement)) return
    const element = elements()[pos.block], { node } = pointAt(element, pos.offset)
    const cells = Array.from(element.querySelectorAll<HTMLElement>(':scope > .aa-table-row > [data-cell]'))
    const cell = cells.filter(each => Number(each.dataset.from) <= pos.offset).at(-1) ?? cells[0]
    ;(cell ?? (node.nodeType === 1 ? node as Element : node.parentElement)?.closest<HTMLElement>('[contenteditable="true"]') ?? element).focus({ preventScroll: true })
    setSelection(cell ? { block: pos.block, offset: Math.min(Math.max(pos.offset, Number(cell.dataset.from)), Number(cell.dataset.to)) } : pos)
  }

  const restore = (state: Snapshot) => {
    const focused = host.contains(document.activeElement)
    const control = document.activeElement?.closest?.('[data-aa-interactive]')
    const nested = !!control?.closest('.aa-columns, .aa-tabs')
    clearBlocks()
    const placed = focused ? followChange(() => syncDom(state.blocks)) : (syncDom(state.blocks), false)
    const board = !control || nested ? null : control.isConnected ? control : elements()[state.focus.block].querySelector<HTMLElement>(':scope > .aa-atom [data-aa-interactive]')
    if (board && board !== control) (board as HTMLElement).focus({ preventScroll: true })
    if (placed || board) applyReveal(null)
    else {
      if (control?.isConnected) (document.activeElement as HTMLElement).blur()
      setSelection(state.anchor, state.focus)
      if (focused) holdFocus(state.focus)
      applyReveal({ anchor: state.anchor, focus: state.focus })
      keepCaretInView(focused)
    }
    options.onChange?.(toMarkdown(blocks))
    host.dispatchEvent(new Event('aa-change'))
  }

  const undo = () => { if (readOnly) return false; correction?.undoing(); if (historyProvider) return historyProvider.undo(); const state = history.undo(); if (state) restore(state); return !!state }
  const redo = () => { if (readOnly) return false; correction?.stop(); if (historyProvider) return historyProvider.redo(); const state = history.redo(); if (state) restore(state); return !!state }

  let carry: (Carry & { block: Block; offset: number }) | null = null
  const carrying = (anchor: Pos, focus: Pos, change: Carry | undefined) => {
    if (!change || comparePos(anchor, focus) !== 0) return
    carry = { ...change, block: blocks[focus.block], offset: focus.offset }
  }

  const readTableBack = (element: HTMLElement, index: number) => {
    const old = blocks[index], rows = tableRows(old.source), selection = window.getSelection()
    const focusNode = selection?.focusNode
    const focusCell = (focusNode ? (focusNode.nodeType === 1 ? focusNode as Element : focusNode.parentElement)?.closest('[data-cell]') : null) as HTMLElement | null
    const changed: { cell: Cell; r: number; c: number; text: string; caret: number }[] = []
    for (const node of element.querySelectorAll<HTMLElement>('[data-cell]')) {
      const [r, c] = node.dataset.cell!.split(':').map(Number), cell = rows[r]?.[c]
      if (!cell) continue
      const copy = node.cloneNode(true) as HTMLElement
      const lead = copy.querySelector<HTMLElement>(':scope > .aa-syntax')?.textContent?.length ?? 0
      copy.querySelectorAll(':scope > .aa-syntax, :scope > .ds-table-column-resize').forEach(each => each.remove())
      const raw = readBlock(copy)
      const typed = raw.replace(/\n/g, '<br>')
      if (typed === cell.text) continue
      const shown = node === focusCell && focusNode ? Math.max(0, offsetIn(node, focusNode, selection!.focusOffset) - lead) : raw.length
      const at = shown + 3 * (raw.slice(0, shown).match(/\n/g)?.length ?? 0)
      const words: Block = { kind: 'paragraph', source: cell.text, prefix: 0 }
      const change = withEscape(words, textChange(cell.text, typed, at))
      const edit = editBlock(words, change.from, change.to, change.text, atoms)
      const text = edit?.source ?? cell.text.slice(0, change.from) + change.text + cell.text.slice(change.to), end = edit?.caret ?? change.from + change.text.length
      changed.push({ cell, r, c, text: cellSource(text), caret: node === focusCell ? cellSource(text.slice(0, end)).length : -1 })
    }
    carry = null
    if (!changed.length) { draw(element, old, revealFor(index, readSelection())); return }
    let source = old.source
    for (const { cell, text } of [...changed].sort((x, y) => y.cell.from - x.cell.from)) {
      const pad = /(^|[^\\])(\\\\)*\\$/.test(text) && source[cell.to] === '|' ? ' ' : ''
      source = source.slice(0, cell.from) + text + pad + source.slice(cell.to)
    }
    const focused = changed.find(each => each.caret >= 0) ?? changed[0]
    const offset = (tableRows(source)[focused.r]?.[focused.c]?.from ?? 0) + Math.max(0, focused.caret >= 0 ? focused.caret : focused.text.length)
    const { blocks: next, caret } = setSource(blocks, index, source, offset)
    commit(next, caret, caret, source.length < old.source.length ? 'delete' : 'type')
  }

  const withEscape = (block: Block, change: ReturnType<typeof textChange>) => {
    if (change.to === change.from) return change
    const escape = blockRuns(block, atoms).find(run => run.escape && (run.to === change.from || run.from === change.from && run.to === change.to))
    return escape ? { ...change, from: escape.from, to: Math.max(change.to, escape.to + 1) } : change
  }

  const readBack = (element: HTMLElement) => {
    const index = elements().indexOf(element)
    if (index < 0) return
    if (blocks[index].kind === 'table') { readTableBack(element, index); return }
    const raw = readBlock(element)
    let text = raw.replace(/^\[\] /, '- [ ] ')
    const old = blocks[index]
    if (text === old.source) return
    const kind: ChangeKind = text.length < old.source.length ? 'delete' : 'type'
    const selection = readSelection()
    const held = carry?.block === old ? carry : null
    carry = null
    const typed = textChange(old.source, text, selection?.focus.block === index ? selection.focus.offset : text.length), change = withEscape(old, typed)
    if (change !== typed) { insert({ anchor: { block: index, offset: change.from }, focus: { block: index, offset: change.to } }, change.text, kind); return }
    const edit = text === raw ? editBlock(old, change.from, change.to, change.text, atoms, held && change.from === held.offset && change.to === held.offset && !DELIMITER.test(change.text) ? held : null) : null
    if (edit) text = edit.source
    const { blocks: next, caret } = setSource(blocks, index, text, edit?.caret)
    if (edit) { commit(next, caret, caret, kind); carrying(caret, caret, edit.carry); return }
    const within = (pos: Pos): Pos => pos.block !== index ? { ...pos, block: pos.block + (next.length - blocks.length) * (pos.block > index ? 1 : 0) } : mapOffset(next, index, caret, text, pos.offset)
    const adjust = (pos: Pos) => text !== raw && pos.block === index ? { ...pos, offset: pos.offset + text.length - raw.length } : pos
    const anchor = selection ? within(adjust(selection.anchor)) : caret
    const focus = selection ? within(adjust(selection.focus)) : caret
    commit(next, anchor, focus, kind)
    if (DELIMITER.test(change.text)) endClosedMarks(old, change.from, index)
  }

  const endClosedMarks = (old: Block, from: number, index: number) => {
    const at = readSelection()?.focus, block = blocks[index]
    if (at?.block !== index) return
    const closed = [BOLD, ITALIC, STRIKE, HIGHLIGHT, CODE].filter(mark => wornAt(block, at.offset, mark.key, atoms) && !wornAt(old, from, mark.key, atoms))
    if (!closed.length) return
    const offset = blockRuns(block, atoms).filter(run => run.kind !== 'syntax' && run.to <= at.offset).at(-1)?.to ?? at.offset
    setSelection({ block: index, offset }, { block: index, offset })
    carry = { add: [], remove: closed.map(mark => mark.key), back: 0, block, offset }
  }

  const mapOffset = (next: Block[], index: number, last: Pos, text: string, offset: number): Pos => {
    let at = 0
    for (let i = index; i <= last.block; i++) {
      const length = next[i].source.length
      if (offset <= at + length) return { block: i, offset: Math.max(0, offset - at) }
      at = text.indexOf(next[i + 1]?.source ?? '', at + length)
      if (at < 0) break
    }
    return last
  }

  const insert = (selection: Selection2, text: string, kind: ChangeKind = 'edit') => {
    const { blocks: next, caret, carry: carried } = replaceRange(blocks, selection.anchor, selection.focus, text, atoms)
    commit(next, caret, caret, kind)
    carrying(caret, caret, carried)
  }

  const shimmers = new Set<() => void>()
  const correctBlock = (index: number, source: string, shift: (offset: number) => number, changed: readonly [number, number][]) => {
    const selection = readSelection(), focused = host.contains(document.activeElement)
    const { blocks: next } = replaceRange(blocks, { block: index, offset: 0 }, { block: index, offset: blocks[index].source.length }, source)
    if (next.length !== blocks.length) return
    const keep = (pos: Pos): Pos => pos.block === index ? { block: index, offset: shift(pos.offset) } : pos
    const end = { block: index, offset: next[index].source.length }
    const anchor = selection ? keep(selection.anchor) : end, focus = selection ? keep(selection.focus) : end
    blocks = next
    draw(elements()[index], blocks[index], revealFor(index, selection && { anchor, focus }))
    updateContents()
    sweep()
    const touched = !!selection && Math.min(selection.anchor.block, selection.focus.block) <= index && Math.max(selection.anchor.block, selection.focus.block) >= index
    if (touched && focused) setSelection(anchor, focus)
    const stop = shimmer(elements()[index], changed)
    shimmers.add(stop); setTimeout(() => shimmers.delete(stop), 2000)
    history.record(snapshot(anchor, focus), 'edit')
    options.onChange?.(toMarkdown(blocks))
    host.dispatchEvent(new CustomEvent('aa-change', { detail: { correction: true } }))
  }
  const spellcheck = host.getAttribute('spellcheck')
  const markSpelling = (on: boolean) => { if (on) host.setAttribute('spellcheck', 'false'); else if (spellcheck === null) host.removeAttribute('spellcheck'); else host.setAttribute('spellcheck', spellcheck) }
  let correction = null as Correction | null
  let correcting = !!options.correct && options.correcting !== false
  if (correcting) markSpelling(true)
  if (options.correct) corrections.when(({ createCorrection }) => {
    if (destroyed) return
    correction = createCorrection({
      blocks: () => blocks,
      atoms,
      selection: readSelection,
      busy: () => readOnly || !!composing || destroyed || transactionDepth > 0,
      apply: correctBlock,
      value: () => toMarkdown(blocks),
    }, options.correct!, correcting)
  })

  const removeTable = (index: number) => {
    const pos = { block: index, offset: 0 }
    commit([...blocks.slice(0, index), { kind: 'paragraph' as const, source: '', prefix: 0 }, ...blocks.slice(index + 1)], pos, pos, 'edit')
  }

  const deleteTable = (selection: Selection2): boolean => {
    const [a, b] = order(selection.anchor, selection.focus)
    if (a.block !== b.block || blocks[a.block].kind !== 'table') return false
    const cells = tableRows(blocks[a.block].source).flat()
    if (!cells.length || a.offset > cells[0].from || b.offset < cells.at(-1)!.to) return false
    removeTable(a.block)
    return true
  }

  const deleteAtom = (selection: Selection2, direction: 'backward' | 'forward'): boolean => {
    if (comparePos(selection.anchor, selection.focus) !== 0) return false
    const { block: index, offset } = selection.focus, source = blocks[index].source
    const found = blockRuns(blocks[index], atoms).find(run => {
      if (run.kind !== 'atom' || !run.to) return false
      if (direction === 'forward') return run.from === offset
      return run.to === offset || (run.to === offset - 1 && source[run.to] === ' ' && atoms.find(atom => atom.name === run.atom)?.tag)
    })
    if (!found) return false
    insert({ anchor: { block: index, offset: found.from }, focus: { block: index, offset: direction === 'forward' ? found.to : offset } }, '')
    return true
  }

  const deleteAtEdge = (selection: Selection2, direction: 'backward' | 'forward'): boolean => {
    const [a, b] = order(selection.anchor, selection.focus)
    if (a.block !== b.block || a.offset !== b.offset) return false
    const block = blocks[a.block]
    if (block.kind === 'table') {
      const rows = tableRows(block.source), cell = rows.flat().find(each => a.offset >= each.from && a.offset <= each.to)
      if (!cell || a.offset !== (direction === 'backward' ? cell.from : cell.to)) return false
      const blank = (row: readonly { text: string }[]) => row.every(each => !each.text.trim())
      const row = rows.findIndex(each => each.includes(cell))
      if (rows.every(blank)) removeTable(a.block)
      else if (row > 0 && blank(rows[row])) {
        const source = editTable(block, 'delete-row', row, 0)
        const change = replaceRange(blocks, { block: a.block, offset: 0 }, { block: a.block, offset: block.source.length }, source)
        const pos = { block: a.block, offset: tableRows(source)[row - 1].at(-1)!.to }
        commit(change.blocks, pos, pos, 'edit')
      }
      return true
    }
    const edges = isWritten(block) ? wordEdges(block, atoms) : { start: 0, end: block.source.length }
    if (direction === 'backward') {
      if (a.offset <= Math.max(block.prefix, edges.start)) {
        const change = liftPrefix(blocks, a.block)
        if (change) { commit(change.blocks, change.caret, change.caret, 'edit'); return true }
      }
      if (a.offset > edges.start) return false
      apply(joinWithPrevious(blocks, a.block, atoms))
      return true
    }
    if (a.offset < edges.end) return false
    apply(joinWithNext(blocks, a.block, atoms))
    return true
  }

  const breakBeside = (block: Block, offset: number, back: boolean): { from: number; to: number } | null => {
    const runs = blockRuns(block, atoms)
    if (runs.some(run => run.from < offset && run.to > offset && run.kind !== 'syntax')) return null
    let at = runs.findIndex(run => run.to > offset)
    if (at < 0) at = runs.length
    if (back) at--
    while (runs[at]?.kind === 'syntax') at += back ? -1 : 1
    if (runs[at]?.kind !== 'break') return null
    const { from } = runs[at]
    let to = runs[at].to
    for (let next = at + 1; runs[next]?.kind === 'syntax' && !runs[next].group && !runs[next].escape; next++) to = runs[next].to
    return back ? { from, to: Math.max(to, offset) } : { from: offset, to }
  }

  const deleteTo = (selection: Selection2, direction: 'backward' | 'forward', unit: 'character' | 'word' | 'lineboundary'): boolean => {
    if (comparePos(selection.anchor, selection.focus) !== 0) { if (!deleteTable(selection)) insert(selection, ''); return true }
    const { block: index } = selection.focus, block = blocks[index], back = direction === 'backward'
    const body = codeBody(block), offset = body ? Math.min(Math.max(selection.focus.offset, body.start), body.end) : selection.focus.offset
    if (body) {
      if (body.start === body.end && back) { insert({ anchor: { block: index, offset: 0 }, focus: { block: index, offset: block.source.length } }, ''); return true }
      if (back ? offset <= body.start : offset >= body.end) return true
    } else {
      if (unit !== 'lineboundary' && deleteAtom(selection, direction) || deleteAtEdge(selection, direction)) return true
      if (!isWritten(block)) return false
    }
    const gap = unit === 'character' ? breakBeside(block, offset, back) : null
    if (gap) { insert({ anchor: { block: index, offset: gap.from }, focus: { block: index, offset: gap.to } }, '', 'delete'); return true }
    const native = window.getSelection()!, edges = body ?? wordEdges(block, atoms)
    const unseen = (from: number, to: number) => blockRuns(block, atoms).every(run => run.to <= from || run.from >= to || run.kind === 'syntax')
    if (offset !== selection.focus.offset) setSelection({ block: index, offset })
    let reached = offset, last = -1
    do {
      last = reached
      native.modify('extend', direction, unit)
      reached = blockIndexOf(native.focusNode) === index ? offsetIn(elements()[index], native.focusNode!, native.focusOffset) : back ? 0 : block.source.length
    } while (reached !== last && unseen(Math.min(reached, offset), Math.max(reached, offset)))
    const to = back ? Math.max(reached, block.kind === 'code' ? 0 : block.prefix, edges.start) : Math.min(reached, edges.end)
    const [from, end] = to < offset ? [to, offset] : [offset, to]
    const inLine = unit === 'character' && !blockRuns(block, atoms).some(run => run.kind !== 'text' && run.kind !== 'atom' && run.to >= from && run.from <= end)
    if (from === end || inLine) { setSelection(selection.focus); return from === end }
    const change = body ? { from, to: end, text: '' } : withEscape(block, { from, to: end, text: '' })
    insert({ anchor: { block: index, offset: change.from }, focus: { block: index, offset: change.to } }, '', 'delete')
    return true
  }

  const outsideWords = (block: Block) => block.kind === 'columns' || block.kind === 'tabs' || block.kind === 'toc'
  const readyToCompose = () => {
    const selection = readSelection()
    if (!selection || readOnly) return
    const { anchor, focus } = selection
    if (anchor.block !== focus.block || selected && comparePos(anchor, focus) !== 0) insert(selection, '')
    else if (outsideWords(blocks[focus.block])) {
      const after = blocks.map(block => ({ ...block }))
      after.splice(focus.block + 1, 0, ...parseBlocks(''))
      const pos = { block: focus.block + 1, offset: 0 }
      commit(after, pos, pos, 'edit')
    }
  }

  const onBeforeInput = (event: InputEvent) => {
    if (destroyed) return
    if (readOnly) { event.preventDefault(); return }
    const type = event.inputType
    if (type === 'historyUndo' || type === 'historyRedo') { if (!event.defaultPrevented) { event.preventDefault(); if (type === 'historyUndo') undo(); else redo() } return }
    if ((event.target as HTMLElement).closest?.('.aa-caption')) return
    if (composing || event.isComposing) return
    const selection = readSelection()
    if (!selection) return
    if (selected && type.startsWith('insert')) { event.preventDefault(); insert(selection, event.data ?? '', 'edit'); return }
    const [a, b] = order(selection.anchor, selection.focus)
    const spanning = a.block !== b.block
    const collapsed = !spanning && a.offset === b.offset
    const block = blocks[a.block]
    if (collapsed && outsideWords(block) && type.startsWith('insert') && event.data) { event.preventDefault(); const end = { block: a.block, offset: block.source.length }; insert({ anchor: end, focus: end }, event.data, 'type'); return }
    if (block.kind === 'table') {
      const cell = cellAt(block.source, a.offset)
      if (cell && collapsed && ((type === 'deleteContentBackward' && a.offset === cell.from) || (type === 'deleteContentForward' && a.offset === cell.to))) { event.preventDefault(); return }
      if (!collapsed && !spanning && type === 'insertText') { event.preventDefault(); insert(selection, event.data ?? ''); return }
    }
    const removed = /^delete(Content|Word|SoftLine)(Backward|Forward)$/.exec(type)
    if (removed) { if (deleteTo(selection, removed[2] === 'Backward' ? 'backward' : 'forward', ({ Content: 'character', Word: 'word', SoftLine: 'lineboundary' } as const)[removed[1] as 'Word'])) event.preventDefault(); return }
    switch (type) {
      case 'insertParagraph':
      case 'insertLineBreak':
        event.preventDefault()
        enter(selection, type === 'insertLineBreak' && block.kind === 'table')
        return
      case 'insertFromPaste': {
        event.preventDefault()
        const text = event.dataTransfer?.getData('text/plain') ?? ''
        if (text) insert(selection, text.replace(/\r\n?/g, '\n'))
        return
      }
      case 'insertFromDrop':
        event.preventDefault()
        return
      case 'deleteByCut':
        event.preventDefault()
        return
      case 'formatBold': event.preventDefault(); wrap(selection, '**'); return
      case 'formatItalic': event.preventDefault(); wrap(selection, '*'); return
      case 'formatStrikeThrough': event.preventDefault(); wrap(selection, '~~'); return
      default:
        if (!spanning) return
        event.preventDefault()
        if (type.startsWith('insert')) insert(selection, event.data ?? '', 'type')
        else if (type.startsWith('delete')) insert(selection, '')
    }
  }

  const onInput = (event: Event) => {
    const target = event.target as HTMLElement
    if (composing) { composing = target; return }
    if (!('isComposing' in event && event.isComposing)) readInput(target)
  }
  const readInput = (target: HTMLElement) => {
    if (destroyed || readOnly) return
    const caption = target.closest<HTMLElement>('.aa-caption')
    if (caption) {
      const atom = caption.closest('.aa-atom') as HTMLElement
      const blockElement = atom.closest('.aa-block') as HTMLElement
      if (blockElement.parentElement !== host) return
      const index = elements().indexOf(blockElement)
      const source = atom.dataset.source ?? ''
      const plain = (text: string) => text.replace(/\]/g, '').replace(/\n/g, ' ')
      const words = plain(caption.textContent ?? '')
      if (words !== caption.textContent) {
        const selection = window.getSelection(), before = document.createRange()
        before.selectNodeContents(caption)
        if (selection?.focusNode && caption.contains(selection.focusNode)) before.setEnd(selection.focusNode, selection.focusOffset)
        const at = plain(before.toString()).length
        caption.textContent = words
        if (document.activeElement === caption) selection?.collapse(caption.firstChild ?? caption, caption.firstChild ? at : 0)
      }
      const nextSource = source.replace(/^!\[[^\]]*\]/, () => `![${words}]`)
      atom.dataset.source = nextSource
      const next = [...blocks]
      next[index] = { ...blocks[index], source: readBlock(blockElement) }
      blocks = next
      updateContents()
      const pos = { block: index, offset: offsetIn(blockElement, atom, 1) }
      recorded(pos, pos, 'type')
      return
    }
    const element = target.closest<HTMLElement>('.aa-block')
    if (element && element.parentElement === host) readBack(element)
  }

  const toCell = (index: number, r: number, c: number, at: 'from' | 'to') => {
    const cell = tableRows(blocks[index].source)[r]?.[c]
    if (!cell) return
    const pos = { block: index, offset: cell[at] }
    elements()[index].querySelector<HTMLElement>(`[data-cell="${r}:${c}"]`)?.focus({ preventScroll: true })
    setSelection(pos)
  }
  const addRow = (index: number, column: number) => {
    const block = blocks[index], rows = tableRows(block.source)
    const source = editTable(block, 'add-row', rows.length - 1, 0)
    const change = replaceRange(blocks, { block: index, offset: 0 }, { block: index, offset: block.source.length }, source)
    const added = tableRows(source).at(-1)!
    const pos = { block: index, offset: (added[column] ?? added[0]).from }
    commit(change.blocks, pos, pos, 'edit')
  }
  const caretPoint = () => {
    const selection = window.getSelection()
    if (!selection?.rangeCount) return null
    const range = selection.getRangeAt(0).cloneRange(); range.collapse(false)
    const container = range.startContainer
    let edge: DOMRect | undefined
    for (let index = container.nodeType === 1 ? range.startOffset - 1 : -1; index >= 0 && !edge; index--) {
      const beside = document.createRange(); beside.selectNodeContents(container.childNodes[index])
      const rects = beside.getClientRects(); edge = rects[rects.length - 1]
    }
    const rect = range.getClientRects()[0] ?? edge ?? (container.nodeType === 1 ? container as Element : container.parentElement)?.getBoundingClientRect()
    return rect ? { x: rect === edge ? rect.right : rect.left, top: rect.top, bottom: rect.bottom } : null
  }
  const caretToPoint = (target: HTMLElement, x: number, up: boolean) => {
    const box = target.getBoundingClientRect()
    const px = Math.min(Math.max(x, box.left + 1), box.right - 2), py = up ? box.bottom - 4 : box.top + 4
    const hit = (document as Document & { caretPositionFromPoint?: (x: number, y: number) => { offsetNode: Node; offset: number } | null }).caretPositionFromPoint?.(px, py)
    const range = hit ? null : document.caretRangeFromPoint?.(px, py)
    const node = hit?.offsetNode ?? range?.startContainer, offset = hit?.offset ?? range?.startOffset ?? 0
    if (!node || !target.contains(node)) return false
    ;(target.closest<HTMLElement>('[data-cell]') ?? target).focus({ preventScroll: true })
    window.getSelection()?.collapse(node, offset)
    return true
  }
  const verticalInTable = (index: number, rows: Cell[][], cell: Cell, up: boolean) => {
    const element = elements()[index]
    const r = rows.findIndex(row => row.includes(cell)), c = rows[r].indexOf(cell)
    const node = element.querySelector<HTMLElement>(`[data-cell="${r}:${c}"]`), caret = caretPoint()
    if (node && caret) {
      const box = ((node.lastElementChild as HTMLElement | null) ?? node).getBoundingClientRect()
      const line = parseFloat(window.getComputedStyle(node).lineHeight) || caret.bottom - caret.top || 1
      if (up ? caret.top - box.top >= line * 0.8 : box.bottom - caret.bottom >= line * 0.8) return false
    }
    const x = caret?.x ?? node?.getBoundingClientRect().left ?? 0
    const row = r + (up ? -1 : 1), target = rows[row]
    if (target) {
      const column = Math.min(c, target.length - 1)
      const place = element.querySelector<HTMLElement>(`[data-cell="${row}:${column}"]`)
      if (!place || !caretToPoint((place.lastElementChild as HTMLElement | null) ?? place, x, up)) toCell(index, row, column, up ? 'to' : 'from')
      return true
    }
    const next = index + (up ? -1 : 1), other = elements()[next]
    if (!other) return leave(up ? 'ArrowUp' : 'ArrowDown', x)
    if (pagesOf(other).length) { stepTo(next, up ? 'ArrowUp' : 'ArrowDown', x); return true }
    return other.isContentEditable && caretToPoint(other, x, up)
  }
  type Arrow = 'ArrowUp' | 'ArrowDown' | 'ArrowLeft' | 'ArrowRight'
  const goesBack = (key: Arrow) => key === 'ArrowUp' || key === 'ArrowLeft'
  const pagesOf = (element: HTMLElement) => Array.from(element.querySelectorAll<HTMLElement>('.aa-column, .aa-tab-panel')).filter(page => page.closest('.aa-block') === element)
  const arrive = (page: HTMLElement | undefined, key: Arrow, x: number) => !!page && !page.dispatchEvent(new CustomEvent('aa-caret-in', { cancelable: true, detail: { key, x } }))
  const leave = (key: Arrow, x: number) => !!host.parentElement?.closest('.aa-block') && !host.dispatchEvent(new CustomEvent('aa-caret-out', { bubbles: true, cancelable: true, detail: { key, x } }))
  const stepTo = (index: number, key: Arrow, x: number) => {
    const back = goesBack(key), beside = key === 'ArrowLeft' || key === 'ArrowRight', element = elements()[index]
    const aside = (page: HTMLElement) => { const box = page.getBoundingClientRect(); return Math.max(box.left - x, x - box.right, 0) }
    const pages = pagesOf(element)
    if (arrive(beside ? pages.at(back ? -1 : 0) : pages.sort((a, b) => aside(a) - aside(b))[0], key, x)) return
    if (!element.contains(document.activeElement)) element.focus({ preventScroll: true })
    if (!beside) { placeAt(index, x, back ? 'bottom' : 'top'); return }
    const pos = { block: index, offset: back ? blocks[index].source.length : startOf(index) }
    setSelection(pos); applyReveal({ anchor: pos, focus: pos }); keepCaretInView()
  }
  const onCaretIn = (event: Event) => {
    if (event.target !== host) return
    const { key, x } = (event as CustomEvent<{ key: Arrow; x: number }>).detail
    event.preventDefault()
    stepTo(goesBack(key) ? blocks.length - 1 : 0, key, x)
  }
  const onCaretOut = (event: Event) => {
    if (event.target === host) return
    const { key, x } = (event as CustomEvent<{ key: Arrow; x: number }>).detail, page = event.target as HTMLElement, step = goesBack(key) ? -1 : 1
    const index = elements().findIndex(element => element.contains(page))
    if (index < 0) return
    const pages = pagesOf(elements()[index]), beside = key === 'ArrowLeft' || key === 'ArrowRight' ? pages[pages.indexOf(page) + step] : undefined
    if (!beside && !blocks[index + step]) return
    event.preventDefault(); event.stopPropagation()
    if (!arrive(beside, key, x)) stepTo(index + step, key, x)
  }
  let rangeTable: HTMLElement | null = null
  const markCells = () => {
    if (rangeTable) { rangeTable.removeAttribute('data-cell-range'); rangeTable.querySelectorAll('[data-cell-selected]').forEach(cell => cell.removeAttribute('data-cell-selected')); rangeTable = null }
    const selection = readSelection()
    if (!selection || selection.anchor.block !== selection.focus.block || blocks[selection.focus.block].kind !== 'table') return
    const range = cellRange(blocks[selection.focus.block].source, selection.anchor.offset, selection.focus.offset)
    if (!range) return
    const element = elements()[selection.focus.block], rows = tableRows(blocks[selection.focus.block].source)
    element.setAttribute('data-cell-range', '')
    for (const cell of range.flat()) { const r = rows.findIndex(row => row.some(each => each.from === cell.from)), c = rows[r].findIndex(each => each.from === cell.from); element.querySelector(`[data-cell="${r}:${c}"]`)?.setAttribute('data-cell-selected', '') }
    rangeTable = element
  }
  const enter = (selection: Selection2, soft = false) => {
    if (selection.anchor.block === selection.focus.block && blocks[selection.focus.block].kind === 'table') {
      const index = selection.focus.block
      const block = blocks[index], rows = tableRows(block.source)
      if (soft) { insert(selection, '<br>'); return }
      const [r, c] = cellIndex(rows, selection.focus.offset)
      if (r < rows.length - 1) { toCell(index, r + 1, c, 'to'); return }
      if (r > 0 && rows[r].every(cell => !cell.text.trim())) {
        const source = editTable(block, 'delete-row', r, 0)
        const change = replaceRange(blocks, { block: index, offset: 0 }, { block: index, offset: block.source.length }, source)
        const next = [...change.blocks.slice(0, index + 1), { kind: 'paragraph' as const, source: '', prefix: 0 }, ...change.blocks.slice(index + 1)]
        const pos = { block: index + 1, offset: 0 }
        commit(next, pos, pos, 'edit'); return
      }
      addRow(index, c === rows[r].length - 1 ? 0 : c); return
    }
    if (blocks[selection.focus.block].kind === 'callout' && !soft) { insert(selection, '\n> '); return }
    if (soft) { const line = lineBreakIn(blocks[selection.focus.block]); if (line) insert(selection, line); return }
    const [a, b] = order(selection.anchor, selection.focus)
    let current = blocks, pos = a
    if (comparePos(a, b) !== 0) ({ blocks: current, caret: pos } = replaceRange(blocks, a, b, '', atoms))
    const change = splitAt(current, pos, atoms)
    commit(change.blocks, change.caret, change.caret, 'edit')
  }

  const wrap = (selection: Selection2, delimiter: string, closing = delimiter) => {
    const mark = markOf(delimiter, closing)
    if (mark && delimiter !== '[' && comparePos(selection.anchor, selection.focus) === 0) {
      const { block, offset } = selection.focus
      const held = carry?.block === blocks[block] && carry.offset === offset ? carry : null
      if (held?.add.some(each => each.key === mark.key) || held?.remove.includes(mark.key)) { carry = null; return }
      carry = { add: [...(held?.add ?? []), ...(wornAt(blocks[block], offset, mark.key, atoms) ? [] : [mark])], remove: [...(held?.remove ?? []), ...(wornAt(blocks[block], offset, mark.key, atoms) ? [mark.key] : [])], back: 0, block: blocks[block], offset }
      return
    }
    const wrapped = wrapSelection(blocks, selection.anchor, selection.focus, delimiter, closing, atoms)
    if (wrapped) commit(wrapped.blocks, wrapped.anchor, wrapped.focus, 'edit')
  }

  const format = (selection: Selection2, mark: Parameters<Editor['format']>[0]) => {
    if (mark === 'link') insertLink(selection)
    else if (mark === 'underline') wrap(selection, '<u>', '</u>')
    else wrap(selection, { bold: '**', italic: '*', strike: '~~', code: '`', equation: '$', highlight: '==' }[mark])
  }
  const insertLink = (selection: Selection2) => {
    const [a, b] = order(selection.anchor, selection.focus)
    if (a.block !== b.block || blocks[a.block].kind === 'table' && !inOneCell(blocks[a.block].source, a.offset, b.offset)) return
    let start = a.offset, end = b.offset, text = blocks[a.block].source.slice(start, end), url = ''
    const link = linkAround(blocks[a.block].source, a.offset, b.offset)
    if (link) { start = link.from; end = link.to; text = link.words; url = link.href }
    host.dispatchEvent(new CustomEvent('aa-link-request', { detail: { start: offsetOf({ block: a.block, offset: start }), end: offsetOf({ block: a.block, offset: end }), text, url } }))
  }

  const caretRect = (): DOMRect | null => {
    const selection = window.getSelection()
    if (!selection?.rangeCount) return null
    const range = selection.getRangeAt(0)
    const rects = range.getClientRects()
    if (rects.length) return rects[rects.length - 1]
    const rect = range.getBoundingClientRect()
    if (rect.height) return rect
    const node = range.startContainer
    if (node.nodeType === Node.TEXT_NODE && range.startOffset > 0) {
      const probe = document.createRange()
      probe.setStart(node, range.startOffset - 1)
      probe.setEnd(node, range.startOffset)
      const probed = probe.getClientRects()
      if (probed.length) return probed[probed.length - 1]
    }
    const element = node?.nodeType === 1 ? node as HTMLElement : node.parentElement
    return element?.getBoundingClientRect() ?? null
  }

  const nearest = (start: number, end: number, viewStart: number, viewEnd: number) =>
    start < viewStart ? start - viewStart : end > viewEnd ? Math.min(end - viewEnd, start - viewStart) : 0

  const keepCaretInView = (focused = host.contains(document.activeElement)) => {
    if (!focused) return
    const rect = caretRect()
    const node = window.getSelection()?.focusNode
    if (!rect || !node || !host.contains(node) || (!rect.width && !rect.height && !rect.top && !rect.left)) return
    let { top, bottom, left, right } = rect
    for (let box = node?.nodeType === 1 ? node as HTMLElement : node.parentElement; box && box !== document.body && box !== document.documentElement; box = box.parentElement) {
      const style = getComputedStyle(box)
      const scrollsY = /auto|scroll|overlay/.test(style.overflowY) && box.scrollHeight > box.clientHeight
      const scrollsX = /auto|scroll|overlay/.test(style.overflowX) && box.scrollWidth > box.clientWidth
      if (!scrollsY && !scrollsX) continue
      const edges = box.getBoundingClientRect()
      const viewTop = edges.top + box.clientTop, viewLeft = edges.left + box.clientLeft
      const dy = scrollsY ? nearest(top, bottom, viewTop, viewTop + box.clientHeight) : 0
      const dx = scrollsX ? nearest(left, right, viewLeft, viewLeft + box.clientWidth) : 0
      if (!dx && !dy) continue
      const fromTop = box.scrollTop, fromLeft = box.scrollLeft
      box.scrollBy({ top: dy, left: dx, behavior: 'instant' })
      top -= box.scrollTop - fromTop; bottom -= box.scrollTop - fromTop
      left -= box.scrollLeft - fromLeft; right -= box.scrollLeft - fromLeft
    }
    const view = window.visualViewport
    const viewTop = view?.offsetTop ?? 0, viewLeft = view?.offsetLeft ?? 0
    const dy = nearest(top, bottom, viewTop, viewTop + (view?.height ?? window.innerHeight))
    const dx = nearest(left, right, viewLeft, viewLeft + (view?.width ?? window.innerWidth))
    if (dx || dy) window.scrollBy({ top: dy, left: dx, behavior: 'instant' })
  }

  const placeAt = (index: number, x: number, edge: 'top' | 'bottom') => {
    const element = elements()[index]
    const rect = element.getBoundingClientRect()
    const y = edge === 'top' ? rect.top + 2 : rect.bottom - 2
    const point = caretAt(document, x, y)
    const pos: Pos = point && element.contains(point.node) ? { block: index, offset: offsetIn(element, point.node, point.offset) } : { block: index, offset: edge === 'top' ? startOf(index) : blocks[index].source.length }
    setSelection(pos)
    applyReveal({ anchor: pos, focus: pos })
    keepCaretInView()
  }

  const startOf = (index: number) => {
    const block = blocks[index]
    return block.kind === 'code' || block.kind === 'divider' ? 0 : block.prefix
  }

  const clearBlocks = () => {
    if (!selected) return
    selected = null
    host.removeAttribute('data-blocks-selected')
    for (const element of elements()) element.removeAttribute('data-selected')
  }
  const selectBlocks = (anchor: number, focus = anchor) => {
    selected = select(blocks, anchor, focus)
    const first = Math.min(selected.anchor, selected.focus), last = Math.max(selected.anchor, selected.focus)
    setSelection({ block: first, offset: 0 }, { block: last, offset: blocks[last].source.length })
    applyReveal()
    const filled = blocks.slice(first, last + 1).some(block => !isEmptyLine(block))
    host.setAttribute('data-blocks-selected', '')
    elements().forEach((element, index) => {
      if (index < first || index > last) element.removeAttribute('data-selected')
      else element.dataset.selected = filled && isEmptyLine(blocks[index]) ? 'gap' : ''
    })
  }
  const changeBlocks = (action: 'delete' | 'duplicate' | 'up' | 'down', range: BlockSelection) => {
    if (!reordering && (action === 'up' || action === 'down')) return
    const first = Math.min(range.anchor, range.focus), last = Math.max(range.anchor, range.focus)
    const change = action === 'delete' ? deleteBlocks(blocks, range) : action === 'duplicate' ? duplicateBlocks(blocks, range) : moveBlocks(blocks, range, action === 'up' ? -1 : 1)
    if (!change) return
    commit(change.blocks, change.caret, change.caret, 'edit')
    if (action !== 'delete') selectBlocks(change.caret.block, change.caret.block + last - first)
  }

  const dismiss = () => {
    comments?.close(); clearBlocks(); releaseAcross(host)
    const native = host.ownerDocument.getSelection()
    if (native && (host.contains(native.anchorNode) || host.contains(native.focusNode))) native.removeAllRanges()
    const active = host.ownerDocument.activeElement
    if (active?.nodeType === 1 && host.contains(active)) (active as HTMLElement).blur()
    applyReveal(); host.dispatchEvent(new Event('aa-dismiss'))
  }

  const onKeyDown = (event: KeyboardEvent) => {
    if (destroyed || readOnly || composing || event.isComposing || event.defaultPrevented) return
    const mod = isMac ? event.metaKey : event.ctrlKey
    if (mod && !event.altKey && event.key.toLowerCase() === 'z') { event.preventDefault(); if (event.shiftKey) redo(); else undo(); return }
    if (mod && !event.altKey && !event.shiftKey && event.key.toLowerCase() === 'y') { event.preventDefault(); redo(); return }
    const caption = (event.target as HTMLElement).closest?.('.aa-caption')
    if (caption) {
      if (mod && event.key.toLowerCase() === 'a') {
        event.preventDefault(); const range = document.createRange(); range.selectNodeContents(caption)
        const selection = window.getSelection(); selection?.removeAllRanges(); selection?.addRange(range)
        return
      }
      if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); dismiss() }
      else if (event.key === 'Enter') { event.preventDefault(); (event.target as HTMLElement).blur() }
      return
    }
    if (options.onSubmit && (event.metaKey || event.ctrlKey) && !event.shiftKey && !event.altKey && event.key === 'Enter') {
      event.preventDefault()
      if (!event.repeat) options.onSubmit()
      return
    }
    if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); dismiss(); return }
    const selection = readSelection()
    if (!selection) return
    const key = event.key.toLowerCase()
    plainPaste = false
    const across = selection.anchor.block !== selection.focus.block
    if (across && !selected && !mod && !event.ctrlKey) {
      if (event.key === 'Backspace' || event.key === 'Delete') { event.preventDefault(); insert(selection, ''); return }
      if (event.key === 'Process' || event.keyCode === 229) { insert(selection, ''); return }
      if (event.key.length === 1 && !event.altKey) { event.preventDefault(); insert(selection, event.key, 'type'); return }
    }
    if (mod && event.shiftKey && key === 'v') { plainPaste = true; return }
    if (mod && event.shiftKey && !event.altKey && key === 'm' && comments) { event.preventDefault(); comments.start(); return }
    const tableHere = blocks[selection.focus.block].kind === 'table' && selection.anchor.block === selection.focus.block && selection.anchor.offset !== selection.focus.offset
    if (tableHere && !selected && !mod && !event.altKey && !event.isComposing && (event.key.length === 1 || event.key === 'Backspace' || event.key === 'Delete')) { event.preventDefault(); if (event.key.length === 1 || !deleteTable(selection)) insert(selection, event.key.length === 1 ? event.key : ''); return }
    if (!selected && !mod && !event.ctrlKey && !event.isComposing && event.key.length === 1 && outsideWords(blocks[selection.focus.block]) && comparePos(selection.anchor, selection.focus) === 0) { event.preventDefault(); const end = { block: selection.focus.block, offset: blocks[selection.focus.block].source.length }; insert({ anchor: end, focus: end }, event.key, 'type'); return }
    if ((event.key === 'Backspace' || event.key === 'Delete') && !selected && !event.shiftKey && (isMac || !event.altKey)) {
      const unit = isMac ? (event.metaKey ? 'lineboundary' : event.altKey ? 'word' : 'character') : event.ctrlKey ? 'word' : 'character'
      if (deleteTo(selection, event.key === 'Backspace' ? 'backward' : 'forward', unit)) { event.preventDefault(); return }
    }
    if (mod && key === 'a' && !event.altKey) {
      event.preventDefault()
      const index = selection.focus.block, block = blocks[index]
      const cell = block.kind === 'table' && !selected ? cellAt(block.source, selection.focus.offset) : null
      const from = cell ? cell.from : startOf(index), to = cell ? cell.to : block.source.length
      const [a, b] = order(selection.anchor, selection.focus)
      const whole = a.block === index && b.block === index && a.offset <= from && b.offset >= to
      const last = blocks.length - 1
      const all = !!selected || whole
      clearBlocks()
      if (!all) { setSelection({ block: index, offset: from }, { block: index, offset: to }); applyReveal(); return }
      const end = { block: last, offset: blocks[last].source.length }
      setSelection({ block: 0, offset: startOf(0) }, end)
      const read = readSelection(), [first, final] = read ? order(read.anchor, read.focus) : []
      if (!first || !final || first.block !== 0 || first.offset > startOf(0) || comparePos(final, end) !== 0) selectBlocks(0, last)
      else applyReveal()
      return
    }
    const toStart = isMac ? event.key === 'ArrowUp' : event.key === 'Home', toEnd = isMac ? event.key === 'ArrowDown' : event.key === 'End'
    if (mod && !event.altKey && !(isMac && event.shiftKey) && (toStart || toEnd)) {
      event.preventDefault()
      const last = blocks.length - 1
      const edge = toStart ? { block: 0, offset: startOf(0) } : { block: last, offset: blocks[last].source.length }
      clearBlocks()
      setSelection(event.shiftKey ? selection.anchor : edge, edge); applyReveal(); keepCaretInView()
      return
    }
    const range = selected ?? select(blocks, selection.anchor.block, selection.focus.block)
    const tableBlock = blocks[selection.focus.block]
    if (tableBlock.kind === 'table' && !mod && !event.shiftKey && selection.anchor.offset === selection.focus.offset && /^Arrow/.test(event.key)) {
      const rows = tableRows(tableBlock.source), cells = rows.flat()
      const index = cells.findIndex(cell => selection.focus.offset >= cell.from && selection.focus.offset <= cell.to)
      const cell = cells[index]
      let next: typeof cell | undefined
      if (cell && event.key === 'ArrowLeft' && selection.focus.offset === cell.from) next = cells[index - 1]
      if (cell && event.key === 'ArrowRight' && selection.focus.offset === cell.to) next = cells[index + 1]
      if (cell && (event.key === 'ArrowUp' || event.key === 'ArrowDown') && verticalInTable(selection.focus.block, rows, cell, event.key === 'ArrowUp')) { event.preventDefault(); return }
      if (next) { event.preventDefault(); const pos = { block: selection.focus.block, offset: event.key === 'ArrowLeft' ? next.to : next.from }; elements()[pos.block].querySelectorAll<HTMLElement>('[data-cell]')[cells.indexOf(next)]?.focus(); setSelection(pos); return }
    }
    if (event.key === 'Tab' && !mod && !event.altKey) {
      const block = blocks[selection.focus.block]
      if (block.kind === 'table') {
        event.preventDefault()
        const cells = tableRows(block.source).flat()
        const current = cells.findIndex(cell => selection.focus.offset >= cell.from && selection.focus.offset <= cell.to)
        const next = cells[current + (event.shiftKey ? -1 : 1)]
        if (next) { const pos = { block: selection.focus.block, offset: next.from }; setSelection(pos); elements()[pos.block].querySelectorAll<HTMLElement>('[data-cell]')[cells.indexOf(next)]?.focus(); setSelection(pos) }
        else if (!event.shiftKey) addRow(selection.focus.block, 0)
        return
      }
      if (block.kind === 'bullet') { event.preventDefault(); const change = indentBlocks(blocks, range, event.shiftKey ? -1 : 1); apply(change); return }
    }
    if (mod && event.altKey && key === 't') {
      event.preventDefault()
      let next = blocks
      for (let i = 0; i < next.length; i++) next = toggleCallout(next, i, true)?.blocks ?? next
      commit(next, selection.anchor, selection.focus, 'edit'); return
    }
    if (mod && key === 'd' && !event.altKey) { event.preventDefault(); changeBlocks('duplicate', range); return }
    if (mod && event.shiftKey && (key === 'arrowup' || key === 'arrowdown')) { event.preventDefault(); changeBlocks(key === 'arrowup' ? 'up' : 'down', range); return }
    const digit = /^Digit[0-9]$/.test(event.code) ? Number(event.code.slice(-1)) : /^\d$/.test(key) ? Number(key) : -1
    if (mod && event.altKey && digit >= 0) {
      const kinds: TurnKind[] = ['paragraph', 'h1', 'h2', 'h3', 'todo', 'bullet', 'numbered', 'quote', 'code']
      const kind = kinds[digit]
      if (kind) { event.preventDefault(); const change = turnInto(blocks, range, kind); commit(change.blocks, change.caret, change.caret, 'edit') }
      return
    }
    if (mod && event.key === 'Enter') {
      event.preventDefault()
      apply(toggleBox(blocks, selection.focus.block) ?? toggleCallout(blocks, selection.focus.block))
      return
    }
    if (selected) {
      if (key === 'backspace' || key === 'delete') { event.preventDefault(); changeBlocks('delete', selected); return }
      if (key === 'arrowup' || key === 'arrowdown') {
        event.preventDefault()
        const index = selected.focus + (key === 'arrowup' ? -1 : 1)
        selectBlocks(event.shiftKey ? selected.anchor : index, index)
        return
      }
      if (key === 'arrowleft' || key === 'arrowright' || key === 'enter') {
        event.preventDefault()
        const index = selected.focus
        clearBlocks()
        const pos = { block: index, offset: key === 'arrowright' ? blocks[index].source.length : startOf(index) }
        elements()[index].focus(); setSelection(pos); applyReveal()
        return
      }
    }
    if (!mod && !event.altKey && event.shiftKey && (key === 'arrowup' || key === 'arrowdown')) {
      event.preventDefault()
      selectBlocks(selection.anchor.block, selection.focus.block + (key === 'arrowup' ? -1 : 1))
      return
    }
    if (event.key === 'Enter' && !mod && !event.altKey) { event.preventDefault(); enter(selection, event.shiftKey); return }
    if (mod && !event.altKey) {
      const key = event.key.toLowerCase()
      const mark = event.shiftKey ? (key === 'x' || key === 's' ? 'strike' : undefined) : ({ b: 'bold', i: 'italic', e: 'code', u: 'underline' } as const)[key as 'b']
      if (mark) { event.preventDefault(); format(selection, mark); return }
      if (key === 'k' && !event.shiftKey) {
        event.preventDefault()
        insertLink(selection)
        return
      }
      return
    }
    if (event.altKey || event.shiftKey || event.metaKey || event.ctrlKey) return
    if (comparePos(selection.anchor, selection.focus) !== 0) return
    const { block: index, offset } = selection.focus
    const element = elements()[index]
    const edges = isWritten(blocks[index]) ? wordEdges(blocks[index], atoms) : { start: 0, end: blocks[index].source.length }
    if (event.key === 'ArrowLeft' && offset <= edges.start || event.key === 'ArrowRight' && offset >= edges.end) {
      const next = index + (event.key === 'ArrowLeft' ? -1 : 1)
      if (blocks[next]) { event.preventDefault(); stepTo(next, event.key, 0) } else if (leave(event.key, 0)) event.preventDefault()
    } else if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
      const up = event.key === 'ArrowUp'
      const last = up ? index === 0 : index + 1 >= blocks.length
      if (last && !host.parentElement?.closest('.aa-block')) return
      const caret = caretRect()
      const rect = element.getBoundingClientRect()
      if (!caret) return
      const line = caret.height || parseFloat(getComputedStyle(element).lineHeight) || 16
      const onEdge = up ? caret.top - rect.top < line * 0.75 : rect.bottom - caret.bottom < line * 0.75
      if (!onEdge) return
      if (last) { if (leave(event.key, caret.left)) event.preventDefault(); return }
      const step = up ? -1 : 1
      let next = index + step
      for (; next >= 0 && next < blocks.length; next += step) {
        const block = blocks[next]
        if (block.kind !== 'paragraph') break
        const runs = blockRuns(block, atoms)
        if (!runs.some(run => run.kind === 'atom' && run.atom === 'image') ||
          runs.some(run => run.kind === 'atom' ? run.atom !== 'image' :
            run.kind === 'text' && block.source.slice(run.from, run.to).trim())) break
      }
      event.preventDefault()
      if (blocks[next]) stepTo(next, event.key, caret.left)
      else leave(event.key, caret.left)
    }
  }

  const onCopy = (event: ClipboardEvent) => {
    if ((event.target as HTMLElement).closest?.('.aa-caption')) return
    const selection = readSelection()
    if (!selection || !event.clipboardData || comparePos(selection.anchor, selection.focus) === 0) return
    event.preventDefault()
    const range = selection.anchor.block === selection.focus.block && blocks[selection.focus.block].kind === 'table' ? cellRange(blocks[selection.focus.block].source, selection.anchor.offset, selection.focus.offset) : null
    event.clipboardData.setData('text/plain', range ? range.map(row => row.map(cell => cell.text).join('\t')).join('\n') : sliceMarkdown(blocks, selection.anchor, selection.focus, atoms))
    if (event.type === 'cut' && !readOnly) {
      if (selected) changeBlocks('delete', selected)
      else insert(selection, '')
    }
  }

  const onClick = (event: MouseEvent) => {
    const code = codeCopyAt(event)
    if (code) {
      event.preventDefault()
      const block = blocks[code.index], lines = block.source.split('\n').slice(1)
      if (codeClosed(block)) lines.pop()
      void navigator.clipboard?.writeText(lines.join('\n'))
      code.element.setAttribute('data-copied', '')
      setTimeout(() => code.element.removeAttribute('data-copied'), 1200)
      return
    }
    clearBlocks()
    const target = event.target as HTMLElement | null
    const link = target?.closest?.('a.aa-link') as HTMLAnchorElement | null
    if (link && host.contains(link)) {
      if (event.metaKey || event.ctrlKey || readOnly) { event.preventDefault(); window.open(link.href, '_blank', 'noopener,noreferrer') }
      else event.preventDefault()
      return
    }
    const element = target?.closest?.('.aa-block') as HTMLElement | null
    if (!element || element.parentElement !== host || readOnly) return
    const index = elements().indexOf(element)
    const block = blocks[index]
    if (block.kind === 'callout') {
      const rect = element.getBoundingClientRect(), style = getComputedStyle(element)
      const x = event.clientX - rect.left, y = event.clientY - rect.top, padding = parseFloat(style.paddingLeft)
      if (block.box) {
        const square = parseFloat(style.paddingTop) || padding
        if (x >= padding - square && x < padding && y >= square && y < 2 * square) {
          event.preventDefault()
          host.dispatchEvent(new CustomEvent('aa-callout-icon', { bubbles: true, detail: { index, rect: new DOMRect(rect.left + padding - square, rect.top + square, square, square) } }))
        }
        return
      }
      if (x < padding) { event.preventDefault(); const change = toggleCallout(blocks, index); apply(change) }
      return
    }
    if (block.kind !== 'bullet' || block.checked === undefined) return
    const rect = element.getBoundingClientRect()
    const box = parseFloat(getComputedStyle(element).paddingLeft)
    if (event.clientX - rect.left > box) return
    event.preventDefault()
    apply(toggleBox(blocks, index))
  }

  const shownDecorations = (): string[] => {
    let at = 0
    return blocks.map((block, index) => {
      const from = at, to = at + block.source.length
      at = to + gap(index)
      return JSON.stringify(decorations.filter(range => range.from <= to && range.to >= from).map(range => ({ ...range, from: range.from - from, to: range.to - from })))
    })
  }
  let pendingDecorations: string[] | null = null
  const redecorate = (before: string[]) => {
    pendingDecorations = null
    const selection = readSelection()
    const els = elements(), after = shownDecorations()
    let changed = false
    blocks.forEach((block, index) => {
      if (before[index] === after[index]) return
      draw(els[index], block, revealFor(index, selection))
      changed = true
    })
    if (!changed) return
    if (selection) setSelection(selection.anchor, selection.focus)
    sweep()
  }

  const onCompositionStart = (event: CompositionEvent) => {
    readyToCompose()
    composing = event.target as HTMLElement
    const element = composing.closest<HTMLElement>('.aa-block')
    if (element) delete element.dataset.placeholder
  }
  const onCompositionEnd = (event: CompositionEvent) => {
    const target = composing ?? event.target as HTMLElement
    composing = null
    readInput(target)
    if (pendingDecorations) redecorate(pendingDecorations)
  }
  const onSelectionChange = () => { if (!destroyed && !composing && !settingSelection && ownControl() && host.contains(document.activeElement)) applyReveal(null); if (!destroyed && !composing && !settingSelection && !ownControl() && !(window.getSelection()?.anchorNode?.parentElement?.closest('.aa-caption'))) { if (carry) { const at = readSelection(); if (!at || at.focus.offset !== carry.offset || at.anchor.offset !== carry.offset || blocks[at.focus.block] !== carry.block) carry = null } if (holdingAcross(host) && !selected) { const at = readSelection(); if (at && at.anchor.block === at.focus.block) setSelection(at.anchor, at.focus) } applyReveal(); showPlaceholder(); markCells(); host.dispatchEvent(new Event('aa-selectionchange')); correction?.moved() } }
  const onAtomChange = (event: Event) => {
    const source = (event as CustomEvent<{ source?: unknown }>).detail?.source
    const element = (event.target as HTMLElement | null)?.closest?.('.aa-block') as HTMLElement | null
    if (destroyed || readOnly || typeof source !== 'string' || !element || element.parentElement !== host) return
    event.stopPropagation()
    const index = elements().indexOf(element)
    if (index < 0 || blocks[index].source === source) return
    const kept = readSelection()
    const { blocks: next } = replaceRange(blocks, { block: index, offset: 0 }, { block: index, offset: blocks[index].source.length }, source)
    clearBlocks()
    syncDom(renumber(next))
    const clamp = (pos: Pos): Pos => ({ block: Math.min(pos.block, blocks.length - 1), offset: Math.min(pos.offset, blocks[Math.min(pos.block, blocks.length - 1)].source.length) })
    if (kept) { setSelection(clamp(kept.anchor), clamp(kept.focus)); applyReveal({ anchor: clamp(kept.anchor), focus: clamp(kept.focus) }) }
    const at = kept ? clamp(kept.focus) : { block: Math.min(index, blocks.length - 1), offset: 0 }
    recorded(at, at, 'edit')
  }
  const onAtomSource = (event: Event) => {
    const source = (event as CustomEvent<{ source?: unknown }>).detail?.source
    const atom = (event.target as HTMLElement | null)?.closest?.('.aa-atom') as HTMLElement | null
    const element = atom?.closest('.aa-block') as HTMLElement | null
    if (destroyed || readOnly || typeof source !== 'string' || !atom || !element || element.parentElement !== host) return
    event.stopPropagation()
    const index = elements().indexOf(element)
    if (index < 0) return
    atom.dataset.source = source
    const next = [...blocks]
    next[index] = { ...blocks[index], source: readBlock(element) }
    const { width } = readPicture(source)
    if (width) { atom.dataset.width = String(width); atom.style.setProperty('--aa-picture-width', String(width)) }
    else { delete atom.dataset.width; atom.style.removeProperty('--aa-picture-width') }
    writeBlock(index, replaceRange(blocks, { block: index, offset: 0 }, { block: index, offset: blocks[index].source.length }, next[index].source).blocks)
  }
  const onAtomLeave = (event: Event) => {
    const forward = (event as CustomEvent<{ forward?: unknown }>).detail?.forward !== false
    const element = (event.target as HTMLElement | null)?.closest?.('.aa-block') as HTMLElement | null
    if (destroyed || !element || element.parentElement !== host) return
    event.stopPropagation()
    const index = elements().indexOf(element) + (forward ? 1 : -1)
    if (index < 0 || index >= blocks.length) return
    const pos = { block: index, offset: forward ? startOf(index) : blocks[index].source.length }
    elements()[index].focus({ preventScroll: true })
    setSelection(pos); applyReveal({ anchor: pos, focus: pos }); keepCaretInView()
  }

  let comments: CommentsView | null = null
  const setLayer = (layer: string, ranges: readonly Decoration[]) => {
    const before = pendingDecorations ?? shownDecorations()
    if (ranges.length) decorationLayers.set(layer, [...ranges]); else decorationLayers.delete(layer)
    decorations = [...decorationLayers.values()].flat()
    if (composing) { pendingDecorations = before; return }
    redecorate(before)
  }

  const codeCopyAt = (event: MouseEvent): { element: HTMLElement; index: number } | null => {
    const element = (event.target as HTMLElement | null)?.closest?.('.aa-block') as HTMLElement | null
    if (!element || element.parentElement !== host || element.dataset.kind !== 'code' || 'drawn' in element.dataset || element.hasAttribute('data-drawn')) return null
    const box = element.getBoundingClientRect(), square = squareIn(element)
    const rtl = getComputedStyle(element).direction === 'rtl'
    const across = rtl ? event.clientX - box.left : box.right - event.clientX
    return across >= 0 && across < square && event.clientY - box.top >= 0 && event.clientY - box.top < square ? { element, index: elements().indexOf(element) } : null
  }
  const onPointerDown = (event: PointerEvent) => {
    if (codeCopyAt(event)) { event.preventDefault(); return }
    clearBlocks()
  }
  const filesOf = (data: DataTransfer | null) => Array.from(data?.files ?? [])
  const onPaste = (event: ClipboardEvent) => {
    if ((event.target as HTMLElement).closest?.('.aa-caption')) return
    const plain = plainPaste
    plainPaste = false
    if (readOnly || destroyed) return
    const files = filesOf(event.clipboardData)
    const html = event.clipboardData?.getData('text/html') ?? ''
    if (files.length && options.onFiles && !(html && morePasted(html))) { event.preventDefault(); options.onFiles(files); return }
    const selection = readSelection()
    const text = event.clipboardData?.getData('text/plain')
    if (!selection || text === undefined) return
    event.preventDefault()
    const [a, b] = order(selection.anchor, selection.focus)
    const block = blocks[a.block]
    if (!plain && !selected && a.block === b.block && block.kind === 'table' && text.includes('\t')) {
      const cells = tableRows(block.source), row = cells.findIndex(row => row.some(cell => a.offset >= cell.from && a.offset <= cell.to))
      const column = row < 0 ? -1 : cells[row].findIndex(cell => a.offset >= cell.from && a.offset <= cell.to)
      if (row >= 0 && column >= 0) {
        const rows = cells.map(row => row.map(cell => cell.text))
        const pasted = text.replace(/\r\n?/g, '\n').replace(/\n$/, '').split('\n').map(line => line.split('\t'))
        pasted.forEach((values, i) => { const target = rows[row + i] ?? (rows[row + i] = []); values.forEach((value, j) => { target[column + j] = value }) })
        const source = writeTable(rows, tableAlignments(block.source), tableWidths(block.source))
        const cell = tableRows(source)[row][column]
        const change = replaceRange(blocks, { block: a.block, offset: 0 }, { block: a.block, offset: block.source.length }, source)
        const pos = { block: a.block, offset: cell.to }
        commit(change.blocks, pos, pos, 'edit'); return
      }
    }
    if (plain && a.block === b.block) {
      const link = blockRuns(block, atoms).find(run => run.kind === 'syntax' && run.group &&
        block.source.slice(run.from, run.from + 2) === '](' && a.offset === run.group[0] + 1 && b.offset === run.from)
      if (link?.group) {
        insert({ anchor: { block: a.block, offset: link.group[0] }, focus: { block: a.block, offset: link.group[1] } }, text.replace(/\r\n?/g, '\n'))
        return
      }
    }
    if (!plain && a.block === b.block && a.offset !== b.offset && /^https?:\/\/[^\s<>]+$/i.test(text.trim())) {
      wrap(selection, '[', `](${text.trim().replace(/\(/g, '%28').replace(/\)/g, '%29')})`)
    } else {
      const rich = html && !plain && block.kind !== 'code' && block.kind !== 'table' && !selected
        ? htmlToMarkdown(html, { rtf: () => event.clipboardData?.getData('text/rtf') ?? '', ...(options.onPastedPictures ? { pictures: options.onPastedPictures } : {}) }) : null
      if (rich === '') return
      const source = rich ?? (!plain && block.kind !== 'code' ? fromTSV(text) : null)
      if (!source) { insert(selection, text.replace(/\r\n?/g, '\n')); return }
      const pasted = fromMarkdown(source), last = blocks[b.block]
      const words = (of: Block, from: number, to: number) => blockRuns(of, atoms).some(run => run.kind !== 'syntax' && run.to > from && run.from < to)
      const leads = pasted[0].kind !== 'paragraph', trails = pasted[pasted.length - 1].kind !== 'paragraph'
      const head = words(block, 0, a.offset), tail = words(last, b.offset, last.source.length)
      const from = head || !leads ? a : { block: a.block, offset: 0 }, to = tail || !trails ? b : { block: b.block, offset: last.source.length }
      insert({ anchor: from, focus: to }, (head && leads ? '\n\n' : '') + source + (tail && trails ? '\n\n' : ''))
    }
  }
  const onDrop = (event: DragEvent) => {
    event.preventDefault()
    const files = filesOf(event.dataTransfer)
    if (!files.length || !options.onFiles || readOnly || destroyed || !placing) return
    const range = document.caretRangeFromPoint?.(event.clientX, event.clientY)
    const index = range ? blockIndexOf(range.startContainer) : -1
    if (range && index >= 0) {
      const pos = { block: index, offset: offsetIn(elements()[index], range.startContainer, range.startOffset) }
      elements()[index].focus({ preventScroll: true })
      setSelection(pos)
    }
    options.onFiles(files)
  }

  host.addEventListener('beforeinput', onBeforeInput, { signal })
  host.addEventListener('input', onInput, { signal })
  host.addEventListener('keydown', onKeyDown, { signal })
  host.addEventListener('aa-caret-in', onCaretIn, { signal })
  host.addEventListener('aa-caret-out', onCaretOut, { signal })
  host.addEventListener('copy', onCopy, { signal })
  host.addEventListener('cut', onCopy, { signal })
  host.addEventListener('click', onClick, { signal })
  host.addEventListener('pointerdown', onPointerDown, { signal })
  host.addEventListener('drop', onDrop, { signal })
  host.addEventListener('paste', onPaste, { signal })
  host.addEventListener('aa-atom-change', onAtomChange, { signal })
  host.addEventListener('aa-atom-source', onAtomSource, { signal })
  host.addEventListener('aa-atom-leave', onAtomLeave, { signal })
  host.addEventListener('compositionstart', onCompositionStart, { signal })
  host.addEventListener('compositionend', onCompositionEnd, { signal })
  document.addEventListener('selectionchange', onSelectionChange, { signal })

  renderAll()
  const stopSelection = paintSelection(host)
  const stopSpanning = selectAcrossBlocks(host, () => readOnly || destroyed)
  const stopColumns = resizeColumns(host, {
    readOnly: () => readOnly || destroyed,
    square: squareIn,
    write(element, widths) {
      const index = elements().indexOf(element)
      if (index < 0) return null
      const source = setTableWidths(blocks[index].source, widths)
      if (source === blocks[index].source) return element
      writeBlock(index, setSource(blocks, index, source).blocks)
      return elements()[index] ?? null
    },
  })

  const setReadOnly = (value: boolean) => {
    for (const editor of columnEditors) editor.readOnly = value
    if (value === readOnly) return
    readOnly = value
    describe()
    clearBlocks()
    showPlaceholder()
    correction?.stop()
    for (const element of elements()) { element.contentEditable = value || element.dataset.kind === 'table' ? 'false' : 'true'; element.dataset.readonly = String(value); element.querySelectorAll<HTMLElement>('[data-cell], .aa-caption').forEach(cell => cell.contentEditable = value ? 'false' : 'true') }
    host.dispatchEvent(new Event('aa-change'))
  }

  const editor: Editor = {
    element: host,
    exportMarkdown() { return exportMarkdown(toMarkdown(blocks)) },
    get value() { return toMarkdown(blocks) },
    set value(text: string) {
      if (toMarkdown(blocks) === text) return
      const selection = host.contains(document.activeElement) ? readSelection() : null
      const old = blocks, parsed = fromMarkdown(text)
      const sameBlock = (a: Block, b: Block) => JSON.stringify(a) === JSON.stringify(b)
      let start = 0
      while (start < old.length && start < parsed.length && sameBlock(old[start], parsed[start])) start++
      let end = 0
      while (end < old.length - start && end < parsed.length - start && sameBlock(old[old.length - 1 - end], parsed[parsed.length - 1 - end])) end++
      const next = [...old.slice(0, start), ...parsed.slice(start, parsed.length - end), ...old.slice(old.length - end)]
      clearBlocks()
      syncDom(next)
      const keep = (pos: Pos): Pos => {
        const block = pos.block < start ? pos.block : pos.block >= old.length - end ? pos.block + next.length - old.length : Math.min(pos.block, next.length - 1)
        return { block, offset: Math.min(pos.offset, next[block].source.length) }
      }
      const anchor = selection ? keep(selection.anchor) : { block: 0, offset: 0 }, focus = selection ? keep(selection.focus) : anchor
      if (selection) { setSelection(anchor, focus); applyReveal({ anchor, focus }) }
      history.reset({ blocks, anchor, focus })
      comments?.changed()
    },
    get readOnly() { return readOnly },
    set readOnly(value: boolean) { setReadOnly(value) },
    get reordering() { return reordering },
    set reordering(value: boolean) {
      if (reordering === value) return
      reordering = value
      for (const child of columnEditors) child.reordering = value
      host.dispatchEvent(new Event('aa-movement-change'))
    },
    get placing() { return placing },
    set placing(value: boolean) {
      if (placing === value) return
      placing = value
      for (const child of columnEditors) child.placing = value
      host.dispatchEvent(new Event('aa-movement-change'))
    },
    get placeholder() { return placeholder },
    set placeholder(value: string) { placeholder = value; showPlaceholder(); describe() },
    focus() {
      const last = blocks.length - 1
      elements()[last]?.focus({ preventScroll: true })
      const pos = { block: last, offset: blocks[last].source.length }
      setSelection(pos)
      applyReveal({ anchor: pos, focus: pos })
    },
    blur() { (document.activeElement as HTMLElement | null)?.blur() },
    dismiss,
    selection() {
      const selection = readSelection()
      if (!selection) return null
      const [a, b] = order(selection.anchor, selection.focus)
      return { start: offsetOf(a), end: offsetOf(b) }
    },
    replace(start, end, text) {
      if (destroyed) return
      const { blocks: next, caret } = replaceRange(blocks, posOf(Math.min(start, end)), posOf(Math.max(start, end)), text, atoms)
      commit(next, caret, caret, 'edit')
      if (!host.contains(document.activeElement)) { elements()[caret.block]?.focus({ preventScroll: true }); setSelection(caret) }
    },
    undo,
    redo,
    activeBlock() { const selection = readSelection(); if (!selection) return null; const index = selection.focus.block; return { index, block: blocks[index], start: offsetOf({ block: index, offset: 0 }), end: offsetOf({ block: index, offset: blocks[index].source.length }) } },
    selectBlocks,
    format(mark) { if (readOnly) return; const selection = readSelection(); if (selection) format(selection, mark) },
    background(color) { if (readOnly) return; const selection = readSelection(); if (!selection) return; const painted = backgroundSelection(blocks, selection.anchor, selection.focus, color, atoms); if (painted) commit(painted.blocks, painted.anchor, painted.focus, 'edit') },
    color(color) { if (readOnly) return; const selection = readSelection(); if (!selection) return; const colored = colorSelection(blocks, selection.anchor, selection.focus, color, atoms); if (colored) commit(colored.blocks, colored.anchor, colored.focus, 'edit') },
    turnInto(kind) { if (readOnly) return; const selection = readSelection(); if (!selection) return; const change = turnInto(blocks, selected ?? select(blocks, selection.anchor.block, selection.focus.block), kind); commit(change.blocks, change.caret, change.caret, 'edit') },
    blockAction(action) { if (readOnly) return; const selection = readSelection(); if (selection) changeBlocks(action, selected ?? select(blocks, selection.anchor.block, selection.focus.block)) },
    moveBlock(from, to, count = 1) {
      if (readOnly || !reordering || count < 1 || from < 0 || to < 0 || from + count > blocks.length || to + count > blocks.length || from === to) return
      const next = [...blocks], moved = next.splice(from, count)
      next.splice(to, 0, ...moved)
      const pos = { block: to, offset: moved[0].prefix }
      commit(next, pos, pos, 'edit')
      elements()[to].focus({ preventScroll: true })
      selectBlocks(to, to + count - 1)
    },
    indent(direction) { if (readOnly) return; const selection = readSelection(); if (!selection) return; const change = indentBlocks(blocks, selected ?? select(blocks, selection.anchor.block, selection.focus.block), direction); apply(change) },
    toggle(open) { if (readOnly) return; const selection = readSelection(); if (!selection) return; const change = toggleCallout(blocks, selection.focus.block, open) ?? toggleBox(blocks, selection.focus.block); apply(change) },
    callout(head, index) {
      if (readOnly) return
      const at = index ?? readSelection()?.focus.block ?? -1
      if (at < 0 || at >= blocks.length) return
      const change = setCallout(blocks, at, head)
      if (!change) return
      const selection = readSelection()
      const keep = selection && selection.focus.block === at && selection.focus.offset >= blocks[at].prefix
      const shift = change.blocks[at].prefix - blocks[at].prefix
      const caret = keep ? { block: at, offset: selection.focus.offset + shift } : change.caret
      commit(change.blocks, caret, caret, 'edit')
    },
    table(action) { if (readOnly) return; const selection = readSelection(); if (!selection) return; const index = selection.focus.block, block = blocks[index]; if (block.kind !== 'table') return; const rows = tableRows(block.source); let row = 0, column = 0; rows.forEach((cells, r) => cells.forEach((cell, c) => { if (selection.focus.offset >= cell.from && selection.focus.offset <= cell.to) { row = r; column = c } })); const source = editTable(block, action, row, column); const change = replaceRange(blocks, { block: index, offset: 0 }, { block: index, offset: block.source.length }, source); const pos = { block: index, offset: tableRows(source)[Math.min(row, tableRows(source).length - 1)][Math.min(column, tableRows(source)[0].length - 1)].from }; commit(change.blocks, pos, pos, 'edit') },
    insertFile(file) { if (!readOnly && !destroyed) options.onFiles?.([file]) },
    decorate(ranges, layer = 'external') { setLayer(layer, ranges.map(range => ({ ...range }))) },
    stats() { const text = blocks.flatMap(block => block.kind === 'code' ? [] : [block.source.slice(block.prefix)]).join(' ').replace(/[*_~`#>|=$\[\]()]/g, ' '); const words = typeof Intl.Segmenter === 'function' ? [...new Intl.Segmenter(undefined, { granularity: 'word' }).segment(text)].filter(part => part.isWordLike).length : (text.match(/\S+/g)?.length ?? 0); return { words, characters: [...toMarkdown(blocks)].length, blocks: blocks.length } },
    find(query, caseSensitive = false) { if (!query) return []; const text = caseSensitive ? toMarkdown(blocks) : toMarkdown(blocks).toLocaleLowerCase(); const needle = caseSensitive ? query : query.toLocaleLowerCase(); const matches: { start: number; end: number }[] = []; for (let start = text.indexOf(needle); start >= 0; start = text.indexOf(needle, start + needle.length)) matches.push({ start, end: start + query.length }); return matches },
    rangeOf(start, end) {
      const a = posOf(start), b = posOf(end), els = elements()
      if (!els[a.block] || !els[b.block]) return null
      const from = pointAt(els[a.block], Math.min(a.offset, blocks[a.block].source.length)), to = pointAt(els[b.block], Math.min(b.offset, blocks[b.block].source.length))
      const range = document.createRange(); range.setStart(from.node, from.offset); range.setEnd(to.node, to.offset)
      return range
    },
    selectRange(start, end = start) { const a = posOf(start), b = posOf(end); clearBlocks(); elements()[a.block].focus(); setSelection(a, b); applyReveal({ anchor: a, focus: b }) },
    transaction(action) {
      const before = toMarkdown(blocks)
      transactionDepth++
      try { action() } finally {
        transactionDepth--
        if (!transactionDepth && toMarkdown(blocks) !== before) {
          const selection = readSelection() ?? { anchor: { block: 0, offset: 0 }, focus: { block: 0, offset: 0 } }
          recorded(selection.anchor, selection.focus, 'edit')
        }
      }
    },
    setHistoryProvider(provider) { historyProvider = provider },
    get comments() { return comments ?? undefined },
    get correcting() { return correcting },
    set correcting(value: boolean) { if (!options.correct || correcting === value) return; correcting = value; if (correction) correction.enabled = value; markSpelling(value) },
    destroy() {
      listening.abort()
      destroyed = true
      blockChanges.disconnect()
      releaseAcross(host)
      correction?.stop()
      for (const stop of shimmers) stop()
      shimmers.clear()
      stopSelection()
      stopSpanning()
      stopColumns()
      stopControls()
      stopMentions()
      comments?.destroy()
      sweep(true)
    },
  }
  const wholeBlock = (index: number) => ({ from: offsetOf({ block: index, offset: 0 }), to: offsetOf({ block: index, offset: blocks[index].source.length }) })
  const hasWords = (index: number, from: number, to: number) => !fencedAtom(blocks[index], atoms) && (blocks[index].kind === 'table' || blockRuns(blocks[index], atoms).some(run => run.kind === 'text' && run.from < to && run.to > from && blocks[index].source.slice(run.from, run.to).trim()))
  const elementRect = (from: number, to: number): DOMRect | null => {
    const a = posOf(from), b = posOf(to), els = elements()
    if (!els[a.block] || !els[b.block]) return null
    const whole = a.offset === 0 && b.offset === blocks[b.block].source.length
    const only = whole && a.block === b.block && !hasWords(a.block, 0, Infinity) ? els[a.block].querySelector('.aa-atom') : null
    const rects = only ? [only.getBoundingClientRect()] : whole ? els.slice(a.block, b.block + 1).map(element => element.getBoundingClientRect()) : [...editor.rangeOf(from, to)?.getClientRects() ?? []].filter(rect => rect.width && rect.height)
    if (!rects.length) return els[a.block].getBoundingClientRect()
    const left = Math.min(...rects.map(rect => rect.left)), top = Math.min(...rects.map(rect => rect.top))
    return new DOMRect(left, top, Math.max(...rects.map(rect => rect.right)) - left, Math.max(...rects.map(rect => rect.bottom)) - top)
  }
  if (options.comments) comments = createCommentsView(host, {
    layout: {
      rectOf: elementRect,
      blockAt(y) {
        const distance = elements().map(element => { const box = element.getBoundingClientRect(); return y < box.top ? box.top - y : y > box.bottom ? y - box.bottom : 0 })
        const index = distance.indexOf(Math.min(...distance))
        return blocks[index]?.source.trim() ? wholeBlock(index) : null
      },
      chosen(whole) {
        if (selected) return { from: wholeBlock(Math.min(selected.anchor, selected.focus)).from, to: wholeBlock(Math.max(selected.anchor, selected.focus)).to }
        const selection = readSelection()
        if (!selection) return null
        const [a, b] = order(selection.anchor, selection.focus)
        if (whole) return blocks[b.block].source.trim() ? { from: wholeBlock(a.block).from, to: wholeBlock(b.block).to } : null
        for (let index = a.block; index <= b.block; index++) if (hasWords(index, index === a.block ? a.offset : 0, index === b.block ? b.offset : Infinity)) return null
        return a.block === b.block ? { from: offsetOf(a), to: offsetOf(b) } : { from: wholeBlock(a.block).from, to: wholeBlock(b.block).to }
      },
    },
    store: options.comments,
    value: () => toMarkdown(blocks),
    selection: () => editor.selection(),
    decorate: ranges => editor.decorate(ranges, 'comments'),
    replace: (start, end, text) => editor.replace(start, end, text),
    selectRange: (start, end) => editor.selectRange(start, end),
    readOnly: () => readOnly,
  })
  const { mentions } = options, buttons = options.partials && options.menus !== false
  stopControls = createControls(editor, { ...options, atoms, commands: [...(options.commands ?? []), ...(mentions ? [mentionCommand] : [])] })
  if (buttons || mentions) stopMentions = createMentionMenu(editor, !buttons ? mentions! : {
    ...mentions,
    label: mentions ? mentions.label : buttonMentions.label,
    search(query) { const states = buttonMentions.search(query); return 'length' in states && states.length ? states : mentions?.search(query) ?? [] },
  })
  return editor
}
