/** @jsxImportSource @0001-labs/docs-kit */
import { Fragment, type Component, type Ctx } from '@0001-labs/docs-kit/jsx-runtime';
import { assets } from '@0001-labs/docs-kit';
import type { DocRoute } from '../src/site';
import Columns from './Columns';
import Frame from './Frame';
import Sidebar from './Sidebar';
import { docsTheme } from './docs-theme';

const files = assets(import.meta.url, { styles: ['./docs.css', './docs-appearance.css'], scripts: ['./code.client.ts'] });


export type DocComponents = Partial<Record<'Head' | 'Header' | 'Sidebar' | 'PageFrame' | 'TwoColumnContent' | 'MarkdownContent' | 'PageTitle' | 'TableOfContents' | 'Footer', Component>>;

export function Head(ctx: Ctx) {
  const route: DocRoute = ctx.locals.route;
  const { title, description = route.siteDescription } = route.entry.data;
  const full = `${title} | ${route.siteTitle}`;
  return <>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>{full}</title>
    <link rel="canonical" href={route.canonical.href} />
    <link rel="sitemap" href="/sitemap-index.xml" />
    {route.favicon && <link rel="shortcut icon" href={route.favicon} type={route.favicon.endsWith('.svg') ? 'image/svg+xml' : undefined} />}
    <meta property="og:title" content={title} />
    <meta property="og:type" content="article" />
    <meta property="og:url" content={route.canonical.href} />
    <meta property="og:locale" content={route.lang} />
    {description && <meta property="og:description" content={description} />}
    <meta property="og:site_name" content={route.siteTitle} />
    <meta name="twitter:card" content="summary_large_image" />
    {description && <meta name="description" content={description} />}
    <ctx.Slot />
  </>;
}

export const PageTitle: Component = ctx => <h1 id="_top"><ds-text size="display" literal strong wrap>{(ctx.locals.route as DocRoute).entry.data.title}</ds-text></h1>;

export const MarkdownContent: Component = ctx => <div class="markdown-content" data-ds-prose><ctx.Slot /></div>;

export function TableOfContents(ctx: Ctx) {
  const { toc } = ctx.locals.route as DocRoute;
  type Item = NonNullable<DocRoute['toc']>['items'][number];
  const flatten = (items: Item[], depth = 0): { label: string; href: string; depth: number }[] =>
    items.flatMap(item => [{ label: item.text, href: `#${encodeURIComponent(item.slug)}`, depth }, ...flatten(item.children, depth + 1)]);
  ctx.use(assets(import.meta.url, { scripts: ['./toc.client.ts'] }));
  return toc && <ds-table-of-contents label="On this page" literal>{flatten(toc.items).map(item => <a href={item.href} data-depth={item.depth}>{item.label}</a>)}</ds-table-of-contents>;
}

const LEFT = 'M17 11H9.41l3.3-3.29a1.004 1.004 0 1 0-1.42-1.42l-5 5a1 1 0 0 0-.21.33 1 1 0 0 0 0 .76 1 1 0 0 0 .21.33l5 5a1.002 1.002 0 0 0 1.639-.325 1 1 0 0 0-.219-1.095L9.41 13H17a1 1 0 0 0 0-2Z';
const RIGHT = 'M17.92 11.62a1.001 1.001 0 0 0-.21-.33l-5-5a1.003 1.003 0 1 0-1.42 1.42l3.3 3.29H7a1 1 0 0 0 0 2h7.59l-3.3 3.29a1.002 1.002 0 0 0 .325 1.639 1 1 0 0 0 1.095-.219l5-5a1 1 0 0 0 .21-.33 1 1 0 0 0 0-.76Z';
const arrow = (path: string) => <svg aria-hidden="true" class="pagination-arrow" width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><path d={path} /></svg>;

export function Footer(ctx: Ctx) {
  const { pagination: { prev, next }, dir } = ctx.locals.route as DocRoute;
  return <footer class="docs-footer">
    <div class="pagination-links" dir={dir}>
      {prev && <a href={prev.href} rel="prev">{arrow(dir === 'rtl' ? RIGHT : LEFT)}<span>Previous<br /><span class="link-title">{prev.label}</span></span></a>}
      {next && <a href={next.href} rel="next">{arrow(dir === 'rtl' ? LEFT : RIGHT)}<span>Next<br /><span class="link-title">{next.label}</span></span></a>}
    </div>
  </footer>;
}

export const ContentPanel: Component = ctx => <div class="content-panel"><div class="docs-container"><ctx.Slot /></div></div>;

export const Header: Component = ctx => <a slot="brand" class="ds-button" href="/">{(ctx.locals.route as DocRoute).siteTitle}</a>;

export default function DocPage(ctx: Ctx<{ components?: DocComponents; systemTheme?: boolean }>) {
  ctx.use(files);
  const route: DocRoute = ctx.locals.route;
  const c = { Head, Header, Sidebar, PageFrame: Frame, TwoColumnContent: Columns, MarkdownContent, PageTitle, TableOfContents, Footer, ...ctx.props.components };
  return <html data-ds-grid-presses="4" lang={route.lang} dir={route.dir} data-has-toc={Boolean(route.toc)} data-has-sidebar={route.hasSidebar}>
    <head>{!ctx.props.systemTheme && <script set:html={docsTheme} />}<c.Head /></head>
    <body>
      <a href="#_top" class="skip-link">Skip to content</a>
      <c.PageFrame>
        <c.Header slot="header" />
        {route.hasSidebar && <c.Sidebar slot="sidebar" />}
        <c.TwoColumnContent>
          {route.toc && <Fragment slot="right-sidebar">
            <details class="mobile-toc"><summary>On this page</summary><c.TableOfContents /></details>
            <div class="right-sidebar-panel"><div class="docs-container"><c.TableOfContents /></div></div>
          </Fragment>}
          <main lang={route.lang} dir={route.dir}>
            <ContentPanel><c.PageTitle /></ContentPanel>
            <ContentPanel><c.MarkdownContent>{ctx.props.children}</c.MarkdownContent><c.Footer /></ContentPanel>
          </main>
        </c.TwoColumnContent>
      </c.PageFrame>
    </body>
  </html>;
}

