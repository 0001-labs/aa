export { assets, scopeId, type ComponentAssets } from './assets';
export { Fragment, jsx, raw, type Child, type Component, type Ctx, type VNode } from './jsx-runtime';
export { render, type Page, type Rendered } from './render';

export const defineVars = (vars: Record<string, unknown>, code: string) =>
  `(function(){${Object.entries(vars).map(([key, value]) => `const ${key} = ${JSON.stringify(value)};`).join('')}\n${code}\n})();`;
export { defineSite, type DocRoute, type SiteConfig } from './site';
