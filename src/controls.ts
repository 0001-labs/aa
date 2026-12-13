import { addPictureCaption } from './atoms'
import type { Editor, EditorOptions } from './editor'
import { turnInto as turnBlocks, type TurnKind } from './document'
import { lazy } from './lazy'
import { openSheet, type SheetGroup } from './sheet'

import { iconElement } from './icons'
import { BACKGROUND_COLORS, CALLOUT_COLORS, TEXT_COLORS, type CalloutColor } from './markdown'
import { REACTION_EMOJIS } from './comments'
import { initTooltips } from '@0001-labs/design-system-1/ds1/1-root/tooltips'
import { word } from './words'
export type ToolbarAction = { id: string; label: string; icon: string; shortcut?: string; run(editor: Editor): void }
export type Command = ToolbarAction & { keywords?: string; ink?: string; swatch?: CalloutColor; enabled?(editor: Editor): boolean; preview?(element: HTMLElement, context: { input: 'pointer' | 'keyboard' }): void | (() => void) }
export const kinds: { kind: TurnKind; label: string; icon: string }[] = [
  { kind: 'paragraph', label: 'Text', icon: 'text' }, { kind: 'h1', label: 'Heading 1', icon: 'h1' },
  { kind: 'h2', label: 'Heading 2', icon: 'h2' }, { kind: 'h3', label: 'Heading 3', icon: 'h3' },
  { kind: 'todo', label: 'To-do', icon: 'todo' }, { kind: 'bullet', label: 'Bulleted list', icon: 'bullet' },
  { kind: 'numbered', label: 'Numbered list', icon: 'numbered' }, { kind: 'quote', label: 'Quote', icon: 'quote' },
  { kind: 'code', label: 'Code', icon: 'code-block' }, { kind: 'divider', label: 'Divider', icon: 'divider' },
  { kind: 'callout', label: 'Callout', icon: 'callout' }, { kind: 'toggle', label: 'Toggle', icon: 'toggle' },
  { kind: 'toggle-h1', label: 'Toggle heading 1', icon: 'h1' }, { kind: 'toggle-h2', label: 'Toggle heading 2', icon: 'h2' }, { kind: 'toggle-h3', label: 'Toggle heading 3', icon: 'h3' },
  { kind: 'table', label: 'Table', icon: 'table' }, { kind: 'equation', label: 'Equation', icon: 'equation' },
]
const keys: Partial<Record<TurnKind, string>> = { h1: '#', h2: '##', h3: '###', todo: '[ ]', bullet: '-', numbered: '1.', quote: '>', code: '```', divider: '---', callout: '> [!', table: '|', equation: '$$' }
export function button(english: string, icon: string, action: (event: MouseEvent) => void, text = false, shortcut?: string): HTMLButtonElement {
  const label = word(english)
  const node = document.createElement('button')
  node.type = 'button'; node.setAttribute('aria-label', label)
  if (!text) node.dataset.tooltip = shortcut ? `${label} ${shortcut}` : label
  node.append(iconElement(icon))
  if (text) { const name = document.createElement('span'); name.textContent = label; node.append(name) }
  node.addEventListener('pointerdown', event => event.preventDefault())
  node.addEventListener('click', action)
  return node
}
export class AaToolbarElement extends (typeof HTMLElement === 'undefined' ? class {} as typeof HTMLElement : HTMLElement) {
  editor: Editor | null = null
  actions: readonly ToolbarAction[] = []
  below: HTMLElement | null = null
  connectedCallback() { this.classList.add('ds-context', 'ds-context--bar'); this.setAttribute('role', 'toolbar'); this.setAttribute('aria-label', word('Text formatting')); this.refresh() }
  refresh() {
    this.replaceChildren(...this.actions.map(action => {
      const node = button(action.label, action.icon, () => { if (this.editor && !this.editor.readOnly) action.run(this.editor) }, false, action.shortcut)
      node.classList.add('note-menu-row', 'ds-context__item--icon'); node.dataset.action = action.id
      return node
    }))
    if (!isCoarse(this.ownerDocument.defaultView!)) for (let index = this.actions.length; index % 5; index++) {
      const spacer = document.createElement('span'); spacer.className = 'aa-toolbar-spacer'; spacer.setAttribute('aria-hidden', 'true'); this.append(spacer)
    }
    if (this.below) this.append(this.below)
  }
}
export function menuCell(document: Document, label: string, text: string, run: () => void): HTMLButtonElement {
  const cell = document.createElement('button')
  cell.type = 'button'; cell.setAttribute('role', 'menuitem'); cell.textContent = text; cell.setAttribute('aria-label', label)
  cell.addEventListener('pointerdown', event => event.preventDefault())
  cell.addEventListener('click', event => { event.preventDefault(); run() })
  return cell
}
export function defineAaToolbar() { if (!customElements.get('aa-toolbar')) customElements.define('aa-toolbar', AaToolbarElement) }

export function inserting(atom: NonNullable<EditorOptions['atoms']>[number]): Command | null {
  const insert = atom.insert
  if (!insert) return null
  return { id: `insert-${atom.name}`, label: insert.label, icon: insert.icon, keywords: insert.keywords, preview: insert.preview, run: editor => {
    const block = editor.activeBlock()
    const empty = !block || !block.block.source.trim()
    const start = block ? (empty ? block.start : block.end) : editor.value.length
    const lead = empty ? (block || !editor.value ? '' : '\n\n') : '\n\n'
    editor.replace(start, block && empty ? block.end : start, lead + insert.source)
    const line = insert.source.indexOf('\n') + 1
    editor.selectRange(start + lead.length + line)
  } }
}

export function insertBlock(editor: Editor, kind: TurnKind) {
  const block = editor.activeBlock()
  if (!block || (block.block.kind === 'paragraph' && !block.block.source.trim())) { editor.turnInto(kind); return }
  const made = turnBlocks([{ kind: 'paragraph', source: '', prefix: 0 }], { anchor: 0, focus: 0 }, kind)
  const source = made.blocks.map(each => each.source).join('\n\n')
  if (source) { editor.replace(block.end, block.end, `\n\n${source}`); editor.selectRange(block.end + 2 + made.caret.offset); return }
  editor.selectRange(block.end)
  editor.element.children[block.index]?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))
}

function viewportOf(window: Window) {
  const view = window.visualViewport
  return { top: view?.offsetTop ?? 0, left: view?.offsetLeft ?? 0, width: view?.width ?? window.innerWidth, height: view?.height ?? window.innerHeight }
}
export function positionMenu(menu: HTMLElement, rect: DOMRect, fallbackHeight = 0) {
  const view = viewportOf(menu.ownerDocument.defaultView!)
  const box = menu.getBoundingClientRect(), height = box.height || fallbackHeight
  menu.style.left = `${Math.max(view.left, Math.min(rect.left, view.left + view.width - box.width))}px`
  const under = rect.bottom, over = rect.top - height
  const room = under + height <= view.top + view.height
  menu.style.top = `${room || over < view.top ? Math.max(view.top, Math.min(under, view.top + view.height - height)) : over}px`
}
export const isCoarse = (window: Window) => !!window.matchMedia?.('(pointer: coarse)').matches
function scaleOf(host: HTMLElement): number {
  const style = getComputedStyle(host)
  return parseFloat(style.getPropertyValue('--ds-sf')) || 1
}
function dock(bar: HTMLElement, selection?: Pick<DOMRect, 'top' | 'bottom'> | null) {
  const window = bar.ownerDocument.defaultView!
  const view = viewportOf(window)
  bar.dataset.docked = ''
  bar.style.left = `${view.left}px`
  bar.style.width = `${view.width}px`
  const inset = view.height >= window.innerHeight - 1 ? parseFloat(getComputedStyle(bar).getPropertyValue('--aa-safe-bottom')) || 0 : 0
  const height = bar.getBoundingClientRect().height
  let top = view.top + view.height - height - inset
  if (selection && selection.bottom > top && selection.top < top + height && selection.top - height >= view.top) top = selection.top - height
  bar.style.top = `${top}px`
}

export function selectionToolbarPosition(rect: Pick<DOMRect, 'left' | 'top' | 'width' | 'bottom'>, box: Pick<DOMRect, 'width' | 'height'>, view: { left: number; top: number; width: number; height: number }, _scale: number) {
  const gap = 0, above = rect.top - box.height
  return { left: Math.max(view.left, Math.min(rect.left + (rect.width - box.width) / 2, view.left + view.width - box.width)), top: Math.max(view.top, Math.min(above >= view.top ? above : rect.bottom + gap, view.top + view.height - box.height)) }
}

const dragging = lazy(() => import('./drag'))
export const loadDragging = dragging.get

export function createControls(editor: Editor, options: EditorOptions): () => void {
  const listening = new AbortController(), { signal } = listening
  defineAaToolbar()
  initTooltips()
  const inserts = (options.atoms ?? []).map(inserting).filter((command): command is Command => !!command)
  const host = editor.element
  const document = host.ownerDocument, window = document.defaultView!
  const visible = () => viewportOf(window), coarse = () => isCoarse(window)
  const toolbar = document.adoptNode(globalThis.document.createElement('aa-toolbar')) as AaToolbarElement
  toolbar.className = 'aa-controls aa-toolbar'; toolbar.hidden = true; toolbar.editor = editor
  toolbar.dataset.tooltipOver = ''
  let saved: { start: number; end: number } | null = null
  let dismissedSelection: { start: number; end: number } | null = null
  const restore = () => { if (saved) editor.selectRange(saved.start, saved.end) }
  const kindRows = (run: (kind: TurnKind) => void) => kinds.map(kind => ({ id: kind.kind, label: kind.label, icon: kind.icon, key: keys[kind.kind], run: () => { restore(); run(kind.kind) } }))
  const sheet = (title: string, groups: SheetGroup[]) => { toolbar.hidden = true; openSheet({ title, groups, root: overlayRoot, nonModal: options.nonModalSheets, onClose: chosen => { if (!chosen) { const end = saved?.end ?? editor.selection()?.end; saved = null; if (end !== undefined) { dismissedSelection = { start: end, end }; editor.selectRange(end) } toolbar.hidden = true } } }) }
  const insertKind = (kind: TurnKind) => insertBlock(editor, kind)
  const mark = (id: 'bold' | 'italic' | 'underline' | 'strike' | 'code' | 'link' | 'equation', label: string, shortcut?: string): ToolbarAction =>
    ({ id, icon: id, label, shortcut, run: () => { restore(); editor.format(id) } })
  const colors: Command[] = [{ id: 'color-default', label: 'Default', icon: 'color', run: () => editor.color(null) },
    ...TEXT_COLORS.map(color => ({ id: `color-${color}`, label: color === 'gray' ? 'Grey' : color[0].toUpperCase() + color.slice(1), icon: 'color', ink: color, run: () => editor.color(color) }))]
  const colourName = (color: string) => color === 'gray' ? 'Grey' : color[0].toUpperCase() + color.slice(1)
  const backgrounds: Command[] = [{ id: 'color-bg-default', label: 'Default', icon: 'color', run: () => editor.background(null) },
    ...BACKGROUND_COLORS.map(color => ({ id: `color-bg-${color}`, label: color === 'yellow' ? 'Highlight' : colourName(color), icon: 'color', swatch: color, run: () => editor.background(color) }))]
  toolbar.actions = [
    { id: 'color', icon: 'color', label: 'Text colour', run: () => { restore(); open(colors, (toolbar.querySelector('[data-action="color"]') ?? toolbar).getBoundingClientRect()) } },
    { id: 'background', icon: 'background', label: 'Background colour', run: () => { restore(); open(backgrounds, (toolbar.querySelector('[data-action="background"]') ?? toolbar).getBoundingClientRect()) } },
    mark('bold', 'Bold', '⌘B'), mark('italic', 'Italic', '⌘I'), mark('underline', 'Underline', '⌘U'), mark('strike', 'Strikethrough', '⌘⇧S'),
    mark('link', 'Link', '⌘K'), mark('code', 'Code', '⌘E'), mark('equation', 'Equation'),
    ...(options.comments ? [{ id: 'comment', icon: 'comment', label: 'Comment', shortcut: '⌘⇧M', run: () => { restore(); editor.comments?.start() } }] : []),
    ...(Array.isArray(options.toolbar) ? options.toolbar : []).map(action => ({ ...action, run: () => { restore(); action.run(editor) } })),
  ]
  const turn: ToolbarAction = { id: 'turn', icon: 'text', label: 'Turn into', run: () => {
    restore(); if (editor.activeBlock()) sheet('Turn into', [{ rows: kindRows(kind => editor.turnInto(kind)) }])
  } }
  if (options.colors === false) toolbar.actions = toolbar.actions.filter(action => action.id !== 'color' && action.id !== 'background')
  const phoneMarks = ['color', 'bold', 'italic', 'underline', 'strike', 'link', 'comment']
  if (coarse()) toolbar.actions = toolbar.actions.filter(action => phoneMarks.includes(action.id))
  if (options.prompt) {
    const ask = document.createElement('form')
    ask.className = 'aa-toolbar-ask'
    const field = document.createElement('textarea')
    field.rows = 1; field.placeholder = 'Ask'; field.setAttribute('aria-label', word('Ask AI about the selected words')); field.autocomplete = 'off'
    ask.append(field)
    const expand = (expanded: boolean) => {
      toolbar.toggleAttribute('data-asking', expanded)
      for (const action of toolbar.querySelectorAll<HTMLButtonElement>('button')) action.inert = expanded
      if (!expanded) field.scrollTop = 0
    }
    field.addEventListener('focus', () => expand(true))
    field.addEventListener('blur', () => expand(false))
    ask.addEventListener('submit', event => {
      event.preventDefault()
      const said = field.value.trim(), range = saved
      if (!said || !range || field.disabled || editor.readOnly) return
      field.disabled = true
      expand(false)
      editor.selectRange(range.start, range.end)
      void editor.askAbout(said).then(done => { field.value = done ? '' : field.value; if (!done) field.placeholder = word('Not answered') }).catch(() => { field.placeholder = word('Not answered') }).finally(() => { field.disabled = false; setTimeout(() => { field.placeholder = 'Ask' }, 2000) })
    })
    field.addEventListener('keydown', event => {
      if (event.isComposing) return
      if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); ask.requestSubmit() }
    })
    toolbar.below = ask
  }
  if (coarse()) toolbar.actions = [
    ...toolbar.actions,
    { id: 'insert', label: 'Insert block', icon: 'plus', run: () => { restore(); sheet('Insert block', [
      { label: 'Blocks', rows: kindRows(insertKind) },
      { label: 'More', rows: [...builtin.filter(command => !kinds.some(kind => kind.kind === command.id)), ...(options.commands ?? [])].map(command => ({ id: command.id, label: command.label, icon: command.icon, run: () => { restore(); command.run(editor) } })) },
    ]) } },
    turn,
    ...(options.menus === false ? [] : [{ id: 'block', label: 'Block commands', icon: 'slash', run: () => { restore(); target = editor.activeBlock()?.index ?? -1; blockMenu(toolbar.querySelector('[data-action="block"]')?.getBoundingClientRect()) } }]),
    ...(options.comments ? [{ id: 'comment', icon: 'comment', label: 'Comment', run: () => { restore(); editor.comments?.start() } }] : []),
    { id: 'indent', label: 'Indent', icon: 'indent', run: () => { restore(); editor.indent(1) } },
    { id: 'outdent', label: 'Outdent', icon: 'outdent', run: () => { restore(); editor.indent(-1) } },
    ...(Array.isArray(options.toolbar) ? options.toolbar : []).map(action => ({ ...action, run: () => { restore(); action.run(editor) } })),
  ]
  toolbar.refresh()
  const overlayRoot = host.closest('dialog') ?? host.ownerDocument.body
  if (options.toolbar) overlayRoot.append(toolbar)

  const menu = document.createElement('div')
  menu.className = 'aa-controls aa-menu'; menu.hidden = true; menu.setAttribute('role', 'menu'); menu.setAttribute('aria-label', word('Block commands'))
  const list = document.createElement('div'); list.className = 'aa-menu-list'; list.setAttribute('role', 'none')
  const closeRow = button('Close', 'close', () => close(), true)
  closeRow.classList.add('note-menu-row'); closeRow.dataset.command = 'close'; closeRow.setAttribute('role', 'menuitem'); closeRow.tabIndex = -1
  closeRow.querySelector('.aa-icon')?.remove()
  const esc = document.createElement('kbd'); esc.textContent = 'esc'; closeRow.append(esc)
  const findBar = document.createElement('div'); findBar.className = 'aa-controls aa-find'; findBar.hidden = true; findBar.setAttribute('role', 'search')
  const preview = document.createElement('div')
  preview.className = 'aa-controls aa-command-preview'; preview.hidden = true
  preview.setAttribute('aria-hidden', 'true')
  let previewed: Command | undefined, stopPreview: (() => void) | void
  const clearPreview = () => { stopPreview?.(); stopPreview = undefined; previewed = undefined; preview.replaceChildren(); preview.hidden = true; preview.remove() }
  const positionPreview = () => {
    if (!previewed?.preview || menu.hidden) { preview.hidden = true; return }
    const view = visible(), unit = 20 * scaleOf(host), box = menu.getBoundingClientRect()
    const width = preview.getBoundingClientRect().width || 16 * unit
    const right = box.right + unit / 2, left = box.left - unit / 2 - width
    if (right + width > view.left + view.width && left < view.left) { preview.hidden = true; return }
    preview.hidden = false
    preview.style.left = `${right + width <= view.left + view.width ? right : left}px`
    const height = preview.getBoundingClientRect().height
    preview.style.top = `${Math.max(view.top, Math.min(Math.round(box.top / unit) * unit, view.top + view.height - height))}px`
  }
  const showPreview = (input: 'pointer' | 'keyboard' = 'keyboard', restart = false) => {
    const command = choices[active]
    if (command === previewed && !restart) { positionPreview(); return }
    clearPreview()
    if (!command?.preview) return
    previewed = command; preview.hidden = false; overlayRoot.append(preview)
    stopPreview = command.preview(preview, { input })
    positionPreview()
  }
  overlayRoot.append(menu, findBar)
  const linkBar = document.createElement('form')
  linkBar.className = 'aa-controls aa-find aa-link-editor'; linkBar.hidden = true
  linkBar.setAttribute('aria-label', word('Edit link'))
  const linkUrl = document.createElement('input'); linkUrl.type = 'text'; linkUrl.placeholder = word('Link URL'); linkUrl.setAttribute('aria-label', word('Link URL'))
  const applyLink = document.createElement('button'); applyLink.type = 'submit'; applyLink.textContent = word('Apply')
  const cancelLink = document.createElement('button'); cancelLink.type = 'button'; cancelLink.textContent = word('Cancel')
  linkBar.append(linkUrl, applyLink, cancelLink); overlayRoot.append(linkBar)
  let linkTarget: { start: number; end: number; text: string; url: string } | null = null
  const finishLink = () => { linkBar.hidden = true; if (linkTarget) editor.selectRange(linkTarget.start, linkTarget.end); linkTarget = null }
  const requestLink = (event: Event) => {
    linkTarget = (event as CustomEvent).detail
    if (!linkTarget || editor.readOnly) return
    linkUrl.value = linkTarget.url; linkBar.hidden = false; toolbar.hidden = true
    if (coarse()) dock(linkBar)
    else {
      delete linkBar.dataset.docked; linkBar.style.width = ''
      const rect = host.getBoundingClientRect(), square = 20 * scaleOf(host), view = visible()
      linkBar.style.left = `${Math.max(view.left, Math.min(rect.left, view.left + view.width - 16 * square))}px`
      linkBar.style.top = `${Math.max(view.top, Math.min(rect.top, view.top + view.height - 3 * square))}px`
    }
    linkUrl.focus(); linkUrl.select()
  }
  linkBar.addEventListener('submit', event => {
    event.preventDefault()
    if (!linkTarget || editor.readOnly) return
    const url = linkUrl.value.trim().replace(/\(/g, '%28').replace(/\)/g, '%29')
    const label = linkTarget.text || url
    if (url || linkTarget.url) editor.replace(linkTarget.start, linkTarget.end, url ? `[${label}](${url})` : label)
    linkBar.hidden = true; linkTarget = null
  })
  cancelLink.addEventListener('click', finishLink)
  linkBar.addEventListener('keydown', event => { if (event.key === 'Escape') { event.preventDefault(); finishLink() } })
  host.addEventListener('aa-link-request', requestLink, { signal })

  let iconPicker: HTMLElement | null = null
  const hideIconPicker = () => { iconPicker?.remove(); iconPicker = null }
  const openIconPicker = (index: number, at: DOMRect) => {
    hideIconPicker()
    if (editor.readOnly) return
    const picker = document.createElement('div')
    picker.className = 'aa-controls aa-menu aa-reaction-picker aa-callout-icons'
    picker.setAttribute('role', 'menu'); picker.setAttribute('aria-label', word('Callout icon'))
    const choose = (icon: string | null) => { hideIconPicker(); editor.callout({ icon }, index); editor.focus() }
    picker.append(...REACTION_EMOJIS.map(emoji => menuCell(document, word('Icon {emoji}', { emoji }), emoji, () => choose(emoji))))
    const none = menuCell(document, word('No icon'), word('No icon'), () => choose(null))
    none.className = 'aa-callout-icons-none'
    picker.append(none)
    picker.addEventListener('keydown', event => { if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); hideIconPicker(); editor.focus() } })
    overlayRoot.append(picker)
    iconPicker = picker
    const square = 20 * scaleOf(host), view = visible()
    const width = 8 * square, height = 3 * square, gap = 4 * square / 20
    picker.style.left = `${Math.max(view.left, Math.min(at.left, view.left + view.width - width))}px`
    picker.style.top = `${at.bottom + gap + height <= view.top + view.height ? at.bottom + gap : Math.max(view.top, at.top - gap - height)}px`
    picker.querySelector<HTMLButtonElement>('button')?.focus()
  }
  host.addEventListener('aa-callout-icon', event => { const detail = (event as CustomEvent<{ index: number; rect: DOMRect }>).detail; openIconPicker(detail.index, detail.rect) }, { signal })
  document.addEventListener('pointerdown', event => { if (iconPicker && !iconPicker.contains(event.target as Node)) hideIconPicker() }, { capture: true, signal })
  let target = -1, active = 0, choices: readonly Command[] = [], slash: { from: number; to: number } | null = null
  let timer: ReturnType<typeof setTimeout> | undefined
  let disposed = false
  const moveMenu = (rect: DOMRect) => {
    positionMenu(menu, rect, (Math.min(choices.length, 8) + 1) * 20 * scaleOf(host))
    for (const words of Array.from(list.querySelectorAll<HTMLElement>('button > span:not(.aa-icon)'))) words.toggleAttribute('data-cut', words.scrollWidth > words.clientWidth + 1)
  }
  const dismissToolbar = () => { clearTimeout(timer); if (toolbar.contains(document.activeElement)) (document.activeElement as HTMLElement).blur(); toolbar.hidden = true; const selection = editor.selection(); dismissedSelection = selection ? { ...selection } : null }
  const close = () => { if (menu.hidden) return; delete menu.dataset.palette; clearPreview(); menu.hidden = true; slash = null; list.replaceChildren(); menu.replaceChildren(); host.removeAttribute('aria-controls') }
  const run = (command: Command) => {
    if (editor.readOnly) return
    const query = slash
    close()
    editor.transaction(() => { if (query) editor.replace(query.from, query.to, ''); command.run(editor) })
    if (coarse()) { const range = editor.selection(); if (range && range.start !== range.end) editor.selectRange(range.end) }
    if (command.id.startsWith('color-')) { toolbar.hidden = false; positionToolbar() }
    else dismissToolbar()
  }
  const paint = () => {
    list.replaceChildren(...choices.map((command, index) => {
      const node = button(command.label, command.icon, () => run(command), !('palette' in menu.dataset))
      if ('palette' in menu.dataset) { node.classList.add('aa-colour-swatch'); node.querySelector('.aa-icon')?.removeAttribute('style') }
      if (command.ink) (node.querySelector('.aa-icon') as HTMLElement | null)?.setAttribute('data-color', command.ink)
      if (command.swatch) (node.querySelector('.aa-icon') as HTMLElement | null)?.setAttribute('data-fill', command.swatch)
      node.classList.add('note-menu-row'); node.dataset.command = command.id; node.setAttribute('role', 'menuitem');
      if (command.id === 'count') {
        node.lastElementChild!.textContent = word(command.label).split(',')[0]
        node.querySelector('.aa-icon')?.remove()
      }
      node.tabIndex = index === active ? 0 : -1
      node.toggleAttribute('data-current', index === active)
      node.addEventListener('pointerenter', () => {
        active = index
        Array.from(list.children).forEach((row, at) => row.toggleAttribute('data-current', at === active))
        showPreview('pointer', true)
      })
      return node
    }))
    if (!choices.length) { const empty = document.createElement('span'); empty.className = 'aa-menu-empty'; empty.textContent = word('No matching commands'); list.append(empty) }
    menu.replaceChildren(list, closeRow)
    showPreview()
    const current = list.children[active] as HTMLElement | undefined
    if (current && typeof current.scrollIntoView === 'function') current.scrollIntoView({ block: 'nearest' })
  }
  function open(commands: readonly Command[], rect: DOMRect) {
    choices = commands.filter(command => command.enabled?.(editor) !== false)
    menu.toggleAttribute('data-palette', choices.length > 0 && choices.every(command => command.id.startsWith('color-'))); menu.setAttribute('aria-label', word('palette' in menu.dataset ? choices[0].id.startsWith('color-bg') ? 'Background colour' : 'Text colour' : 'Block commands'))
    active = 0; menu.hidden = false; paint(); moveMenu(rect); positionPreview()
  }
  const builtin: Command[] = [...kinds.map(kind => ({ id: kind.kind, label: kind.label, icon: kind.icon, run: () => editor.turnInto(kind.kind) })), ...inserts]
  if (options.onFiles) builtin.push({ id: 'image', label: 'Image or file', icon: 'image', run: () => {
    const input = document.createElement('input'); input.type = 'file'; input.multiple = true
    input.addEventListener('change', () => Array.from(input.files ?? []).forEach(file => editor.insertFile(file)), { once: true }); input.click()
  } })
  const blockMenu = (at?: DOMRect, picture?: Element) => {
    if (target < 0 || options.menus === false) return
    const active = editor.activeBlock()
    if (active?.index !== target || (active.block.kind !== 'table' && !coarse())) editor.selectBlocks(target)
    const caption = (picture ?? host.children[target]?.querySelector('.aa-atom[data-atom="image"]:has(> img):has(> .aa-caption:empty)'))
      ?.querySelector<HTMLElement>(':scope > .aa-caption:empty')
    const commands: Command[] = [
      ...(caption ? [{ id: 'add-caption', label: 'Add a caption', icon: 'text', run: () => addPictureCaption(caption) }] : []),
      ...builtin, { id: 'duplicate', label: 'Duplicate', icon: 'duplicate', run: () => editor.blockAction('duplicate') },
      { id: 'delete', label: 'Delete', icon: 'delete', run: () => editor.blockAction('delete') },
      { id: 'up', label: 'Move up', icon: 'up', enabled: e => e.reordering, run: () => editor.blockAction('up') },
      { id: 'down', label: 'Move down', icon: 'down', enabled: e => e.reordering, run: () => editor.blockAction('down') },
      { id: 'indent', label: 'Indent', icon: 'indent', run: () => editor.indent(1), enabled: e => e.activeBlock()?.block.kind === 'bullet' },
      { id: 'outdent', label: 'Outdent', icon: 'outdent', run: () => editor.indent(-1), enabled: e => e.activeBlock()?.block.kind === 'bullet' },
      ...(['bold-header', 'add-row', 'delete-row', 'add-column', 'delete-column'] as const).map(action => ({ id: action, label: action.replace('-', ' ').replace(/^./, letter => letter.toUpperCase()), icon: 'table', enabled: (e: Editor) => e.activeBlock()?.block.kind === 'table', run: () => editor.table(action) })),
      ...CALLOUT_COLORS.map(color => ({ id: `fill-${color}`, label: `${color === 'gray' ? 'Grey' : color[0].toUpperCase() + color.slice(1)} fill`, icon: 'color', swatch: color, keywords: 'callout colour background', enabled: (e: Editor) => e.activeBlock()?.block.kind === 'callout', run: () => editor.callout({ color }, target) })),
      ...(options.blockCommands ?? []),
    ]
    const count = editor.stats()
    commands.push({ id: 'count', label: word('{words} words, {characters} characters', { words: count.words, characters: count.characters }), icon: 'text', run: () => {} })
    slash = null
    open(commands, at ?? (host.children[target] ?? host).getBoundingClientRect())
  }
  const updateCommands = () => {
    if (disposed || editor.readOnly || options.menus === false) { close(); return }
    const block = editor.activeBlock(), selection = editor.selection()
    if (!block || !selection || selection.start !== selection.end || block.block.kind === 'code' || block.block.kind === 'table') return
    const before = editor.value.slice(block.start, selection.end)
    const match = /(?:^|\s)\/([^/\n]*)$/.exec(before)
    if (!match) { if (slash) close(); return }
    const query = match[1].toLocaleLowerCase()
    slash = { from: selection.end - match[1].length - 1, to: selection.end }
    const commands = [...builtin, ...(options.commands ?? [])].filter(command => `${word(command.label)} ${command.label} ${command.keywords ?? ''}`.toLocaleLowerCase().includes(query))
    const rect = host.children[block.index]?.getBoundingClientRect() ?? host.getBoundingClientRect()
    open(commands, rect)
  }
  const positionToolbar = () => {
    if (toolbar.hidden) return
    if (coarse()) { if (toolbar.below && toolbar.lastElementChild !== toolbar.below) toolbar.append(toolbar.below); dock(toolbar, saved ? editor.rangeOf(saved.start, saved.end)?.getBoundingClientRect() : null) }
    else {
      delete toolbar.dataset.docked; toolbar.style.width = ''
      const words = saved ? editor.rangeOf(saved.start, saved.end) : null
      const fragments = Array.from(words?.getClientRects?.() ?? []).filter(rect => rect.width > 0 && rect.height > 0)
      const first = fragments[0], line = first ? fragments.filter(rect => Math.abs(rect.top - first.top) < 2) : []
      const bounds = words?.getBoundingClientRect?.() ?? host.getBoundingClientRect()
      const rect = line.length ? { left: Math.min(...line.map(rect => rect.left)), top: Math.min(...line.map(rect => rect.top)), width: Math.max(...line.map(rect => rect.right)) - Math.min(...line.map(rect => rect.left)), bottom: bounds.bottom } : bounds
      const position = selectionToolbarPosition(rect, toolbar.getBoundingClientRect(), visible(), scaleOf(host))
      if (toolbar.below) {
        const belowSelection = rect.top - toolbar.getBoundingClientRect().height < visible().top
        if (belowSelection && toolbar.firstElementChild !== toolbar.below) toolbar.prepend(toolbar.below)
        else if (!belowSelection && toolbar.lastElementChild !== toolbar.below) toolbar.append(toolbar.below)
      }
      toolbar.style.left = `${Math.round(position.left)}px`; toolbar.style.top = `${Math.round(position.top)}px`
    }
  }
  const selectionChanged = () => {
    clearTimeout(timer)
    if (toolbar.contains(document.activeElement)) return
    const selection = editor.selection()
    if (selection && selection.start === dismissedSelection?.start && selection.end === dismissedSelection?.end) { toolbar.hidden = true; return }
    dismissedSelection = null
    const mobile = coarse() && host.contains(document.activeElement)
    if (!selection || (!mobile && selection.start === selection.end) || editor.readOnly) { toolbar.hidden = true; return }
    saved = selection
    timer = setTimeout(() => { if (!disposed && options.toolbar && !editor.readOnly) { toolbar.hidden = false; positionToolbar() } }, 140)
  }
  const query = document.createElement('input'); query.placeholder = word('Find'); query.setAttribute('aria-label', word('Find'))
  const replacement = document.createElement('input'); replacement.placeholder = word('Replace'); replacement.setAttribute('aria-label', word('Replace'))
  const result = document.createElement('span'); result.setAttribute('aria-live', 'polite')
  let matches: { start: number; end: number }[] = [], matchIndex = -1
  const refreshFind = () => {
    if (findBar.hidden) return
    matches = editor.find(query.value)
    editor.decorate(matches.map(match => ({ from: match.start, to: match.end, className: 'aa-find-match' })), 'find')
    result.textContent = word('{count} matches', { count: matches.length })
    matchIndex = Math.min(matchIndex, matches.length - 1)
  }
  const nextMatch = (direction: number) => { if (!matches.length) return; matchIndex = (matchIndex + direction + matches.length) % matches.length; const match = matches[matchIndex]; editor.selectRange(match.start, match.end); result.textContent = word('{number} of {count}', { number: matchIndex + 1, count: matches.length }) }
  const closeFind = () => { findBar.hidden = true; editor.decorate([], 'find'); editor.focus() }
  query.addEventListener('input', refreshFind)
  findBar.append(query, replacement, button('Previous match', 'up', () => nextMatch(-1)), button('Next match', 'down', () => nextMatch(1)), button('Replace', 'text', () => {
    const match = matches[matchIndex < 0 ? 0 : matchIndex]; if (!match || editor.readOnly) return; editor.replace(match.start, match.end, replacement.value); refreshFind()
  }), button('Replace all', 'text', () => {
    if (!matches.length || editor.readOnly) return
    let value = editor.value
    for (const match of [...matches].reverse()) value = value.slice(0, match.start) + replacement.value + value.slice(match.end)
    editor.replace(0, editor.value.length, value); refreshFind()
  }), result, button('Close find', 'close', closeFind))
  findBar.addEventListener('keydown', event => { if (event.key === 'Escape') { event.preventDefault(); closeFind() } else if (event.key === 'Enter') { event.preventDefault(); nextMatch(event.shiftKey ? -1 : 1) } })
  const dismissControls = () => {
    clearTimeout(timer)
    const active = document.activeElement
    if (active?.nodeType === 1 && [toolbar, menu, linkBar, findBar].some(node => node.contains(active))) (active as HTMLElement).blur()
    close(); toolbar.hidden = true; linkBar.hidden = true; linkTarget = null; findBar.hidden = true; editor.decorate([], 'find'); saved = null; dismissedSelection = null
  }
  const escapeControls = (event: KeyboardEvent) => {
    if (event.key !== 'Escape' || event.isComposing || event.defaultPrevented) return
    const targetNode = event.target as Node | null
    if (!targetNode || ![host, toolbar, menu, linkBar, findBar].some(node => node.contains(targetNode))) return
    if (toolbar.hidden && menu.hidden && linkBar.hidden && findBar.hidden) return
    event.preventDefault(); event.stopImmediatePropagation(); editor.dismiss()
  }
  const keyboard = (event: KeyboardEvent) => {
    if (event.isComposing || event.defaultPrevented) return
    const mod = /Mac|iPhone|iPad/.test(navigator.platform) ? event.metaKey : event.ctrlKey
    if (mod && event.key.toLowerCase() === 'f') {
      event.preventDefault(); event.stopImmediatePropagation(); findBar.hidden = false
      const rect = host.getBoundingClientRect(); findBar.style.left = `${Math.max(0, rect.left)}px`; findBar.style.top = `${Math.max(0, rect.top)}px`; refreshFind(); query.focus(); return
    }
    if (mod && event.key === '/' && options.menus !== false) { event.preventDefault(); event.stopImmediatePropagation(); target = editor.activeBlock()?.index ?? -1; blockMenu(); return }
    if (menu.hidden) return
    if (event.key === 'Escape') { event.preventDefault(); event.stopImmediatePropagation(); close(); return }
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault(); event.stopImmediatePropagation(); if (choices.length) active = (active + (event.key === 'ArrowDown' ? 1 : -1) + choices.length) % choices.length; paint(); return
    }
    if (event.key === 'Enter' && choices[active]) { event.preventDefault(); event.stopImmediatePropagation(); run(choices[active]) }
  }
  menu.addEventListener('keydown', keyboard)
  const outside = (event: PointerEvent) => {
    const target = event.target as Node
    if (!menu.contains(target)) close()
    if (![toolbar, menu, linkBar, findBar].some(control => control.contains(target))) {
      dismissToolbar(); linkBar.hidden = true; linkTarget = null
    }
  }
  const changed = () => { updateCommands(); refreshFind(); if (editor.readOnly) { toolbar.hidden = true; linkBar.hidden = true; linkTarget = null } }
  const contextMenu = (event: MouseEvent) => {
    const element = event.target as HTMLElement
    const block = element.closest('.aa-block')
    if (!block || block.parentElement !== host || editor.readOnly || options.menus === false || event.shiftKey || coarse() || element.closest('input, textarea, .aa-caption, [data-aa-interactive]')) return
    event.preventDefault()
    target = Array.from(host.children).indexOf(block)
    blockMenu(new DOMRect(event.clientX, event.clientY, 0, 0), element.closest('.aa-atom[data-atom="image"]:has(> img)') ?? undefined)
    clearTimeout(timer); toolbar.hidden = true; dismissedSelection = editor.selection()
  }
  const viewport = (event: Event) => {
    const target = event.target as Node | null
    if (target?.nodeType && menu.contains(target)) return
    positionToolbar()
    if (!linkBar.hidden && 'docked' in linkBar.dataset) dock(linkBar)
    if (!menu.hidden) {
      const block = editor.activeBlock()
      const rect = block ? host.children[block.index]?.getBoundingClientRect() : null
      if (rect) { moveMenu(rect); positionPreview() }
    }
  }
  const freshSelection = () => { dismissedSelection = null }
  host.addEventListener('pointerdown', freshSelection, { signal })
  host.addEventListener('aa-dismiss', dismissControls, { signal })
  host.addEventListener('aa-moved', dismissToolbar, { signal })
  document.addEventListener('keydown', escapeControls, { capture: true, signal })
  host.addEventListener('aa-selectionchange', selectionChanged, { signal })
  host.addEventListener('aa-change', changed, { signal })
  host.addEventListener('contextmenu', contextMenu, { signal })
  host.addEventListener('keydown', keyboard, { capture: true, signal })
  document.addEventListener('pointerdown', outside, { signal })
  window.addEventListener('resize', viewport, { signal })
  window.addEventListener('scroll', viewport, { capture: true, signal })
  window.visualViewport?.addEventListener('resize', viewport, { signal })
  window.visualViewport?.addEventListener('scroll', viewport, { signal })
  let stopDragging = () => {}
  const reached = ['pointerover', 'focusin', 'dragenter', 'touchstart'] as const
  const startDragging = () => {
    if (disposed || editor.readOnly || (options.menus === false && !options.onFiles)) return
    for (const type of reached) host.removeEventListener(type, startDragging)
    stopDragging = dragging.when(({ createDragging }) => createDragging(editor, options, overlayRoot))
  }
  for (const type of reached) host.addEventListener(type, startDragging, { passive: true, signal })
  if (dragging.here()) startDragging()
  else (window.requestIdleCallback ?? window.setTimeout)(startDragging)
  return () => {
    listening.abort()
    clearPreview(); preview.remove()
    disposed = true; clearTimeout(timer); stopDragging()
    toolbar.remove(); menu.remove(); findBar.remove(); linkBar.remove()
  }
}
