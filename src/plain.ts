import { paintSelection } from './selection'
import { drawStyles } from './styles'

export type PlainEditorOptions = {
  value?: string
  readOnly?: boolean
  onChange?: (value: string) => void
  placeholder?: string
}

export function createPlainEditor(host: HTMLElement, options: PlainEditorOptions = {}) {
  const listening = new AbortController(), { signal } = listening
  const doc = host.ownerDocument
  drawStyles(host)
  const block = doc.createElement('div')
  block.className = 'aa-block'
  block.contentEditable = options.readOnly ? 'false' : 'plaintext-only'
  block.spellcheck = false
  block.textContent = options.value ?? host.textContent ?? ''
  host.classList.add('aa', 'aa-plain')
  host.setAttribute('role', 'textbox')
  host.setAttribute('aria-multiline', 'true')
  host.replaceChildren(block)
  if (options.placeholder) host.setAttribute('aria-label', options.placeholder)
  const value = () => block.innerText
  const empty = () => host.toggleAttribute('data-empty', !value().trim())
  if (options.placeholder) block.dataset.placeholder = options.placeholder
  empty()

  const keydown = (event: KeyboardEvent) => {
    if (event.isComposing || event.defaultPrevented) return
    const mac = /Mac|iPhone|iPad/.test(doc.defaultView?.navigator.platform ?? navigator.platform)
    if ((mac ? event.metaKey : event.ctrlKey) && !event.altKey && !event.shiftKey && event.key.toLowerCase() === 'a') {
      event.preventDefault(); event.stopPropagation()
      const range = doc.createRange(); range.selectNodeContents(block)
      const selection = doc.getSelection(); selection?.removeAllRanges(); selection?.addRange(range)
      return
    }
  }
  const input = () => { empty(); options.onChange?.(value()) }
  const focus = () => block.focus({ preventScroll: true })
  const click = (event: MouseEvent) => { if (event.target === host) focus() }
  block.addEventListener('input', input, { signal })
  block.addEventListener('keydown', keydown, { signal })
  host.addEventListener('click', click, { signal })
  const stopSelection = paintSelection(host)
  return {
    element: host,
    get value() { return value() },
    set value(words: string) { if (value() !== words) { block.textContent = words; empty() } },
    get readOnly() { return block.contentEditable === 'false' },
    set readOnly(readOnly: boolean) {
      const editable = readOnly ? 'false' : 'plaintext-only'
      if (block.contentEditable !== editable) block.contentEditable = editable
    },
    focus,
    destroy() {
      listening.abort()
      stopSelection()
    },
  }
}
