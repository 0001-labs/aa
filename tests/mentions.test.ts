import { afterEach, describe, expect, it } from 'vite-plus/test'
import { createEditor, type Editor } from '../src/editor'
import { createMentionMenu, rankMentions, type MentionChoice } from '../src/mentions'

const people: MentionChoice[] = [
  { kind: 'person', label: 'Joachim', text: '@Joachim ', keywords: ['jaspankado'] },
  { kind: 'person', label: 'Steven', text: '@Steven ' },
]
const tickets: MentionChoice[] = [
  { kind: 'tag', label: 'PAN-006', detail: 'Oktober vedligehold', text: '[@PAN-006](#6) ' },
  { kind: 'tag', label: 'TT-093', detail: 'Thailand Tours MCP integration med chatGPT', text: '[@TT-093](#93) ' },
  { kind: 'tag', label: 'TT-113', detail: 'Thailand Tours værktøj til hoteller', text: '[@TT-113](#113) ' },
  { kind: 'tag', label: 'TE-018', detail: 'Sat live: tekstiltryk', text: '[@TE-018](#18) ' },
  { kind: 'tag', label: 'NP-022', detail: 'Steven tester upload', text: '[@NP-022](#22) ' },
]
const choices = [...people, ...tickets]
const labels = (query: string, limit?: number) => rankMentions(choices, query, limit).map(choice => choice.label)

describe('ranking mention choices', () => {
  it('keeps the given order with nothing typed, within the limit', () => {
    expect(labels('')).toEqual(choices.map(choice => choice.label))
    expect(labels('', 3)).toEqual(['Joachim', 'Steven', 'PAN-006'])
  })
  it('matches a ticket tag from its start, without its hyphen or by its number', () => {
    expect(labels('tt-1')).toEqual(['TT-113'])
    expect(labels('tt')).toEqual(['TT-093', 'TT-113'])
    expect(labels('tt093')).toEqual(['TT-093'])
    expect(labels('093')).toEqual(['TT-093'])
    expect(labels('93')).toEqual(['TT-093'])
    expect(labels('PAN-006')).toEqual(['PAN-006'])
  })
  it('matches people by name or alias, and tickets by the words of their title', () => {
    expect(labels('jo')).toEqual(['Joachim'])
    expect(labels('jasp')).toEqual(['Joachim'])
    expect(labels('mcp')).toEqual(['TT-093'])
    expect(labels('VÆRK')).toEqual(['TT-113'])
    expect(labels('hotel')).toEqual(['TT-113'])
    expect(labels('egrati')).toEqual(['TT-093'])
    expect(labels('zzz')).toEqual([])
  })
  it('puts the best match first: a name before a title that mentions it', () => {
    expect(labels('steven')).toEqual(['Steven', 'NP-022'])
    expect(labels('t').slice(0, 3)).toEqual(['TT-093', 'TT-113', 'TE-018'])
  })
})

let editor: Editor, host: HTMLElement, stop: () => void
const cleanups: (() => void)[] = []
function setup(value: string, list: readonly MentionChoice[] = choices) {
  host = document.createElement('div'); document.body.append(host)
  editor = createEditor(host, { value })
  stop = createMentionMenu(editor, () => list, { label: 'Mention' })
  const [made, holder, ended] = [editor, host, stop]
  cleanups.push(() => { ended(); made.destroy(); holder.remove() })
  editor.selectRange(value.length); host.dispatchEvent(new Event('aa-change'))
  return document.querySelector<HTMLElement>('.aa-mentions')!
}
const type = (text: string) => { const at = editor.selection()!.end; editor.replace(at, at, text); editor.selectRange(at + text.length); host.dispatchEvent(new Event('aa-change')) }
const press = (key: string, init: KeyboardEventInit = {}) => {
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init })
  host.firstElementChild!.dispatchEvent(event)
  return event
}
const current = (menu: HTMLElement) => menu.querySelector('[aria-selected="true"]')?.querySelector('.aa-mention-label')?.textContent
afterEach(() => { for (const cleanup of cleanups.splice(0)) cleanup() })

describe('the mention menu', () => {
  it('opens at @ with people and tickets, and closes once the query has a space', () => {
    const menu = setup('Hi @')
    expect(menu.hidden).toBe(false)
    expect(menu.getAttribute('role')).toBe('listbox')
    expect(menu.querySelectorAll('[role="option"]')).toHaveLength(choices.length)
    expect(current(menu)).toBe('Joachim')
    type('tt-0')
    expect([...menu.querySelectorAll('.aa-mention-label')].map(label => label.textContent)).toEqual(['TT-093'])
    type(' ')
    expect(menu.hidden).toBe(true)
  })
  it('moves the highlight with Up and Down, wrapping, and chooses with Enter', () => {
    const menu = setup('Hi @')
    expect(press('ArrowDown').defaultPrevented).toBe(true)
    expect(current(menu)).toBe('Steven')
    expect(host.firstElementChild!.getAttribute('aria-activedescendant')).toBe(menu.querySelector('[aria-selected="true"]')!.id)
    press('ArrowUp'); press('ArrowUp')
    expect(current(menu)).toBe('NP-022')
    press('ArrowDown'); press('ArrowDown'); press('ArrowDown')
    expect(current(menu)).toBe('PAN-006')
    expect(press('Enter').defaultPrevented).toBe(true)
    expect(editor.value).toBe('Hi [@PAN-006](#6) ')
    expect(editor.selection()).toEqual({ start: 18, end: 18 })
    expect(menu.hidden).toBe(true)
  })
  it('chooses with Tab and starts at the best match after more is typed', () => {
    const menu = setup('Hi @')
    press('ArrowDown'); type('mc')
    expect(current(menu)).toBe('TT-093')
    expect(press('Tab').defaultPrevented).toBe(true)
    expect(editor.value).toBe('Hi [@TT-093](#93) ')
  })
  it('closes with Escape without changing the text, and opens again as typing goes on', () => {
    const menu = setup('Hi @')
    expect(press('Escape').defaultPrevented).toBe(true)
    expect(menu.hidden).toBe(true)
    expect(editor.value).toBe('Hi @')
    host.dispatchEvent(new Event('aa-selectionchange'))
    expect(menu.hidden).toBe(true)
    type('s')
    expect(menu.hidden).toBe(false)
    expect(current(menu)).toBe('Steven')
  })
  it('leaves keys alone while closed or composing', () => {
    const menu = setup('Hi there')
    expect(menu.hidden).toBe(true)
    expect(press('ArrowDown').defaultPrevented).toBe(false)
    setup('Hi @')
    expect(press('Enter', { isComposing: true }).defaultPrevented).toBe(false)
  })
  it('follows the pointer and chooses on click, keeping the caret in the text', () => {
    const menu = setup('Hi @')
    const rows = menu.querySelectorAll<HTMLElement>('[role="option"]')
    rows[1].dispatchEvent(new Event('pointermove', { bubbles: true }))
    expect(current(menu)).toBe('Steven')
    const down = new Event('pointerdown', { bubbles: true, cancelable: true })
    rows[3].dispatchEvent(down)
    expect(down.defaultPrevented).toBe(true)
    rows[3].click()
    expect(editor.value).toBe('Hi [@TT-093](#93) ')
  })
  it('draws a ticket as its tag then its title, and a person with an avatar', () => {
    const menu = setup('Hi @')
    const ticket = menu.querySelector<HTMLElement>('[data-kind="tag"]')!
    expect(ticket.querySelector('.aa-mention-label')!.textContent).toBe('PAN-006')
    expect(ticket.querySelector('.aa-mention-detail')!.textContent).toBe('Oktober vedligehold')
    expect(ticket.getAttribute('aria-label')).toBe('PAN-006, Oktober vedligehold')
    const person = menu.querySelector<HTMLElement>('[data-kind="person"]')!
    expect(person.querySelector('.aa-avatar')!.textContent).toBe('J')
    expect(person.querySelector('.aa-mention-detail')).toBeNull()
  })
  it('stays closed in code, read-only writing and with nothing to offer', () => {
    expect(setup('```\n@').hidden).toBe(true)
    expect(setup('Hi @', []).hidden).toBe(true)
    editor.readOnly = true; host.dispatchEvent(new Event('aa-change'))
    expect(document.querySelectorAll<HTMLElement>('.aa-mentions')[1].hidden).toBe(true)
  })
  it('removes its menu when stopped', () => {
    setup('Hi @'); stop()
    expect(document.querySelector('.aa-mentions')).toBeNull()
  })
})
