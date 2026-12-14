import { unified } from 'unified';
import remarkParse from 'remark-parse';
import remarkRehype from 'remark-rehype';
import { toHtml } from 'hast-util-to-html';
import GithubSlugger from 'github-slugger';
import { fromHtml } from 'hast-util-from-html';
import { toString } from 'hast-util-to-string';
import yaml from 'js-yaml';
import rehypeRaw from 'rehype-raw';
import remarkGfm from 'remark-gfm';
import remarkSmartypants from 'remark-smartypants';
import { createHighlighter, type Highlighter, type ThemeRegistration } from 'shiki';
import { visit } from 'unist-util-visit';
import type { Plugin } from 'vite';
import type { Frontmatter, Heading, SiteConfig } from './site';

export const KIT = '@0001-labs/docs-kit';

export function splitFrontmatter(source: string): { data: Frontmatter; body: string } {
  const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(source);
  if (!match) return { data: { title: '' }, body: source };
  return { data: (yaml.load(match[1]) ?? {}) as Frontmatter, body: source.slice(match[0].length) };
}

const ANCHOR_ICON = '<svg width="16" height="16" viewBox="0 0 24 24"><path fill="currentcolor" d="m12.11 15.39-3.88 3.88a2.52 2.52 0 0 1-3.5 0 2.47 2.47 0 0 1 0-3.5l3.88-3.88a1 1 0 0 0-1.42-1.42l-3.88 3.89a4.48 4.48 0 0 0 6.33 6.33l3.89-3.88a1 1 0 1 0-1.42-1.42Zm8.58-12.08a4.49 4.49 0 0 0-6.33 0l-3.89 3.88a1 1 0 0 0 1.42 1.42l3.88-3.88a2.52 2.52 0 0 1 3.5 0 2.47 2.47 0 0 1 0 3.5l-3.88 3.88a1 1 0 1 0 1.42 1.42l3.88-3.89a4.49 4.49 0 0 0 0-6.33ZM8.83 15.17a1 1 0 0 0 1.1.22 1 1 0 0 0 .32-.22l4.92-4.92a1 1 0 0 0-1.42-1.42l-4.92 4.92a1 1 0 0 0 0 1.42Z"/></svg>';

function rehypeHeadings(headings: Heading[]) {
  return () => (tree: any) => {
    const slugger = new GithubSlugger();
    visit(tree, 'element', (node: any, index: number | undefined, parent: any) => {
      const match = /^h([1-6])$/.exec(node.tagName);
      if (!match || index === undefined || !parent) return;
      const text = toString(node);
      node.properties.id ??= slugger.slug(text);
      const depth = Number(match[1]);
      headings.push({ depth, slug: String(node.properties.id), text });
      if (depth < 2 || depth > 6) return;
      parent.children[index] = {
        type: 'element', tagName: 'div', properties: { className: ['heading-wrapper', `level-h${depth}`] },
        children: [node, { type: 'element', tagName: 'a', properties: { className: ['anchor-link'], href: `#${node.properties.id}` }, children: [
          { type: 'element', tagName: 'span', properties: { ariaHidden: 'true', className: ['anchor-icon'] }, children: fromHtml(ANCHOR_ICON, { fragment: true, space: 'svg' }).children as any[] },
          { type: 'element', tagName: 'span', properties: { className: ['sr-only'] }, children: [{ type: 'text', value: `Section titled “${text}”` }] },
        ] }],
      };
      return index + 1;
    });
  };
}

let highlighter: Promise<Highlighter> | undefined;
const codeTheme = {
  name: 'docs-code',
  colors: { 'editor.foreground': 'var(--docs-code-ink)', 'editor.background': '#00000000' },
  tokenColors: [
    { scope: ['entity.name.tag', 'entity.name.function', 'support.function', 'entity.name.type'], settings: { foreground: 'var(--docs-code-tag)' } },
    { scope: ['keyword', 'storage', 'entity.other.attribute-name', 'support.type.property-name'], settings: { foreground: 'var(--docs-code-keyword)' } },
    { scope: ['string', 'markup.inserted'], settings: { foreground: 'var(--docs-code-string)' } },
    { scope: ['constant', 'constant.numeric', 'constant.language', 'markup.deleted'], settings: { foreground: 'var(--docs-code-number)' } },
    { scope: 'comment', settings: { foreground: 'var(--docs-code-comment)' } },
  ],
} satisfies ThemeRegistration;

function rehypeCode() {
  return async (tree: any) => {
    const blocks: any[] = [];
    visit(tree, 'element', (node: any, _i: any, parent: any) => {
      if (node.tagName === 'pre' && node.children?.[0]?.tagName === 'code') blocks.push({ node, parent });
    });
    if (!blocks.length) return;
    const shiki = await (highlighter ??= createHighlighter({ themes: [codeTheme], langs: [] }));
    for (const { node } of blocks) {
      const code = node.children[0];
      const lang = String((code.properties.className ?? []).find((c: string) => c.startsWith('language-'))?.slice(9) ?? 'text');
      const loaded = shiki.getLoadedLanguages();
      if (!loaded.includes(lang)) await shiki.loadLanguage(lang as any).catch(() => {});
      const known = shiki.getLoadedLanguages().includes(lang) ? lang : 'text';
      let source = toString(code).replace(/\n$/, '');
      const meta = String(code.data?.meta ?? '');
      let title = /(?:^|\s)title=(?:"([^"]*)"|'([^']*)')/.exec(meta)?.slice(1).find(Boolean);
      const named = /^\s*(?:\/\/|#|<!--|\/\*)\s*([\w./@-]+\.[\w]+)\s*(?:-->|\*\/)?\s*$/.exec(source.split('\n', 1)[0]);
      if (!title && named) { title = named[1]; source = source.split('\n').slice(1).join('\n').replace(/^\s*\n/, ''); }
      const hast: any = shiki.codeToHast(source, { lang: known, theme: codeTheme.name });
      const pre = hast.children[0];
      const lines = pre.children[0];
      lines.children = lines.children.filter((child: any) => !(child.type === 'text' && child.value === '\n'));
      pre.properties = { ...pre.properties, dataLanguage: lang, tabIndex: 0 };
      Object.assign(node, {
        tagName: 'div', properties: { className: ['code-block'], dataDsNotProse: '' },
        children: [{ type: 'element', tagName: 'figure', properties: { className: ['frame'] }, children: [
          ...(title ? [{ type: 'element', tagName: 'figcaption', properties: { className: ['header'] }, children: [{ type: 'element', tagName: 'span', properties: { className: ['title'] }, children: [{ type: 'text', value: title }] }] }]
            : /^(?:sh|bash|shell|zsh|shellscript|powershell|ps1|console)$/.test(lang) ? [{ type: 'element', tagName: 'figcaption', properties: { className: ['sr-only'] }, children: [{ type: 'text', value: 'Terminal window' }] }] : []),
          pre,
          { type: 'element', tagName: 'button', properties: { type: 'button', className: ['code-copy'], title: 'Copy to clipboard', ariaLabel: 'Copy to clipboard' }, children: [] }] }],
      });
    }
  };
}

export function markdownPlugin(config: SiteConfig): Plugin {
  return {
    name: 'docs-kit:markdown',
    enforce: 'pre',
    async transform(source, id) {
      if (!id.endsWith('.md')) return;
      const { data, body } = splitFrontmatter(source);
      const headings: Heading[] = [];
      const parser = unified().use(remarkParse).use(remarkGfm).use(remarkSmartypants)
        .use(config.remarkPlugins ?? [])
        .use(remarkRehype, { allowDangerousHtml: true })
        .use(rehypeHeadings(headings)).use(rehypeRaw).use(rehypeCode)
        .use(config.rehypePlugins ?? []);
      const file = { value: body, path: id };
      const tree = await parser.run(parser.parse(file), file);
      const imports = new Map<string, string>();
      const examples: string[] = [];
      visit(tree, 'element', node => {
        const path = config.components?.[node.tagName];
        if (!path) return;
        if (node.children.length) throw Error(`Expected an empty ${node.tagName} in ${id}`);
        const name = imports.get(path) ?? 'Component' + imports.size;
        imports.set(path, name);
        const props = Object.fromEntries(Object.entries(node.properties).map(([key, value]) => [key, value === '' ? true : value]));
        const index = examples.push(`jsx(${name}, ${JSON.stringify(props)})`) - 1;
        Object.assign(node, { type: 'comment', value: 'docs-kit:' + index });
      });
      const parts = toHtml(tree, { characterReferences: { useNamedReferences: true } }).split(/<!--docs-kit:(\d+)-->/);
      const children = parts.map((part, i) => i % 2 ? examples[Number(part)] : `raw(${JSON.stringify(part)})`);
      const code = [
        `import { jsx, raw } from '${KIT}/jsx-runtime';`,
        ...Array.from(imports, ([path, name]) => `import ${name} from ${JSON.stringify(path)};`),
        `export const frontmatter = ${JSON.stringify(data)};`,
        `export const headings = ${JSON.stringify(headings)};`,
        `export default function Content() { return [${children.join(',')}]; }`,
      ].join('\n');
      return { code, map: null };
    },
  };
}
