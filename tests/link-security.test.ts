import { afterEach, describe, expect, it } from 'vite-plus/test'
import { createEditor } from '../src/editor'

const editors: ReturnType<typeof createEditor>[] = []
afterEach(() => { for (const editor of editors.splice(0)) editor.destroy(); document.body.replaceChildren() })
function render(source: string) {
  const host = document.createElement('div')
  document.body.append(host)
  const editor = createEditor(host, { value: source, readOnly: true })
  editors.push(editor)
  return { host, editor }
}
describe('untrusted Markdown destinations', () => {
  it.each(['javascript:alert(1)', 'JaVaScRiPt:alert(1)', 'java\tscript:alert(1)', 'data:text/html,hello', 'vbscript:msgbox(1)', 'file:///etc/passwd'])('does not turn %s into a navigable link', href => {
    const source = `[Open](<${href}>)`
    const { host, editor } = render(source)
    expect(host.querySelector('a[href]')).toBeNull()
    expect(host.textContent).toContain('Open')
    expect(editor.value).toBe(source)
  })
  it.each(['https://example.invalid/path', 'http://example.invalid', 'mailto:person@example.invalid', 'tel:+81000000000', '#section', '/api/files/a', '../page'])('retains supported destination %s', href => {
    const { host } = render(`[Open](${href})`)
    expect(host.querySelector('a')?.getAttribute('href')).toBe(href)
  })
})
