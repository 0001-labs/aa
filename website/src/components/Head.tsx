/** @jsxImportSource @0001-labs/docs-kit */
import { type Ctx } from '@0001-labs/docs-kit/jsx-runtime';
import { assets } from '@0001-labs/docs-kit';
import { Head as Default } from '@0001-labs/docs-kit/layout/DocPage';


const fontsOrigin = 'https://designsystem1.com';
const licensedFonts = `${fontsOrigin}/ds1/licensed/v1/fonts.css`;
const files = assets(import.meta.url, { scripts: ["./Head.client.ts","./Head.client-2.ts"] });

export default function Head(ctx: Ctx) {
  ctx.use(files);
  return <><Default><ctx.Slot /></Default>{" "}<link rel="stylesheet" href="/ds1/one.css" />{" "}<link rel="stylesheet" href="/ds1/prose.css" />{" "}<link rel="preconnect" href={fontsOrigin} crossorigin="" />{" "}<link rel="stylesheet" href={licensedFonts} media="print" onload="this.media='all'" />{" "}</>;
}
