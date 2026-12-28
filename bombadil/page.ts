import { atomPattern, createEditor, createFieldMentions, createWriter, imageAtom, memoryCommentStore, rankMentions, type MentionChoice, type MentionField, type Mentions, parseBlocks, serialize, tableRows, type Atom, type Editor, type EditorOptions } from '../src/index'
import { diagramAtom } from '../src/diagram'
import { SAMPLE } from '../playground-sample'
import { EXAMPLES } from '../website/src/lib/examples/index'
import { da } from '../src/translations/da'

type Problem = { kind: string; detail: string; value: string }

const DOCUMENTS: Record<string, string> = {
  sample: SAMPLE,
  empty: '',
  table: '# Table\n\nBefore the table.\n\n| **Name** | **Role** |\n| --- | --- |\n| Ada | Writer |\n| Bo | Editor |\n\nAfter the table.',
  lists: '- one\n- two\n  - nested\n- [ ] todo\n- [x] done\n\n1. first\n2. second\n\nA paragraph.',
  nested: 'Page\n\n<columns>\n<column>\nLeft\n\n- one\n- two\n</column>\n<column>\n| a | b |\n| --- | --- |\n| c | d |\n</column>\n</columns>\n\n<tabs>\n<tab name="A">\nFirst\n</tab>\n<tab name="B">\nSecond **bold**\n</tab>\n</tabs>\n\nAfter',
  pictures: '![One](data:image/svg+xml,%3Csvg%20xmlns=%22http://www.w3.org/2000/svg%22%20width=%22333%22%20height=%22217%22/%3E)\n\n<columns>\n<column>\n![Two](data:image/svg+xml,%3Csvg%20xmlns=%22http://www.w3.org/2000/svg%22%20width=%22901%22%20height=%22457%22/%3E "w30")\n</column>\n<column>\n![Three](data:image/svg+xml,%3Csvg%20xmlns=%22http://www.w3.org/2000/svg%22%20width=%2237%22%20height=%2253%22/%3E)\n</column>\n</columns>\n\nAfter',
  marks: 'Plain **bold** *italic* ~~strike~~ <u>under</u> `code` ==mark== [link](https://example.com) <span color="red">red</span> end.',
}

const params = new URLSearchParams(location.search)
if (params.get('lang')) document.documentElement.lang = params.get('lang')!
const english = new Set(Object.entries(da).filter(([words, danish]) => words !== danish).map(([words]) => words))
const example = params.get('example') ? EXAMPLES[params.get('example')!] : undefined
const PICTURE = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='400' height='300'%3E%3Crect width='400' height='300' fill='%23889'/%3E%3C/svg%3E"
const local = (markdown: string) => markdown.replace(/https?:\/\/[^\s)"]+\.(?:jpe?g|png|webp|gif)/g, PICTURE)
const initial = local(example?.markdown ?? DOCUMENTS[params.get('doc') ?? 'sample'] ?? SAMPLE)
const host = document.querySelector<HTMLElement>('#editor')!
const copyHost = document.querySelector<HTMLElement>('#shadow-copy')!
const problems: Problem[] = []
const me = { id: 'you', name: 'You' }
const people = [me, { id: 'ann', name: 'Ann Lund' }, { id: 'bo', name: 'Bo Ek' }]
const ZERO_WIDTH = String.fromCharCode(0x200b)

const atoms: Atom[] = [imageAtom, diagramAtom]
const lists: Record<string, string[]> = { Groceries: ['Milk', 'Bread'], Later: [] }
const soon = <T>(answer: T) => new Promise<T>(done => setTimeout(done, 40, answer))
const mentions: Mentions = {
  label: 'Mention someone or a list',
  search: query => soon(rankMentions<MentionChoice>([
    ...people.map(person => ({ label: person.name, text: `@${person.name} `, kind: 'person' as const })),
    ...Object.entries(lists).map(([label, items]) => ({ label, text: `@[list:${label}] `, icon: 'bullet', empty: 'No items', ...(query ? {} : { children: () => soon(items.map(item => ({ label: item, text: `@[item:${item}] ` }))) }) })),
    ...(query ? Object.values(lists).flat().map(item => ({ label: item, detail: 'Groceries', text: `@[item:${item}] ` })) : []),
  ], query)),
  match: atomPattern('mention', /@\[(?:list|item):[A-Za-z]+\]/).match,
  draw(element, source) { element.textContent = source.replace(/^.*:|\]$/g, '') },
}
const correct: EditorOptions['correct'] = async text => text

function note(kind: string, detail: string, value = '') {
  detail = detail.slice(0, 400).toWellFormed()
  if (problems.length >= 30 || problems.some(problem => problem.kind === kind && problem.detail === detail)) return
  problems.push({ kind, detail, value: value.slice(0, 600).toWellFormed() })
}

const solid = (root: Element) => [...root.querySelectorAll<HTMLElement>(':scope > .aa-block')].filter(block => !(block.dataset.kind === 'paragraph' && !block.textContent))
const shown = (elements: HTMLElement[]) => elements.map(block => block.innerText.replaceAll(ZERO_WIDTH, '').trimEnd())
const loose = (markdown: string) => markdown.replace(/^\n+|\n+$/g, '').replace(/\n{3,}/g, '\n\n')

function check() {
  const value = editor.value
  const blocks = parseBlocks(value)
  const before = loose(value), after = loose(serialize(blocks))
  if (before !== after) {
    let at = 0
    while (before[at] === after[at]) at++
    const near = (text: string) => text.slice(Math.max(0, at - 64), at + 64)
    note('roundtrip', 'serialize(parseBlocks(value)) differs', JSON.stringify({ at, value: near(before), again: near(after) }))
  }
  if (!value.isWellFormed()) note('half_character', 'the Markdown holds half of a character (a lone surrogate)', JSON.stringify(value.toWellFormed()))
  const elements = solid(editor.element)
  const written = blocks.filter(block => !(block.kind === 'paragraph' && !block.source.trim()) && !/^`{3,}aa-comments/.test(block.source))
  if (elements.length !== written.length) note('blocks_drawn', written.length + ' blocks in the Markdown, ' + elements.length + ' drawn', value)
  for (const block of blocks) {
    if (block.kind !== 'table') continue
    const rows = tableRows(block.source)
    if (rows.some(row => row.length !== rows[0].length)) note('table_even', 'a table row has another number of cells', block.source)
  }
  for (const syntax of editor.element.querySelectorAll<HTMLElement>('.aa-syntax')) {
    const box = syntax.getBoundingClientRect()
    if ((box.width > 0 || box.height > 0) && syntax.textContent?.trim() && !syntax.closest('[data-kind=code]')) note('syntax_shown', 'syntax "' + syntax.textContent + '" is on the screen', syntax.parentElement?.outerHTML ?? '')
  }
  copy.value = value
  const live = shown(elements), fresh = shown(solid(copy.element))
  const chosen = document.getSelection()?.rangeCount ? document.getSelection()!.getRangeAt(0) : null
  live.forEach((text, index) => {
    if (fresh[index] === undefined || text === fresh[index]) return
    if (document.documentElement.hasAttribute('data-drag-active') || elements[index]?.contains(document.activeElement) || (chosen && elements[index] && chosen.intersectsNode(elements[index])) || written[index]?.kind === 'tabs' || written[index]?.kind === 'toc') return
    if (written[index]?.kind === 'columns' && /<column>\n\n|\n\n<\/column>/.test(written[index].source)) return
    const before = elements[index].previousElementSibling
    if (text === fresh[index].replace(/^\n/, '') && before && (!before.textContent!.trim() || before.querySelector(':scope > br[data-line]:nth-last-child(2)'))) return
    note('drawn_as_read', 'block ' + index + ' shows something else than the same Markdown drawn afresh', JSON.stringify({ live: text, fresh: fresh[index], reveal: elements[index]?.dataset.reveal, source: written[index]?.source }))
  })
}

function layout() {
  const root = document.documentElement
  if (root.scrollWidth - root.clientWidth > 1) note('sideways', 'the page scrolls sideways by ' + (root.scrollWidth - root.clientWidth) + 'px')
  const view = window.visualViewport ?? { width: innerWidth, offsetLeft: 0 }
  for (const bar of document.querySelectorAll<HTMLElement>('[role=toolbar], [role=menu], [role=listbox], [role=dialog]')) {
    const box = bar.getBoundingClientRect(), style = getComputedStyle(bar)
    if (!box.width || !box.height || style.visibility === 'hidden' || Number(style.opacity) === 0 || bar.closest('#shadow-copy')) continue
    if (box.left < view.offsetLeft - 1 || box.right > view.offsetLeft + view.width + 1) note('off_screen', (bar.getAttribute('aria-label') || bar.className || bar.getAttribute('role')) + ' reaches outside the window (' + Math.round(box.left) + '..' + Math.round(box.right) + ' of ' + Math.round(view.width) + ')')
  }
}

function pictures() {
  const half = 10 * (Number(getComputedStyle(document.documentElement).getPropertyValue('--ds-sf')) || 1)
  for (const picture of host.querySelectorAll<HTMLElement>('.aa-atom[data-atom="image"][data-fitted]:not([data-sizing]):not([data-settling])')) {
    const image = picture.querySelector('img')
    if (!image?.offsetWidth || picture.getAnimations({ subtree: true }).length) continue
    const box = image.getBoundingClientRect(), off = (size: number) => Math.abs(size / half - Math.round(size / half)) * half
    if (off(box.width) > 0.1 || off(box.height) > 0.1) note('picture_grid', 'a picture is ' + box.width.toFixed(2) + ' by ' + box.height.toFixed(2) + 'px, off the 10px grid', picture.dataset.source)
  }
}

const paint = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!
function rgba(color: string): [number, number, number, number] {
  paint.clearRect(0, 0, 1, 1)
  paint.fillStyle = '#000'
  paint.fillStyle = color
  paint.fillRect(0, 0, 1, 1)
  const [r, g, b, a] = paint.getImageData(0, 0, 1, 1).data
  return [r, g, b, a / 255]
}
const luminance = ([r, g, b]: number[]) => { const c = [r, g, b].map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4 }); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2] }
function ground(element: Element): number[] {
  for (let at: Element | null = element; at; at = at.parentElement) {
    const color = rgba(getComputedStyle(at).backgroundColor)
    if (color[3] > 0.9) return color
  }
  return rgba(getComputedStyle(document.body).backgroundColor)
}
const CONTROLS = 'button, [role=button], [role=menuitem], [role=menuitemradio], [role=tab], [role=option], [role=switch], [role=checkbox], [role=slider], [role=separator][tabindex], input, select, textarea'
const visible = (element: HTMLElement) => { const box = element.getBoundingClientRect(); const style = getComputedStyle(element); return box.width > 0 && box.height > 0 && style.visibility !== 'hidden' && Number(style.opacity) > 0 && !element.closest('#shadow-copy, [hidden], [inert]') }
const named = (element: HTMLElement) => !!(element.getAttribute('aria-label')?.trim() || element.getAttribute('aria-labelledby')?.split(/\s+/).some(id => document.getElementById(id)?.textContent?.trim()) || element.title.trim() || element.textContent?.trim() || (element as HTMLInputElement).labels?.length || element.getAttribute('placeholder')?.trim())

function access() {
  const ui = document.querySelectorAll<HTMLElement>(CONTROLS)
  for (const control of ui) {
    if (!visible(control)) continue
    if (!named(control)) note('unnamed', (control.getAttribute('role') ?? control.localName) + ' has no name', control.outerHTML.slice(0, 300))
  }
  if (document.documentElement.lang === 'da') for (const element of document.querySelectorAll<HTMLElement>('[aria-label], [title], [data-tooltip], [placeholder], ' + CONTROLS)) {
    if (element.closest('#shadow-copy, .aa-block > :not(.aa-atom)') || !visible(element)) continue
    for (const said of [element.getAttribute('aria-label'), element.title, element.dataset.tooltip, element.getAttribute('placeholder'), element.childElementCount ? null : element.textContent]) {
      if (said && english.has(said.trim())) note('untranslated', '"' + said.trim() + '" is shown in English on a Danish page', element.outerHTML.slice(0, 200))
    }
  }
  const active = document.activeElement as HTMLElement | null
  if (active && active.matches(CONTROLS) && active.matches(':focus-visible') && visible(active)) {
    const style = getComputedStyle(active)
    const drawn = (pseudo: string) => { const part = getComputedStyle(active, pseudo); return part.content !== 'none' && Number(part.opacity) > 0.5 && (part.backgroundColor !== 'rgba(0, 0, 0, 0)' || part.outlineStyle !== 'none' || part.boxShadow !== 'none') }
    if ((style.outlineStyle === 'none' || parseFloat(style.outlineWidth) === 0) && style.boxShadow === 'none' && !drawn('::after') && !drawn('::before')) note('focus_unseen', (active.getAttribute('aria-label') ?? active.textContent?.trim() ?? active.localName) + ' takes the keyboard focus with no ring', active.outerHTML.slice(0, 300))
  }
  for (const control of document.querySelectorAll<HTMLElement>('[role=toolbar] :is(button, ds-button), [role=menu] [role=menuitem], [role=listbox] [role=option], [role=tooltip], .aa-placeholder, [data-placeholder]')) {
    if (!visible(control) || !control.textContent?.trim()) continue
    const ink = rgba(getComputedStyle(control).color), paper = ground(control)
    if (ink[3] < 0.5) continue
    const [light, dark] = [luminance(ink), luminance(paper)].sort((a, b) => b - a)
    const ratio = (light + 0.05) / (dark + 0.05)
    if (ratio < 4.5) note('contrast', '"' + control.textContent.trim().slice(0, 40) + '" is ' + ratio.toFixed(2) + ':1 on its ground (' + (document.documentElement.style.colorScheme || 'light') + ')', control.outerHTML.slice(0, 200))
  }
}

type Discussion = readonly { quote: string; body: string; resolved?: boolean; replies?: readonly { body: string; suggestion?: { text: string; replaces: string } }[] }[]
let discussion: Discussion | undefined = example?.comments

function mount(value: string, into: HTMLElement, live: boolean): Editor {
  into.replaceChildren()
  const options: EditorOptions = {
    partials: true, marquee: true, mentions, value, atoms, toolbar: example?.toolbar ?? true, readOnly: example?.readOnly, placeholder: example?.placeholder,
    drawEquation: (element, tex) => { element.textContent = tex },
    ...(example?.ai || params.has('ai') ? { correct } : { correcting: false }),
  }
  if (!live) return createEditor(into, { ...options, toolbar: false, menus: false, correcting: false, correct: undefined })
  if (discussion) {
    const now = Date.now()
    const store = memoryCommentStore({ me, people, delay: 50, threads: discussion.map((thread, index) => {
      const from = value.indexOf(thread.quote), at = now - (index + 2) * 3_600_000
      return { id: 't' + index, from, to: from + thread.quote.length, quote: thread.quote, createdAt: at, updatedAt: at, ...(thread.quote ? {} : { kind: 'message' as const }),
        comments: [{ body: thread.body }, ...thread.replies ?? []].map((comment, place) => ({ id: 'c' + index + (place ? '-' + place : ''), author: people[1], createdAt: at + place, ...comment })), ...(thread.resolved ? { resolvedAt: at, resolvedBy: me } : {}) }
    }) })
    const panel = document.querySelector<HTMLElement>('#comments')!
    if (example?.commentsPanel) { panel.hidden = false; store.panel = panel } else store.anchors = ['element', 'message']
    options.comments = store
  }
  if (example?.sourceComments) options.sourceComments = { me: { id: 'Jo4712', name: 'Joachim' } }
  const changed = () => { harness.changes++; schedule() }
  if (example?.writer) return createWriter(into, { ...options, onChange: changed, drafts: { load: () => null, save: () => {}, clear: () => {} } as never, draft: 'bombadil', onSave: () => new Promise<void>(done => setTimeout(done, 100)) }).editor
  return createEditor(into, { ...options, onChange: changed })
}

let timer = 0
const schedule = () => { clearTimeout(timer); timer = window.setTimeout(() => { try { check() } catch (error) { note('check_threw', String(error)) } }, 250) }

let editor = mount(initial, host, true)
let opening = editor.value
const copy = mount(initial, copyHost, false)
const fit = () => { copyHost.style.width = host.getBoundingClientRect().width + 'px' }
fit()
new ResizeObserver(fit).observe(host)
document.addEventListener('selectionchange', schedule)
setInterval(() => { try { layout(); pictures(); access() } catch (error) { note('layout_threw', String(error)) } }, 400)
if (params.has('dark')) document.documentElement.style.colorScheme = 'dark'
const opened: string[] = []
window.open = ((url?: string | URL) => { opened.push(String(url)); return null }) as typeof window.open
document.addEventListener('click', event => {
  const link = (event.target as Element | null)?.closest?.('a[href]') as HTMLAnchorElement | null
  if (link && link.origin !== location.origin) { event.preventDefault(); opened.push(link.href) }
}, true)

const harness = {
  get editor() { return editor },
  problems,
  mentionsIn: (field: MentionField) => createFieldMentions(field, mentions),
  changes: 0,
  check() { check(); layout(); pictures(); access() },
  start: initial,
  parse: (markdown: string) => parseBlocks(markdown),
  discuss(threads: Discussion) { const value = editor.value; editor.destroy(); discussion = threads; editor = mount(value, host, true) },
  reset(markdown = initial) { discussion = example?.comments; editor.destroy(); editor = mount(markdown, host, true); opening = editor.value; problems.length = 0; harness.start = markdown },
  async undoRedoKeys(time = 450) {
    const active = document.activeElement as HTMLElement | null
    if (editor.readOnly || !active || !host.contains(active) || active.closest('.aa-tab-name, input, textarea') || active.shadowRoot?.activeElement) return
    const walk = async (shiftKey: boolean, most = Infinity) => {
      const until = performance.now() + time
      let steps = 0
      for (let still = 0; still < 4 && steps < most && performance.now() < until;) {
        const was = editor.value, at = document.activeElement
        ;(at && host.contains(at) ? at : document.body).dispatchEvent(new KeyboardEvent('keydown', { key: 'z', code: 'KeyZ', metaKey: true, shiftKey, bubbles: true, cancelable: true, composed: true }))
        await new Promise<void>(done => setTimeout(done, 5))
        const now = document.activeElement
        if (editor.value !== was && !(now && host.contains(now))) { note('undo_keys', (shiftKey ? 'redo' : 'undo') + ' takes the keyboard out of the page', JSON.stringify({ held: (at as HTMLElement).outerHTML.slice(0, 120), caret: editor.selection(), was: was.slice(0, 220), now: editor.value.slice(0, 220) })); return { steps, ended: false } }
        if (editor.value === was) still++; else { still = 0; steps++ }
      }
      return { steps, ended: performance.now() < until }
    }
    const stuck = (step: () => boolean) => { const at = document.activeElement as HTMLElement | null; return { focus: at && host.contains(at) ? at.outerHTML.slice(0, 160) : at?.localName, more: step() } }
    if (!(await walk(true)).ended) return
    const before = editor.value, undone = await walk(false), first = editor.value
    if (undone.ended && first !== opening && !example?.writer) { note('undo_keys', 'pressing undo stops short of the start', JSON.stringify({ steps: undone.steps, ...stuck(() => editor.undo()), first, start: opening })); return }
    const redone = await walk(true, undone.steps)
    if (redone.ended && editor.value !== before) note('undo_keys', 'pressing redo as often as undo does not come back', JSON.stringify({ steps: [undone.steps, redone.steps], ...stuck(() => editor.redo()), after: editor.value.slice(0, 200), before }))
  },
  undoRedoAll() {
    for (let ahead = 0; ahead < 200 && editor.redo(); ahead++);
    const before = editor.value
    let undone = 0, redone = 0
    const values = [before]
    while (undone < 200 && editor.undo()) {
      undone++
      values.push(editor.value)
      if (!editor.redo()) { note('undo_redo', 'after undo ' + undone + ' nothing can be redone', JSON.stringify({ was: values[undone - 1], now: values[undone] })); return }
      editor.undo()
    }
    while (redone < 200 && editor.redo()) redone++
    if (editor.value !== before) note('undo_redo', 'undoing ' + undone + ' and redoing ' + redone + ' steps does not come back', JSON.stringify({ before, after: editor.value }))
  },
  dark(on: boolean) { document.documentElement.style.colorScheme = on ? 'dark' : 'light' },
}
Object.assign(window, { aa: harness })
schedule()
