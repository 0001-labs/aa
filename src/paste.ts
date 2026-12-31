import { DIVIDER } from './markdown'
import { writeTable } from './table'
import { BOLD, CODE, ITALIC, STRIKE, UNDERLINE, linkMark, writeUnits, type Mark, type Unit } from './rich'

export type PastedPicture = { src: string; alt: string; file?: File }
export type PasteOptions = { parser?: DOMParser; rtf?: () => string; pictures?: (pictures: PastedPicture[]) => string }
type Piece = Unit & { picture?: PastedPicture }

const FORMATTING = 'b,strong,i,em,u,s,strike,del,a[href],h1,h2,h3,h4,h5,h6,li,table,blockquote,pre,hr,img,[style*="font-weight"],[style*="italic"],[style*="line-through"],[style*="mso-list"],[class^="Mso"]'
const BLOCKS = new Set(['P', 'DIV', 'SECTION', 'ARTICLE', 'HEADER', 'FOOTER', 'MAIN', 'ASIDE', 'NAV', 'FIGURE', 'FIGCAPTION', 'ADDRESS', 'DL', 'DT', 'DD', 'CENTER'])
const SKIP = new Set(['SCRIPT', 'STYLE', 'META', 'TITLE', 'HEAD', 'NOSCRIPT', 'TEMPLATE', 'IFRAME', 'OBJECT', 'SVG', 'BUTTON', 'INPUT', 'SELECT', 'TEXTAREA'])
const PUNCTUATION = /[\\`*_[\]<>|~=]/
const escape = (text: string) => text.replace(/([\\`*_[\]<>|~=])/g, '\\$1')
const STRUCTURE = 'p,div,section,article,header,footer,main,aside,nav,figure,figcaption,address,dl,dt,dd,center,h1,h2,h3,h4,h5,h6,ul,ol,table,pre,blockquote,hr'
const STANDS = /^(H[1-6]|UL|OL|TABLE|PRE|BLOCKQUOTE|HR)$/
const PARTS = /^(H[1-6]|UL|OL|LI|TABLE|TR|TD|TH|CAPTION|PRE|BLOCKQUOTE|HR)$/
const LEVEL = /mso-list:[^;]*?\blevel(\d+)/i
const MARKER = /mso-list:\s*ignore/i
const HIDDEN = /mso-hide:\s*all|display:\s*none/i
const PICTURE = '\0'
const holdsBlocks = (node: Node) => node.nodeType === 1 && (BLOCKS.has((node as Element).tagName) || STANDS.test((node as Element).tagName) || !!(node as Element).querySelector(STRUCTURE))
const href = (value: string) => /^(https?:|mailto:|tel:|\/|#)/i.test(value) ? value.replace(/\(/g, '%28').replace(/\)/g, '%29').replace(/\s/g, '%20') : ''
const styleOf = (element: Element) => element.getAttribute('style') ?? ''
const unit = (source: string, marks: readonly Mark[] = []): Piece => ({ source, marks, from: 0, to: 0 })
const breakUnit = (): Piece => ({ ...unit('\n'), breaks: true })
const wear = (marks: readonly Mark[], mark: Mark, on = true) => [...marks.filter(each => each.family !== mark.family), ...(on ? [mark] : [])]
const plainStart = (text: string) => /^#{1,6}\s/.test(text) || DIVIDER.test(text) ? '\\' + text : text
const itemStart = (text: string) => DIVIDER.test('- ' + text) ? '\\' + text : text

export function morePasted(html: string, parser: DOMParser = new DOMParser()): boolean {
  const body = parser.parseFromString(html, 'text/html').body
  for (const element of body.querySelectorAll('style,script,title')) element.remove()
  return !!body.textContent?.trim() || body.querySelectorAll('img').length > 1
}

function rtfPictures(rtf: string): (File | null)[] {
  const found: (File | null)[] = []
  const groups = [{ skip: false, picture: false, type: '', at: 0 }]
  for (const token of rtf.matchAll(/\\([a-z]+)(?:-?\d+)? ?|\\[^a-z]|[{}]/gi)) {
    const end = token.index + token[0].length, group = groups[groups.length - 1]
    if (token[0] === '{') { groups.push({ skip: group.skip, picture: false, type: '', at: end }); continue }
    if (token[0] === '}') {
      if (group.picture && !group.skip) {
        const hex = group.type ? rtf.slice(group.at, token.index).replace(/[^\da-f]/gi, '') : ''
        const bytes = new Uint8Array(hex.length >> 1)
        for (let at = 0; at < bytes.length; at++) bytes[at] = parseInt(hex.slice(at * 2, at * 2 + 2), 16)
        found.push(bytes.length ? new File([bytes], 'picture.' + group.type.replace('jpeg', 'jpg'), { type: 'image/' + group.type }) : null)
      }
      if (groups.length > 1) groups.pop()
      groups[groups.length - 1].at = end
      continue
    }
    group.at = end
    if (/^(nonshppict|shprslt|listpicture|header[lrf]?|footer[lrf]?)$/.test(token[1])) group.skip = true
    else if (token[1] === 'pict') group.picture = true
    else if (token[1] === 'pngblip') group.type = 'png'
    else if (token[1] === 'jpegblip') group.type = 'jpeg'
  }
  return found
}

function withFiles(pictures: PastedPicture[], rtf: (() => string) | undefined): PastedPicture[] {
  const local = pictures.filter(picture => /^file:/i.test(picture.src))
  if (!local.length || !rtf) return pictures
  const files = rtfPictures(rtf())
  if (files.length !== local.length) return pictures
  return pictures.map(picture => { const file = files[local.indexOf(picture)]; return file ? { ...picture, file } : picture })
}

export function htmlToMarkdown(html: string, options: PasteOptions = {}): string | null {
  const body = (options.parser ?? new DOMParser()).parseFromString(html, 'text/html').body
  if (!body.querySelector(FORMATTING)) return null
  if ([body, ...body.querySelectorAll<HTMLElement>('[style]')].some(element => /white-space:\s*pre/i.test(styleOf(element))) && !body.querySelector('p,li,h1,h2,h3,table,img,[id^="docs-internal-guid"]')) return null
  const blocks: string[] = [], pictures: PastedPicture[] = []
  const read = (node: Node, marks: readonly Mark[] = [], markers = false): Piece[] => {
    if (node.nodeType === 3) {
      const code = marks.includes(CODE)
      return Array.from((node.textContent ?? '').replace(/\s+/g, ' '), letter => code ? unit(letter === '`' ? '' : letter, marks) : unit(PUNCTUATION.test(letter) ? '\\' + letter : letter, marks))
    }
    if (node.nodeType !== 1) return []
    const element = node as HTMLElement, tag = element.tagName, style = styleOf(element)
    if (SKIP.has(tag) || HIDDEN.test(style) || !markers && MARKER.test(style)) return []
    if (tag === 'BR') return [breakUnit()]
    if (tag === 'IMG') {
      const alt = (element.getAttribute('alt') ?? '').replace(/\s+/g, ' ').trim(), given = element.getAttribute('src') ?? ''
      if (options.pictures) return given ? [{ ...unit(''), picture: { src: given, alt } }] : []
      const src = href(given)
      return src ? [unit(`![${escape(alt)}](${src})`)] : []
    }
    const weight = /(?:^|[;\s])font-weight:\s*(\d+|bold|normal)/i.exec(style)?.[1]
    if (weight) marks = wear(marks, BOLD, weight === 'bold' || Number(weight) >= 600)
    else if (tag === 'B' || tag === 'STRONG') marks = wear(marks, BOLD)
    if (/(?:^|[;\s])font-style:\s*italic/i.test(style) || tag === 'I' || tag === 'EM') marks = wear(marks, ITALIC)
    if (/line-through/i.test(style) || tag === 'S' || tag === 'STRIKE' || tag === 'DEL') marks = wear(marks, STRIKE)
    if (tag === 'U') marks = wear(marks, UNDERLINE)
    if (tag === 'CODE') marks = wear(marks, CODE)
    const link = tag === 'A' ? href(element.getAttribute('href') ?? '') : ''
    if (link) marks = wear(marks, linkMark(link))
    const inner = Array.from(element.childNodes).flatMap(child => read(child, marks, markers))
    return BLOCKS.has(tag) || PARTS.test(tag) ? [breakUnit(), ...inner, breakUnit()] : inner
  }
  const line = (pieces: readonly Piece[]) => {
    const kept = pieces.filter((piece, index) => piece.source && !(piece.source === ' ' && (!index || pieces[index - 1].source === ' ')))
    while (kept[0]?.source === ' ') kept.shift()
    while (kept.at(-1)?.source === ' ') kept.pop()
    const money = kept.filter(piece => piece.source === '$' && !piece.marks.includes(CODE))
    if (money.length > 1) for (const piece of money) piece.source = '\\$'
    return kept.length ? writeUnits(kept).text : ''
  }
  const linesOf = (pieces: readonly Piece[]) => {
    const lines: Piece[][] = [[]]
    for (const piece of pieces) { if (piece.breaks) lines.push([]); else lines[lines.length - 1].push(piece) }
    return lines.map(line).filter(Boolean)
  }
  const lift = (picture: PastedPicture) => { pictures.push(picture); blocks.push(PICTURE) }
  const whole = (pieces: readonly Piece[], write: (lines: string[]) => string | null) => {
    const lines = linesOf(pieces.filter(piece => !piece.picture)), source = write(lines)
    if (source !== null && (lines.length || !pieces.some(piece => piece.picture))) blocks.push(source)
    for (const piece of pieces) if (piece.picture) lift(piece.picture)
  }
  const prose = (pieces: readonly Piece[]) => {
    let from = 0
    const flush = (to: number) => { blocks.push(...linesOf(pieces.slice(from, to)).map(plainStart)); from = to + 1 }
    pieces.forEach((piece, index) => { if (piece.picture) { flush(index); lift(piece.picture) } })
    flush(pieces.length)
  }
  let counts: number[] = []
  const item = (element: HTMLElement, level: number) => {
    const marker = Array.from(element.querySelectorAll('[style]')).find(each => MARKER.test(styleOf(each)))?.textContent?.replace(/\s/g, '') ?? ''
    const ordered = /^\(?(?:[\p{L}\p{N}]+[.)])+$|^\d+$/u.test(marker), number = Number(/(\d+)[.)]?$/.exec(marker)?.[1])
    counts = counts.slice(0, level + 1)
    counts[level] = ordered ? number || (counts[level] ?? 0) + 1 : 0
    whole(read(element), lines => '  '.repeat(level) + (ordered ? `${counts[level]}. ` : '- ') + itemStart(lines.join(' ')))
  }
  const block = (node: Node, depth = 0) => {
    if (node.nodeType === 3) { prose(read(node)); return }
    if (node.nodeType !== 1) return
    const element = node as HTMLElement, tag = element.tagName, style = styleOf(element)
    if (SKIP.has(tag) || HIDDEN.test(style)) return
    const heading = /^H([1-6])$/.exec(tag)?.[1] ?? (/\bMsoTitle\b/.test(element.className) ? '1' : '')
    const level = LEVEL.exec(style)?.[1]
    if (level && !heading && tag !== 'LI' && !element.querySelector(STRUCTURE)) { item(element, Math.min(8, Math.max(0, Number(level) - 1))); return }
    if (element.textContent?.trim() && !element.querySelector('[style*="mso-list"]')) counts = []
    if (heading) { whole(read(element, [], true), lines => lines.length ? '#'.repeat(Math.min(3, Number(heading))) + ' ' + lines.join(' ') : null); return }
    if (tag === 'HR') { blocks.push('---'); return }
    if (tag === 'PRE') {
      const words = (element.textContent ?? '').replace(/\n$/, ''), fence = '`'.repeat(Math.max(3, ...Array.from(words.matchAll(/`+/g), match => match[0].length + 1)))
      blocks.push(fence + '\n' + words + '\n' + fence); return
    }
    if (tag === 'BLOCKQUOTE') { whole(read(element), lines => lines.length ? lines.map(part => '> ' + part).join('\n') : null); return }
    if (tag === 'TABLE') {
      const held: Piece[] = []
      const rows = Array.from(element.querySelectorAll('tr')).filter(row => row.closest('table') === element).map(row => Array.from(row.children).filter(cell => /^T[DH]$/.test(cell.tagName)).map(cell => {
        const pieces = read(cell)
        held.push(...pieces.filter(piece => piece.picture))
        return linesOf(pieces.filter(piece => !piece.picture)).join('<br>')
      }))
      const width = Math.max(0, ...rows.map(row => row.length))
      for (const caption of element.children) if (caption.tagName === 'CAPTION') prose(read(caption))
      if (width && rows.some(row => row.some(Boolean))) blocks.push(writeTable(rows.map(row => [...row, ...Array(width - row.length).fill('')])))
      for (const piece of held) lift(piece.picture!)
      return
    }
    if (tag === 'UL' || tag === 'OL') {
      let number = Number(element.getAttribute('start')) || 1
      for (const each of element.children) {
        if (each.tagName !== 'LI') { block(each, /^(UL|OL)$/.test(each.tagName) ? depth + 1 : depth); continue }
        const at = Math.max(depth, Math.min(8, Number(each.getAttribute('aria-level') ?? each.getAttribute('data-aria-level')) - 1 || 0))
        const own = Array.from(each.childNodes).filter(child => !(child.nodeType === 1 && /^(UL|OL)$/.test((child as Element).tagName)))
        const box = each.querySelector(':scope > input[type=checkbox]') as HTMLInputElement | null
        whole(own.flatMap(child => read(child)), lines => '  '.repeat(at) + (tag === 'OL' ? `${number++}. ` : '- ') + (box ? (box.checked ? '[x] ' : '[ ] ') : '') + itemStart(lines.join(' ')))
        for (const nested of each.children) if (/^(UL|OL)$/.test(nested.tagName)) block(nested, at + 1)
      }
      return
    }
    const children = Array.from(element.childNodes)
    if (BLOCKS.has(tag) || tag === 'BODY' || children.some(holdsBlocks)) {
      let run: Node[] = []
      const flush = () => { prose(run.flatMap(child => read(child))); run = [] }
      for (const child of children) {
        if (holdsBlocks(child)) { flush(); block(child, depth) }
        else run.push(child)
      }
      flush(); return
    }
    prose(read(element))
  }
  block(body)
  const standIn = pictures.length && options.pictures ? options.pictures(withFiles(pictures, options.rtf)) : ''
  const markdown = blocks.map(source => source === PICTURE ? standIn : source).filter(Boolean).join('\n\n').replace(/^\n+|\s+$/g, '')
  return markdown || (pictures.length ? '' : null)
}
