import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { cidOf } from './css-scope';

export type ComponentAssets = { scripts: string[]; styles: string[]; cid: string };

export const scopeKey = (path: string) => {
  const at = path.lastIndexOf('/src/');
  return at < 0 ? path.split('/').slice(-2).join('/') : path.slice(at + 5);
};

export const scopeId = (path: string) => cidOf(scopeKey(path.replace(/\?.*$/, '')));

export function assets(moduleUrl: string, files: { scripts?: string[]; styles?: string[]; scoped?: string }): ComponentAssets {
  const resolve = (file: string) => /^[./]/.test(file) ? fileURLToPath(new URL(file, moduleUrl)) : createRequire(moduleUrl).resolve(file);
  const scoped = files.scoped ? resolve(files.scoped) : null;
  return {
    scripts: (files.scripts ?? []).map(resolve),
    styles: [...(files.styles ?? []).map(resolve), ...(scoped ? [scoped] : [])],
    cid: scoped ? scopeId(scoped) : '',
  };
}
