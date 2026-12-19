import { writeTable } from './table'

const FORMATTING = 'b,strong,i,em,u,s,strike,del,a[href],h1,h2,h3,h4,h5,h6,li,table,blockquote,pre,hr,img,[style*="font-weight"],[style*="italic"],[style*="line-through"]'
const BLOCKS = new Set(['P', 'DIV', 'SECTION', 'ARTICLE', 'HEADER', 'FOOTER', 'MAIN', 'ASIDE', 'NAV', 'FIGURE', 'FIGCAPTION', 'ADDRESS', 'DL', 'DT', 'DD', 'CENTER'])
const SKIP = new Set(['SCRIPT', 'STYLE', 'META', 'TITLE', 'HEAD', 'NOSCRIPT', 'TEMPLATE', 'IFRAME', 'OBJECT', 'SVG', 'BUTTON', 'INPUT', 'SELECT', 'TEXTAREA'])
const escape = (text: string) => text.replace(/([\\`*_[\]<>|~=])/g, '\\$1')
const STRUCTURE = 'p,div,section,article,header,footer,main,aside,nav,figure,figcaption,address,dl,dt,dd,center,h1,h2,h3,h4,h5,h6,ul,ol,table,pre,blockquote,hr'
const holdsBlocks = (node: Node) => node.nodeType === 1 && (BLOCKS.has((node as Element).tagName) || /^(H[1-6]|UL|OL|TABLE|PRE|BLOCKQUOTE|HR)$/.test((node as Element).tagName) || !!(node as Element).querySelector(STRUCTURE))
const href = (value: string) => /^(https?:|mailto:|tel:|\/|#)/i.test(value) ? value.replace(/\(/g, '%28').replace(/\)/g, '%29').replace(/\s/g, '%20') : ''

export function htmlToMarkdown(html: string, parser: DOMParser = new DOMParser()): string | null {
  const body = parser.parseFromString(html, 'text/html').body
  if (!body.querySelector(FORMATTING)) return null
  if ([body, ...body.querySelectorAll<HTMLElement>('[style]')].some(element => /white-space:\s*pre/i.test(element.getAttribute('style') ?? '')) && !body.querySelector('p,li,h1,h2,h3,table')) return null
  const blocks: string[] = []
  const inline = (node: Node): string => {
    if (node.nodeType === 3) return escape((node.textContent ?? '').replace(/\s+/g, ' '))
    if (node.nodeType !== 1) return ''
    const element = node as HTMLElement, tag = element.tagName
    if (SKIP.has(tag)) return ''
    if (tag === 'BR') return '\n'
    if (tag === 'IMG') { const src = href(element.getAttribute('src') ?? ''); return src ? `![${escape(element.getAttribute('alt') ?? '')}](${src})` : '' }
    const inner = [...element.childNodes].map(inline).join('')
    const style = element.getAttribute('style') ?? ''
    const weight = /font-weight:\s*(\d+|bold|normal)/i.exec(style)?.[1]
    const bold = weight ? weight === 'bold' || Number(weight) >= 600 : tag === 'B' || tag === 'STRONG'
    const italic = /font-style:\s*italic/i.test(style) || tag === 'I' || tag === 'EM'
    const strike = /line-through/i.test(style) || tag === 'S' || tag === 'STRIKE' || tag === 'DEL'
    let text = inner
    if (tag === 'CODE') text = '`' + (element.textContent ?? '').replace(/`/g, '') + '`'
    const wrap = (mark: string) => { const match = /^(\s*)([\s\S]*?)(\s*)$/.exec(text)!; if (match[2]) text = match[1] + mark + match[2] + mark + match[3] }
    if (tag !== 'CODE') { if (strike) wrap('~~'); if (italic) wrap('*'); if (bold) wrap('**'); if (tag === 'U') { const match = /^(\s*)([\s\S]*?)(\s*)$/.exec(text)!; if (match[2]) text = `${match[1]}<u>${match[2]}</u>${match[3]}` } }
    if (tag === 'A') { const link = href(element.getAttribute('href') ?? ''); if (link && text.trim()) text = `[${text.trim()}](${link})` }
    return text
  }
  const line = (text: string) => text.split('\n').map(part => part.trim()).filter(Boolean).join('\n')
  const block = (node: Node, list = '') => {
    if (node.nodeType === 3) { const text = line(inline(node)); if (text) blocks.push(text); return }
    if (node.nodeType !== 1) return
    const element = node as HTMLElement, tag = element.tagName
    if (SKIP.has(tag)) return
    const heading = /^H([1-6])$/.exec(tag)
    if (heading) { const text = line(inline(element)).replace(/\n/g, ' '); if (text) blocks.push('#'.repeat(Math.min(3, Number(heading[1]))) + ' ' + text); return }
    if (tag === 'HR') { blocks.push('---'); return }
    if (tag === 'PRE') { blocks.push('```\n' + (element.textContent ?? '').replace(/\n$/, '') + '\n```'); return }
    if (tag === 'BLOCKQUOTE') { const text = line(inline(element)); if (text) blocks.push(text.split('\n').map(part => '> ' + part).join('\n')); return }
    if (tag === 'TABLE') {
      const rows = [...element.querySelectorAll('tr')].filter(row => row.closest('table') === element).map(row => [...row.children].filter(cell => /^T[DH]$/.test(cell.tagName)).map(cell => line(inline(cell)).replace(/\n/g, '<br>')))
      const width = Math.max(0, ...rows.map(row => row.length))
      if (width) blocks.push(writeTable(rows.map(row => [...row, ...Array(width - row.length).fill('')])))
      return
    }
    if (tag === 'UL' || tag === 'OL') {
      let number = Number(element.getAttribute('start')) || 1
      for (const item of element.children) {
        if (item.tagName !== 'LI') { block(item, list); continue }
        const own = [...item.childNodes].filter(child => !(child.nodeType === 1 && /^(UL|OL)$/.test((child as Element).tagName)))
        const text = line(own.map(inline).join('')).replace(/\n/g, ' ')
        const box = item.querySelector(':scope > input[type=checkbox]') as HTMLInputElement | null
        blocks.push(list + (tag === 'OL' ? `${number++}. ` : '- ') + (box ? (box.checked ? '[x] ' : '[ ] ') : '') + text)
        for (const nested of item.children) if (/^(UL|OL)$/.test(nested.tagName)) block(nested, list + '  ')
      }
      return
    }
    const children = [...element.childNodes]
    if (BLOCKS.has(tag) || tag === 'BODY' || children.some(holdsBlocks)) {
      let run: Node[] = []
      const flush = () => { const text = line(run.map(inline).join('')); if (text) blocks.push(...text.split('\n')); run = [] }
      for (const child of children) {
        if (holdsBlocks(child)) { flush(); block(child, list) }
        else run.push(child)
      }
      flush(); return
    }
    const text = line(inline(element)); if (text) blocks.push(...text.split('\n'))
  }
  block(body)
  const markdown = blocks.join('\n\n').replace(/\n{3,}/g, '\n\n').trim()
  return markdown || null
}
