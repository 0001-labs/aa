/** @jsxImportSource @0001-labs/docs-kit */
import type { Component, Ctx } from '@0001-labs/docs-kit/jsx-runtime';
import type { Frontmatter, Heading } from '../src/site';

export default function StandalonePage(ctx: Ctx<{ frontmatter: Frontmatter; headings?: Heading[] }>) {
  ctx.locals.route = ctx.locals.makeRoute(ctx.props.frontmatter, ctx.props.headings);
  const Page = ctx.locals.docPage as Component;
  return <Page>{ctx.props.children}</Page>;
}
