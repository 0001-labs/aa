import { caretAt, sidePlacement } from './placement'
import type { Editor, EditorOptions } from './editor'
import { createSortable, type SortableController, type SortableResult, type SortableStart } from '@0001-labs/drag/sortable'
import { createGrid } from '@0001-labs/drag/grid'
import { besideChange, parseBlocks, readColumns, serialize, writeColumns, type Block } from './markdown'
import { holdingAcross, OWN } from './span'
import { selectByBox } from './marquee'
import { isEmptyLine } from './document'

export const HOLD = 400

const ownPress = (target: Element | null, block: HTMLElement) => { const own = target?.closest(OWN); return !!own && block.contains(own) }
const CARRIED = ['--aa-unit', '--aa-sf', '--aa-rule-color', '--aa-gap', '--aa-indent']

type Lane = {
  id: string
  host: HTMLElement
  editor: Editor
  gather(id: string): void
  readonly gathered: boolean
  start(start: SortableStart): void
  prepare(result: SortableResult): HTMLElement | null | (() => HTMLElement | null)
  end(result: SortableResult): void
  aim(point: { x: number; y: number }): boolean
  dress(preview: HTMLElement, source: HTMLElement): void
  release(): void
  down(event: PointerEvent): void
}
type Surface = { sortable: SortableController; lanes: Map<string, Lane>; carrying: Lane | null; stop(): void }
export function carryMessage(element: HTMLElement, surface: HTMLElement, unit: () => number, { may, lift, drop }: { may(): boolean; lift(): void; drop(moved: boolean): void }): () => void {
  const grid = createGrid()
  const shift = (x: number, y: number) => { element.style.translate = x || y ? `${x}px ${y}px` : '' }
  const letGo = (x: number, y: number) => { shift(x * unit(), y * unit()); drop(!!(x || y)); shift(0, 0) }
  const stops = [
    grid.surface({ element: surface, unit }),
    grid.source({ element, surface, press: () => may() ? {
      onStart: lift,
      onMove: ({ point, origin }) => shift((point.x - origin.x) * unit(), (point.y - origin.y) * unit()),
      onDrop: ({ moved }) => letGo(moved.x, moved.y),
      onCancel: () => { if (element.hasAttribute('data-carried')) letGo(0, 0) },
    } : null }),
  ]
  return () => { stops.forEach(stop => stop()); grid.destroy() }
}

const surfaces = new WeakMap<Element, Surface>()
let lanes = 0

const topOf = (host: HTMLElement) => { let top: HTMLElement = host; for (let parent = host.parentElement; parent; parent = parent.parentElement) if (parent.classList.contains('aa')) top = parent; return top }
function placeOf(lane: Lane, top: Lane): { page: true } | { row: number; column: number } | null {
  if (lane === top) return { page: true }
  if (!lane.host.classList.contains('aa-column')) return null
  const row = lane.host.parentElement, block = row?.closest('.aa-block')
  if (!row || !block || block.parentElement !== top.host) return null
  return { row: Array.from(top.host.children).indexOf(block), column: Array.from(row.children).filter(child => child.classList.contains('aa-column')).indexOf(lane.host) }
}

function surfaceFor(top: HTMLElement): Surface {
  const known = surfaces.get(top)
  if (known) return known
  const surface: Surface = { lanes: new Map(), carrying: null, sortable: null!, stop: () => {} }
  const lane = (id?: string) => (id ? surface.lanes.get(id) : undefined)
  const view = top.ownerDocument.defaultView!
  const down = (event: PointerEvent) => { for (const each of surface.lanes.values()) each.down(event) }
  view.addEventListener('pointerdown', down, { capture: true })
  surface.stop = () => view.removeEventListener('pointerdown', down, { capture: true })
  surface.sortable = createSortable({
    inheritProperties: CARRIED,
    stay: point => surface.carrying?.aim(point) ?? false,
    onPreview: (preview, source) => { for (const each of surface.lanes.values()) if (source.parentElement === each.host) each.dress(preview, source) },
    onBeforeCapture: ({ draggableId }) => { for (const each of surface.lanes.values()) each.gather(draggableId) },
    onDragStart: start => { surface.carrying = lane(start.source.droppableId) ?? null; surface.carrying?.start(start) },
    prepareDrop: result => {
      const from = lane(result.source.droppableId), to = lane(result.destination?.droppableId)
      if (from && to && to !== from) return carryAcross(surface, from, to, result)
      return from?.prepare(result) ?? null
    },
    onDragEnd: result => { lane(result.source.droppableId)?.end(result); surface.carrying = null },
  })
  surfaces.set(top, surface)
  return surface
}

function carryAcross(surface: Surface, from: Lane, to: Lane, result: SortableResult): (() => HTMLElement | null) | null {
  from.release()
  const top = [...surface.lanes.values()].find(each => each.host === topOf(from.host))
  const source = top && placeOf(from, top), destination = top && placeOf(to, top)
  if (!top || !source || !destination || !result.destination) return null
  const blocks: Block[] = parseBlocks(top.editor.value).map(block => ({ ...block }))
  const rows = new Map<number, string[]>()
  const columnsOf = (row: number) => { let values = rows.get(row); if (!values) { values = readColumns(blocks[row].source); rows.set(row, values) } return values }
  let moved: Block | undefined
  if ('page' in source) moved = blocks[result.source.index]
  else {
    const values = columnsOf(source.row), inColumn = parseBlocks(values[source.column])
    moved = inColumn[result.source.index]
    values[source.column] = serialize(inColumn.filter((_, index) => index !== result.source.index))
  }
  if (!moved) return null
  let landedRow = -1, landedColumn = -1
  if ('row' in destination) {
    const values = columnsOf(destination.row), inColumn = parseBlocks(values[destination.column])
    inColumn.splice(Math.min(result.destination.index, inColumn.length), 0, parseBlocks(moved.source)[0])
    values[destination.column] = serialize(inColumn)
    landedRow = destination.row; landedColumn = destination.column
  }
  let landedRowBlock: Block | null = null, landedBlock: Block | null = null
  const unwrapped = new Map<Block, Block[]>()
  for (const [row, values] of rows) {
    const kept = values.filter(value => value.trim())
    if (row === landedRow) landedColumn -= values.slice(0, landedColumn).filter(value => !value.trim()).length
    blocks[row] = { ...blocks[row], source: writeColumns(kept) }
    if (row === landedRow) landedRowBlock = blocks[row]
    else if (kept.length <= 1) unwrapped.set(blocks[row], kept.length ? parseBlocks(kept[0]) : [])
  }
  let next = 'page' in source ? blocks.filter((_, index) => index !== result.source.index) : blocks
  if ('page' in destination) {
    const at = Math.min(result.destination.index, next.length)
    landedBlock = parseBlocks(moved.source)[0]
    next = [...next.slice(0, at), landedBlock, ...next.slice(at)]
  }
  next = next.flatMap(block => unwrapped.get(block) ?? [block])
  const value = top.editor.value
  top.editor.replace(0, value.length, serialize(next))
  const at = result.destination.index
  return () => {
    if (landedBlock) return (top.host.children[next.indexOf(landedBlock)] as HTMLElement | undefined) ?? null
    const row = top.host.children[landedRowBlock ? next.indexOf(landedRowBlock) : -1]?.querySelector(':scope > .aa-atom.aa-columns')
    const column = row ? Array.from(row.children).filter(child => child.classList.contains('aa-column'))[landedColumn] : null
    return (column?.querySelectorAll<HTMLElement>(':scope > .aa-block')[at]) ?? null
  }
}

export function createDragging(editor: Editor, options: EditorOptions, root: Element): () => void {
  if (editor.element.isConnected) return attachDragging(editor, options, root)
  let stop: (() => void) | null = null, ended = false
  const wait = () => {
    if (ended) return
    if (editor.element.isConnected) stop = attachDragging(editor, options, root)
    else requestAnimationFrame(wait)
  }
  queueMicrotask(wait)
  return () => { ended = true; stop?.() }
}

function attachDragging(editor: Editor, options: EditorOptions, root: Element): () => void {
  const listening = new AbortController(), { signal } = listening
  const host = editor.element
  const document = host.ownerDocument, window = document.defaultView!
  const line = document.createElement('div'); line.className = 'aa-drop-line'; line.hidden = true
  root.append(line)
  const sideLine = document.createElement('div'); sideLine.className = 'aa-drop-line aa-drop-side'; sideLine.hidden = true
  root.append(sideLine)
  const raiseLines = () => {
    const layer = document.querySelector('[data-drag-overlay]')
    if (!layer) return
    const accent = getComputedStyle(host).getPropertyValue('--aa-accent')
    for (const element of [line, sideLine]) {
      if (accent) element.style.setProperty('--aa-accent', accent)
      layer.append(element)
    }
  }
  const lowerLines = () => { if (line.parentElement !== root) root.append(line); if (sideLine.parentElement !== root) root.append(sideLine) }
  const showSideLine = (left: number, top: number, height: number, width = '') => {
    Object.assign(sideLine.style, { left: `${left}px`, top: `${top}px`, height: `${height}px`, width })
    sideLine.hidden = false
  }
  let side: { index: number; at: 'start' | 'end' } | null = null
  let across: { slot: number } | { swap: number } | null = null
  const children = () => Array.from(host.children) as HTMLElement[]
  let bundle: { element: HTMLElement; blocks: HTMLElement[]; stop(): void } | null = null
  const gather = (id: string) => {
    const blocks = press?.selected ?? []
    if (blocks.length < 2 || registered.get(press!.block)?.id !== id) return
    const element = document.createElement('div')
    element.className = 'aa-bundle'
    if (blocks[0].previousElementSibling) element.style.setProperty('--aa-bundle-gap', getComputedStyle(blocks[0]).marginTop)
    for (const block of blocks) { registered.get(block)?.stop(); registered.delete(block) }
    blocks[0].before(element)
    element.append(...blocks)
    bundle = { element, blocks, stop: sortable.item({ element, id, type: 'aa-block', text: { hold: () => 0 } }) }
  }
  const spill = () => {
    if (!bundle) return
    bundle.stop()
    if (bundle.element.isConnected) bundle.element.replaceWith(...bundle.element.children)
    bundle = null
  }
  const reveal = () => { for (const element of host.querySelectorAll(':scope > [data-landing]')) element.removeAttribute('data-landing') }
  const movable = () => !editor.readOnly && options.menus !== false && (editor.reordering || editor.placing)
  const placeable = () => movable() && editor.placing
  host.toggleAttribute('data-movable', movable())

  let press: { block: HTMLElement; mouse: boolean; plain: boolean; own: boolean; inSelection: boolean; selected: HTMLElement[]; x: number; y: number } | null = null
  let carried: { caret: { start: number; end: number } | null; group: HTMLElement[]; from: number } | null = null

  const insideSelection = (x: number, y: number) => {
    const selection = window.getSelection()
    if (!selection?.rangeCount || selection.isCollapsed) return false
    return Array.from(selection.getRangeAt(0).getClientRects()).some(rect => x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom)
  }
  const placeCaret = (x: number, y: number) => {
    const point = caretAt(document, x, y)
    const block = (point?.node.nodeType === 1 ? point.node as Element : point?.node.parentElement)?.closest('.aa-block') as HTMLElement | null
    if (!point || !block || block.parentElement !== host) return
    block.focus({ preventScroll: true })
    window.getSelection()?.collapse(point.node, point.offset)
  }
  const keepClear = () => { if (carried && window.getSelection()?.rangeCount) window.getSelection()!.removeAllRanges() }

  let sideTargets: DOMRect[] = []
  let liftedScroll = { x: 0, y: 0 }

  let preparedDrop = false
  const top = topOf(host), surface = surfaceFor(top), sortable = surface.sortable
  const laneId = `aa-lane-${++lanes}`
  const lane: Lane = {
    id: laneId, host, editor, gather,
    get gathered() { return !!bundle },
    aim: point => aim(point),
    release: () => { preparedDrop = true; release() },
    down: () => {},
    dress: (preview, source) => {
      for (const element of [preview, ...preview.querySelectorAll('[data-aa-selection],[data-selected]')]) { element.removeAttribute('data-aa-selection'); element.removeAttribute('data-selected') }
      for (const element of preview.querySelectorAll('.aa-add-caption')) element.remove()
      for (const caption of preview.querySelectorAll('.aa-caption')) if (!caption.textContent?.trim()) caption.remove()
      if (wordless(source)) preview.style.setProperty('background-color', 'transparent', 'important')
    },
    start: start => {
      const block = children()[start.source.index]
      const selected = press?.selected ?? []
      const group = bundle?.blocks ?? (block && selected.includes(block) ? selected : [])
      sideTargets = children().map(element => element.getBoundingClientRect())
      liftedScroll = { x: window.scrollX, y: window.scrollY }
      carried = { caret: group.length ? null : editor.selection(), group, from: start.source.index }
      host.setAttribute('data-dragging', '')
      raiseLines()
      document.addEventListener('selectionchange', keepClear, { signal })
      keepClear()
    },
    prepare: result => {
      preparedDrop = true
      if (bundle) {
        applyDrop(result)
        const landed = children().filter(element => element.hasAttribute('data-selected'))
        for (const element of landed.slice(1)) element.setAttribute('data-landing', '')
        return () => landed[0] ?? null
      }
      const source = children()[result.source.index];
      const text = source?.textContent;
      const atomSource = source?.querySelector<HTMLElement>(':scope > .aa-atom')?.dataset.source;
      let surface = host;
      for (let parent = host.parentElement; parent; parent = parent.parentElement) if (parent.classList.contains('aa')) surface = parent;
      const existing = new Set(surface.querySelectorAll('.aa-block'));
      const acrossTarget = across && { ...across }, sideTarget = side && { ...side };
      const row = host.parentElement?.classList.contains('aa-columns') ? host.parentElement : null;
      const rowIndex = row ? Array.from(surface.querySelectorAll('.aa-columns')).indexOf(row) : -1;
      const from = result.source.index;
      const sideIndex = sideTarget ? sideTarget.index - (from < sideTarget.index ? 1 : 0) : -1;
      applyDrop(result);
      return () => {
      if (acrossTarget) {
        const finalRow = row?.isConnected ? row : surface.querySelectorAll('.aa-columns')[rowIndex];
        const index = 'swap' in acrossTarget ? acrossTarget.swap : acrossTarget.slot;
        const column = finalRow?.querySelectorAll(':scope > .aa-column')[index];
        const landed = column?.querySelector<HTMLElement>(':scope > .aa-block');
        if (landed) return landed;
      }
      if (sideTarget) {
        const parent = host.isConnected ? host : surface;
        const block = parent.querySelectorAll(':scope > .aa-block')[sideIndex];
        const columns = block?.querySelectorAll(':scope > .aa-atom.aa-columns > .aa-column');
        const column = columns?.[sideTarget.at === 'start' ? 0 : columns.length - 1];
        const landed = column?.querySelector<HTMLElement>(':scope > .aa-block');
        if (landed) return landed;
      }
      if (source?.isConnected && surface.contains(source)) return source;
      const matches = Array.from(surface.querySelectorAll<HTMLElement>('.aa-block')).filter(block => atomSource !== undefined ? block.querySelector<HTMLElement>(':scope > .aa-atom')?.dataset.source === atomSource : !block.querySelector('.aa-block') && block.textContent === text);
      return matches.find(block => !existing.has(block)) ?? matches[0] ?? null;
      }
    },
    end: result => { if (!preparedDrop) applyDrop(result); preparedDrop = false; reveal(); queueMicrotask(keepKeys) },
  }
  surface.lanes.set(laneId, lane)
  const accepts = () => {
    const carrying = surface.carrying
    if (!carrying || carrying === lane) return true
    if (carrying.gathered) return false
    return [carrying, lane].every(each => each.host === topOf(each.host) || each.host.classList.contains('aa-column'))
  }
  const overAnotherColumn = (point: { x: number; y: number }) => {
    const row = host.parentElement
    if (!host.classList.contains('aa-column') || !row?.classList.contains('aa-columns') || !placeable()) return false
    const band = row.getBoundingClientRect()
    if (point.y < band.top || point.y > band.bottom) return false
    return Array.from(row.children).some(column => {
      if (column === host || !column.classList.contains('aa-column')) return false
      const box = column.getBoundingClientRect()
      return point.x >= box.left && point.x <= box.right
    })
  }
  const moved = () => host.dispatchEvent(new CustomEvent('aa-moved'))
  const keepKeys = () => {
    const selection = window.getSelection()
    if (host.contains(document.activeElement) || !selection?.rangeCount) return
    const range = selection.getRangeAt(0).cloneRange(), at = range.startContainer
    const block = (at.nodeType === 1 ? at as Element : at.parentElement)?.closest<HTMLElement>('.aa-block')
    if (!block || !host.contains(block)) return
    ;(holdingAcross(host) ? host : block).focus({ preventScroll: true })
    selection.removeAllRanges()
    selection.addRange(range)
  }
  function release() {
      spill()
      carried = null
      sideTargets = []
      side = null; across = null; sideLine.hidden = true; sideLine.removeAttribute('data-swap')
      lowerLines()
      host.removeAttribute('data-dragging')
      document.removeEventListener('selectionchange', keepClear)
  }
  function applyDrop(result: SortableResult) {
      const { caret, group } = carried ?? { caret: null, group: [] as HTMLElement[] }
      spill()
      carried = null
      sideTargets = []
      const beside = side, over = across
      side = null; across = null; sideLine.hidden = true; sideLine.removeAttribute('data-swap')
      lowerLines()
      host.removeAttribute('data-dragging')
      document.removeEventListener('selectionchange', keepClear)
      const all = children(), from = result.source.index, to = result.destination?.index
      if (result.reason === 'DROP' && beside && group.length <= 1 && placeable() && placeBeside(from, beside.index, beside.at)) return
      if (result.reason === 'DROP' && over && group.length <= 1 && placeable()) {
        host.dispatchEvent(new CustomEvent('aa-column-carry', { bubbles: true, detail: { from, ...over } }))
        return
      }
      if (result.reason === 'DROP' && to !== undefined && movable() && editor.reordering) {
        if (group.length > 1) {
          const first = all.indexOf(group[0]), count = group.length
          if (first < 0) return
          if (to !== first) editor.moveBlock(first, to, count)
          else editor.selectBlocks(first, first + count - 1)
          moved()
          return
        }
        if (to !== from) { editor.moveBlock(from, to); moved(); return }
      }
      if (caret) editor.selectRange(caret.start, caret.end)
      else if (group.length) { editor.selectBlocks(all.indexOf(group[0]), all.indexOf(group[group.length - 1])); moved() }
  }
  const stopList = sortable.container({ element: host, id: laneId, type: 'aa-block', isDropDisabled: () => !movable() || !accepts() })

  function aim(point: { x: number; y: number }): boolean {
    if (!carried || carried.group.length > 1 || !placeable()) { side = null; across = null; sideLine.hidden = true; return false }
    if (acrossColumns(point)) return true
    const unit = parseFloat(getComputedStyle(host).getPropertyValue('--aa-unit')) || 20
    const dx = window.scrollX - liftedScroll.x, dy = window.scrollY - liftedScroll.y
    const x = point.x + dx, y = point.y + dy
    const target = sidePlacement(sideTargets, carried.from, { x, y }, unit)
    const index = target?.index ?? -1, at = target?.at
    const original = target?.rect
    const rect = original ? new DOMRect(original.left - dx, original.top - dy, original.width, original.height) : null
    if (!at || !rect) { side = null; sideLine.hidden = true; return false }
    sideLine.removeAttribute('data-swap')
    side = { index, at }
    showSideLine(at === 'start' ? rect.left : rect.right, rect.top, rect.height)
    return true
  }

  function acrossColumns(point: { x: number; y: number }): boolean {
    across = null
    const row = host.parentElement
    if (!host.classList.contains('aa-column') || !row?.classList.contains('aa-columns')) return false
    const unit = parseFloat(getComputedStyle(host).getPropertyValue('--aa-unit')) || 20
    const box = row.getBoundingClientRect()
    if (point.y < box.top - unit || point.y > box.bottom + unit) return false
    const own = host.getBoundingClientRect()
    if (point.x >= own.left && point.x <= own.right) return false
    const columns = Array.from(row.children).filter(child => child.classList.contains('aa-column')) as HTMLElement[]
    const origin = columns.indexOf(host)
    const alone = host.querySelectorAll(':scope > .aa-block').length <= 1
    const others = alone ? columns.filter(column => column !== host) : columns
    sideLine.removeAttribute('data-swap')
    const over = columns.findIndex(column => { const rect = column.getBoundingClientRect(); return column !== host && point.x >= rect.left && point.x <= rect.right })
    if (over >= 0) {
      const held = Array.from(columns[over].children).filter(child => child.classList.contains('aa-block'))
      const rect = held.length === 1 ? held[0].getBoundingClientRect() : null
      if (alone && rect && point.y >= rect.top + rect.height / 4 && point.y <= rect.bottom - rect.height / 4) {
        across = { swap: over }
        side = null
        sideLine.setAttribute('data-swap', '')
        showSideLine(rect.left, rect.top, rect.height, `${rect.width}px`)
        return true
      }
      across = null; side = null; sideLine.hidden = true
      return false
    }
    const rects = others.map(column => column.getBoundingClientRect())
    const slot = rects.filter(rect => rect.left + rect.width / 2 < point.x).length
    sideLine.hidden = true
    if (alone && slot === origin) return true
    across = { slot }
    const gap = rects.length > 1 ? rects[1].left - rects[0].right : 2 * unit
    const x = slot === 0 ? rects[0].left - gap / 2 : slot === rects.length ? rects[rects.length - 1].right + gap / 2 : (rects[slot - 1].right + rects[slot].left) / 2
    side = null
    showSideLine(x, box.top, box.height)
    return true
  }

  function wordless(block: HTMLElement): boolean {
    const placed = parseBlocks(editor.value)[children().indexOf(block)]
    return !!placed && /^(?:!\[[^\]\n]*\]\([^)\n]*\)\s*)+$/.test(placed.source.trim())
  }

  function placeBeside(from: number, to: number, at: 'start' | 'end'): boolean {
    if (parseBlocks(editor.value).length !== children().length) return false
    const change = besideChange(editor.value, from, to, at)
    if (!change) return false
    const words = parseBlocks(editor.value)[from].source
    editor.replace(change.start, change.end, change.text)
    const landing = from < to ? to - 1 : to, column = readColumns(parseBlocks(editor.value)[landing]?.source ?? '').findIndex(each => each.trim() === words.trim())
    const landed = children()[landing]?.querySelectorAll('.aa-columns > .aa-column')[column]?.querySelector<HTMLElement>('.aa-block')
    if (landed && !wordless(landed)) { landed.focus({ preventScroll: true }); window.getSelection()?.selectAllChildren(landed); window.getSelection()?.collapseToEnd() }
    return true
  }

  const down = (event: PointerEvent) => {
    const target = (event.target as Node | null)?.nodeType === 1 ? event.target as Element : null
    const block = target?.closest?.('.aa-block') as HTMLElement | null
    if (!block || block.parentElement !== host) { press = null; return }
    register()
    const chosen = children().filter(element => element.hasAttribute('data-selected'))
    const selected = chosen.includes(block) ? chosen : []
    press = {
      block,
      mouse: event.pointerType === 'mouse' && event.button === 0,
      plain: !event.shiftKey && !event.altKey && !event.metaKey && !event.ctrlKey,
      own: ownPress(target, block),
      inSelection: !selected.length && insideSelection(event.clientX, event.clientY),
      selected,
      x: event.clientX, y: event.clientY,
    }
    if ((selected.length || wordless(block)) && press.mouse && press.plain && !press.own && !press.inSelection && movable()) event.preventDefault()
  }
  lane.down = down

  let count = 0
  const registered = new Map<HTMLElement, { id: string; stop(): void }>()
  function register() {
    for (const [block, { stop }] of registered) if (block.parentElement !== host) { stop(); registered.delete(block) }
    for (const block of children()) {
      if (registered.has(block) || !block.classList.contains('aa-block')) continue
      const id = `${laneId}-block-${++count}`
      registered.set(block, { id, stop: sortable.item({
        element: block,
        id,
        type: 'aa-block',
        text: { hold: () => press?.block === block && (press.selected.length || wordless(block)) ? 0 : HOLD, carries: overAnotherColumn },
        canDrag: ({ input }) => input === 'mouse' && movable() && !!press && press.block === block && press.mouse && press.plain && !press.own && !press.inSelection,
      }) })
    }
  }
  register()
  const observer = new MutationObserver(register)
  observer.observe(host, { childList: true })

  const many = (event: MouseEvent) => { if (event.detail > 1 && !sortable.isDragging()) sortable.cancel() }
  const up = (event: PointerEvent) => {
    const pressed = press
    press = null
    if (!pressed?.selected.length || pressed.inSelection || sortable.isDragging() || carried || !movable() || event.type !== 'pointerup') return
    if (Math.hypot(event.clientX - pressed.x, event.clientY - pressed.y) < 5) placeCaret(event.clientX, event.clientY)
  }
  host.addEventListener('mousedown', many, { capture: true, signal })
  window.addEventListener('pointerup', up, { capture: true, signal })
  window.addEventListener('pointercancel', up, { capture: true, signal })


  if (options.marquee && host === top) selectByBox(editor, root, { may: movable, gaps: () => parseBlocks(editor.value).map(isEmptyLine), moved, keepKeys, placeCaret }, signal)

  const landing = (y: number) => {
    const index = children().findIndex(block => { const rect = block.getBoundingClientRect(); return y < rect.top + rect.height / 2 })
    return index < 0 ? host.children.length : index
  }
  const showLine = (index: number) => {
    const all = children(), after = all[index], before = all[index - 1]
    if (index < 0 || (!after && !before)) { line.hidden = true; return }
    const rect = (after ?? before).getBoundingClientRect()
    const top = after && before ? (before.getBoundingClientRect().bottom + rect.top) / 2 : after ? rect.top : rect.bottom
    line.style.left = `${rect.left}px`; line.style.top = `${top}px`; line.style.width = `${rect.width}px`; line.hidden = false
  }
  let fileDestination = -1
  const files = (event: DragEvent) => !editor.readOnly && editor.placing && !!options.onFiles && Array.from(event.dataTransfer?.types ?? []).includes('Files')
  const dragOver = (event: DragEvent) => {
    if (!files(event)) return
    event.preventDefault()
    fileDestination = landing(event.clientY); showLine(fileDestination)
  }
  const dragLeave = (event: DragEvent) => { if (!host.contains(event.relatedTarget as Node | null)) { line.hidden = true; fileDestination = -1 } }
  const drop = (event: DragEvent) => {
    line.hidden = true
    const at = fileDestination; fileDestination = -1
    if (at < 0 || !files(event) || !event.dataTransfer?.files.length) return
    event.preventDefault(); event.stopImmediatePropagation()
    const all = children(), block = all[at] ?? all[all.length - 1]
    block.focus({ preventScroll: true })
    window.getSelection()?.collapse(block, all[at] ? 0 : block.childNodes.length)
    options.onFiles!(Array.from(event.dataTransfer.files))
  }
  const movementChanged = () => {
    sortable.cancel()
    press = null
    side = null; across = null; sideLine.hidden = true; line.hidden = true; fileDestination = -1
    host.toggleAttribute('data-movable', movable())
  }
  host.addEventListener('aa-movement-change', movementChanged, { signal })
  host.addEventListener('dragover', dragOver, { signal })
  host.addEventListener('dragleave', dragLeave, { signal })
  host.addEventListener('drop', drop, { capture: true, signal })

  return () => {
    listening.abort()
    observer.disconnect()
    for (const { stop } of registered.values()) stop()
    spill(); reveal()
    registered.clear()
    stopList()
    surface.lanes.delete(laneId)
    if (surface.carrying === lane) surface.carrying = null
    if (!surface.lanes.size) { sortable.destroy(); surface.stop(); surfaces.delete(top) }
    carried = null; press = null
    line.remove(); sideLine.remove()
    host.removeAttribute('data-movable'); host.removeAttribute('data-dragging')
  }
}
