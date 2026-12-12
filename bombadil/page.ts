import { createEditor, createWriter, imageAtom, memoryCommentStore, parseBlocks, serialize, tableRows, type Atom, type Editor, type EditorOptions } from '../src/index'
import { diagramAtom } from '../src/diagram'
import { SAMPLE } from '../playground-sample'
import { EXAMPLES } from '../website/src/lib/examples/index'

type Problem = { kind: string; detail: string; value: string }

const DOCUMENTS: Record<string, string> = {
  sample: SAMPLE,
  empty: '',
  table: '# Table\n\nBefore the table.\n\n| **Name** | **Role** |\n| --- | --- |\n| Ada | Writer |\n| Bo | Editor |\n\nAfter the table.',
  lists: '- one\n- two\n  - nested\n- [ ] todo\n- [x] done\n\n1. first\n2. second\n\nA paragraph.',
  marks: 'Plain **bold** *italic* ~~strike~~ <u>under</u> `code` ==mark== [link](https://example.com) <span color="red">red</span> end.',
}

const params = new URLSearchParams(location.search)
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
const prompt: EditorOptions['prompt'] = async said => { await new Promise(done => setTimeout(done, 200)); return { insert: 'An answer to ' + said.slice(0, 40) + '.' } }
const correct: EditorOptions['correct'] = async text => text

function note(kind: string, detail: string, value = '') {
  if (problems.length >= 30 || problems.some(problem => problem.kind === kind && problem.detail === detail)) return
  problems.push({ kind, detail: detail.slice(0, 400), value: value.slice(0, 600) })
}

const solid = (root: Element) => [...root.querySelectorAll<HTMLElement>(':scope > .aa-block')].filter(block => !(block.dataset.kind === 'paragraph' && !block.textContent))
const shown = (elements: HTMLElement[]) => elements.map(block => block.innerText.replaceAll(ZERO_WIDTH, '').trimEnd())
const loose = (markdown: string) => markdown.replace(/^\n+|\n+$/g, '').replace(/\n{3,}/g, '\n\n')

function check() {
  const value = editor.value
  const blocks = parseBlocks(value)
  const again = serialize(blocks)
  if (loose(again) !== loose(value)) note('roundtrip', 'serialize(parseBlocks(value)) differs', JSON.stringify({ value, again }))
  const elements = solid(editor.element)
  const written = blocks.filter(block => !(block.kind === 'paragraph' && !block.source.trim()))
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
  const holding = document.getSelection()?.anchorNode ?? null
  live.forEach((text, index) => {
    if (fresh[index] === undefined || text === fresh[index]) return
    if (elements[index]?.contains(document.activeElement) || (holding && elements[index]?.contains(holding)) || blocks[index]?.kind === 'tabs') return
    note('drawn_as_read', 'block ' + index + ' shows something else than the same Markdown drawn afresh', JSON.stringify({ live: text, fresh: fresh[index], source: blocks[index]?.source }))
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

function mount(value: string, into: HTMLElement, live: boolean): Editor {
  into.replaceChildren()
  const options: EditorOptions = {
    partials: true, value, atoms, toolbar: example?.toolbar ?? true, readOnly: example?.readOnly, placeholder: example?.placeholder,
    drawEquation: (element, tex) => { element.textContent = tex },
    ...(example?.ai || params.has('ai') ? { prompt, correct } : { correcting: false }),
  }
  if (!live) return createEditor(into, { ...options, toolbar: false, menus: false, correcting: false, prompt: undefined, correct: undefined })
  if (example?.comments) {
    const now = Date.now()
    const store = memoryCommentStore({ me, people, delay: 50, threads: example.comments.map((thread, index) => {
      const from = value.indexOf(thread.quote), at = now - (index + 2) * 3_600_000
      return { id: 't' + index, from, to: from + thread.quote.length, quote: thread.quote, createdAt: at, updatedAt: at,
        comments: [{ id: 'c' + index, author: people[1], body: thread.body, createdAt: at }], ...(thread.resolved ? { resolvedAt: at, resolvedBy: me } : {}) }
    }) })
    const panel = document.querySelector<HTMLElement>('#comments')!
    if (example.commentsPanel) { panel.hidden = false; store.panel = panel }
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
const copy = mount(initial, copyHost, false)
const fit = () => { copyHost.style.width = host.getBoundingClientRect().width + 'px' }
fit()
new ResizeObserver(fit).observe(host)
document.addEventListener('selectionchange', schedule)
setInterval(() => { try { layout() } catch (error) { note('layout_threw', String(error)) } }, 400)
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
  changes: 0,
  check,
  reset(markdown = initial) { editor.destroy(); editor = mount(markdown, host, true); problems.length = 0 },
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
