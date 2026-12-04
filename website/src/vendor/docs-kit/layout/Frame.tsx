/** @jsxImportSource @0001-labs/docs-kit */
import { type Ctx } from '@0001-labs/docs-kit/jsx-runtime';
import { assets } from '@0001-labs/docs-kit';

const files = assets(import.meta.url, { scripts: ["./Frame.client.ts"], scoped: './Frame.scoped.css' });

export default async function Frame(ctx: Ctx<any>) {
  ctx.use(files);
  const { hasSidebar = ctx.locals.route?.hasSidebar, resizeKey = 'docs-sidebar-width', id, className } = ctx.props;
  return ctx.scope(files.cid, <ds-app id={id} class:list={['docs-app', className]} name={ctx.locals.route?.siteTitle ?? 'Docs'} layout={hasSidebar ? 'sidebar' : 'column'} nav-width="8" resize-key={resizeKey} grid-anchor="top" flush>{" "}<ctx.Slot name="header" />{" "}{hasSidebar && <aside slot="nav" class="docs-navigation" aria-label="Documentation navigation"><ctx.Slot name="sidebar" /></aside>}{" "}<ctx.Slot />{" "}</ds-app>);
}
