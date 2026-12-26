import { DIAGRAM_COLORS, diagramFenceWrapped, diagramWraps, layoutDiagram, type Diagram, type DiagramColor, type DiagramGroup } from './diagram-language'
import { addGroup, addJoin, addRow, colorTarget, deleteTarget, duplicateGroup, flipJoin, freeName, joinKind, moveGroup, referenceOf, renameTarget, resizeGroup, type DiagramTarget } from './diagram-edit'
import { createGrid, type GridController, type GridGesture, type GridPoint, type GridPress } from '@0001-labs/drag/grid'
import styles from './diagram-board.css?inline'
import type { Context } from '@0001-labs/design-system-1/ds1/3-unit/ds-context'
import { lazy } from './lazy'
import { word } from './words'

type DrawingElement = HTMLElement & { source?: string; diagram: Diagram; drawn?: () => void; updateComplete: Promise<boolean> }

type Rect = { x: number; y: number; w: number; h: number }
type Kind = 'box' | 'stack' | 'post-it'
type Side = 'left' | 'right' | 'bottom'
type State = { block: number; target: DiagramTarget | null; renaming: DiagramTarget | null; active: boolean; keep: boolean; said: string }
type Command = { label: string; icon?: string; color?: DiagramColor | null; keys?: string; checked?: boolean; danger?: true; opens?: true; group?: true; run: (from: HTMLElement) => void }

const tools = lazy(() => import('./diagram-tools'))
const COLOR_NAMES: Record<DiagramColor, string> = { 'light-green': 'Green', 'light-blue': 'Blue', pink: 'Pink', yellow: 'Yellow', orange: 'Orange', red: 'Red', white: 'White' }
const CHIPS: Record<DiagramColor, string> = {
  'light-green': 'var(--ds-apple-green, #99ff73)',
  'light-blue': 'var(--ds-zenith-blue, #ccccff)',
  pink: 'var(--ds-pink, #f5aad1)',
  yellow: 'var(--ds-yellow, #eaff00)',
  orange: 'var(--ds-orange, #fec20d)',
  red: 'var(--ds-tuned-red, #ff5f5f)',
  white: 'light-dark(var(--ds-slate-light, #e6e6e6), var(--ds-white, #fff))',
}
const KIND_NAMES: Record<DiagramGroup['kind'], string> = { box: 'item', stack: 'group', 'post-it': 'note', month: 'month', grid: 'grid', chart: 'chart' }
const NEAR_LINE = 0.3
const SETTLE = 330
const GAP = 2
const SIZES: Record<Kind, { w: number; h: number }> = { box: { w: 4, h: 1 }, stack: { w: 4, h: 3 }, 'post-it': { w: 8, h: 8 } }
const SIDES: Record<Side, string> = { left: 'Add an item to the left', right: 'Add an item to the right', bottom: 'Add an item below' }
const ARROWS: Record<string, Side | undefined> = { ArrowLeft: 'left', ArrowRight: 'right', ArrowDown: 'bottom' }
const HELP = 'Tab chooses each item and line. Arrows move what is chosen, Alt and arrows size it, Command or Control and arrows add an item joined to it, Enter or a click writes in it, Tab while writing adds the next one. L or A joins it to another, I adds an item, G a group, N a note, Delete takes it away.'

const states = new WeakMap<Element, State>()
const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform)
const same = (a: DiagramTarget | null, b: DiagramTarget | null) => JSON.stringify(a) === JSON.stringify(b)

let liveRegion: HTMLElement | undefined
function say(message: string) {
  if (!message || typeof document === 'undefined') return
  if (!liveRegion?.isConnected) {
    liveRegion = document.createElement('div')
    liveRegion.setAttribute('aria-live', 'polite')
    liveRegion.setAttribute('aria-atomic', 'true')
    Object.assign(liveRegion.style, { position: 'absolute', width: '1px', height: '1px', margin: '-1px', padding: '0', overflow: 'hidden', clip: 'rect(0 0 0 0)', whiteSpace: 'nowrap', border: '0' })
    document.body.append(liveRegion)
  }
  liveRegion.textContent = message
}

const Base = typeof HTMLElement === 'undefined' ? (class {} as typeof HTMLElement) : HTMLElement

export class AaDiagramBoardElement extends Base {
  #open = '```diagram'
  #close = '```'
  #source = ''
  #layout: Diagram = layoutDiagram('')
  #drawing: DrawingElement | null = null
  #paper!: HTMLElement
  #ring!: HTMLElement
  #aim!: HTMLElement
  #grip!: HTMLElement
  #ghost!: HTMLElement
  #lines!: SVGSVGElement
  #rename!: HTMLInputElement
  #around!: HTMLElement
  #foot!: HTMLElement
  #add!: HTMLElement
  #bar!: Context
  #menu!: Context
  #handles!: { side: Side; element: HTMLElement }[]
  #probe!: HTMLElement
  #state: State = { block: -1, target: null, renaming: null, active: false, keep: false, said: '' }
  #grid: GridController | null = null
  #carrying = false
  #stop: (() => void)[] = []

  set block(value: { source: string; tag: string }) {
    const lines = value.source.replace(/\r\n?/g, '\n').split('\n')
    this.#open = lines[0] ?? '```diagram'
    this.#close = lines.length > 1 ? lines[lines.length - 1] : '```'
    this.#source = lines.slice(1, -1).join('\n')
    this.#layout = layoutDiagram(this.#source)
    if (!this.shadowRoot) this.#build(value.tag)
    this.#drawing!.toggleAttribute('wrap', diagramWraps(this.#open))
    this.#drawing!.setAttribute('source', this.#source)
  }

  #build(tag: string) {
    const root = this.attachShadow({ mode: 'open' })
    const style = document.createElement('style')
    style.textContent = styles
    const part = <K extends keyof HTMLElementTagNameMap>(name: K, className: string, hidden = false) => Object.assign(document.createElement(name), { className, hidden })
    this.#probe = part('div', 'probe')
    this.#foot = part('div', 'foot')
    this.#around = part('div', 'around', true)
    this.#paper = part('div', 'paper')
    this.#drawing = document.createElement(tag) as DrawingElement
    const layer = part('div', 'layer')
    this.#ring = part('div', 'ring', true)
    this.#aim = part('div', 'ring aim', true)
    this.#grip = part('div', 'grip', true)
    this.#ghost = part('div', 'ghost-box', true)
    this.#lines = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
    this.#lines.setAttribute('class', 'lines')
    this.#lines.setAttribute('aria-hidden', 'true')
    this.#rename = Object.assign(part('input', 'rename', true), { type: 'text', spellcheck: false })
    this.#rename.setAttribute('aria-label', word('Name'))
    this.#handles = (Object.keys(SIDES) as Side[]).map(side => ({ side, element: this.#button('plus', SIDES[side], event => { if (!event.detail) this.#grow(side) }) }))
    for (const { side, element } of this.#handles) { element.classList.add('handle'); element.dataset.side = side; element.hidden = true }
    layer.append(this.#ring, this.#aim, this.#ghost, this.#lines, this.#around, ...this.#handles.map(handle => handle.element), this.#grip, this.#rename)
    this.#paper.append(document.createElement('slot'), layer)
    this.#add = this.#button('plus', 'Add', () => this.#openMenu(this.#add, this.#adding()), true)
    this.#add.setAttribute('aria-haspopup', 'menu')
    this.#foot.append(this.#add)
    this.#bar = document.createElement('ds-context')
    this.#bar.setAttribute('bar', '')
    this.#bar.setAttribute('aria-label', word('Diagram'))
    this.#menu = document.createElement('ds-context')
    root.append(style, this.#probe, this.#paper, this.#foot, this.#bar)
    this.append(this.#drawing)
  }

  #button(icon: string, english: string, run: (event: MouseEvent) => void, labelled = false): HTMLElement {
    const label = word(english)
    const node = document.createElement('ds-button')
    const picture = document.createElement('ds-icon')
    picture.setAttribute('type', icon)
    picture.setAttribute('aria-hidden', 'true')
    node.setAttribute('secondary', '')
    node.append(picture)
    if (labelled) node.append(label)
    else { node.setAttribute('aria-label', label); node.title = label }
    node.addEventListener('click', run)
    return node
  }

  #row(command: Command, icons: boolean): HTMLElement {
    const label = word(command.label)
    const row = document.createElement('button')
    row.type = 'button'
    row.setAttribute('role', command.checked === undefined ? 'menuitem' : 'menuitemradio')
    if (command.checked !== undefined) row.setAttribute('aria-checked', String(command.checked))
    if (command.keys) row.setAttribute('aria-keyshortcuts', command.keys)
    if (command.opens) row.setAttribute('aria-haspopup', 'menu')
    if (command.danger) row.dataset.danger = ''
    if (icons || command.opens) row.dataset.keepOpen = ''
    if (icons) { row.setAttribute('aria-label', label); row.title = label } else row.append(label)
    const picture = document.createElement('ds-icon')
    picture.setAttribute('aria-hidden', 'true')
    if (command.color) {
      const swatch = document.createElement('ds-swatch')
      swatch.setAttribute('value', CHIPS[command.color])
      picture.append(swatch)
    } else if (command.icon) picture.setAttribute('type', command.icon)
    if (!icons && command.checked) { const mark = document.createElement('ds-icon'); mark.setAttribute('type', 'check'); mark.setAttribute('aria-hidden', 'true'); mark.className = 'mark'; row.append(mark) }
    if (command.color || command.icon) row.append(picture)
    row.addEventListener('click', () => command.run(row))
    return row
  }

  #rows(commands: Command[], icons = false): HTMLElement[] {
    return commands.flatMap(command => {
      const row = this.#row(command, icons)
      if (!command.group) return [row]
      const gap = document.createElement('hr')
      gap.setAttribute('data-ds-menu-separator', '')
      return [gap, row]
    })
  }

  #openMenu(anchor: HTMLElement | DOMRect, commands: Command[]) {
    if (!tools.here() || !this.#editable()) return
    if (this.#menu.open && this.#menu.anchor === anchor) { this.#menu.requestClose('escape'); return }
    this.#activate()
    this.#menu.setAttribute('aria-label', word('Diagram'))
    this.#menu.replaceChildren(...this.#rows(commands))
    this.#menu.openOver(anchor)
  }

  #swapMenu(commands: Command[]) {
    const before = Array.from(this.#menu.children), rows = this.#rows(commands)
    this.#menu.append(...rows)
    ;(rows.find(row => row.getAttribute('aria-checked') === 'true') ?? rows[0])?.focus({ preventScroll: true })
    before.forEach(row => row.remove())
  }

  #adding(at?: GridPoint): Command[] {
    const add = (kind: Kind) => () => this.#addGroup(kind, at && this.#spotAt(kind, at))
    return [
      { label: 'Item', icon: 'box', keys: 'I', run: add('box') },
      { label: 'Group', icon: 'lists', keys: 'G', run: add('stack') },
      { label: 'Note', icon: 'note', keys: 'N', run: add('post-it') },
      { label: 'Fit the width', icon: 'column', checked: diagramWraps(this.#open), group: true, run: () => this.#wrap() },
    ]
  }

  #commands(target: DiagramTarget): Command[] {
    const remove: Command = { label: 'Delete', icon: 'delete', keys: 'Delete', danger: true, group: true, run: () => this.#delete() }
    if ('join' in target) {
      const arrow = !!this.#layout.lines[target.join]?.arrow
      return [
        ...(arrow
          ? [{ label: 'Turn around', icon: 'transfer', run: () => this.#flip() }, { label: 'Make a line', icon: 'connect', keys: 'L', run: () => this.#kind('--') }]
          : [{ label: 'Make an arrow', icon: 'right', keys: 'A', run: () => this.#kind('->') }]),
        remove,
      ]
    }
    const group = this.#layout.groups[target.group]
    if (!group) return []
    const worn = target.box !== undefined ? group.boxes[target.box]?.color ?? group.color : group.color
    return [
      ...(this.#written(group) ? [{ label: 'Colour', icon: 'color', color: worn, opens: true as const, run: (from: HTMLElement) => this.#menu.contains(from) ? this.#swapMenu(this.#colours(worn)) : this.#openMenu(from, this.#colours(worn)) }] : []),
      ...(group.kind === 'stack' ? [{ label: 'Add to the group', icon: 'plus', run: () => this.#addRow() }] : []),
      ...(target.box === undefined || group.kind === 'box' ? [{ label: 'Duplicate', icon: 'duplicate', keys: isMac ? 'Meta+D' : 'Control+D', run: () => this.#duplicate() }] : []),
      remove,
    ]
  }

  #colours(worn: DiagramColor | undefined): Command[] {
    return [undefined, ...DIAGRAM_COLORS].map(color => ({ label: color ? COLOR_NAMES[color] : 'No colour', color, checked: color === worn, run: () => this.#colour(color ?? null) }))
  }

  #written(group: DiagramGroup): boolean { return group.kind === 'box' || group.kind === 'stack' || group.kind === 'post-it' }

  connectedCallback() {
    const host = this.#host()
    const block = this.#blockElement()
    const editable = !!this.shadowRoot && !!host && !!block && block.dataset.readonly !== 'true'
    this.toggleAttribute('data-editable', editable)
    this.toggleAttribute('data-aa-interactive', editable)
    if (!editable || !host || !block) return
    this.tabIndex = 0
    this.setAttribute('role', 'application')
    this.setAttribute('aria-roledescription', 'diagram')
    this.setAttribute('aria-label', word('Diagram'))
    this.setAttribute('aria-description', word(HELP))
    const index = Array.from(host.children).indexOf(block)
    const before = states.get(host)
    this.#state = before && before.block === index ? before : { block: index, target: null, renaming: null, active: false, keep: false, said: '' }
    states.set(host, this.#state)
    ;(host.closest('dialog') ?? document.body).append(this.#menu)
    const listen = <K extends keyof HTMLElementEventMap>(target: EventTarget, type: K, handler: (event: HTMLElementEventMap[K]) => void, options?: AddEventListenerOptions) => {
      target.addEventListener(type, handler as EventListener, options)
      this.#stop.push(() => target.removeEventListener(type, handler as EventListener, options))
    }
    const grid = this.#grid = createGrid()
    this.#stop.push(
      grid.surface({ element: this.#paper, unit: () => this.#unit(), press: press => this.#press(press) }),
      () => grid.destroy(),
    )
    listen(this.#paper, 'pointermove', event => this.#hover(event))
    listen(this.#paper, 'pointerleave', () => this.removeAttribute('data-over'))
    listen(this.#paper, 'dblclick', event => this.#doubleClick(event))
    listen(this.#paper, 'contextmenu', event => this.#contextMenu(event))
    for (const part of [this.#foot, this.#bar, this.#menu]) {
      listen(part, 'pointerdown', event => { event.stopPropagation(); if (part !== this.#menu) this.#activate() })
      listen(part, 'mousedown', event => event.preventDefault())
    }
    for (const { side, element } of this.#handles) {
      listen(element, 'mousedown', event => event.preventDefault())
      listen(element, 'pointerenter', () => this.#preview(side))
      listen(element, 'pointerleave', () => { if (!this.#carrying) this.#ghost.hidden = true })
    }
    listen(this.#bar, 'ds-menu-close' as 'close', event => this.#barClose(event))
    let left = false
    listen(this.#menu, 'ds-menu-close' as 'close', event => {
      left = (event as CustomEvent<{ reason: string }>).detail.reason === 'outside'
      if (left && !this.#rename.hidden) this.#finishRename(true)
    })
    listen(this.#menu, 'ds-menu-close-focus' as 'close', event => {
      event.preventDefault()
      if (!left && this.isConnected && this.#state.active) (this.#rename.hidden ? this : this.#rename).focus({ preventScroll: true })
    })
    listen(this, 'pointerenter', () => this.#ready())
    listen(this, 'keydown', event => this.#key(event))
    listen(this, 'focusin', () => { if (!this.#state.active && this.#editable()) { this.#state.active = true; this.#show(true) } })
    listen(this, 'focusout', event => this.#focusOut(event))
    listen(this.#rename, 'blur', () => queueMicrotask(() => { if (this.isConnected && !this.#rename.hidden && !this.#menu.open) this.#finishRename(true) }))
    for (const type of ['keyup', 'keypress', 'beforeinput', 'input', 'paste', 'cut', 'copy', 'compositionstart', 'compositionupdate', 'compositionend', 'click', 'dblclick'] as const) {
      listen(this, type, event => event.stopPropagation())
    }
    if (this.#state.active) {
      this.#state.keep = false
      this.#show(true)
      if (this.#state.said) { say(this.#state.said); this.#state.said = '' }
      queueMicrotask(() => {
        if (!this.isConnected) return
        if (this.#state.renaming) this.#startRename(this.#state.renaming)
        else this.focus({ preventScroll: true })
      })
    }
  }

  disconnectedCallback() {
    if (!this.shadowRoot) return
    this.#stop.forEach(stop => stop())
    this.#stop = []
    this.#grid = null
    this.#carrying = false
    this.#closeTools()
    this.#menu.remove()
  }

  #host(): HTMLElement | null { return this.closest('.aa') as HTMLElement | null }
  #blockElement(): HTMLElement | null { return this.closest('.aa-block') as HTMLElement | null }
  #editable(): boolean { return this.hasAttribute('data-editable') && this.#blockElement()?.dataset.readonly !== 'true' }

  #unit(): number { return this.#probe.getBoundingClientRect().width || 20 }

  #activate() {
    if (!this.#editable()) return
    const host = this.#host()
    if (host) states.set(host, this.#state)
    if (!this.#state.active) { this.#state.active = true; this.#show(true) }
    if (this.shadowRoot?.activeElement !== this.#rename) this.focus({ preventScroll: true })
  }

  #focusOut(event: FocusEvent) {
    if (this.#state.keep || this.#menu.open || this.contains(event.relatedTarget as Node | null) || event.relatedTarget === this) return
    queueMicrotask(() => {
      if (!this.isConnected || this.#state.keep || this.matches(':focus-within') || this.shadowRoot?.activeElement) return
      this.#grid?.cancel()
      this.#state.active = false
      this.#state.target = null
      this.#show(false)
    })
  }

  #show(active: boolean) {
    this.toggleAttribute('data-active', active)
    this.#drawing?.toggleAttribute('data-editing', active)
    this.#size(this.#layout)
    this.#drawTools()
    this.#drawChoice()
    if (active) this.#ready(); else this.#closeTools()
  }

  #ready() {
    if (tools.here()) return
    void tools.get().then(() => { if (this.isConnected) this.#drawChoice() }, () => {})
  }

  #closeTools() {
    if (!tools.here() || !this.#bar) return
    this.#menu.open = false
    this.#bar.open = false
  }

  #barClose(event: Event) {
    if (!this.#state.active || !this.#state.target) return
    event.preventDefault()
    if ((event as CustomEvent<{ reason: string }>).detail.reason !== 'escape') return
    if (this.#rename.hidden) this.#choose(null); else this.#finishRename(false)
  }

  #contextMenu(event: MouseEvent) {
    if (!this.#editable() || !tools.here()) return
    event.preventDefault()
    event.stopPropagation()
    if (this.#grid?.isDragging()) return
    const at = this.#squaresAt(event), hit = this.#hit(at.x, at.y)
    this.#activate()
    this.#choose(hit)
    this.#openMenu(new DOMRect(event.clientX, event.clientY), hit ? this.#commands(hit) : this.#adding(at))
  }

  #size(layout: Diagram) {
    this.style.setProperty('--board-columns', String(Math.max(layout.columns + 4, this.#layout.columns + 4, 12)))
    this.style.setProperty('--board-rows', String(Math.max(layout.rows + 3, this.#layout.rows + 3, 6)))
  }

  #drawTools() {
    const target = this.#state.target
    this.#bar.replaceChildren(...(target ? this.#rows(this.#commands(target), true) : []))
  }

  #kind(op: '--' | '->') {
    const target = this.#state.target
    if (target && 'join' in target) this.#commit(joinKind(this.#source, this.#layout, target, op), { target }, word(op === '->' ? 'Made an arrow' : 'Made a line'))
  }

  #flip() {
    const target = this.#state.target
    if (target && 'join' in target) this.#commit(flipJoin(this.#source, this.#layout, target), { target }, word('Turned around'))
  }

  #rectOf(target: DiagramTarget, layout = this.#layout): Rect | null {
    if ('join' in target) return null
    const group = layout.groups[target.group]
    if (!group) return null
    if (target.box === undefined || group.kind !== 'stack') return { x: group.x, y: group.y, w: group.w, h: group.h }
    return { x: group.x, y: group.y + (group.name ? 1 : 0) + target.box, w: group.w, h: 1 }
  }

  #nameRect(target: DiagramTarget): Rect | null {
    const rect = this.#rectOf(target)
    if (!rect || 'join' in target) return rect
    const group = this.#layout.groups[target.group]
    if (group.kind === 'post-it') return { x: rect.x + 1, y: rect.y + 1, w: Math.max(1, rect.w - 2), h: 1 }
    return { ...rect, h: 1 }
  }

  #hit(x: number, y: number): DiagramTarget | null {
    const inside = (rect: Rect) => x >= rect.x && x < rect.x + rect.w && y >= rect.y && y < rect.y + rect.h
    const groups = this.#layout.groups
    const order = [...groups.keys()].sort((a, b) => Number(groups[b].kind !== 'post-it') - Number(groups[a].kind !== 'post-it') || b - a)
    for (const index of order) {
      const group = groups[index]
      if (!inside(group)) continue
      if (group.kind === 'stack') {
        const row = Math.floor(y - group.y) - (group.name ? 1 : 0)
        return row >= 0 && row < group.boxes.length ? { group: index, box: row } : { group: index }
      }
      return { group: index }
    }
    for (const [index, line] of this.#layout.lines.entries()) {
      for (const s of line.segments) {
        const near = s.x1 === s.x2
          ? Math.abs(x - s.x1) < NEAR_LINE && y >= Math.min(s.y1, s.y2) - NEAR_LINE && y <= Math.max(s.y1, s.y2) + NEAR_LINE
          : Math.abs(y - s.y1) < NEAR_LINE && x >= Math.min(s.x1, s.x2) - NEAR_LINE && x <= Math.max(s.x1, s.x2) + NEAR_LINE
        if (near) return { join: index }
      }
    }
    return null
  }

  #things(): DiagramTarget[] {
    const things: DiagramTarget[] = []
    for (const [index, group] of this.#layout.groups.entries()) {
      things.push({ group: index })
      if (group.kind === 'stack') group.boxes.forEach((_, box) => things.push({ group: index, box }))
    }
    this.#layout.lines.forEach((_, join) => things.push({ join }))
    return things
  }

  #drawChoice(layout = this.#layout) {
    const target = this.#state.active ? this.#state.target : null
    const rect = target ? this.#rectOf(target, layout) : null
    this.#place(this.#ring, rect)
    const group = target && 'group' in target && target.box === undefined ? layout.groups[target.group] : undefined
    const sizable = !!group && (group.kind === 'box' || group.kind === 'stack' || group.kind === 'post-it')
    this.#place(this.#grip, sizable ? rect : null)
    this.#grip.toggleAttribute('data-corner', group?.kind === 'post-it')
    this.#drawAround(target, layout)
    if (this.#carrying) return
    this.#lines.replaceChildren()
    const join = target && 'join' in target ? layout.lines[target.join] : undefined
    if (join) this.#lines.append(this.#path(join.segments.map((s, i) => `${i ? '' : `M${s.x1},${s.y1} `}L${s.x2},${s.y2}`).join(' ')))
  }

  #drawAround(target: DiagramTarget | null, layout: Diagram) {
    const held = this.#carrying || ['data-moving', 'data-sizing'].some(name => this.hasAttribute(name))
    const bounds = target && !held ? this.#boundsOf(target, layout) : null
    const rect = bounds && target && 'group' in target && referenceOf(layout, target) ? this.#rectOf(target, layout) : null
    this.#place(this.#around, bounds)
    for (const { side, element } of this.#handles) {
      this.#place(element, rect && this.#spotBeside(rect, side) && !(side === 'left' && this.#crossed(rect.x - 1, rect.y + rect.h / 2, layout)) ? rect : null)
    }
    if (!tools.here()) return
    this.#bar.open = !!bounds
    if (bounds) { this.#bar.openOver(this.#around); this.#bar.place() }
  }

  #crossed(x: number, y: number, layout: Diagram): boolean {
    return layout.lines.some(line => line.segments.some(s => Math.min(s.x1, s.x2) <= x && Math.max(s.x1, s.x2) >= x && Math.abs(s.y1 - y) < 1 && Math.abs(s.y2 - y) < 1))
  }

  #boundsOf(target: DiagramTarget, layout: Diagram): Rect | null {
    if (!('join' in target)) return this.#rectOf({ group: target.group }, layout)
    const segments = layout.lines[target.join]?.segments ?? []
    if (!segments.length) return null
    const xs = segments.flatMap(s => [s.x1, s.x2]), ys = segments.flatMap(s => [s.y1, s.y2])
    const x = Math.min(...xs), y = Math.min(...ys)
    return { x, y: Math.floor(y), w: Math.max(...xs) - x, h: Math.ceil(Math.max(...ys)) - Math.floor(y) }
  }

  #place(element: HTMLElement, rect: Rect | null) {
    element.hidden = !rect
    if (rect) for (const [name, value] of Object.entries(rect)) element.style.setProperty(`--${name}`, String(value))
  }

  #path(d: string): SVGPathElement {
    const unit = this.#unit()
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path')
    path.setAttribute('d', d.replace(/-?\d+(\.\d+)?/g, number => String(Number(number) * unit)))
    return path
  }

  #choose(target: DiagramTarget | null) {
    if (same(target, this.#state.target)) return
    this.#state.target = target
    this.#drawTools()
    this.#drawChoice()
    if (target) say(this.#describe(target))
  }

  #describe(target: DiagramTarget): string {
    if ('join' in target) {
      const join = this.#layout.joins[target.join]
      return join ? `${join.from} to ${join.to}, ${this.#layout.lines[target.join]?.arrow ? 'arrow' : 'line'}` : ''
    }
    const group = this.#layout.groups[target.group]
    if (!group) return ''
    return `${this.#nameOf(target) ?? word('Unnamed')}, ${word(target.box !== undefined ? 'item' : KIND_NAMES[group.kind])}`
  }

  #commit(source: string, change: Partial<Pick<State, 'target' | 'renaming'>> = {}, said = '', open = this.#open) {
    const next = { renaming: null, ...change }
    if (source === this.#source && open === this.#open) {
      Object.assign(this.#state, next)
      if (!this.#rename.hidden) { this.#rename.hidden = true; this.focus({ preventScroll: true }) }
      this.#drawTools()
      this.#drawChoice()
      return
    }
    Object.assign(this.#state, next, { active: true, keep: true, said })
    const block = `${open}\n${source}${source ? '\n' : ''}${this.#close}`
    this.dispatchEvent(new CustomEvent('aa-atom-change', { bubbles: true, composed: true, detail: { source: block } }))
    if (this.isConnected) { this.#state.keep = false; this.#state.said = ''; this.#drawing!.source = this.#source; this.#drawChoice() }
  }

  #leave(forward: boolean) {
    this.dispatchEvent(new CustomEvent('aa-atom-leave', { bubbles: true, composed: true, detail: { forward } }))
    if (this.matches(':focus')) this.dispatchEvent(new CustomEvent('aa-atom-leave', { bubbles: true, composed: true, detail: { forward: !forward } }))
  }

  #press({ point, target: pressed, event }: GridPress): GridGesture | null {
    if (!this.#editable()) return null
    event.preventDefault()
    event.stopPropagation()
    this.#activate()
    const chosen = this.#state.target
    const path = event.composedPath()
    const handle = this.#handles.find(each => path.includes(each.element))
    if (handle && chosen) return { ...this.#joining(chosen, '->'), onClick: () => this.#grow(handle.side) }
    if (!this.#rename.hidden) {
      this.#finishRename(true)
      if (!this.isConnected) return null
    }
    if (pressed?.closest('.grip') && chosen && 'group' in chosen) return this.#sizing(chosen.group)
    const hit = this.#hit(point.x, point.y)
    this.#choose(hit)
    if (!hit || !('group' in hit)) return null
    return { ...this.#moving(hit), onClick: () => this.#startRename(hit) }
  }

  #redrawing(write: (drag: { point: GridPoint; moved: GridPoint }) => string, target: DiagramTarget, said: string, attribute: string): GridGesture {
    let working = this.#source
    const settle = () => {
      this.removeAttribute(attribute)
      this.#drawing!.source = this.#source
      this.#size(this.#layout)
      this.#drawChoice()
    }
    return {
      onStart: () => { this.setAttribute(attribute, ''); this.#drawChoice() },
      onMove: drag => {
        const next = write(drag)
        if (next === working) return
        working = next
        const layout = layoutDiagram(next)
        this.#drawing!.source = next
        this.#size(layout)
        this.#drawChoice(layout)
      },
      onDrop: () => {
        const written = working
        settle()
        this.#commit(written, { target }, said)
      },
      onCancel: settle,
    }
  }

  #moving(target: DiagramTarget & { group: number }): GridGesture {
    const group = this.#layout.groups[target.group]
    const drawing = this.#drawing!
    let working = this.#source
    let landing = { x: 0, y: 0 }, offset = { x: 0, y: 0 }
    let pieces: HTMLElement[] = []
    let lifted = true
    const reduced = () => !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    const carry = (settle: boolean) => {
      const unit = this.#unit()
      for (const element of pieces) {
        element.style.transition = settle && !reduced() ? `transform ${SETTLE}ms cubic-bezier(.2, 1, .1, 1)` : 'none'
        element.style.transform = `translate(${offset.x - landing.x * unit}px, ${offset.y - landing.y * unit}px)`
      }
    }
    const find = () => {
      const landed = drawing.diagram.groups[target.group] ?? group
      landing = { x: landed.x - group.x, y: landed.y - group.y }
      pieces = this.#piecesOf(landed)
      for (const element of pieces) { element.style.zIndex = '3'; element.toggleAttribute('data-carried', lifted) }
      carry(false)
    }
    const after = (then: () => void) => {
      const done = () => {
        drawing.drawn = undefined
        this.removeAttribute('data-moving')
        for (const element of pieces) { element.style.transition = ''; element.style.transform = ''; element.style.zIndex = ''; element.removeAttribute('data-carried') }
        pieces = []
        then()
      }
      if (reduced()) done(); else setTimeout(done, SETTLE)
    }
    const land = () => { lifted = false; for (const element of pieces) element.removeAttribute('data-carried') }
    return {
      onStart: () => {
        this.setAttribute('data-moving', '')
        this.#drawChoice()
        drawing.drawn = find
        find()
      },
      onMove: ({ point, origin, moved }) => {
        const unit = this.#unit()
        offset = { x: Math.max(-group.x, point.x - origin.x) * unit, y: Math.max(-group.y, point.y - origin.y) * unit }
        const next = moved.x || moved.y ? moveGroup(this.#source, this.#layout, target.group, group.x + moved.x, group.y + moved.y) : this.#source
        if (next === working) { carry(false); return }
        working = next
        const layout = layoutDiagram(next)
        drawing.source = next
        this.#size(layout)
        this.#drawChoice(layout)
      },
      onDrop: () => {
        const written = working, unit = this.#unit()
        land()
        offset = { x: landing.x * unit, y: landing.y * unit }
        carry(true)
        after(() => {
          if (written === this.#source) { this.#drawChoice(); return }
          this.#commit(written, { target }, word('Moved {name}', { name: this.#nameOf(target) ?? '' }).trim())
        })
      },
      onCancel: () => {
        land()
        drawing.source = this.#source
        void drawing.updateComplete.then(() => {
          void pieces[0]?.getBoundingClientRect()
          offset = { x: 0, y: 0 }
          carry(true)
          after(() => { this.#size(this.#layout); this.#drawChoice() })
        })
      },
    }
  }

  #piecesOf(group: DiagramGroup): HTMLElement[] {
    const root = this.#drawing?.shadowRoot
    if (!root) return []
    const at = (element: HTMLElement, name: string) => parseFloat(element.style.getPropertyValue(`--${name}`))
    return [...root.querySelectorAll<HTMLElement>('.post-it, .label, .box, .day, .chart-name')].filter(element => {
      const x = at(element, 'x'), y = at(element, 'y')
      if (group.kind === 'post-it') return element.classList.contains('post-it') ? x === group.x && y === group.y : element.classList.contains('label') && x === group.x + 1 && y === group.y + 1
      return !element.classList.contains('post-it') && x >= group.x && x < group.x + group.w && y >= group.y && y < group.y + group.h
    })
  }

  #sizing(index: number): GridGesture {
    const group = this.#layout.groups[index]
    const drawing = this.#drawing!
    const corner = group.kind === 'post-it'
    const size = (point: GridPoint) => corner ? Math.max(point.x - group.x, point.y - group.y) : point.x - group.x
    const redrawing = this.#redrawing(
      ({ point }) => resizeGroup(this.#source, this.#layout, index, size(point)),
      { group: index },
      word('Sized {name}', { name: this.#nameOf({ group: index }) ?? '' }).trim(),
      'data-sizing',
    )
    let wanted: number | null = null
    const follow = () => {
      if (wanted === null) return
      const value = String(Math.max(1, wanted))
      for (const element of this.#piecesOf(drawing.diagram.groups[index] ?? group)) {
        if (element.classList.contains('label')) continue
        element.style.setProperty('--w', value)
        if (corner) element.style.setProperty('--h', value)
      }
      this.#grip.style.setProperty('--w', value)
      if (corner) this.#grip.style.setProperty('--h', value)
    }
    const stop = () => { drawing.drawn = undefined; wanted = null }
    return {
      ...redrawing,
      onStart: drag => { drawing.drawn = follow; redrawing.onStart?.(drag) },
      onMove: drag => { wanted = size(drag.point); redrawing.onMove?.(drag); follow() },
      onDrop: drag => {
        const landed = drawing.diagram.groups[index]
        const settle = !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches && landed
        if (!settle) { stop(); redrawing.onDrop?.(drag); return }
        const pieces = this.#piecesOf(landed).filter(element => !element.classList.contains('label'))
        for (const element of pieces) { element.style.transition = `width ${SETTLE}ms cubic-bezier(.2, 1, .1, 1), height ${SETTLE}ms cubic-bezier(.2, 1, .1, 1)` }
        wanted = corner ? Math.max(landed.w, landed.h) : landed.w
        void pieces[0]?.getBoundingClientRect()
        follow()
        setTimeout(() => { stop(); redrawing.onDrop?.(drag) }, SETTLE)
      },
      onCancel: drag => { stop(); redrawing.onCancel?.(drag) },
    }
  }

  #joining(from: DiagramTarget, op: '--' | '->'): GridGesture {
    const rect = this.#rectOf(from)!
    const start = { x: rect.x + rect.w / 2, y: rect.y + Math.min(rect.h, 1) / 2 }
    const name = referenceOf(this.#layout, from)!
    const over = (point: GridPoint) => {
      const hit = this.#hit(point.x, point.y)
      const end = hit && !('join' in hit) ? referenceOf(this.#layout, hit) : undefined
      return hit && end && end.toLowerCase() !== name.toLowerCase() ? hit : null
    }
    const clear = () => {
      this.#carrying = false
      this.removeAttribute('data-joining')
      this.#aim.hidden = true
      this.#ghost.hidden = true
      this.#drawChoice()
    }
    return {
      onStart: () => { this.#carrying = true; this.setAttribute('data-joining', ''); this.#drawChoice() },
      onMove: ({ point, inside, input }) => {
        this.#lines.replaceChildren(this.#path(`M${start.x},${start.y} L${point.x},${point.y}`))
        const to = over(point)
        this.#place(this.#aim, to && this.#rectOf(to))
        this.#place(this.#ghost, !to && inside && input !== 'keyboard' && !this.#hit(point.x, point.y) ? { ...this.#spotAt('box', point), ...SIZES.box } : null)
      },
      onDrop: ({ point, inside, input }) => {
        clear()
        const to = over(point)
        if (!to) {
          if (inside && input !== 'keyboard' && !this.#hit(point.x, point.y)) this.#addJoined(from, this.#spotAt('box', point), op)
          return
        }
        const { source, layout } = this.#latest()
        const start = referenceOf(layout, from), end = referenceOf(layout, to)
        if (!start || !end) return
        const next = addJoin(source, start, end, op)
        const join = layoutDiagram(next).joins.length - 1
        this.#commit(next, { target: join >= 0 ? { join } : from }, word('Joined {name} to {end}', { name: start, end }))
      },
      onCancel: clear,
      onClick: () => this.#choose(from),
      targets: () => this.#things().filter(thing => !('join' in thing) && over(this.#middleOf(thing))).map(thing => this.#middleOf(thing)),
      announce: (drag, phase) => {
        if (phase === 'start') return word('Joining {name}. Tab to the one to join it to, then Enter. Escape stops.', { name })
        if (phase === 'move') { const to = over(drag.point); return to ? this.#describe(to) : word('Nothing here') }
        return phase === 'cancel' ? word('Not joined') : undefined
      },
    }
  }

  #middleOf(target: DiagramTarget): GridPoint {
    const rect = this.#rectOf(target) ?? { x: 0, y: 0, w: 0, h: 0 }
    return { x: rect.x + rect.w / 2, y: rect.y + Math.min(rect.h, 1) / 2 }
  }

  #spotAt(kind: Kind, point: GridPoint): GridPoint {
    const { w, h } = SIZES[kind]
    const x = Math.max(0, Math.round(point.x - w / 2))
    return { x: kind === 'post-it' ? Math.round(x / 4) * 4 : x, y: Math.max(0, kind === 'post-it' ? Math.round(point.y - h / 2) : Math.floor(point.y)) }
  }

  #free(kind: Kind, { x, y }: GridPoint): boolean {
    const { w, h } = SIZES[kind]
    return this.#clear({ x, y, w, h })
  }

  #clear({ x, y, w, h }: Rect): boolean {
    return this.#layout.groups.every(group => x + w <= group.x || x >= group.x + group.w || y + h <= group.y || y >= group.y + group.h)
  }

  #spotBeside(rect: Rect, side: Side): GridPoint | null {
    const { w, h } = SIZES.box
    const spot = side === 'bottom' ? { x: rect.x, y: rect.y + rect.h + h } : { x: side === 'right' ? rect.x + rect.w + GAP : rect.x - GAP - w, y: rect.y }
    if (spot.x < 0) return null
    while (!this.#free('box', spot)) if (side === 'bottom') spot.x += w + GAP; else spot.y += h + 1
    return spot
  }

  #spotBelow(group: Rect): GridPoint {
    const spot = { x: group.x, y: group.y + group.h + 1 }
    while (!this.#clear({ ...spot, w: group.w, h: group.h })) spot.y++
    return spot
  }

  #freeSpot(kind: Kind): GridPoint {
    const chosen = this.#state.target && 'group' in this.#state.target ? this.#layout.groups[this.#state.target.group] : undefined
    if (chosen) {
      const edge = chosen.x + chosen.w + GAP
      const beside = { x: kind === 'post-it' ? Math.ceil(edge / 4) * 4 : edge, y: chosen.y }
      if (this.#free(kind, beside)) return beside
    }
    const spot = { x: 0, y: this.#layout.rows ? this.#layout.rows + 1 : 0 }
    while (!this.#free(kind, spot)) spot.y++
    return spot
  }

  #latest(): { source: string; layout: Diagram } {
    const target = this.#state.renaming, name = this.#rename.value.trim()
    if (this.#rename.hidden || !target || !name || name === this.#nameOf(target)) return { source: this.#source, layout: this.#layout }
    const source = renameTarget(this.#source, this.#layout, target, name)
    return { source, layout: layoutDiagram(source) }
  }

  #named(source: string, name: string): DiagramTarget | null {
    const group = layoutDiagram(source).groups.findIndex(each => (each.kind === 'box' ? each.boxes[0]?.text : each.name) === name)
    return group >= 0 ? { group } : null
  }

  #addGroup(kind: Kind, at = this.#freeSpot(kind)) {
    if (!this.#editable()) return
    this.#activate()
    const { source, layout } = this.#latest()
    const name = freeName(layout, word(kind === 'box' ? 'Item' : kind === 'stack' ? 'Group' : 'Note'))
    const next = addGroup(source, layout, kind, name, at.x, at.y, kind === 'stack' ? [freeName(layout, word('Item'))] : [])
    const target = this.#named(next, name)
    this.#commit(next, { target, renaming: target }, word('Added {name}', { name }))
  }

  #addJoined(from: DiagramTarget, at: GridPoint, op: '--' | '->' = '->') {
    if (!this.#editable()) return
    const { source, layout } = this.#latest()
    const start = referenceOf(layout, from)
    if (!start) return
    const name = freeName(layout, word('Item'))
    const next = addJoin(addGroup(source, layout, 'box', name, at.x, at.y), start, name, op)
    const target = this.#named(next, name)
    this.#commit(next, { target, renaming: target }, word('Added {name}', { name }))
  }

  #grow(side: Side) {
    const target = this.#state.target
    const rect = target && this.#rectOf(target)
    const spot = rect && this.#spotBeside(rect, side)
    if (target && spot) this.#addJoined(target, spot)
  }

  #preview(side: Side) {
    const target = this.#state.target
    const rect = target && this.#rectOf(target)
    const spot = rect && this.#spotBeside(rect, side)
    if (!this.#carrying) this.#place(this.#ghost, spot ? { ...spot, ...SIZES.box } : null)
  }

  #addRow() {
    const target = this.#state.target
    if (!target || !('group' in target) || this.#layout.groups[target.group]?.kind !== 'stack') return
    const { source, layout } = this.#latest()
    const name = freeName(layout, word('Item'))
    const box = target.box === undefined ? layout.groups[target.group].boxes.length : target.box + 1
    const next = { group: target.group, box }
    this.#commit(addRow(source, layout, target.group, box, name), { target: next, renaming: next }, word('Added {name}', { name }))
  }

  #duplicate() {
    const target = this.#state.target
    if (!target || !('group' in target)) return
    const { source, layout } = this.#latest()
    const group = layout.groups[target.group]
    if (!group) return
    const said = this.#written(group) ? (group.kind === 'box' ? group.boxes[0]?.text : group.name) ?? '' : undefined
    const name = said === undefined ? undefined : freeName(layout, said.replace(/ \d+$/, ''))
    const below = this.#spotBelow(group)
    const next = duplicateGroup(source, layout, target.group, below.x, below.y, name)
    this.#commit(next, { target: { group: target.group + 1 } }, word('Added {name}', { name: name ?? word(KIND_NAMES[group.kind]) }))
  }

  #squaresAt(event: MouseEvent): GridPoint {
    const box = this.#paper.getBoundingClientRect(), unit = this.#unit()
    return { x: (event.clientX - box.left + this.#paper.scrollLeft) / unit, y: (event.clientY - box.top) / unit }
  }

  #hover(event: PointerEvent) {
    if (this.#grid?.isDragging() || !this.#editable()) return
    const at = this.#squaresAt(event)
    const hit = this.#hit(at.x, at.y)
    this.toggleAttribute('data-over', !!hit && 'group' in hit)
  }

  #doubleClick(event: MouseEvent) {
    if (!this.#editable()) return
    event.preventDefault()
    const at = this.#squaresAt(event)
    const hit = this.#hit(at.x, at.y)
    if (hit && !('join' in hit)) { this.#startRename(hit); return }
    if (!hit) this.#addGroup('box', { x: Math.floor(at.x), y: Math.floor(at.y) })
  }

  #nameOf(target: DiagramTarget): string | undefined {
    if ('join' in target) return undefined
    const group: DiagramGroup | undefined = this.#layout.groups[target.group]
    if (!group) return undefined
    if (target.box !== undefined && group.kind === 'stack') return group.boxes[target.box]?.text
    return group.kind === 'box' ? group.boxes[0]?.text : group.name
  }

  #startRename(target: DiagramTarget) {
    const rect = this.#nameRect(target)
    const name = this.#nameOf(target)
    const group = 'group' in target ? this.#layout.groups[target.group] : undefined
    if (!rect || name === undefined || !group || group.kind === 'month' || group.kind === 'grid' || group.kind === 'chart') { this.#state.renaming = null; return }
    this.#state.renaming = target
    this.#state.target = target
    this.#place(this.#rename, rect)
    this.#dress(rect)
    this.#rename.value = name
    this.#drawTools()
    this.#drawChoice()
    this.#rename.focus({ preventScroll: true })
    this.#rename.select()
  }

  #dress(rect: Rect) {
    const field = this.#rename
    for (const property of ['background-color', 'color', 'border-radius']) field.style.removeProperty(property)
    const unit = this.#unit(), paper = this.#paper.getBoundingClientRect()
    const x = paper.left + (rect.x + 0.5) * unit, y = paper.top + (rect.y + 0.5) * unit
    const under = [...(this.#drawing?.shadowRoot?.querySelectorAll<HTMLElement>('.box, .post-it') ?? [])].reverse().find(node => { const box = node.getBoundingClientRect(); return x >= box.left && x < box.right && y >= box.top && y < box.bottom })
    if (!under) return
    const style = getComputedStyle(under)
    field.style.backgroundColor = style.backgroundColor
    field.style.color = style.color
    if (under.matches('.box')) field.style.borderRadius = style.borderRadius
  }

  #finishRename(keep: boolean) {
    const target = this.#state.renaming
    const value = this.#rename.value
    this.#rename.hidden = true
    this.#state.renaming = null
    if (!target) return
    if (keep && value.trim() && value.trim() !== this.#nameOf(target)) this.#commit(renameTarget(this.#source, this.#layout, target, value), { target, renaming: null }, word('Named {name}', { name: value.trim() }))
    else this.focus({ preventScroll: true })
  }

  #colour(color: DiagramColor | null) {
    const target = this.#state.target
    const { source, layout } = this.#latest()
    if (target) this.#commit(colorTarget(source, layout, target, color), { target }, word(color ? COLOR_NAMES[color] : 'No colour'))
  }

  #wrap() {
    const wraps = !diagramWraps(this.#open)
    this.#commit(this.#latest().source, {}, word(wraps ? 'Fits the width' : 'Keeps its layout'), diagramFenceWrapped(this.#open, wraps))
  }

  #delete() {
    const target = this.#state.target
    if (target) this.#commit(deleteTarget(this.#source, this.#layout, target), { target: null }, word('Deleted {name}', { name: this.#describe(target) }))
  }

  #key(event: KeyboardEvent) {
    const from = event.composedPath()[0]
    if (from === this.#rename) {
      event.stopPropagation()
      if (event.isComposing) return
      if (event.key === 'Enter') { event.preventDefault(); if (this.#continuesGroup()) this.#addRow(); else this.#finishRename(true) }
      else if (event.key === 'Tab' && !event.shiftKey) { event.preventDefault(); this.#grow('right') }
      else if (event.key === 'Escape') { event.preventDefault(); this.#finishRename(false) }
      return
    }
    const mod = isMac ? event.metaKey : event.ctrlKey
    if (mod && /^[zy]$/i.test(event.key)) return
    event.stopPropagation()
    if (from !== this || !this.#editable() || event.isComposing) return
    const target = this.#state.target
    const group = target && 'group' in target ? this.#layout.groups[target.group] : undefined
    const key = event.key.toLowerCase()
    if (event.key === 'Escape') {
      event.preventDefault()
      if (target) this.#choose(null)
      else this.#leave(true)
      return
    }
    if (event.key === 'Tab' && !mod && !event.altKey) {
      const things = this.#things()
      const at = target ? things.findIndex(thing => same(thing, target)) : -1
      const next = at < 0 ? (event.shiftKey ? things.length - 1 : 0) : at + (event.shiftKey ? -1 : 1)
      if (next < 0 || next >= things.length) return
      event.preventDefault()
      this.#choose(things[next])
      return
    }
    if ((event.key === 'Backspace' || event.key === 'Delete') && target) { event.preventDefault(); this.#delete(); return }
    if ((event.key === 'Enter' || event.key === 'F2') && target && !('join' in target)) { event.preventDefault(); this.#startRename(target); return }
    if (mod && target && 'group' in target && ARROWS[event.key]) { event.preventDefault(); this.#grow(ARROWS[event.key]!); return }
    if (mod && key === 'd' && target && 'group' in target) { event.preventDefault(); this.#duplicate(); return }
    if ((event.key === 'ContextMenu' || (event.key === 'F10' && event.shiftKey)) && tools.here()) {
      event.preventDefault()
      const from = target ? this.#around : this.#add
      this.#openMenu(from.getBoundingClientRect(), target ? this.#commands(target) : this.#adding())
      return
    }
    const step = ({ ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] } as Record<string, [number, number] | undefined>)[event.key]
    if (step && !mod) {
      event.preventDefault()
      if (!target) { this.#leave(step[0] + step[1] > 0); return }
      if (!group || !('group' in target)) return
      if (event.altKey) {
        const by = (group.kind === 'post-it' ? step[0] + step[1] : step[0]) * 4
        if (by) this.#commit(resizeGroup(this.#source, this.#layout, target.group, group.w + by), { target: { group: target.group } }, word('Sized {name}', { name: this.#nameOf(target) ?? '' }).trim())
        return
      }
      const by = event.shiftKey ? 4 : 1
      this.#commit(moveGroup(this.#source, this.#layout, target.group, Math.max(0, group.x + step[0] * by), Math.max(0, group.y + step[1] * by)), { target: { group: target.group } }, word('Moved {name}', { name: this.#nameOf(target) ?? '' }).trim())
      return
    }
    if (mod || event.altKey) return
    const kind = ({ i: 'box', g: 'stack', n: 'post-it' } as Record<string, Kind | undefined>)[key]
    if (kind) { event.preventDefault(); this.#addGroup(kind); return }
    if ((key === 'l' || key === 'a') && target) {
      event.preventDefault()
      const op = key === 'l' ? '--' : '->'
      if ('join' in target) this.#kind(op)
      else if (referenceOf(this.#layout, target)) this.#grid?.keyboard({ surface: this.#paper, from: this.#middleOf(target), gesture: this.#joining(target, op) })
    }
  }

  #continuesGroup(): boolean {
    const target = this.#state.renaming, name = this.#rename.value.trim()
    if (!target || !('group' in target) || target.box === undefined || !name || name === this.#nameOf(target)) return false
    return this.#layout.groups[target.group]?.kind === 'stack'
  }
}

export function defineAaDiagramBoard(): string {
  const name = 'aa-diagram-board'
  if (typeof customElements !== 'undefined' && !customElements.get(name)) customElements.define(name, AaDiagramBoardElement)
  return name
}

declare global {
  interface HTMLElementTagNameMap {
    'aa-diagram-board': AaDiagramBoardElement
  }
}
