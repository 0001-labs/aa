import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { InlineConfig, Plugin } from 'vite';
import { scopeId } from './assets';
import { scopeCss } from './css-scope';
import { KIT, markdownPlugin } from './markdown';
import type { SiteConfig } from './site';

export const KIT_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const ENTRY = 'virtual:docs-kit/entry';
const ASSET = /\.(png|jpe?g|gif|svg|webp|avif|ico|woff2?|ttf|otf|mp4|webm|mp3|wav|pdf)$/i;

export const entryId = (files: readonly string[]) => `${ENTRY}?f=${Buffer.from(JSON.stringify(files)).toString('base64url')}`;

export type UrlRegistry = Map<string, string>;
export const urlToken = (index: number) => `__DOCS_KIT_URL_${index}__`;

export function kitPlugins(config: SiteConfig, urls?: UrlRegistry): Plugin[] {
  return [
    markdownPlugin(config),
    {
      name: 'docs-kit:scoped-css',
      enforce: 'pre',
      transform(code, id) {
        if (/\.scoped\.css(\?|$)/.test(id)) return { code: scopeCss(code, scopeId(id)), map: null };
      },
    },
    {
      name: 'docs-kit:entries',
      resolveId(id) {
        if (id.startsWith(ENTRY)) return `\0${id}`;
      },
      load(id) {
        if (!id.startsWith(`\0${ENTRY}`)) return;
        const files: string[] = JSON.parse(Buffer.from(new URL(id.slice(1), 'virtual:/').searchParams.get('f')!, 'base64url').toString());
        return files.map(file => `import ${JSON.stringify(file)};`).join('\n');
      },
    },
    ...(urls ? [{
      name: 'docs-kit:ssr-urls',
      enforce: 'pre' as const,
      async resolveId(source, importer, options) {
        if (!options?.ssr || /[?&](raw|inline)\b/.test(source)) return;
        const bare = source.replace(/\?.*$/, '');
        if (!/[?&]url\b/.test(source) && !ASSET.test(bare)) return;
        const resolved = await this.resolve(bare, importer, { skipSelf: true });
        if (!resolved) return;
        return `\0docs-kit-url:${resolved.id}`;
      },
      load(id) {
        if (!id.startsWith('\0docs-kit-url:')) return;
        const file = id.slice('\0docs-kit-url:'.length);
        if (!urls.has(file)) urls.set(file, urlToken(urls.size));
        return `export default ${JSON.stringify(urls.get(file))};`;
      },
    } satisfies Plugin] : []),
  ];
}

export function baseConfig(root: string, config: SiteConfig, urls?: UrlRegistry): InlineConfig {
  const site = config.vite ?? {};
  return {
    ...site,
    root,
    configFile: false,
    publicDir: resolve(root, config.publicDir ?? 'public'),
    resolve: {
      ...site.resolve,
      alias: [
        { find: new RegExp(`^${KIT}/(jsx-runtime|jsx-dev-runtime)$`), replacement: `${KIT_DIR}/src/$1.ts` },
        { find: new RegExp(`^${KIT}$`), replacement: `${KIT_DIR}/src/index.ts` },
        { find: /^@ds1\//, replacement: `${resolve(root, config.ds1)}/` },
        { find: new RegExp(`^${KIT}/layout/(.*)$`), replacement: `${KIT_DIR}/layout/$1` },
        ...(Array.isArray(site.resolve?.alias) ? site.resolve.alias : Object.entries(site.resolve?.alias ?? {}).map(([find, replacement]) => ({ find, replacement: replacement as string }))),
      ],
    },
    plugins: [...kitPlugins(config, urls), ...((site.plugins ?? []) as Plugin[])],
  };
}
