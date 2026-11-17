import { da } from './translations/da'

export type AaWords = Readonly<Record<string, string>> | ((words: string, language: string) => string | undefined)

const TABLES: Record<string, Readonly<Record<string, string>>> = { da }
const TRANSLATOR = Symbol.for('design-system-1.translate')

const OWN = Symbol.for('aa.words')
const store = globalThis as unknown as Record<symbol, AaWords | null | undefined>

export function setAaWords(next: AaWords | null): void {
  store[OWN] = next
}

export function aaLanguage(): string {
  return (typeof document === 'undefined' ? '' : document.documentElement.lang || '').trim().toLowerCase() || 'en'
}

export function word(words: string, values?: Readonly<Record<string, string | number>>): string {
  const language = aaLanguage()
  const own = store[OWN]
  let found = typeof own === 'function' ? own(words, language) : own?.[words]
  if (found === undefined) {
    const translate = (globalThis as unknown as Record<symbol, unknown>)[TRANSLATOR]
    if (typeof translate === 'function') {
      const given = String(translate(words))
      if (given !== words) found = given
    }
  }
  if (found === undefined) found = TABLES[language]?.[words] ?? TABLES[language.split('-')[0]!]?.[words]
  const text = found ?? words
  return values ? text.replace(/\{(\w+)\}/g, (whole, name: string) => name in values ? String(values[name]) : whole) : text
}
