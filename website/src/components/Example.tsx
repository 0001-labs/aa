/** @jsxImportSource @0001-labs/docs-kit */
import { type Ctx } from '@0001-labs/docs-kit/jsx-runtime';
import { assets } from '@0001-labs/docs-kit';
import { EXAMPLES } from '../lib/examples';

const files = assets(import.meta.url, { scripts: ["./Example.client.ts"], scoped: './Example.scoped.css' });

export default function Example(ctx: Ctx) {
  ctx.use(files);
  const { name } = ctx.props as { name: string };
  const example = EXAMPLES[name];
  if (!example) throw new Error(`No example named "${name}"`);
  const { title, hint, source = true, ...options } = example;
  return ctx.scope(files.cid, <><figure class="aa-example not-content" data-ds-not-prose data-aa-example={JSON.stringify(options)} data-source={source ? '' : undefined}>{" "}{(title || hint) && <figcaption>{title && <p class="aa-example-title">{title}</p>}{hint && <p class="aa-example-hint">{hint}</p>}</figcaption>}{" "}<div class="aa-example-panes">{" "}<div class="aa-example-editor" data-docs-editor-grid></div>{" "}{source && <p class="aa-example-label">What it stores</p>}{" "}{source && <div class="aa-example-stored"><aside class="aa-example-comments" hidden></aside><pre class="aa-example-source"></pre></div>}{" "}</div>{" "}{options.sourceComments && <><ds-button data-aa-download>Download Markdown</ds-button><p role="status" data-aa-download-status></p></>}{" "}</figure>{" "}</>);
}
