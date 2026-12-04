// @vitest-environment node
import { createHash } from 'node:crypto';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { expect, test } from 'vite-plus/test';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const { default: exports } = await import(pathToFileURL(resolve(root, 'sync.exports.mjs')).href);

function hashFiles(files: Map<string, string | Buffer>) {
  return [...files.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([path, data]) => [path, createHash('sha256').update(data).digest('hex')] as const);
}

function exportManifest(distDeclarations: string[]) {
  return hashFiles(
    exports.exports.build.files({
      options: { entries: [] },
      exists: (path: string) => path === 'dist/aa.js' || path === 'LICENSE',
      read: (path: string) => (path.endsWith('.js') ? Buffer.from('export {};\n') : Buffer.from(`/* ${path} */\n`)),
      tree: (path: string) =>
        path === 'dist'
          ? new Map(distDeclarations.map(file => [file, 'export {};\n']))
          : new Map([['context.css', ':root { color: inherit; }']]),
    }),
  );
}

test('Sync 1 export matches a clean declaration tree', () => {
  const withOrphan = exportManifest(['index.d.ts', 'table-of-contents.d.ts']);
  const clean = exportManifest(['index.d.ts']);
  expect(withOrphan).not.toEqual(clean);
  expect(withOrphan.map(([path]) => path)).toContain('table-of-contents.d.ts');
  expect(clean.map(([path]) => path)).not.toContain('table-of-contents.d.ts');
});