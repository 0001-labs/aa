import { Fragment, isRaw, isVNode, RAW, raw, type Assets, type Child, type Component, type Ctx, type Props, type Raw, type VNode } from './jsx-runtime';

export type Page = {
  url: URL;
  site?: URL;
  params?: Record<string, string | undefined>;
  locals?: Record<string, any>;
};

export type Rendered = { html: string; scripts: string[]; styles: string[] };

const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr']);
const RAW_TEXT = new Set(['script', 'style']);
const BOOLEAN = /^(?:allowfullscreen|async|autofocus|autoplay|checked|controls|default|defer|disabled|disablepictureinpicture|disableremoteplayback|formnovalidate|hidden|inert|loop|nomodule|novalidate|open|playsinline|readonly|required|reversed|scoped|seamless|selected|itemscope)$/i;
const ENUMERATED = /^(?:contenteditable|draggable|spellcheck|value|autoReverse|externalResourcesRequired|focusable|preserveAlpha)$/i;
const SKIPPED = new Set(['children', 'key', 'set:html', 'set:text', 'is:raw', 'is:inline', 'is:global', 'define:vars']);

export const escapeHtml = (value: string) => value.replace(/[&<>"']/g, c => `&${{ '&': 'amp', '<': 'lt', '>': 'gt', '"': 'quot', "'": '#39' }[c]};`);
const escapeAttribute = (value: string) => value.replace(/[&"]/g, c => c === '&' ? '&amp;' : '&quot;');

function classList(value: unknown): string {
  if (!value) return '';
  if (typeof value === 'string') return value;
  if (Array.isArray(value)) return value.map(classList).filter(Boolean).join(' ');
  if (typeof value === 'object') return Object.entries(value).filter(([, on]) => on).map(([name]) => name).join(' ');
  return String(value);
}

const styleString = (value: unknown) => typeof value === 'object' && value
  ? Object.entries(value).filter(([, v]) => v != null && v !== '').map(([k, v]) => `${k.startsWith('--') ? k : k.replace(/[A-Z]/g, c => `-${c.toLowerCase()}`)}:${v}`).join(';')
  : String(value);

function attribute(key: string, value: unknown): string {
  if (value == null) return '';
  if (value === false) return ENUMERATED.test(key) ? ` ${key}="false"` : '';
  if (key === 'class:list') {
    const names = classList(value).split(/\s+/).filter(Boolean);
    return names.length ? ` class="${escapeAttribute([...new Set(names)].join(' '))}"` : '';
  }
  if (value === true && (key.startsWith('data-') || BOOLEAN.test(key))) return ` ${key}`;
  return ` ${key}="${escapeAttribute(key === 'style' ? styleString(value) : String(value))}"`;
}

function attributes(props: Props, scopes: readonly string[] = []): string {
  const merged: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(props)) {
    if (SKIPPED.has(key)) continue;
    if (key === 'class:list' || key === 'class') {
      merged['class:list'] = [merged['class:list'], key === 'class' ? value : classList(value)];
      continue;
    }
    merged[key] = value;
  }
  if (scopes.length) merged['class:list'] = [merged['class:list'], scopes.map(cid => `c-${cid}`)];
  return Object.entries(merged).map(([key, value]) => attribute(key, value)).join('');
}

export function markScope(cid: string, node: Child): Child {
  if (node == null || typeof node !== 'object' || isRaw(node)) return node;
  if (node instanceof Promise) return node.then(value => { markScope(cid, value); return value; });
  if (Array.isArray(node)) { node.forEach(child => markScope(cid, child)); return node; }
  const vnode = node as VNode;
  if (typeof vnode.type === 'string') (vnode.scopes ??= []).includes(cid) || vnode.scopes.push(cid);
  else if (typeof vnode.type === 'function' && typeof vnode.props.class === 'string') (vnode.props as Props).class = `${vnode.props.class} c-${cid}`;
  markScope(cid, vnode.props.children);
  return node;
}

type Sink = { scripts: Set<string>; styles: Set<string>; page: Page };

function slotsOf(children: Child): Map<string, Child[]> {
  const slots = new Map<string, Child[]>();
  const add = (name: string, child: Child) => { if (!slots.has(name)) slots.set(name, []); slots.get(name)!.push(child); };
  const walk = (child: Child) => {
    if (Array.isArray(child)) { child.forEach(walk); return; }
    if (isVNode(child) && typeof child.props.slot === 'string') {
      const { slot, ...props } = child.props;
      add(slot as string, { ...child, props });
      return;
    }
    if (child == null || child === false || child === true) return;
    if (typeof child === 'string' && !child.trim()) { add('default', child); return; }
    add('default', child);
  };
  walk(children);
  if (slots.get('default')?.every(child => typeof child === 'string' && !child.trim())) slots.delete('default');
  return slots;
}

async function renderComponent(component: Component, props: Props, sink: Sink): Promise<string> {
  const { children, ...rest } = props;
  const slots = slotsOf(children);
  const ctx: Ctx = {
    props: { ...rest, children },
    slots: { has: name => slots.has(name), render: name => renderChild(slots.get(name) ?? null, sink) },
    Slot: ({ props: { name = 'default', children: fallback } }) => slots.has(name) ? slots.get(name)! : fallback,
    url: sink.page.url,
    site: sink.page.site,
    params: sink.page.params ?? {},
    locals: sink.page.locals ?? {},
    use: ({ scripts = [], styles = [] }: Assets) => { scripts.forEach(s => sink.scripts.add(s)); styles.forEach(s => sink.styles.add(s)); },
    scope: markScope,
  };
  return renderChild(await component(ctx), sink);
}

async function renderChild(child: Child, sink: Sink, inRawText = false): Promise<string> {
  if (child == null || child === false || child === true) return '';
  if (child instanceof Promise) return renderChild(await child, sink, inRawText);
  if (typeof child === 'string') return inRawText ? child : escapeHtml(child);
  if (typeof child === 'number' || typeof child === 'bigint') return String(child);
  if (Array.isArray(child)) {
    let out = '';
    for (const item of child) out += await renderChild(item, sink, inRawText);
    return out;
  }
  if (isRaw(child)) return (child as Raw)[RAW];
  const { type, props, scopes } = child as VNode;
  const inner = async (rawText = false) => 'set:html' in props
    ? props['set:html'] == null ? '' : isRaw(props['set:html']) ? (props['set:html'] as Raw)[RAW] : String(await props['set:html'])
    : 'set:text' in props ? escapeHtml(String(props['set:text'] ?? '')) : renderChild(props.children ?? null, sink, rawText);
  if (type === Fragment) return inner();
  if (typeof type === 'function') return renderComponent(type, props, sink);
  const open = `<${type}${attributes(props, scopes)}>`;
  if (VOID.has(type)) return open;
  return `${open}${await inner(RAW_TEXT.has(type))}</${type}>`;
}

export async function render(node: Child, page: Page): Promise<Rendered> {
  const sink: Sink = { scripts: new Set(), styles: new Set(), page };
  const html = await renderChild(node, sink);
  return { html, scripts: [...sink.scripts], styles: [...sink.styles] };
}

export { raw };
