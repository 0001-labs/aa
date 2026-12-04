/** @jsxImportSource @0001-labs/docs-kit */
import { type Ctx } from '@0001-labs/docs-kit/jsx-runtime';
import { assets } from '@0001-labs/docs-kit';

const files = assets(import.meta.url, { scripts: ["./Sidebar.client.ts"], scoped: './Sidebar.scoped.css' });

export default async function Sidebar(ctx: Ctx<any>) {
  ctx.use(files);
  const { entries = ctx.locals.route.sidebar, label = "Documentation" } = ctx.props;
  return ctx.scope(files.cid, <><ds-sidebar label={label} expand-icon="chevron-down" collapse-icon="chevron-up" data-entries={JSON.stringify(entries)}></ds-sidebar>{" "}</>);
}
