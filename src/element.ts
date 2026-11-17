import { createEditor, type Editor, type EditorOptions } from './editor'

export class AaEditorElement extends (typeof HTMLElement === 'undefined' ? class {} as typeof HTMLElement : HTMLElement) {
  static observedAttributes = ['readonly', 'placeholder', 'correct']
  #editor: Editor | null = null
  #pending: string | null = null
  #options: EditorOptions = {}
  get options(): EditorOptions { return this.#options }
  set options(value: EditorOptions) { this.#options = value }

  constructor() {
    super()
    for (const name of ['options', 'value', 'readOnly'] as const) {
      const descriptor = Object.getOwnPropertyDescriptor(this, name)
      if (!descriptor) continue
      Reflect.deleteProperty(this, name)
      Reflect.set(this, name, descriptor.value)
    }
  }

  connectedCallback() {
    if (this.#editor) return
    this.#editor = createEditor(this, {
      ...this.options,
      value: this.#pending ?? this.getAttribute('value') ?? '',
      readOnly: this.hasAttribute('readonly'),
      placeholder: this.getAttribute('placeholder') ?? '',
      toolbar: this.options.toolbar ?? this.hasAttribute('toolbar'),
      correcting: this.options.correcting !== false && this.getAttribute('correct') !== 'off',
      onChange: value => { this.options.onChange?.(value); this.dispatchEvent(new Event('input', { bubbles: true })) },
    })
  }

  disconnectedCallback() {
    this.#pending = this.#editor?.value ?? this.#pending
    this.#editor?.destroy()
    this.#editor = null
  }

  attributeChangedCallback(name: string, _old: string | null, value: string | null) {
    if (!this.#editor) return
    if (name === 'readonly') this.#editor.readOnly = value !== null
    if (name === 'placeholder') this.#editor.placeholder = value ?? ''
    if (name === 'correct') this.#editor.correcting = value !== 'off'
  }

  get value(): string { return this.#editor ? this.#editor.value : this.#pending ?? this.getAttribute('value') ?? '' }
  set value(text: string) { if (this.#editor) this.#editor.value = text; else this.#pending = text }

  get readOnly(): boolean { return this.hasAttribute('readonly') }
  set readOnly(value: boolean) { this.toggleAttribute('readonly', value) }

  override focus() { this.#editor?.focus() }
  undo() { return this.#editor?.undo() ?? false }
  redo() { return this.#editor?.redo() ?? false }
  get editor() { return this.#editor }
}

export function defineAaEditor(tag = 'aa-editor') {
  if (!customElements.get(tag)) customElements.define(tag, AaEditorElement)
}
