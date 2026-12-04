import postcss from 'postcss';
import selectorParser from 'postcss-selector-parser';

const isPseudoElement = (node: selectorParser.Node) =>
  node.type === 'pseudo' && (node.value.startsWith('::') || /^:(?:before|after|first-line|first-letter)$/i.test(node.value));

function scopeSelector(selector: string, cid: string): string {
  return selectorParser(root => {
    root.each(complex => {
      const compounds: selectorParser.Node[][] = [[]];
      complex.each(node => { if (node.type === 'combinator') compounds.push([]); else compounds.at(-1)!.push(node); });
      for (const compound of compounds) {
        const global = compound.find(node => node.type === 'pseudo' && node.value === ':global');
        if (global) {
          const inner = (global as selectorParser.Pseudo).nodes.map(n => n.toString()).join(', ');
          global.replaceWith(selectorParser.string({ value: inner, spaces: { ...global.spaces } }));
          continue;
        }
        if (!compound.length) continue;
        const where = selectorParser.pseudo({ value: ':where', nodes: [selectorParser.selector({ nodes: [selectorParser.className({ value: `c-${cid}` })] } as any)] });
        const pseudoElement = compound.find(isPseudoElement);
        if (pseudoElement) complex.insertBefore(pseudoElement as never, where);
        else complex.insertAfter(compound.at(-1)! as never, where);
      }
    });
  }).processSync(selector);
}

export function scopeCss(css: string, cid: string): string {
  const root = postcss.parse(css);
  root.walkRules(rule => {
    if (rule.parent?.type === 'atrule' && /keyframes$/i.test((rule.parent as postcss.AtRule).name)) return;
    rule.selector = scopeSelector(rule.selector, cid);
  });
  return root.toString();
}

export function unwrapGlobal(css: string): string {
  const root = postcss.parse(css);
  root.walkRules(rule => {
    if (!rule.selector.includes(':global')) return;
    rule.selector = selectorParser(selectors => {
      selectors.walkPseudos(pseudo => {
        if (pseudo.value === ':global') pseudo.replaceWith(selectorParser.string({ value: pseudo.nodes.map(n => n.toString()).join(', '), spaces: { ...pseudo.spaces } }));
      });
    }).processSync(rule.selector);
  });
  return root.toString();
}

export const cidOf = (path: string) => {
  let hash = 2166136261;
  for (const char of path) hash = Math.imul(hash ^ char.charCodeAt(0), 16777619);
  return (hash >>> 0).toString(36).slice(0, 6);
};
