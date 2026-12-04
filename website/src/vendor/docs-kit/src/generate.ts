import { mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { basename, dirname, extname, join, relative, resolve } from 'node:path';
import { build, createServer, mergeConfig, type Manifest, type ViteDevServer } from 'vite';
import { jsx, type Component } from './jsx-runtime';
import { splitFrontmatter } from './markdown';
import { render, type Rendered } from './render';
import { buildSidebar, docId, pagination, routeOf, tocOf, type DocEntry, type DocRoute, type Heading, type SiteConfig } from './site';
import { baseConfig, entryId, KIT_DIR, type UrlRegistry } from './vite';

type Route =
  | { kind: 'doc'; path: string; entry: DocEntry }
  | { kind: 'page'; path: string; file: string; params: Record<string, string>; props: Record<string, unknown> }
  | { kind: 'endpoint'; path: string; file: string; params: Record<string, string>; props: Record<string, unknown> };

const walk = (dir: string): string[] => {
  try { return readdirSync(dir).flatMap(name => { const path = join(dir, name); return statSync(path).isDirectory() ? walk(path) : [path]; }); }
  catch { return []; }
};

export async function loadSite(root: string): Promise<SiteConfig> {
  const server = await createServer({ root, configFile: false, logLevel: 'error', appType: 'custom', server: { middlewareMode: true, hmr: false }, resolve: { alias: [{ find: /^@0001-labs\/docs-kit$/, replacement: `${KIT_DIR}/src/index.ts` }] } });
  try { return (await server.ssrLoadModule(resolve(root, 'docs.config.ts'))).default as SiteConfig; }
  finally { await server.close(); }
}

function docEntries(root: string, config: SiteConfig): Map<string, DocEntry> {
  const dir = resolve(root, config.docsDir ?? 'src/content/docs');
  const docs = new Map<string, DocEntry>();
  for (const file of walk(dir).filter(f => /\.(md|mdx)$/.test(f)).sort()) {
    const id = docId(relative(dir, file));
    if (config.includeDoc && !config.includeDoc(id)) continue;
    docs.set(id, { id, file, data: splitFrontmatter(readFileSync(file, 'utf8')).data });
  }
  return docs;
}

export const isPageFile = (file: string) => /\.tsx$/.test(file) || (/\.ts$/.test(file) && !/\.client[\w-]*\.ts$/.test(file));

async function pageRoutes(server: ViteDevServer, root: string, config: SiteConfig): Promise<Route[]> {
  const dir = resolve(root, config.pagesDir ?? 'src/pages');
  const routes: Route[] = [];
  for (const file of walk(dir).filter(isPageFile).sort()) {
    const rel = relative(dir, file).replace(/\.(tsx|ts)$/, '');
    const endpoint = file.endsWith('.ts');
    const pattern = endpoint ? `/${rel}` : `/${rel.replace(/(^|\/)index$/, '')}`;
    const at = (path: string) => endpoint ? path : path === '/' ? '/' : `${path.replace(/\/+/g, '/').replace(/\/$/, '')}/`;
    if (!/\[/.test(pattern)) { routes.push({ kind: endpoint ? 'endpoint' : 'page', path: at(pattern), file, params: {}, props: {} }); continue; }
    const mod = await server.ssrLoadModule(file);
    for (const { params, props = {} } of await mod.getStaticPaths()) {
      const path = pattern.replace(/\[(?:\.\.\.)?(\w+)\]/g, (_, name) => String(params[name] ?? ''));
      routes.push({ kind: endpoint ? 'endpoint' : 'page', path: at(path), file, params, props });
    }
  }
  return routes;
}

export async function collectRoutes(server: ViteDevServer, root: string, config: SiteConfig) {
  const docs = docEntries(root, config);
  if (!docs.has('404')) {
    const file = resolve(KIT_DIR, 'layout/404.md');
    docs.set('404', { id: '404', file, data: splitFrontmatter(readFileSync(file, 'utf8')).data });
  }
  const routes: Route[] = [...[...docs.values()].map(entry => ({ kind: 'doc' as const, path: routeOf(entry.id), entry })), ...await pageRoutes(server, root, config)];
  return { docs, routes };
}

export async function renderRoute(server: ViteDevServer, config: SiteConfig, docs: Map<string, DocEntry>, route: Route): Promise<Rendered & { body?: Uint8Array }> {
  const site = new URL(config.site);
  const url = new URL(route.path, site);
  if (route.kind === 'endpoint') {
    const mod = await server.ssrLoadModule(route.file);
    const response: Response = await mod.GET({ url, site, params: route.params, props: route.props });
    return { html: '', body: new Uint8Array(await response.arrayBuffer()), scripts: [], styles: [] };
  }
  const Page = (await server.ssrLoadModule(resolve(server.config.root, config.docPage))).default as Component;
  const makeRoute = (entry: DocEntry, headings: Heading[]): DocRoute => {
    const sidebar = buildSidebar(config.sidebar, route.path, docs);
    return {
      id: entry.id, entry, lang: 'en', dir: 'ltr', headings,
      toc: tocOf(headings, entry.data), sidebar, hasSidebar: entry.data.template !== 'splash',
      pagination: pagination(sidebar, entry.data), siteTitle: config.title, siteDescription: config.description,
      favicon: config.favicon, canonical: url, social: config.social ?? [],
    };
  };
  if (route.kind === 'page') {
    const mod = await server.ssrLoadModule(route.file);
    const locals = { docPage: Page, makeRoute: (data: DocEntry['data'], headings: Heading[] = []) => makeRoute({ id: route.path.replace(/^\/|\/$/g, ''), file: route.file, data }, headings) };
    return render(jsx(mod.default as Component, route.props), { url, site, params: route.params, locals });
  }
  const mod = await server.ssrLoadModule(route.entry.file);
  return render(jsx(Page, { children: jsx(mod.default as Component, {}) }), { url, site, locals: { route: makeRoute(route.entry, mod.headings) } });
}

export function document(html: string, head: string): string {
  const full = /^\s*<html/i.test(html) ? `<!DOCTYPE html>${html}` : html;
  return full.includes('</head>') ? full.replace('</head>', `${head}</head>`) : `${head}${full}`;
}

const redirectPage = (site: URL, from: string, to: string) =>
  `<!doctype html><title>Redirecting to: ${to}</title><meta http-equiv="refresh" content="0;url=${to}"><meta name="robots" content="noindex"><link rel="canonical" href="${new URL(to, site)}"><body>\t<a href="${to}">Redirecting from <code>${from}</code> to <code>${to}</code></a></body>`;

const outFile = (outDir: string, path: string) => path.endsWith('/') ? join(outDir, path, 'index.html') : join(outDir, path);

function chunkAssets(manifest: Manifest, key: string) {
  const seen = new Set<string>();
  const chunk = manifest[key];
  const css: string[] = [];
  const visit = (name: string) => {
    if (seen.has(name)) return;
    seen.add(name);
    for (const dep of manifest[name].imports ?? []) visit(dep);
    css.push(...(manifest[name].css ?? []));
  };
  visit(key);
  return { css: [...new Set(css)], js: chunk.file, imports: [...seen].filter(name => name !== key).map(name => manifest[name].file) };
}

export async function buildSite(root: string) {
  const config = await loadSite(root);
  const urls: UrlRegistry = new Map();
  const server = await createServer(mergeConfig(baseConfig(root, config, urls), { logLevel: 'warn', appType: 'custom', mode: 'production', server: { middlewareMode: true, hmr: false } }));
  const pages: { route: Route; rendered: Rendered & { body?: Uint8Array } }[] = [];
  try {
    const { docs, routes } = await collectRoutes(server, root, config);
    for (const route of routes) {
      try { pages.push({ route, rendered: await renderRoute(server, config, docs, route) }); }
      catch (error) { throw new Error(`${route.path}: ${(error as Error).stack ?? error}`); }
    }
  } finally { await server.close(); }

  const entries = new Map<string, string>();
  const sheets = new Map<string, string>();
  for (const { rendered } of pages) {
    for (const style of rendered.styles) if (!sheets.has(style)) sheets.set(style, `c${sheets.size}`);
    const key = JSON.stringify(rendered.scripts);
    if (rendered.scripts.length && !entries.has(key)) entries.set(key, `p${entries.size}`);
  }
  const input: Record<string, string> = Object.fromEntries([...entries].map(([files, name]) => [name, entryId(JSON.parse(files))]));
  const sheetInput: Record<string, string> = Object.fromEntries([...sheets].map(([file, name]) => [name, file]));
  [...urls.keys()].forEach((file, index) => { if (file.endsWith('.css')) sheetInput[`u${index}`] = file; });

  const outDir = resolve(root, config.outDir ?? 'dist');
  rmSync(outDir, { recursive: true, force: true });
  const bundle = async (entries: Record<string, string>, copyPublicDir: boolean): Promise<Manifest> => {
    if (!Object.keys(entries).length) return {};
    await build(mergeConfig(baseConfig(root, config), {
      logLevel: 'warn',
      build: { outDir, emptyOutDir: false, copyPublicDir, manifest: 'manifest.json', rollupOptions: { input: entries } },
    }));
    const built: Manifest = JSON.parse(readFileSync(join(outDir, 'manifest.json'), 'utf8'));
    rmSync(join(outDir, 'manifest.json'));
    return built;
  };
  const manifest: Manifest = { ...await bundle(input, true) };
  const sheetManifest = await bundle(sheetInput, false);
  const sheetFile = new Map(Object.values(sheetManifest).filter(chunk => chunk.isEntry).map(chunk => [chunk.name!, chunk.file]));
  const byName = new Map(Object.entries(manifest).filter(([, chunk]) => chunk.isEntry).map(([key, chunk]) => [chunk.name, key]));
  const urlOf = new Map([...urls].map(([file, token], index) => {
    if (!file.endsWith('.css')) {
      const bytes = readFileSync(file);
      const name = `assets/${basename(file, extname(file))}-${createHash('sha256').update(bytes).digest('base64url').slice(0, 8)}${extname(file)}`;
      mkdirSync(join(outDir, 'assets'), { recursive: true });
      writeFileSync(join(outDir, name), bytes);
      return [token, `/${name}`];
    }
    const asset = sheetFile.get(`u${index}`);
    if (!asset) throw new Error(`no built file for ${file}`);
    return [token, `/${asset}`];
  }));
  const site = new URL(config.site);
  const styleGroups = new Map<string, string[]>();
  function pageStyles(files: string[]): string[] {
    const unique = [...new Set(files)];
    if (unique.length < 2) return unique;
    const key = JSON.stringify(unique);
    const cached = styleGroups.get(key);
    if (cached) return cached;
    const directory = dirname(unique[0]!);
    if (!unique.every(file => dirname(file) === directory)) return unique;
    const sheets = unique.map(file => readFileSync(join(outDir, file), 'utf8'));
    if (sheets.some(sheet => /@(import|namespace|charset)\b/i.test(sheet))) return unique;
    const css = sheets.join('\n');
    const hash = createHash('sha256').update(css).digest('base64url').slice(0, 12);
    const file = join(directory, `page-${hash}.css`);
    writeFileSync(join(outDir, file), css);
    styleGroups.set(key, [file]);
    return [file];
  }
  const sitemap: string[] = [];
  for (const { route, rendered } of pages) {
    const file = outFile(outDir, route.path);
    mkdirSync(dirname(file), { recursive: true });
    if (rendered.body !== undefined) { writeFileSync(file, rendered.body); continue; }
    const sheetFiles = rendered.styles.map(style => sheetFile.get(sheets.get(style)!)!);
    const name = entries.get(JSON.stringify(rendered.scripts));
    const scripted = name ? chunkAssets(manifest, byName.get(name)!) : { css: [], js: '', imports: [] };
    const head = pageStyles([...sheetFiles, ...scripted.css]).map(href => `<link rel="stylesheet" href="/${href}">`).join('')
      + scripted.imports.map(href => `<link rel="modulepreload" href="/${href}">`).join('')
      + (name ? `<script type="module" src="/${scripted.js}"></script>` : '');
    let html = document(rendered.html, head);
    for (const [token, href] of urlOf) html = html.replaceAll(token, href);
    writeFileSync(file, html);
    if (route.path.endsWith('/') && route.path !== '/404/' && (!config.sitemap || !config.sitemap.filter || config.sitemap.filter(new URL(route.path, site).href))) sitemap.push(new URL(route.path, site).href);
  }
  for (const [from, to] of Object.entries(config.redirects ?? {})) {
    const file = outFile(outDir, from.endsWith('/') ? from : `${from}/`);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, redirectPage(site, from, to));
  }
  if (config.sitemap !== false) {
    writeFileSync(join(outDir, 'sitemap-0.xml'), `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${sitemap.sort().map(loc => `<url><loc>${loc}</loc></url>`).join('')}</urlset>`);
    writeFileSync(join(outDir, 'sitemap-index.xml'), `<?xml version="1.0" encoding="UTF-8"?><sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><sitemap><loc>${new URL('/sitemap-0.xml', site)}</loc></sitemap></sitemapindex>`);
  }
  const page404 = join(outDir, '404', 'index.html');
  try { writeFileSync(join(outDir, '404.html'), readFileSync(page404)); rmSync(dirname(page404), { recursive: true }); } catch {}
  return { pages: pages.length, outDir };
}

export async function devSite(root: string, port?: number) {
  const config = await loadSite(root);
  const server = await createServer(mergeConfig(baseConfig(root, config), { appType: 'custom', server: { port } }));
  server.middlewares.use(async (req, res, next) => {
    try {
      const path = new URL(req.url ?? '/', 'http://x').pathname;
      const target = config.redirects?.[path] ?? config.redirects?.[path.replace(/\/?$/, '/')];
      if (target) { res.statusCode = 302; res.setHeader('location', target); res.end(); return; }
      const { docs, routes } = await collectRoutes(server, root, config);
      const route = routes.find(r => r.path === path || r.path === `${path}/`) ?? (path === '/404.html' ? routes.find(r => r.path === '/404/') : undefined);
      if (!route) { next(); return; }
      const rendered = await renderRoute(server, config, docs, route);
      if (rendered.body !== undefined) { res.end(rendered.body); return; }
      const files = [...rendered.styles, ...rendered.scripts];
      const head = files.length ? `<script type="module" src="/@id/__x00__${entryId(files)}"></script>` : '';
      res.setHeader('content-type', 'text/html; charset=utf-8');
      res.end(await server.transformIndexHtml(path, document(rendered.html, head)));
    } catch (error) {
      server.ssrFixStacktrace(error as Error);
      next(error);
    }
  });
  await server.listen();
  server.printUrls();
  return server;
}
