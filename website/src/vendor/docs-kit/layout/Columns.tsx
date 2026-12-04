/** @jsxImportSource @0001-labs/docs-kit */
import { type Ctx } from '@0001-labs/docs-kit/jsx-runtime';
import { assets } from '@0001-labs/docs-kit';

const files = assets(import.meta.url, { scripts: ["./Columns.client.ts"], scoped: './Columns.scoped.css' });

export default async function Columns(ctx: Ctx<any>) {
  ctx.use(files);
  const { toc } = ctx.locals.route;
  const { resizeKey = 'docs-contents-width' } = ctx.props;
  return ctx.scope(files.cid, <><ds-page class="docs-columns" layout="inspector" resizable={Boolean(toc)} aside-width="12" resize-key={resizeKey} divided={Boolean(toc)}>{" "}<div class="main-pane"><ctx.Slot /></div>{" "}{toc && <aside {...{ slot: 'aside' }} class="docs-contents"><ctx.Slot name="right-sidebar" /></aside>}{" "}</ds-page>{" "}</>);
}
