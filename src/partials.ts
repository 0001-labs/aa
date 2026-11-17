import type { Editor } from './editor'
import type { Atom } from './atoms'
import type { Block } from './markdown'
import { BUTTON_PARTIAL, readButtonPartial } from './button-partial'
import { lazy } from './lazy'

const components = lazy(() => import('./components'))
export const loadComponents = components.get

export const buttonPartialAtom = (canWrite: () => boolean): Atom => ({ ...BUTTON_PARTIAL, draw(element, source) {
  element.textContent = readButtonPartial(source)?.label ?? ''
  return components.when(({ drawButtonPartial }) => { element.textContent = ''; return drawButtonPartial(element, source, canWrite) })
} })

export const createPartialPicker = (editor: Editor) => components.when(({ createPartialPicker }) => createPartialPicker(editor))

export function createTableOfContents(element: HTMLElement, blocks: () => readonly Block[], target: HTMLElement, navigate: (index: number) => void): () => void {
  let update = () => {}
  components.when(({ createTableOfContents }) => { update = createTableOfContents(element, blocks, target, navigate); update() })
  return () => update()
}
