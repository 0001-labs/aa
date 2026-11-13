import { beforeAll, afterEach, describe, expect, it, vi } from 'vite-plus/test'
import { loadDragging } from '../src/controls'

beforeAll(() => loadDragging())
import { createEditor, type Editor, type EditorOptions } from '../src/editor'
import { HOLD } from '../src/drag'
import { readColumns, parseBlocks, writeColumns } from '../src/markdown'

let editor: Editor | undefined, host: HTMLElement | undefined
afterEach(() => { pressed = false; editor?.destroy(); host?.remove(); editor = undefined; host = undefined; window.getSelection()?.removeAllRanges(); vi.useRealTimers() })

/** Blocks stand a square high, two squares apart: block i from 40i to 40i + 20. */
function setup(value: string, options: EditorOptions = {}) {
  vi.useFakeTimers()
  host = document.createElement('div'); document.body.append(host)
  editor = createEditor(host, { value, ...options })
  place()
  return editor
}
function place() {
  const blocks = Array.from(host!.children)
  blocks.forEach((block, index) => {
    Object.defineProperty(block, 'getBoundingClientRect', { configurable: true, value: () => new DOMRect(0, 40 * index, 400, 20) })
  })
  Object.defineProperty(host!, 'getBoundingClientRect', { configurable: true, value: () => new DOMRect(0, 0, 400, 40 * blocks.length) })
}
const block = (index: number) => host!.children[index] as HTMLElement
/** `buttons` is what a real mouse reports: 1 from the press until it is let go. Drag takes a move with none as a release it missed. */
let pressed = false
function pointer(type: string, target: EventTarget, y: number, init: PointerEventInit = {}) {
  if (type === 'pointerdown') pressed = true
  else if (type === 'pointerup' || type === 'pointercancel') pressed = false
  const event = new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 1, pointerType: 'mouse', button: 0, buttons: pressed ? 1 : 0, clientX: 10, clientY: y, ...init })
  target.dispatchEvent(event)
  return event
}
/** The blocks being carried: the one lifted into the overlay, hidden in its place, and the selected ones dimmed beside it. */
const lifted = () => Array.from(host!.children).filter(element => (element as HTMLElement).style.visibility === 'hidden' || element.hasAttribute('data-ghost')).map(element => Array.from(host!.children).indexOf(element))
/** The block lands, or goes home, once its drop has played. */
const settle = () => vi.runAllTimersAsync()

describe('moving blocks without a handle, on the Drag library', () => {
  it('places beside blocks when shuffling is disabled, but does not shuffle in flow', async () => {
    const e = setup('![Lake](lake.jpg)\n\n![Cup](cup.jpg)', { reordering: false })
    pointer('pointerdown', block(1).querySelector('img')!, 50, { clientX: 100 })
    pointer('pointermove', document, 10, { clientX: 200 })
    pointer('pointerup', document, 10, { clientX: 200 }); await settle()
    expect(e.value).toBe('![Lake](lake.jpg)\n\n![Cup](cup.jpg)')
    pointer('pointerdown', block(1).querySelector('img')!, 50, { clientX: 100 })
    pointer('pointermove', document, 10, { clientX: 395 })
    pointer('pointerup', document, 10, { clientX: 395 }); await settle()
    expect(readColumns(parseBlocks(e.value)[0].source)).toEqual(['![Lake](lake.jpg)', '![Cup](cup.jpg)'])
  })
  it('disables side placement independently and cancels active drags on runtime changes', async () => {
    const e = setup('![Lake](lake.jpg)\n\n![Cup](cup.jpg)', { placing: false })
    pointer('pointerdown', block(1).querySelector('img')!, 50, { clientX: 100 })
    pointer('pointermove', document, 10, { clientX: 395 })
    expect((document.querySelector('.aa-drop-side') as HTMLElement).hidden).toBe(true)
    pointer('pointerup', document, 10, { clientX: 395 }); await settle()
    expect(e.value).toBe('![Cup](cup.jpg)\n\n![Lake](lake.jpg)')
    place()
    pointer('pointerdown', block(1).querySelector('img')!, 50, { clientX: 100 })
    pointer('pointermove', document, 10, { clientX: 200 })
    expect(lifted()).toEqual([1])
    e.reordering = false
    pointer('pointerup', document, 10, { clientX: 200 }); await settle()
    expect(e.value).toBe('![Cup](cup.jpg)\n\n![Lake](lake.jpg)')
    expect(host!.hasAttribute('data-dragging')).toBe(false)
  })
  it('blocks file drop placement while preserving explicit file insertion', async () => {
    const files = vi.fn()
    const e = setup('One\n\nTwo', { placing: false, onFiles: files })
    const file = new File(['x'], 'x.png', { type: 'image/png' })
    const data = { types: ['Files'], files: [file] }
    for (const type of ['dragover', 'drop']) {
      const event = new DragEvent(type, { bubbles: true, cancelable: true })
      Object.defineProperties(event, { dataTransfer: { value: data }, clientY: { value: 45 } })
      block(1).dispatchEvent(event)
    }
    expect(files).not.toHaveBeenCalled()
    e.insertFile(file)
    expect(files).toHaveBeenCalledWith([file])
    e.placing = true
    const drop = new DragEvent('drop', { bubbles: true, cancelable: true })
    Object.defineProperty(drop, 'dataTransfer', { value: data })
    block(1).dispatchEvent(drop)
    expect(files).toHaveBeenCalledTimes(2)
  })
  it('carries an image horizontally with the pointer', async () => {
    setup('![Lake](lake.jpg)\n\n![Cup](cup.jpg)')
    const image = block(0).querySelector('img')!
    pointer('pointerdown', image, 10, { clientX: 100 })
    pointer('pointermove', document, 10, { clientX: 130 })
    expect(lifted()).toEqual([0])
    expect((document.querySelector('[data-drag-preview]') as HTMLElement).style.transform).toBe('translate3d(30px, 0px, 0)')
    pointer('pointerup', document, 10, { clientX: 130 }); await settle()
  })

  it('drops a picture beside another using the actual pointer gesture', async () => {
    const e = setup('![Lake](lake.jpg)\n\n![Cup](cup.jpg)')
    pointer('pointerdown', block(1).querySelector('img')!, 50, { clientX: 100 })
    pointer('pointermove', document, 50, { clientX: 120 })
    pointer('pointermove', document, 10, { clientX: 395 })
    pointer('pointerup', document, 10, { clientX: 395 }); await settle()
    expect(readColumns(parseBlocks(e.value)[0].source)).toEqual(['![Lake](lake.jpg)', '![Cup](cup.jpg)'])
    e.undo(); expect(e.value).toBe('![Lake](lake.jpg)\n\n![Cup](cup.jpg)')
  })

  it('accepts a picture just outside the other picture’s edge, even when sorting has moved the target', async () => {
    const e = setup('![Lake](lake.jpg)\n\n![Cup](cup.jpg)')
    const target = block(0)
    // The pointer is beside the original picture. Sorting shifts it down to
    // make room, so neither a live hit test nor its shifted box contains it.
    pointer('pointerdown', block(1).querySelector('img')!, 50, { clientX: 100 })
    pointer('pointermove', document, 50, { clientX: 120 })
    Object.defineProperty(target, 'getBoundingClientRect', { configurable: true, value: () => new DOMRect(0, 40, 400, 20) })
    pointer('pointermove', document, 10, { clientX: 410 })
    expect((document.querySelector('.aa-drop-side') as HTMLElement).hidden).toBe(false)
    pointer('pointerup', document, 10, { clientX: 410 }); await settle()
    expect(readColumns(parseBlocks(e.value)[0].source)).toEqual(['![Lake](lake.jpg)', '![Cup](cup.jpg)'])
  })

  it('reorders images across columns using the actual pointer gesture', async () => {
    const original = writeColumns(['![Lake](lake.jpg)', '![Cup](cup.jpg)'])
    const e = setup(original)
    // A column's dragging joins the page's engine once the column stands in the page.
    await Promise.resolve()
    const row = host!.querySelector<HTMLElement>('.aa-columns')!
    const columns = [...row.children] as HTMLElement[]
    Object.defineProperty(row, 'getBoundingClientRect', { value: () => new DOMRect(0, 0, 400, 100) })
    columns.forEach((column, index) => {
      const box = () => new DOMRect(index * 220, 0, 180, 100)
      Object.defineProperty(column, 'getBoundingClientRect', { value: box })
      Object.defineProperty(column.firstElementChild!, 'getBoundingClientRect', { value: box })
    })
    pointer('pointerdown', columns[0].querySelector('img')!, 20, { clientX: 100 })
    pointer('pointermove', document, 20, { clientX: 130 })
    expect(columns[0].hasAttribute('data-dragging')).toBe(true)
    // Onto the middle of the other column's picture: the two trade places.
    pointer('pointermove', document, 50, { clientX: 395 })
    pointer('pointerup', document, 50, { clientX: 395 }); await settle()
    expect(readColumns(parseBlocks(e.value)[0].source)).toEqual(['![Cup](cup.jpg)', '![Lake](lake.jpg)'])
    e.undo(); expect(e.value).toBe(original)
  })

  it('draws no grip and no plus beside a block, hovered or not', async () => {
    setup('One\n\nTwo', { toolbar: true })
    block(0).dispatchEvent(new MouseEvent('mousemove', { bubbles: true }))
    expect(document.querySelector('.aa-grip, [aria-label="Block menu"], [aria-label="Add a block"]')).toBeNull()
  })

  it('lifts a block after a still press and puts it where the press is let go', async () => {
    const e = setup('One\n\nTwo\n\nThree')
    e.selectRange(1)
    pointer('pointerdown', block(0), 10)
    vi.advanceTimersByTime(HOLD - 1)
    expect(lifted()).toEqual([])
    vi.advanceTimersByTime(1)
    expect(lifted()).toEqual([0])
    expect(host!.hasAttribute('data-dragging')).toBe(true)
    expect(document.querySelector('[data-drag-preview]')?.hasAttribute('data-lifted')).toBe(false)
    expect(getComputedStyle(document.querySelector('[data-drag-preview]')!).backgroundColor).toBe(getComputedStyle(block(0)).backgroundColor)
    pointer('pointermove', window, 70)
    // The block it passes steps aside by the lifted block's whole size, rather than a line being drawn.
    expect(block(1).style.translate).toMatch(/^0(px)? -20px$/)
    pointer('pointermove', window, 115)
    pointer('pointerup', window, 115)
    await settle()
    expect(e.value).toBe('Two\n\nThree\n\nOne')
    expect(block(2).hasAttribute('data-selected')).toBe(true)
    expect(host!.hasAttribute('data-dragging')).toBe(false)
    expect(lifted()).toEqual([])
    e.undo(); expect(e.value).toBe('One\n\nTwo\n\nThree')
  })

  it('leaves a press that first moves along the line to select words', async () => {
    const e = setup('One\n\nTwo')
    pointer('pointerdown', block(0), 10)
    pointer('pointermove', window, 12, { clientX: 30 })
    vi.advanceTimersByTime(HOLD * 2)
    expect(lifted()).toEqual([])
    pointer('pointermove', window, 70, { clientX: 30 })
    pointer('pointerup', window, 70, { clientX: 30 })
    expect(e.value).toBe('One\n\nTwo')
  })

  it('leaves a press that moves up or down to select words, across blocks, as it does along a line', async () => {
    const e = setup('One\n\nTwo\n\nThree')
    pointer('pointerdown', block(0), 10)
    pointer('pointermove', window, 17, { clientX: 11 })
    pointer('pointermove', window, 115, { clientX: 11 })
    expect(lifted()).toEqual([])
    vi.advanceTimersByTime(HOLD * 2)
    expect(lifted()).toEqual([])
    pointer('pointerup', window, 115, { clientX: 11 })
    await settle()
    expect(e.value).toBe('One\n\nTwo\n\nThree')
  })

  it('takes nothing in hand when the pointer rests on a block: a press on it selects words', async () => {
    const e = setup('One\n\nTwo\n\nThree')
    pointer('pointermove', block(0), 10, { buttons: 0 })
    vi.advanceTimersByTime(HOLD * 2)
    const press = pointer('pointerdown', block(0), 10, { clientX: 13 })
    expect(press.defaultPrevented).toBe(false)
    pointer('pointermove', window, 13, { clientX: 40 })
    pointer('pointermove', window, 115, { clientX: 40 })
    expect(lifted()).toEqual([])
    pointer('pointerup', window, 115, { clientX: 40 })
    await settle()
    expect(e.value).toBe('One\n\nTwo\n\nThree')
  })

  it('puts the caret back where the press put it when a lifted block is let go where it began', async () => {
    const e = setup('One\n\nTwo')
    e.selectRange(6)
    pointer('pointerdown', block(1), 50)
    vi.advanceTimersByTime(HOLD)
    expect(lifted()).toEqual([1])
    pointer('pointerup', window, 50)
    await settle()
    expect(e.value).toBe('One\n\nTwo')
    expect(e.selection()).toEqual({ start: 6, end: 6 })
    expect(block(1).hasAttribute('data-selected')).toBe(false)
  })

  it('drags selected blocks at once, without a caret from the press', async () => {
    const e = setup('One\n\nTwo\n\nThree')
    e.selectBlocks(0, 1)
    const down = pointer('pointerdown', block(0), 10)
    expect(down.defaultPrevented).toBe(true)
    pointer('pointermove', window, 20)
    expect(lifted()).toEqual([0, 1])
    pointer('pointermove', window, 115)
    pointer('pointerup', window, 115)
    await settle()
    expect(e.value).toBe('Three\n\nOne\n\nTwo')
    expect([1, 2].map(index => block(index).hasAttribute('data-selected'))).toEqual([true, true])
  })

  it('takes a dragged block back with Escape', async () => {
    const e = setup('One\n\nTwo')
    e.selectRange(1)
    pointer('pointerdown', block(0), 10)
    vi.advanceTimersByTime(HOLD)
    pointer('pointermove', window, 75)
    const escape = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })
    block(0).dispatchEvent(escape)
    expect(escape.defaultPrevented).toBe(true)
    await settle()
    expect(lifted()).toEqual([])
    pointer('pointerup', window, 75)
    expect(e.value).toBe('One\n\nTwo')
    expect(e.selection()).toEqual({ start: 1, end: 1 })
  })

  it('swallows the click that ends a drag', async () => {
    setup('One\n\nTwo')
    pointer('pointerdown', block(0), 10)
    vi.advanceTimersByTime(HOLD)
    pointer('pointermove', window, 75)
    pointer('pointerup', window, 75)
    const click = new MouseEvent('click', { bubbles: true, cancelable: true })
    block(0).dispatchEvent(click)
    expect(click.defaultPrevented).toBe(true)
  })

  it('leaves touch, other buttons, read-only and menu-less editors to the browser', async () => {
    let e = setup('One\n\nTwo')
    pointer('pointerdown', block(0), 10, { pointerType: 'touch' })
    pointer('pointerdown', block(0), 10, { pointerId: 2, button: 2 })
    vi.advanceTimersByTime(HOLD)
    expect(lifted()).toEqual([])
    e.readOnly = true
    pointer('pointerdown', block(0), 10)
    vi.advanceTimersByTime(HOLD)
    expect(lifted()).toEqual([])
    e.destroy(); host!.remove()
    e = setup('One\n\nTwo', { menus: false })
    expect(host!.hasAttribute('data-movable')).toBe(false)
    pointer('pointerdown', block(0), 10)
    vi.advanceTimersByTime(HOLD)
    expect(lifted()).toEqual([])
  })

  it('leaves a press on a diagram board, with a modifier key, or a double click to the page', async () => {
    const e = setup('One\n\nTwo')
    const board = document.createElement('span'); board.setAttribute('data-aa-interactive', ''); block(0).append(board)
    pointer('pointerdown', board, 10)
    vi.advanceTimersByTime(HOLD)
    expect(lifted()).toEqual([])
    pointer('pointerup', window, 10)
    pointer('pointerdown', block(0), 10, { shiftKey: true })
    vi.advanceTimersByTime(HOLD)
    expect(lifted()).toEqual([])
    pointer('pointerup', window, 10)
    pointer('pointerdown', block(1), 50)
    block(1).dispatchEvent(new MouseEvent('mousedown', { bubbles: true, detail: 2 }))
    vi.advanceTimersByTime(HOLD)
    expect(lifted()).toEqual([])
    expect(e.value).toBe('One\n\nTwo')
  })

  it('makes each block an item of the engine, kept while blocks are drawn again', async () => {
    const e = setup('One\n\nTwo')
    expect(block(0).getAttribute('data-drag-handle')).toBe('text')
    expect(block(0).hasAttribute('aria-describedby')).toBe(false)
    e.replace(0, 3, 'Uno')
    place()
    pointer('pointerdown', block(0), 10)
    vi.advanceTimersByTime(HOLD)
    expect(lifted()).toEqual([0])
    pointer('pointerup', window, 10)
    await settle()
  })

  it('lands files dropped from outside between blocks, the caret where they land', async () => {
    const files = vi.fn()
    const e = setup('One\n\nTwo', { onFiles: files })
    // As a browser hands over files from outside: happy-dom's drag events carry neither the files nor the place.
    const data = { types: ['Files'], files: [new File(['x'], 'x.png', { type: 'image/png' })] }
    const drag = (type: string) => { const event = new DragEvent(type, { bubbles: true, cancelable: true }); Object.defineProperties(event, { dataTransfer: { value: data }, clientY: { value: 45 } }); block(1).dispatchEvent(event); return event }
    expect(drag('dragover').defaultPrevented).toBe(true)
    expect((document.querySelector('.aa-drop-line') as HTMLElement).hidden).toBe(false)
    drag('drop')
    expect(files).toHaveBeenCalledWith([expect.any(File)])
    expect(e.selection()).toEqual({ start: 5, end: 5 })
    expect((document.querySelector('.aa-drop-line') as HTMLElement).hidden).toBe(true)
  })

  describe('between the page and its columns, on one engine', () => {
    const box = (element: Element, x: number, y: number, w: number, h: number) => Object.defineProperty(element, 'getBoundingClientRect', { configurable: true, value: () => new DOMRect(x, y, w, h) })
    /** Columns from `top` to `top + 100`: each column 180 wide, 220 apart, its first block 40 high. */
    function columns(top: number) {
      const row = host!.querySelector<HTMLElement>('.aa-columns')!
      box(row, 0, top, 400, 100); box(row.closest('.aa-block')!, 0, top, 400, 100)
      const cells = [...row.children] as HTMLElement[]
      cells.forEach((column, index) => { box(column, index * 220, top, 180, 100); box(column.querySelector('.aa-block')!, index * 220, top, 180, 40) })
      return cells
    }

    it('carries a block from the page into a column, under its words, as one step to undo', async () => {
      const original = 'Lead\n\n' + writeColumns(['Left', 'Right'])
      const e = setup(original)
      await Promise.resolve()
      box(host!, 0, 0, 400, 200); box(block(0), 0, 0, 400, 20)
      columns(40)
      pointer('pointerdown', block(0), 10, { clientX: 10 })
      vi.advanceTimersByTime(HOLD)
      for (const y of [30, 70, 100, 110]) pointer('pointermove', window, y, { clientX: 100 })
      pointer('pointerup', window, 110, { clientX: 100 }); await settle()
      expect(parseBlocks(e.value)).toHaveLength(1)
      expect(readColumns(parseBlocks(e.value)[0].source)).toEqual(['Left\n\nLead', 'Right'])
      e.undo(); expect(e.value).toBe(original)
    })

    it('carries a block out of a column onto the page, and columns left with one are its blocks again', async () => {
      const original = writeColumns(['Left', 'Right']) + '\n\nTail'
      const e = setup(original)
      await Promise.resolve()
      box(host!, 0, 0, 400, 200); box(block(1), 0, 120, 400, 20)
      const cells = columns(0)
      pointer('pointerdown', cells[1].querySelector('.aa-block')!, 10, { clientX: 230 })
      vi.advanceTimersByTime(HOLD)
      for (const [x, y] of [[230, 60], [200, 120], [100, 160], [100, 170]]) pointer('pointermove', window, y, { clientX: x })
      pointer('pointerup', window, 170, { clientX: 100 }); await settle()
      expect(e.value).toBe('Left\n\nTail\n\nRight')
      e.undo(); expect(e.value).toBe(original)
    })
  })

  it('moves each block with its own element, so what holds the element follows the block', async () => {
    const e = setup('One\n\nTwo\n\nThree\n\nFour')
    const [one, two, three] = [block(0), block(1), block(2)]
    e.moveBlock(0, 2)
    expect(e.value).toBe('Two\n\nThree\n\nOne\n\nFour')
    // The elements moved with their blocks: none was written over with another block's words.
    expect([block(0), block(1), block(2)]).toEqual([two, three, one])
    expect(one.textContent).toBe('One')
    e.undo()
    expect([block(0), block(1), block(2)]).toEqual([one, two, three])
  })

  it('keeps the bar for chosen words away from blocks moved by hand', async () => {
    const e = setup('One\n\nTwo\n\nThree', { toolbar: true })
    pointer('pointerdown', block(0), 10)
    vi.advanceTimersByTime(HOLD)
    pointer('pointermove', window, 70)
    pointer('pointermove', window, 115)
    pointer('pointerup', window, 115)
    await settle()
    expect(e.value).toBe('Two\n\nThree\n\nOne')
    // Still selected for the keys, with no formatting bar over it.
    expect(block(2).hasAttribute('data-selected')).toBe(true)
    document.dispatchEvent(new Event('selectionchange'))
    await vi.advanceTimersByTimeAsync(1000)
    expect([...document.querySelectorAll<HTMLElement>('.aa-toolbar')].every(bar => bar.hidden)).toBe(true)
  })

  it('opens no block menu while a block is carried', async () => {
    setup('One\n\nTwo\n\nThree', { toolbar: true })
    pointer('pointerdown', block(0), 10)
    vi.advanceTimersByTime(HOLD)
    pointer('pointermove', window, 50)
    block(2).dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 10, clientY: 90 }))
    expect([...document.querySelectorAll<HTMLElement>('.aa-menu')].every(menu => menu.hidden)).toBe(true)
    expect(block(2).hasAttribute('data-selected')).toBe(false)
    pointer('pointerup', window, 50); await settle()
  })

  it('carries a block in a column to the next column at once, though the press moved along a line', async () => {
    const original = writeColumns(['Words on the left', 'Words on the right'])
    const e = setup(original)
    // A column's dragging joins the page's engine once the column stands in the page.
    await Promise.resolve()
    const row = host!.querySelector<HTMLElement>('.aa-columns')!
    const columns = [...row.children] as HTMLElement[]
    Object.defineProperty(row, 'getBoundingClientRect', { value: () => new DOMRect(0, 0, 400, 100) })
    columns.forEach((column, index) => {
      const box = () => new DOMRect(index * 220, 0, 180, 100)
      Object.defineProperty(column, 'getBoundingClientRect', { value: box })
      Object.defineProperty(column.firstElementChild!, 'getBoundingClientRect', { value: box })
    })
    const words = columns[0].querySelector('.aa-block')!
    const right = columns[1]
    // Pressed and moved sideways at once: words, inside its own column.
    pointer('pointerdown', words, 20, { clientX: 20 })
    pointer('pointermove', document, 21, { clientX: 60 })
    expect(columns[0].hasAttribute('data-dragging')).toBe(false)
    // Into the next column: carried, and let go on the middle of its block the two trade places.
    pointer('pointermove', document, 21, { clientX: 300 })
    expect(columns[0].hasAttribute('data-dragging')).toBe(true)
    pointer('pointermove', document, 50, { clientX: 300 })
    pointer('pointerup', document, 50, { clientX: 300 }); await settle()
    expect(readColumns(parseBlocks(e.value)[0].source)).toEqual(['Words on the right', 'Words on the left'])
    // The columns traded places as they are: each keeps its element.
    expect([...row.querySelectorAll(':scope > .aa-column')]).toEqual([right, columns[0]])
    e.undo(); expect(e.value).toBe(original)
  })

  it('moves several blocks to a place in one step', async () => {
    const e = setup('A\n\nB\n\nC\n\nD')
    e.moveBlock(0, 2, 2)
    expect(e.value).toBe('C\n\nD\n\nA\n\nB')
    expect([2, 3].map(index => block(index).hasAttribute('data-selected'))).toEqual([true, true])
    e.moveBlock(3, 0, 2)
    expect(e.value).toBe('C\n\nD\n\nA\n\nB')
  })
})

describe('writing without a plus', () => {
  const key = (key: string, init: KeyboardEventInit = {}) => host!.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init }))
  it('starts a new block with Enter at the end of one, and breaks the line with Shift-Enter', async () => {
    const e = setup('# Title')
    e.selectRange(7); key('Enter')
    expect(Array.from(host!.children).map(element => (element as HTMLElement).dataset.kind)).toEqual(['heading', 'paragraph'])
    expect(e.selection()).toEqual({ start: 9, end: 9 })
    e.replace(9, 9, 'One'); key('Enter', { shiftKey: true })
    expect(e.value).toBe('# Title\n\nOne\n')
    expect(host!.children).toHaveLength(2)
  })

  it('says nothing over an empty block unless it is given words to say', async () => {
    const quiet = setup('One')
    quiet.selectRange(3); key('Enter')
    expect(block(1).dataset.placeholder).toBeUndefined()
    expect(host!.hasAttribute('data-block-hints')).toBe(false)
    quiet.destroy(); host!.remove()
    const e = setup('One', { blockPlaceholder: 'Type / for commands' })
    e.selectRange(3); key('Enter')
    expect(block(1).dataset.placeholder).toBe('Type / for commands')
    expect(host!.hasAttribute('data-block-hints')).toBe(true)
    e.replace(5, 5, 'T')
    expect(block(1).dataset.placeholder).toBeUndefined()
    e.destroy(); host!.remove()
    setup('One', { blockPlaceholder: '' }).selectRange(3); key('Enter')
    expect(block(1).dataset.placeholder).toBeUndefined()
    editor!.destroy(); host!.remove()
    setup('One', { menus: false }).selectRange(3); key('Enter')
    expect(block(1).dataset.placeholder).toBeUndefined()
  })

  it('keeps the product placeholder for an empty document', async () => {
    const e = setup('', { placeholder: 'Write' })
    expect(block(0).dataset.placeholder).toBe('Write')
    e.selectRange(0); document.dispatchEvent(new Event('selectionchange'))
    expect(block(0).dataset.placeholder).toBe('Write')
  })
})
