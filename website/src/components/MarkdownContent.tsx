/** @jsxImportSource @0001-labs/docs-kit */
import { type Ctx } from '@0001-labs/docs-kit/jsx-runtime';

export default function MarkdownContent(ctx: Ctx) {
  return <><div class="markdown-content" data-ds-prose><ctx.Slot /></div></>;
}
