import { caretAt, sidePlacement } from './placement'
/**
 * Blocks are moved by hand, with nothing drawn beside them, on Drag's
 * sortable engine (`src/vendor/drag`, copied from /Users/joachim/0001/Open source/Drag
 * with Sync 1): the block lifts into an overlay, the blocks it passes step
 * aside by its whole size, and it lands in its place, as Design system 1's
 * sheet rows and Ezo's lists move.
 *
 * A mouse pressed on a block and held still for a moment lifts it, and it
 * goes where the press is let go. A press that moves sooner, any way, selects
 * words, across blocks too (`src/span.ts`): writing is selected by dragging,
 * so only a still press carries a block. A lifted block let go where it began
 * leaves the caret where the press put it. Blocks already selected (Escape,
 * Shift-arrows, a block just moved) are dragged at once, the one pressed
 * carried and the others dimmed in their places, and they land together.
 * Touch keeps its long press for the system's own selection: there the block
 * menu moves blocks, as ⌘⇧↑ and ⌘⇧↓ do from the keyboard. Files dropped from
 * outside land between blocks, on a line.
 *
 * As Notion places pictures, a block carried to another block's side (its
 * first or last fifth, four squares at most) shows a line down that side,
 * and let go there it stands beside it: the two become columns, or it is one
 * more column of columns already there. Carried out of its column over
 * another column of the same columns, it stands at that column's nearer side
 * as a column of its own, so pictures in columns are put in order sideways.
 */
import type { Editor, EditorOptions } from './editor'
import { createSortable, type SortableController, type SortableResult, type SortableStart } from './vendor/drag/sortable'
import { besideChange, parseBlocks, readColumns, serialize, writeColumns, type Block } from './markdown'

/** How long a still press waits before it lifts its block, in milliseconds. */
export const HOLD = 400

/** What a press inside a block is for itself: a field, a caption, a player, a diagram's board. */
const OWN = 'button, input, textarea, select, video, audio, .aa-caption, [data-aa-interactive]'
/** Whether a press is a field's, a caption's or a player's in this block: what stands round this editor (columns drawing it) does not count. */
const ownPress = (target: Element | null, block: HTMLElement) => { const own = target?.closest(OWN); return !!own && block.contains(own) }
/** What the lifted block carries from the editor to the overlay it is drawn in. */
const CARRIED = ['--aa-unit', '--aa-sf', '--aa-rule-color', '--aa-gap', '--aa-indent']

/**
 * One editor's list of blocks on its surface's engine. The page and each of its columns are editors of
 * their own, and one engine carries blocks for all of them, so a block goes from the page into a column,
 * out of a column onto the page, or from one column into another.
 */
type Lane = {
  id: string
  host: HTMLElement
  editor: Editor
  start(start: SortableStart): void
  prepare(result: SortableResult): HTMLElement | null | (() => HTMLElement | null)
  end(result: SortableResult): void
  aim(point: { x: number; y: number }): boolean
  dress(preview: HTMLElement, source: HTMLElement): void
  /** The drop went to another lane: put away what this one drew for the carry; nothing of its own is changed. */
  release(): void
  /** A press anywhere, seen before the engine asks whether it may lift a block. */
  down(event: PointerEvent): void
}
type Surface = { sortable: SortableController; lanes: Map<string, Lane>; carrying: Lane | null; stop(): void }
const surfaces = new WeakMap<Element, Surface>()
let lanes = 0

/** The outermost editor a host stands in: the page, for a column of its columns. */
const topOf = (host: HTMLElement) => { let top: HTMLElement = host; for (let parent = host.parentElement; parent; parent = parent.parentElement) if (parent.classList.contains('aa')) top = parent; return top }
/** Where a lane stands in the page: the page itself, or a column of the columns in one of its blocks. */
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
  // Every editor's reading of a press comes before the engine's own listener, which asks canDrag about it:
  // so it is added before the engine has an item, whichever editor of the surface is drawn first.
  const view = top.ownerDocument.defaultView!
  const down = (event: PointerEvent) => { for (const each of surface.lanes.values()) each.down(event) }
  view.addEventListener('pointerdown', down, { capture: true })
  surface.stop = () => view.removeEventListener('pointerdown', down, { capture: true })
  surface.sortable = createSortable({
    inheritProperties: CARRIED,
    // The carried block's own editor says whether it is headed beside a block or among the columns.
    stay: point => surface.carrying?.aim(point) ?? false,
    onPreview: (preview, source) => { for (const each of surface.lanes.values()) if (source.parentElement === each.host) each.dress(preview, source) },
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

/**
 * A block carried from one lane into another, written as one change to the page's Markdown, one step to
 * undo: taken from where it stood (a column left empty goes) and put at its place in the other. Gives back
 * how to find the block where it landed, for the engine to land the preview on.
 */
function carryAcross(surface: Surface, from: Lane, to: Lane, result: SortableResult): (() => HTMLElement | null) | null {
  from.release()
  const top = [...surface.lanes.values()].find(each => each.host === topOf(from.host))
  const source = top && placeOf(from, top), destination = top && placeOf(to, top)
  if (!top || !source || !destination || !result.destination) return null
  const blocks: Block[] = parseBlocks(top.editor.value).map(block => ({ ...block }))
  const rows = new Map<number, string[]>()
  const columnsOf = (row: number) => { let values = rows.get(row); if (!values) { values = readColumns(blocks[row].source); rows.set(row, values) } return values }
  let moved: Block | undefined
  // Taken from where it stood.
  if ('page' in source) moved = blocks[result.source.index]
  else {
    const values = columnsOf(source.row), inColumn = parseBlocks(values[source.column])
    moved = inColumn[result.source.index]
    values[source.column] = serialize(inColumn.filter((_, index) => index !== result.source.index))
  }
  if (!moved) return null
  // Put at its place in the other.
  let landedRow = -1, landedColumn = -1
  if ('row' in destination) {
    const values = columnsOf(destination.row), inColumn = parseBlocks(values[destination.column])
    inColumn.splice(Math.min(result.destination.index, inColumn.length), 0, parseBlocks(moved.source)[0])
    values[destination.column] = serialize(inColumn)
    landedRow = destination.row; landedColumn = destination.column
  }
  // Columns written back: an emptied column goes, and columns left with one column are its blocks again.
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
  /**
   * While a block is carried, the lines that say where it lands stand in the drag's own layer, over the
   * carried block: it covers the page below it, and a line under it would be hidden just where it matters.
   */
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
  /** The block's side the carried block would stand at, while it is over one. */
  let side: { index: number; at: 'start' | 'end' } | null = null
  /** In columns: where among the columns the carried block would stand as a column of its own, or the column it would trade places with. */
  let across: { slot: number } | { swap: number } | null = null
  const children = () => Array.from(host.children) as HTMLElement[]
  const movable = () => !editor.readOnly && options.menus !== false && (editor.reordering || editor.placing)
  const placeable = () => movable() && editor.placing
  host.toggleAttribute('data-movable', movable())

  /** The press as the editor saw it, before the engine decides: what it may lift, and what it leaves to the page. */
  let press: { block: HTMLElement; mouse: boolean; plain: boolean; own: boolean; inSelection: boolean; selected: HTMLElement[]; x: number; y: number } | null = null
  /** What a drag carries: the caret to give back, and the selected blocks that go with the one lifted. */
  let carried: { caret: { start: number; end: number } | null; group: HTMLElement[]; from: number } | null = null

  const insideSelection = (x: number, y: number) => {
    const selection = window.getSelection()
    if (!selection?.rangeCount || selection.isCollapsed) return false
    return Array.from(selection.getRangeAt(0).getClientRects()).some(rect => x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom)
  }
  /** What a click would have done where a press on a selected block was let go: the caret there. */
  const placeCaret = (x: number, y: number) => {
    const point = caretAt(document, x, y)
    const block = (point?.node.nodeType === 1 ? point.node as Element : point?.node.parentElement)?.closest('.aa-block') as HTMLElement | null
    if (!point || !block || block.parentElement !== host) return
    block.focus({ preventScroll: true })
    window.getSelection()?.collapse(point.node, point.offset)
  }
  /** The selection stays away while a block is carried, so the browser does not go on selecting words under it. */
  const keepClear = () => { if (carried && window.getSelection()?.rangeCount) window.getSelection()!.removeAllRanges() }

  // Keep side targets where the blocks stood at lift: sortable moves siblings
  // aside during the gesture, but that must not move a column target away.
  let sideTargets: DOMRect[] = []
  let liftedScroll = { x: 0, y: 0 }

  let preparedDrop = false
  // This editor's list on its surface's engine, which the page and its columns share.
  const top = topOf(host), surface = surfaceFor(top), sortable = surface.sortable
  const laneId = `aa-lane-${++lanes}`
  const lane: Lane = {
    id: laneId, host, editor,
    aim: point => aim(point),
    release: () => { preparedDrop = true; release() },
    down: () => {},
    // The preview is the block as it looks, not a block of the editor: no selection drawn on it, and nothing that
    // is there only to be pressed (a picture's Add a caption). A block of pictures is carried as its pictures alone,
    // not on a slab of the page's paper as wide as the page.
    dress: (preview, source) => {
      for (const element of [preview, ...preview.querySelectorAll('[data-aa-selection],[data-selected],[data-ghost]')]) { element.removeAttribute('data-aa-selection'); element.removeAttribute('data-selected'); element.removeAttribute('data-ghost') }
      for (const element of preview.querySelectorAll('.aa-add-caption')) element.remove()
      for (const caption of preview.querySelectorAll('.aa-caption')) if (!caption.textContent?.trim()) caption.remove()
      if (wordless(source)) preview.style.setProperty('background-color', 'transparent', 'important')
    },
    start: start => {
      // The blocks selected when the press began: the editor lets the selection go as the press lands.
      const block = children()[start.source.index]
      const selected = press?.selected ?? []
      const group = block && selected.includes(block) ? selected : []
      sideTargets = children().map(element => element.getBoundingClientRect())
      liftedScroll = { x: window.scrollX, y: window.scrollY }
      carried = { caret: group.length ? null : editor.selection(), group, from: start.source.index }
      for (const element of group) if (element !== block) element.setAttribute('data-ghost', '')
      host.setAttribute('data-dragging', '')
      raiseLines()
      document.addEventListener('selectionchange', keepClear, { signal })
      keepClear()
    },
    prepare: result => {
      preparedDrop = true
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
      // Destination structure identifies the carried item even when all words/atoms are identical.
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
    end: result => { if (!preparedDrop) applyDrop(result); preparedDrop = false },
  }
  surface.lanes.set(laneId, lane)
  /** Whether a block carried from another lane may land in this one: between the page and its columns, and among the columns. */
  const accepts = () => {
    const carrying = surface.carrying
    if (!carrying || carrying === lane) return true
    return [carrying, lane].every(each => each.host === topOf(each.host) || each.host.classList.contains('aa-column'))
  }
  /**
   * In a column, a press that reaches another column of the same row is carrying its block there: no words
   * of its own can be chosen in another column, so it lifts at once, even if words were chosen on the way.
   */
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
  /** The moved blocks stay selected for the keys; the bar for chosen words is told they were not chosen. */
  const moved = () => host.dispatchEvent(new CustomEvent('aa-moved'))
  /** What this editor drew for the carry, put away. */
  function release() {
      carried = null
      sideTargets = []
      side = null; across = null; sideLine.hidden = true; sideLine.removeAttribute('data-swap')
      lowerLines()
      for (const element of host.querySelectorAll(':scope > [data-ghost]')) element.removeAttribute('data-ghost')
      host.removeAttribute('data-dragging')
      document.removeEventListener('selectionchange', keepClear)
  }
  function applyDrop(result: SortableResult) {
      const { caret, group } = carried ?? { caret: null, group: [] as HTMLElement[] }
      carried = null
      sideTargets = []
      const beside = side, over = across
      side = null; across = null; sideLine.hidden = true; sideLine.removeAttribute('data-swap')
      lowerLines()
      for (const element of host.querySelectorAll(':scope > [data-ghost]')) element.removeAttribute('data-ghost')
      host.removeAttribute('data-dragging')
      document.removeEventListener('selectionchange', keepClear)
      const all = children(), from = result.source.index, to = result.destination?.index
      if (result.reason === 'DROP' && beside && group.length <= 1 && placeable() && placeBeside(from, beside.index, beside.at)) return
      // Out of its column, beside another: the columns move it, as one step to undo of the page around them.
      if (result.reason === 'DROP' && over && group.length <= 1 && placeable()) {
        host.dispatchEvent(new CustomEvent('aa-column-carry', { bubbles: true, detail: { from, ...over } }))
        return
      }
      if (result.reason === 'DROP' && to !== undefined && movable() && editor.reordering) {
        if (group.length > 1) {
          // The others go where the one carried went: after as many unchosen blocks as stood before it.
          const first = all.indexOf(group[0]), count = group.length
          const rest = all.filter((_, index) => index !== from)
          const before = rest.slice(0, to).filter(element => !group.includes(element)).length
          if (before !== first) editor.moveBlock(first, before, count)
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

  /**
   * Follows the carried block over the others: near one's side, the line down that side shows where it would
   * stand; out of its column, where it would stand among the columns. Asked by the engine at every move and
   * scroll, before anything moves: true while it is headed there, so the list holds still under the line.
   */
  function aim(point: { x: number; y: number }): boolean {
    if (!carried || carried.group.length > 1 || !placeable()) { side = null; across = null; sideLine.hidden = true; return false }
    if (acrossColumns(point)) return true
    const unit = parseFloat(getComputedStyle(host).getPropertyValue('--aa-unit')) || 20
    const dx = window.scrollX - liftedScroll.x, dy = window.scrollY - liftedScroll.y
    const x = point.x + dx, y = point.y + dy
    // Include one square beyond the edge: a picture is placed beside another,
    // so the pointer need not stay inside the picture it is placed beside.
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

  /**
   * In a column of columns, carried out of its own column anywhere along the row (over another
   * column, in the gap between two, or past either end): the line where it would stand as a column
   * of its own, halfway across the gap it would land in, and that place among the columns. A block
   * alone in its column leaves it, so its column is not counted and its own place shows no line;
   * let go on another column, it trades places with it, that column ringed to show which.
   * False over its own column, where it moves up and down as any block does.
   */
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
      // Alone in its column and let go on the middle of another column's single block, the two trade places.
      const held = Array.from(columns[over].children).filter(child => child.classList.contains('aa-block'))
      const rect = held.length === 1 ? held[0].getBoundingClientRect() : null
      if (alone && rect && point.y >= rect.top + rect.height / 4 && point.y <= rect.bottom - rect.height / 4) {
        // Ringed round what it holds, the picture, rather than the column's whole height.
        across = { swap: over }
        side = null
        sideLine.setAttribute('data-swap', '')
        showSideLine(rect.left, rect.top, rect.height, `${rect.width}px`)
        return true
      }
      // Anywhere else over another column, it goes into that column, between its blocks: the engine makes the room.
      across = null; side = null; sideLine.hidden = true
      return false
    }
    const rects = others.map(column => column.getBoundingClientRect())
    const slot = rects.filter(rect => rect.left + rect.width / 2 < point.x).length
    sideLine.hidden = true
    // Let go where it already stands, nothing moves: no line.
    if (alone && slot === origin) return true
    across = { slot }
    const gap = rects.length > 1 ? rects[1].left - rects[0].right : 2 * unit
    const x = slot === 0 ? rects[0].left - gap / 2 : slot === rects.length ? rects[rects.length - 1].right + gap / 2 : (rects[slot - 1].right + rects[slot].left) / 2
    side = null
    showSideLine(x, box.top, box.height)
    return true
  }

  /** A block that is pictures alone: no words to select, so a press carries it whichever way it moves. */
  function wordless(block: HTMLElement): boolean {
    const placed = parseBlocks(editor.value)[children().indexOf(block)]
    return !!placed && /^(?:!\[[^\]\n]*\]\([^)\n]*\)\s*)+$/.test(placed.source.trim())
  }

  /** The block at `from` stands at a side of the one at `to`, in columns, as one step to undo. False where it cannot. */
  function placeBeside(from: number, to: number, at: 'start' | 'end'): boolean {
    if (parseBlocks(editor.value).length !== children().length) return false
    const change = besideChange(editor.value, from, to, at)
    if (!change) return false
    editor.replace(change.start, change.end, change.text)
    return true
  }

  // Seen before the engine's own listener, which asks canDrag about the press
  // it has just been given: so it is added before the first block is an item.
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
      // Words already selected are dragged the browser's way.
      inSelection: insideSelection(event.clientX, event.clientY),
      selected,
      x: event.clientX, y: event.clientY,
    }
    // A press on selected blocks does not put the caret in it unless it is let go where it began.
    // The press is the block's, not the browser's selecting: the selected, and a picture.
    if ((selected.length || wordless(block)) && press.mouse && press.plain && !press.own && !press.inSelection && movable()) event.preventDefault()
  }
  lane.down = down

  // Each block is an item while it is on the page; the editor draws blocks again as they change.
  let count = 0
  const registered = new Map<HTMLElement, () => void>()
  function register() {
    for (const [block, stop] of registered) if (block.parentElement !== host) { stop(); registered.delete(block) }
    for (const block of children()) {
      if (registered.has(block) || !block.classList.contains('aa-block')) continue
      registered.set(block, sortable.item({
        element: block,
        id: `${laneId}-block-${++count}`,
        type: 'aa-block',
        // Selected blocks and a picture, which has no words to select, go as soon as the press moves; any other
        // after a still press, so a press that moves sooner selects words, across blocks too. In a column, a press
        // that reaches the next column carries its block there.
        text: { hold: () => press?.block === block && (press.selected.length || wordless(block)) ? 0 : HOLD, carries: overAnotherColumn },
        canDrag: ({ input }) => input === 'mouse' && movable() && !!press && press.block === block && press.mouse && press.plain && !press.own && !press.inSelection,
      }))
    }
  }
  register()
  const observer = new MutationObserver(register)
  observer.observe(host, { childList: true })

  // A second or third click selects a word or a line; it never lifts.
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


  // Files from outside land between blocks: the caret goes to the start of
  // the block they land before, or the end of the last, for the product.
  /** Where something let go at `y` lands: before the first block whose middle is below it. */
  const landing = (y: number) => {
    const index = children().findIndex(block => { const rect = block.getBoundingClientRect(); return y < rect.top + rect.height / 2 })
    return index < 0 ? host.children.length : index
  }
  /** The line halfway across the gap something would land in; none for -1. */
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
    // This editor's list and blocks leave the shared engine; the last editor on the surface ends it.
    for (const stop of registered.values()) stop()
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
