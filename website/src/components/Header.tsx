/** @jsxImportSource @0001-labs/docs-kit */
import { type Ctx } from '@0001-labs/docs-kit/jsx-runtime';
import type { DocRoute } from '@0001-labs/docs-kit';
import SourceLink from '@0001-labs/docs-kit/layout/SourceLink';
import { assets } from '@0001-labs/docs-kit';
import { version } from '../../../package.json';

const files = assets(import.meta.url, { scoped: './Header.scoped.css' });

export default function Header(ctx: Ctx) {
  ctx.use(files);
  const github = (ctx.locals.route as DocRoute).social.find(link => link.icon === 'github');
  return ctx.scope(files.cid, <>
    <a slot="brand" class="ds-button" href="/">Aa <span class="docs-version">{version}</span></a>
    {github && <div slot="bar" class="docs-header-links"><SourceLink href={github.href} label={github.label} /></div>}
  </>);
}
