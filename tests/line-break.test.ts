import { afterEach, describe, expect, it } from 'vite-plus/test'
import { createEditor, type Editor } from '../src/editor'
import { parseBlocks } from '../src/markdown'

let editor: Editor | undefined, host: HTMLElement | undefined
afterEach(() => { editor?.destroy(); host?.remove(); editor = undefined; host = undefined })

/** Shift-Enter at the end of a block's words, as a person presses it. */
function breakAt(source: string): string {
  host = document.createElement('div'); document.body.append(host)
  editor = createEditor(host, { value: source })
  editor.selectRange(source.indexOf('Words') + 5)
  const target = document.activeElement ?? host.querySelector('.aa-block')!
  target.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', shiftKey: true, bubbles: true, cancelable: true }))
  return editor.value
}

describe('Shift-Enter breaks the line inside a block, written as the block writes one', () => {
  it('in a paragraph and in code, a bare break', () => {
    expect(breakAt('Words')).toBe('Words\n')
    expect(breakAt('```\nWords\n```')).toBe('```\nWords\n\n```')
  })
  it('in a quote and a callout, the quote mark, so the line stays in it', () => {
    expect(breakAt('> Words')).toBe('> Words\n> ')
    expect(breakAt('> [!💡] Title\n> Words')).toBe('> [!💡] Title\n> Words\n> ')
  })
  it('in a list item, the indent of its words', () => {
    expect(breakAt('- Words')).toBe('- Words\n  ')
    expect(breakAt('- [ ] Words')).toBe('- [ ] Words\n  ')
    expect(breakAt('1. Words')).toBe('1. Words\n   ')
  })
  it('nothing in a heading, which cannot hold one; in a table it is the way out, a paragraph below', () => {
    expect(breakAt('## Words')).toBe('## Words')
    expect(breakAt('| A | B |\n| --- | --- |\n| Words | x |')).toBe('| A | B |\n| --- | --- |\n| Words | x |\n\n')
  })
})

describe('a list item over several lines', () => {
  it('is one item: lines indented to its words go on with it, a nested item does not', () => {
    expect(parseBlocks('- One\n  two\n- Three').map(block => block.source)).toEqual(['- One\n  two', '- Three'])
    expect(parseBlocks('1. One\n   two').map(block => block.source)).toEqual(['1. One\n   two'])
    expect(parseBlocks('- One\n  - Nested').map(block => block.source)).toEqual(['- One', '  - Nested'])
  })
  it('draws its second line under its words, the indent passed over', () => {
    host = document.createElement('div'); document.body.append(host)
    editor = createEditor(host, { value: '- One\n  two' })
    const block = host.querySelector('.aa-block')!
    expect(block.querySelectorAll('br').length).toBe(1)
    expect(block.textContent?.replace(/\s+/g, ' ').trim()).toContain('two')
    expect(editor.value).toBe('- One\n  two')
  })
})
