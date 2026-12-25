import type { Atom } from './atoms'
import type { Block } from './markdown'
import type { Mentions } from './mentions'
import { BUTTON_PARTIAL, BUTTON_STATES, readButtonPartial, writeButtonPartial } from './button-partial'
import { lazy } from './lazy'

const components = lazy(() => import('./components'))

export const buttonPartialAtom = (canWrite: () => boolean): Atom => ({ ...BUTTON_PARTIAL, draw(element, source) {
  element.textContent = readButtonPartial(source)?.label ?? ''
  return components.when(({ drawButtonPartial }) => { element.textContent = ''; return drawButtonPartial(element, source, canWrite) })
} })

export const buttonMentions: Mentions = {
  search: query => query.toLowerCase() === 'button' ? BUTTON_STATES.map(state => ({ label: state[0].toUpperCase() + state.slice(1), text: writeButtonPartial({ label: 'Button', state }) })) : [],
  label: 'Button state',
}

export function createTableOfContents(element: HTMLElement, blocks: () => readonly Block[], target: HTMLElement, navigate: (index: number) => void): () => void {
  let update = () => {}
  components.when(({ createTableOfContents }) => { update = createTableOfContents(element, blocks, target, navigate); update() })
  return () => update()
}
