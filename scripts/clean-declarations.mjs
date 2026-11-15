import { readdirSync, rmSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

/** Remove declaration emit output so incremental builds cannot keep deleted sources. */
const dist = fileURLToPath(new URL('../dist/', import.meta.url));

function cleanDeclarations(dir) {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    const stat = statSync(path);
    if (stat.isDirectory()) cleanDeclarations(path);
    else if (name.endsWith('.d.ts')) rmSync(path);
  }
}

if (statSync(dist, { throwIfNoEntry: false })?.isDirectory()) cleanDeclarations(dist);