import type { Editor } from './editor'
import { textChangeEnd } from './history'
import { iconElement } from './icons'
import { parseBlocks, readColumns, readTabs, serialize, writeColumns, writeTabs, type Tab } from './markdown'
import { word } from './words'

type Nested = (host: HTMLElement, value: string, onChange: (value: string) => void) => Editor

let following: { placed: boolean } | null = null
export function followChange(change: () => void): boolean {
  const outer = following, mine = following = { placed: false }
  try { change() } finally { following = outer }
  return mine.placed
}
const placeCaret = (put: () => void) => { if (following && !following.placed) { following.placed = true; put() } }
const caretAfter = (editor: Editor, was: string) => { const now = editor.value; editor.selectRange(textChangeEnd(now, was)) }

export function createNesting(nested: Nested, state: () => { readOnly: boolean; placing: boolean }) {
  const columnEditors = new Set<Editor>()
  const updates = new WeakMap<Element, (source: string) => void>()
  const updateNested = (block: HTMLElement, source: string): boolean => {
    const element = block.firstElementChild as HTMLElement | null, update = element && updates.get(element)
    if (!update) return false
    if (element.dataset.source !== source) { element.dataset.source = source; update(source) }
    return true
  }
  function drawColumns(element: HTMLElement, source: string) {
    element.classList.add('aa-columns')
    element.setAttribute('data-aa-interactive', '')
    let values = readColumns(source)
    let editors: Editor[] = []
    const changed = () => {
      const written = writeColumns(values)
      element.dataset.source = written
      element.dispatchEvent(new CustomEvent('aa-atom-change', { bubbles: true, detail: { source: written } }))
    }
    const build = () => {
      editors.forEach(editor => { columnEditors.delete(editor); editor.destroy() })
      element.querySelectorAll(':scope > .aa-column').forEach(column => column.remove())
      element.style.setProperty('--aa-columns', String(values.length))
      editors = values.map((value, index) => {
        const column = document.createElement('div')
        column.className = 'aa-column'
        element.append(column)
        let editor: Editor | undefined
        editor = nested(column, value, next => { const at = editor ? editors.indexOf(editor) : index; values[at < 0 ? index : at] = next; changed() })
        columnEditors.add(editor)
        return editor
      })
    }
    const carry = (event: Event) => {
      const { from, slot, swap } = (event as CustomEvent<{ from: number; slot?: number; swap?: number }>).detail
      const columns = Array.from(element.querySelectorAll(':scope > .aa-column'))
      const origin = columns.indexOf((event.target as HTMLElement).closest('.aa-column') as Element)
      if (origin < 0 || !state().placing || state().readOnly) return
      event.stopPropagation()
      if (swap !== undefined) {
        if (swap === origin || values[swap] === undefined || parseBlocks(values[origin]).length !== 1) return
        const next = [...values]; [next[origin], next[swap]] = [next[swap], next[origin]]
        values = next
        const carried = columns[origin] as HTMLElement, other = columns[swap] as HTMLElement, was = other.getBoundingClientRect()
        const mark = document.createComment('')
        carried.replaceWith(mark); other.replaceWith(carried); mark.replaceWith(other)
        ;[editors[origin], editors[swap]] = [editors[swap], editors[origin]]
        const now = other.getBoundingClientRect(), x = was.left - now.left, y = was.top - now.top
        if ((x || y) && !matchMedia('(prefers-reduced-motion: reduce)').matches) other.animate?.([{ translate: `${x}px ${y}px` }, { translate: 'none' }], { duration: 200, easing: 'cubic-bezier(0.2, 0, 0, 1)' })
        changed()
        return
      }
      const blocks = parseBlocks(values[origin]), block = blocks[from]
      if (!block || slot === undefined) return
      const rest = serialize(blocks.filter((_, index) => index !== from))
      const next = rest.trim() ? values.map((value, index) => (index === origin ? rest : value)) : values.filter((_, index) => index !== origin)
      next.splice(Math.max(0, Math.min(slot, next.length)), 0, block.source)
      values = next
      build()
      changed()
    }
    element.addEventListener('aa-column-carry', carry)
    build()
    updates.set(element, source => {
      const was = values
      values = readColumns(source, !!following)
      if (values.length !== was.length) build()
      else editors.forEach((editor, index) => { editor.value = values[index] })
      const differs = values.findIndex((value, index) => value !== was[index]), at = differs < 0 ? values.length - 1 : differs
      placeCaret(() => caretAfter(editors[at], was[at] ?? ''))
    })
    return () => { element.removeEventListener('aa-column-carry', carry); editors.forEach(editor => { columnEditors.delete(editor); editor.destroy() }) }
  }
  function drawTabs(element: HTMLElement, source: string) {
    element.classList.add('aa-tabs')
    element.setAttribute('data-aa-interactive', '')
    let tabs: Tab[] = readTabs(source)
    let current = 0
    let page: Editor | null = null
    let endNaming = () => {}
    const row = document.createElement('div')
    row.className = 'aa-ui aa-tabs-row ds-tabs'
    const list = document.createElement('div')
    list.className = 'aa-tabs-list'
    list.setAttribute('role', 'tablist')
    row.append(list)
    const panel = document.createElement('div')
    panel.className = 'aa-tab-panel'
    panel.setAttribute('role', 'tabpanel')
    element.append(row, panel)
    const changed = () => {
      const written = writeTabs(tabs)
      element.dataset.source = written
      element.dispatchEvent(new CustomEvent('aa-atom-change', { bubbles: true, detail: { source: written } }))
    }
    const buildRow = () => {
      endNaming()
      list.replaceChildren(...tabs.map((tab, index) => {
        const button = document.createElement('button')
        button.type = 'button'
        button.className = 'aa-tab ds-button'
        button.setAttribute('role', 'tab')
        button.setAttribute('aria-selected', String(index === current))
        button.tabIndex = index === current ? 0 : -1
        button.dataset.tab = String(index)
        if (tab.icon) { const icon = document.createElement('span'); icon.className = 'aa-tab-icon'; icon.textContent = tab.icon; button.append(icon) }
        const words = document.createElement('span')
        words.className = 'aa-tab-name'
        words.textContent = tab.name || word('Tab {number}', { number: index + 1 })
        button.append(words)
        button.addEventListener('pointerdown', event => { if (index === current && !state().readOnly) event.preventDefault() })
        button.addEventListener('click', event => {
          event.preventDefault(); event.stopPropagation()
          if (index === current && !state().readOnly) rename(index, button)
          else show(index, true)
        })
        return button
      }))
      row.replaceChildren(list)
      panel.setAttribute('aria-label', tabs[current]?.name || word('Tab {number}', { number: current + 1 }))
      if (!state().readOnly) {
        const add = document.createElement('button')
        add.type = 'button'
        add.className = 'aa-tab aa-tab-add ds-button'
        add.setAttribute('aria-label', word('Add tab'))
        add.dataset.tooltip = word('Add tab')
        add.append(iconElement('plus'))
        add.addEventListener('pointerdown', event => event.preventDefault())
        add.addEventListener('click', event => {
          event.preventDefault(); event.stopPropagation()
          tabs = [...tabs, { name: word('Tab {number}', { number: tabs.length + 1 }), content: '' }]
          current = tabs.length - 1
          changed(); build()
          const button = row.querySelector<HTMLButtonElement>(`[data-tab="${current}"]`)
          if (button) rename(current, button)
        })
        row.append(add)
      }
    }
    const rename = (index: number, button: HTMLButtonElement) => {
      const words = button.querySelector<HTMLElement>('.aa-tab-name')
      if (!words) return
      const writing = document.createElement('span')
      writing.className = button.className
      writing.dataset.tab = String(index)
      writing.append(...Array.from(button.childNodes))
      button.replaceWith(writing)
      words.textContent = tabs[index].name
      try { words.contentEditable = 'plaintext-only' } catch { words.contentEditable = 'true' }
      words.setAttribute('role', 'textbox')
      words.setAttribute('aria-label', word('Tab name'))
      let done = false
      endNaming = () => { done = true }
      const finish = (keep: boolean) => {
        if (done) return
        done = true
        const name = (words.textContent ?? '').replace(/\s+/g, ' ').trim()
        if (keep && name !== tabs[index].name) { tabs = tabs.map((tab, at) => at === index ? { ...tab, name } : tab); changed() }
        buildRow()
        row.querySelector<HTMLButtonElement>(`[data-tab="${index}"]`)?.focus({ preventScroll: true })
      }
      for (const type of ['beforeinput', 'input', 'paste', 'cut', 'copy', 'pointerdown', 'click']) words.addEventListener(type, event => event.stopPropagation())
      words.addEventListener('keydown', event => {
        event.stopPropagation()
        if (event.key === 'Enter') { event.preventDefault(); finish(true) }
        if (event.key === 'Escape') { event.preventDefault(); finish(false) }
      })
      words.addEventListener('blur', () => queueMicrotask(() => { if (element.isConnected) finish(true) }))
      words.focus({ preventScroll: true })
      const selection = document.getSelection(), range = document.createRange()
      range.selectNodeContents(words)
      selection?.removeAllRanges(); selection?.addRange(range)
    }
    const show = (index: number, focus = false) => {
      current = Math.max(0, Math.min(tabs.length - 1, index))
      if (page) { columnEditors.delete(page); page.destroy(); page = null }
      panel.replaceChildren()
      buildRow()
      page = nested(panel, tabs[current]?.content ?? '', next => { tabs = tabs.map((tab, at) => at === current ? { ...tab, content: next } : tab); changed() })
      columnEditors.add(page)
      if (focus) row.querySelector<HTMLButtonElement>(`[data-tab="${current}"]`)?.focus({ preventScroll: true })
    }
    const build = () => show(current)
    row.addEventListener('keydown', event => {
      const button = (event.target as HTMLElement).closest<HTMLButtonElement>('.aa-tab[data-tab]')
      if (!button || !row.contains(button)) return
      const index = Number(button.dataset.tab)
      if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
        event.preventDefault(); event.stopPropagation()
        show((index + (event.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length, true)
      } else if ((event.key === 'Enter' || event.key === 'F2') && !state().readOnly) {
        event.preventDefault(); event.stopPropagation(); rename(index, button)
      } else if ((event.key === 'Delete' || event.key === 'Backspace') && !state().readOnly && tabs.length > 1) {
        event.preventDefault(); event.stopPropagation()
        tabs = tabs.filter((_, at) => at !== index)
        current = Math.min(index, tabs.length - 1)
        changed(); show(current, true)
      }
    })
    build()
    updates.set(element, source => {
      const was = tabs, onRow = row.contains(document.activeElement)
      tabs = readTabs(source, !!following)
      const same = (index: number) => tabs[index]?.name === was[index]?.name && tabs[index]?.icon === was[index]?.icon && tabs[index]?.content === was[index]?.content
      const differs = tabs.findIndex((_, index) => !same(index))
      const turn = following && differs >= 0 && (tabs.length !== was.length || same(current)) ? differs : Math.min(current, tabs.length - 1)
      const renamed = tabs.length !== was.length || tabs.some((tab, index) => tab.name !== was[index].name || tab.icon !== was[index].icon)
      if (turn !== current) show(turn)
      else { page!.value = tabs[current].content; if (renamed) buildRow() }
      const focusRow = () => row.querySelector<HTMLButtonElement>(`[data-tab="${current}"]`)?.focus({ preventScroll: true })
      if (tabs[current].content !== was[current]?.content) placeCaret(() => caretAfter(page!, was[current]?.content ?? ''))
      else placeCaret(focusRow)
      if (onRow && !element.contains(document.activeElement)) focusRow()
    })
    return () => { if (page) { columnEditors.delete(page); page.destroy(); page = null } }
  }
  return { columnEditors, drawColumns, drawTabs, updateNested }
}
