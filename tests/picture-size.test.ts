import { describe, expect, it } from 'vite-plus/test'
import { createEditor } from '../src/editor'
import { oneStep } from '../src/history'
import { blockRuns, parseBlocks, readPicture, writePicture } from '../src/markdown'

describe('a picture\'s width', () => {
  it('is written in squares as the picture\'s title, and read back', () => {
    expect(writePicture('A lake', 'lake.jpg', 12)).toBe('![A lake](lake.jpg "w12")')
    expect(writePicture('A lake', 'lake.jpg', null)).toBe('![A lake](lake.jpg)')
    expect(readPicture('![A lake](lake.jpg "w12")')).toEqual({ alt: 'A lake', src: 'lake.jpg', width: 12 })
    expect(readPicture('![A lake](lake.jpg)')).toEqual({ alt: 'A lake', src: 'lake.jpg', width: null })
    // One picture, drawn whole, with or without a width.
    expect(blockRuns(parseBlocks('![A lake](lake.jpg "w12")')[0]).filter(run => run.kind === 'atom').map(run => run.atom)).toEqual(['image'])
  })

  it('is drawn in squares, and a new one handed back from the grip is one step to undo', () => {
    const host = document.createElement('div')
    document.body.append(host)
    const editor = createEditor(host, { value: 'Above\n\n![A lake](lake.jpg)' })
    const atom = host.querySelector<HTMLElement>('.aa-atom[data-atom="image"]')!
    expect(atom.hasAttribute('data-width')).toBe(false)
    expect(atom.querySelector('.aa-picture-grip')).not.toBeNull()
    atom.dispatchEvent(new CustomEvent('aa-atom-source', { bubbles: true, detail: { source: '![A lake](lake.jpg "w8")' } }))
    expect(editor.value).toBe('Above\n\n![A lake](lake.jpg "w8")')
    const sized = host.querySelector<HTMLElement>('.aa-atom[data-atom="image"]')!
    expect(sized.dataset.width).toBe('8')
    expect(sized.style.getPropertyValue('--aa-picture-width')).toBe('8')
    editor.undo()
    expect(editor.value).toBe('Above\n\n![A lake](lake.jpg)')
    editor.destroy()
    host.remove()
  })

  it('with Shift held over the grip, names the pictures of a like width in its row, not one far wider', () => {
    const host = document.createElement('div')
    document.body.append(host)
    const editor = createEditor(host, { value: '![a](a.jpg "w12") ![b](b.jpg "w11") ![c](c.jpg "w16")' })
    const [a, b, c] = Array.from(host.querySelectorAll<HTMLElement>('.aa-atom[data-atom="image"]'))
    const grip = a.querySelector('.aa-picture-grip')!
    grip.dispatchEvent(new MouseEvent('pointerenter', { shiftKey: true }))
    expect([b.hasAttribute('data-linked'), c.hasAttribute('data-linked')]).toEqual([true, false])
    grip.dispatchEvent(new MouseEvent('pointerleave'))
    expect(b.hasAttribute('data-linked')).toBe(false)
    editor.destroy()
    host.remove()
  })

  it('sized together, is one step to undo, on the page and across columns', () => {
    const host = document.createElement('div')
    document.body.append(host)
    const row = '![a](a.jpg "w12") ![b](b.jpg "w12")'
    const columns = '<columns>\n<column>\n![c](c.jpg "w12")\n</column>\n<column>\n![d](d.jpg "w12")\n</column>\n</columns>'
    const editor = createEditor(host, { value: `Above\n\n${row}\n\n${columns}` })
    const pictures = () => Array.from(host.querySelectorAll<HTMLElement>('.aa-atom[data-atom="image"]'))
    const size = (picture: HTMLElement, width: number) => { const name = picture.dataset.source!.match(/!\[(\w)\]/)![1]; picture.dispatchEvent(new CustomEvent('aa-atom-source', { bubbles: true, detail: { source: `![${name}](${name}.jpg "w${width}")` } })) }
    const [a, b] = pictures()
    oneStep(() => { size(a, 8); size(b, 8) })
    expect(editor.value).toContain('![a](a.jpg "w8") ![b](b.jpg "w8")')
    const [, , c, d] = pictures()
    oneStep(() => { size(c, 9); size(d, 9) })
    expect(editor.value).toContain('![c](c.jpg "w9")')
    expect(editor.value).toContain('![d](d.jpg "w9")')
    editor.undo()
    expect(editor.value).toBe(`Above\n\n![a](a.jpg "w8") ![b](b.jpg "w8")\n\n${columns}`)
    editor.undo()
    expect(editor.value).toBe(`Above\n\n${row}\n\n${columns}`)
    editor.destroy()
    host.remove()
  })
})
