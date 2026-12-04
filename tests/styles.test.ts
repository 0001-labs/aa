import { afterEach, describe, expect, it } from 'vite-plus/test'
import { createEditor } from '../src/editor'
import { createPlainEditor } from '../src/plain'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const sheets = (root: ParentNode) => root.querySelectorAll('style[data-aa-styles]')

describe('Aa brings its own styles', () => {
  afterEach(() => { for (const style of document.querySelectorAll('style[data-aa-styles]')) style.remove(); document.body.replaceChildren() })

  it('puts aa.css first in the head before the first editor draws, once however many editors there are', () => {
    const product = document.createElement('style')
    product.textContent = '.aa-block { color: red }'
    document.head.append(product)
    const first = document.createElement('div'), second = document.createElement('div')
    document.body.append(first, second)
    const one = createEditor(first, { value: '## Decision\n\nEdits are **immediate**.', readOnly: true })
    const two = createPlainEditor(second, { value: 'Words' })
    expect(sheets(document.head)).toHaveLength(1)
    const style = sheets(document.head)[0]
    expect(document.head.firstElementChild).toBe(style)
    expect(style.textContent).toContain('.aa-syntax')
    expect(style.textContent).toContain('Aa Mono')
    expect(style.textContent).not.toContain('@import')
    expect(style.textContent).toContain('.ds-context--bar')
    one.destroy(); two.destroy(); product.remove()
  })

  it('draws an editor in a shadow root inside that root', () => {
    const outer = document.createElement('div')
    document.body.append(outer)
    const shadow = outer.attachShadow({ mode: 'open' })
    const host = document.createElement('div')
    shadow.append(host)
    const editor = createEditor(host, { value: 'Words' })
    expect(sheets(shadow)).toHaveLength(1)
    expect(sheets(document.head)).toHaveLength(0)
    editor.destroy()
  })

  it('draws an editor in another document (a frame) in that document', () => {
    const other = document.implementation.createHTMLDocument('frame')
    const host = other.createElement('div')
    other.body.append(host)
    const editor = createPlainEditor(host, { value: 'Words' })
    expect(sheets(other.head)).toHaveLength(1)
    expect(sheets(document.head)).toHaveLength(0)
    editor.destroy()
  })
})

describe('a page that imports aa.css itself', () => {
  it('keeps its own sheet and gets no second copy', () => {
    const imported = document.createElement('style')
    imported.textContent = ':root { --aa-sheet: 1; }'
    document.head.append(imported)
    const host = document.createElement('div')
    document.body.append(host)
    const editor = createEditor(host, { value: 'Words' })
    expect(sheets(document.head)).toHaveLength(0)
    editor.destroy(); imported.remove(); host.remove()
  })
})

describe('a read-only editor', () => {
  it('leaves no element it marks uneditable editable through aa.css, so a selection can cross blocks', () => {
    const css = readFileSync(join(process.cwd(), 'src/aa.css'), 'utf8')
    const editable = Array.from(css.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{[^}]*-webkit-user-modify:\s*read-write[^}]*\}/g), match => match[1].trim())
    expect(editable.length).toBeGreaterThan(0)
    const host = document.createElement('div')
    document.body.append(host)
    const editor = createEditor(host, { value: 'Hej @Joachim\n\nWords to select.\n\n| a | b |\n| --- | --- |\n| 1 | 2 |\n\n![Picture](https://example.com/a.png)', readOnly: true })
    const uneditable = Array.from(host.querySelectorAll<HTMLElement>('[contenteditable="false"]'))
    expect(uneditable.length).toBeGreaterThan(3)
    for (const element of uneditable) for (const selector of editable) expect(element.matches(selector), `${element.className} matches ${selector}`).toBe(false)
    editor.destroy(); host.remove()
  })
})

describe('a field whose words are drawn behind it', () => {
  it('hides its own words with the fill alone, since a caret left to currentColor vanishes with color: transparent', () => {
    const css = readFileSync(join(process.cwd(), 'src/aa.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
    const hidden = Array.from(css.matchAll(/([^{}]+)\{([^{}]*)\}/g)).filter(([, selector, body]) => !selector.includes('::selection') && /(^|[;\s])color:\s*transparent/.test(body))
    expect(hidden.length).toBeGreaterThan(0)
    for (const [, selector, body] of hidden) expect(body, selector.trim()).toMatch(/caret-color:\s*transparent/)
    const mentions = Array.from(css.matchAll(/([^{}]+)\{([^{}]*)\}/g)).find(([selector]) => selector.includes('textarea[data-mentions]:not('))!
    expect(mentions[2]).toMatch(/-webkit-text-fill-color:\s*transparent/)
    expect(mentions[2]).not.toMatch(/caret-color/)
  })
})
