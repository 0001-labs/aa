import { resolve } from 'node:path';
import { buildSite, devSite } from './generate';

const [command = 'build', root = '.', ...rest] = process.argv.slice(2);
const port = rest.includes('--port') ? Number(rest[rest.indexOf('--port') + 1]) : undefined;
if (command === 'build') {
  const started = Date.now();
  const { pages, outDir } = await buildSite(resolve(root));
  console.log(`${pages} pages → ${outDir} in ${((Date.now() - started) / 1000).toFixed(1)}s`);
} else if (command === 'dev') await devSite(resolve(root), port);
else throw new Error(`docs-kit ${command}: use build or dev`);
