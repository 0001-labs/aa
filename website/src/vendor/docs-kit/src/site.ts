import type { CompileOptions } from '@mdx-js/mdx';
import type { InlineConfig } from 'vite';

export type SidebarConfigItem = { label: string; link?: string; slug?: string; items?: SidebarConfigItem[]; collapsed?: boolean; attrs?: Record<string, string> };

export type SiteConfig = {
  site: string;
  title: string;
  description?: string;
  favicon?: string;
  docsDir?: string;
  pagesDir?: string;
  publicDir?: string;
  outDir?: string;
  includeDoc?: (id: string) => boolean;
  sidebar: SidebarConfigItem[];
  redirects?: Record<string, string>;
  sitemap?: false | { filter?: (url: string) => boolean };
  remarkPlugins?: CompileOptions['remarkPlugins'];
  rehypePlugins?: CompileOptions['rehypePlugins'];
  docPage: string;
  ds1: string;
  social?: { label: string; href: string; icon?: string }[];
  vite?: InlineConfig;
};

export const defineSite = (config: SiteConfig) => config;

export type Frontmatter = {
  title: string;
  description?: string;
  tableOfContents?: false | { minHeadingLevel?: number; maxHeadingLevel?: number };
  prev?: false | string | { link?: string; label?: string };
  next?: false | string | { link?: string; label?: string };
  sidebar?: { label?: string; order?: number; hidden?: boolean };
  template?: 'doc' | 'splash';
  head?: { tag: string; attrs?: Record<string, string>; content?: string }[];
  [key: string]: unknown;
};

export type Heading = { depth: number; slug: string; text: string };
export type TocItem = Heading & { children: TocItem[] };
export type SidebarLink = { type: 'link'; label: string; href: string; isCurrent: boolean; attrs: Record<string, string> };
export type SidebarGroup = { type: 'group'; label: string; entries: SidebarEntry[]; collapsed: boolean };
export type SidebarEntry = SidebarLink | SidebarGroup;
export type PageLink = { label: string; href: string };

export type DocEntry = { id: string; file: string; data: Frontmatter };

export type DocRoute = {
  id: string;
  entry: DocEntry;
  lang: string;
  dir: 'ltr' | 'rtl';
  headings: Heading[];
  toc: { minHeadingLevel: number; maxHeadingLevel: number; items: TocItem[] } | undefined;
  sidebar: SidebarEntry[];
  hasSidebar: boolean;
  pagination: { prev?: PageLink; next?: PageLink };
  siteTitle: string;
  siteDescription?: string;
  favicon?: string;
  canonical: URL;
  social: NonNullable<SiteConfig['social']>;
};

export const docId = (relativeFile: string) => relativeFile
  .replace(/\.(md|mdx)$/, '')
  .split('/')
  .map(part => part.toLowerCase().replace(/[^\p{L}\p{N}_-]+/gu, '-'))
  .join('/')
  .replace(/(^|\/)index$/, '');

export const routeOf = (id: string) => id ? `/${id}/` : '/';

const normal = (path: string) => path.replace(/\/$/, '') || '/';

export function buildSidebar(items: SidebarConfigItem[], current: string, docs: Map<string, DocEntry>): SidebarEntry[] {
  return items.map((item): SidebarEntry => {
    if (item.items) return { type: 'group', label: item.label, entries: buildSidebar(item.items, current, docs), collapsed: item.collapsed ?? false };
    const href = item.link ?? routeOf(item.slug ?? '');
    if (item.slug !== undefined && !docs.has(item.slug)) throw new Error(`sidebar names ${item.slug}, which has no page`);
    return { type: 'link', label: item.label, href, isCurrent: normal(href) === normal(current), attrs: item.attrs ?? {} };
  });
}

const flatten = (entries: SidebarEntry[]): SidebarLink[] => entries.flatMap(entry => entry.type === 'link' ? [entry] : flatten(entry.entries));

function linkFrom(value: Frontmatter['prev'], fallback: SidebarLink | undefined): PageLink | undefined {
  if (value === false) return undefined;
  const base = fallback ? { label: fallback.label, href: fallback.href } : undefined;
  if (typeof value === 'string') return base ? { ...base, label: value } : undefined;
  if (value && typeof value === 'object') {
    const href = value.link ?? base?.href;
    const label = value.label ?? base?.label;
    return href && label ? { href, label } : undefined;
  }
  return base;
}

export function pagination(sidebar: SidebarEntry[], data: Frontmatter) {
  const links = flatten(sidebar);
  const at = links.findIndex(link => link.isCurrent);
  return {
    prev: linkFrom(data.prev, at > 0 ? links[at - 1] : undefined),
    next: linkFrom(data.next, at >= 0 ? links[at + 1] : undefined),
  };
}

export function tocOf(headings: Heading[], data: Frontmatter): DocRoute['toc'] {
  if (data.tableOfContents === false) return undefined;
  const { minHeadingLevel = 2, maxHeadingLevel = 3 } = typeof data.tableOfContents === 'object' ? data.tableOfContents : {};
  const items: TocItem[] = [{ depth: 2, slug: '_top', text: 'Overview', children: [] }];
  const stack: TocItem[] = [];
  for (const heading of headings.filter(h => h.depth >= minHeadingLevel && h.depth <= maxHeadingLevel)) {
    const item: TocItem = { ...heading, children: [] };
    while (stack.length && stack.at(-1)!.depth >= item.depth) stack.pop();
    (stack.length ? stack.at(-1)!.children : items).push(item);
    stack.push(item);
  }
  return { minHeadingLevel, maxHeadingLevel, items };
}
