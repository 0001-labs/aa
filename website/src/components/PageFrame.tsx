/** @jsxImportSource @0001-labs/docs-kit */
import { type Ctx, Fragment } from '@0001-labs/docs-kit/jsx-runtime';
import Frame from '@0001-labs/docs-kit/layout/Frame';

export default function PageFrame(ctx: Ctx) {
  return <><Frame resizeKey="aa-sidebar-width">{" "}<Fragment slot="header"><ctx.Slot name="header" /></Fragment>{" "}<Fragment slot="sidebar"><ctx.Slot name="sidebar" /></Fragment>{" "}<ctx.Slot />{" "}</Frame>{" "}<script src="/google-analytics.js" defer set:html={""} /></>;
}
