import { fromHtml } from 'hast-util-from-html';
import { toString } from 'hast-util-to-string';
import { visit, SKIP } from 'unist-util-visit';

export function inspectPage(html: string) {
  const tree = fromHtml(html);
  const assets: string[] = [];
  const sidebar: string[] = [];
  const contents: string[] = [];
  const ids = new Set<string>();
  const scripts: string[] = [];
  let title = '', article = false, source = 0, examples = 0, closedSections = 0;
  visit(tree, 'element', node => {
    const { tagName, properties: props } = node;
    if (tagName === 'script') {
      if (props.src) assets.push(String(props.src));
      else if (!props.type || props.type === 'text/javascript') scripts.push(toString(node));
      return SKIP;
    }
    if (tagName === 'link' && props.href) assets.push(String(props.href));
    if (tagName === 'template' || tagName === 'noscript' || props.hidden) return SKIP;
    if (props.id) ids.add(String(props.id));
    if (tagName === 'h1' && props.id === '_top') title = toString(node).trim();
    if (props.dataDsProse != null && node.children.length) article = true;
    if (tagName === 'section' && props.dataExample) examples++;
    if (tagName === 'details' && props.dataExampleSource != null && toString(node).trim()) source++;
    if (tagName === 'nav' && (props.id === 'docs-navigation' || props.ariaLabel === 'On this page')) {
      const links = props.id === 'docs-navigation' ? sidebar : contents;
      visit(node, 'element', child => {
        if (props.id === 'docs-navigation' && child.tagName === 'details' && !child.properties.open) closedSections++;
        if (child.tagName === 'a' && !child.properties.hidden && child.properties.href && toString(child).trim()) {
          links.push(String(child.properties.href));
        }
      });
    }
  });
  return { assets, scripts, sidebar, contents, ids, title, article, source, examples, closedSections };
}
