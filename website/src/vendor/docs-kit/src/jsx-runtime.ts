export const RAW = Symbol.for('docs-kit.raw');
export const Fragment = Symbol.for('docs-kit.fragment') as unknown as Component;

export type Raw = { readonly [RAW]: string };
type SyncChild = Raw | VNode | string | number | bigint | boolean | null | undefined | readonly Child[];
export type Child = SyncChild | Promise<SyncChild>;
export type Props = Record<string, unknown> & { children?: Child };
export type Component<P = any> = (ctx: Ctx<P>) => Child | Promise<Child>;
export type VNode = { readonly type: string | Component; readonly props: Props; scopes?: string[] };

export type Slots = {
  has(name: string): boolean;
  render(name: string): Promise<string>;
};

export type Assets = { scripts?: readonly string[]; styles?: readonly string[] };

export type Ctx<P = Record<string, any>> = {
  props: P & { children?: Child };
  slots: Slots;
  Slot: Component<{ name?: string }>;
  url: URL;
  site: URL | undefined;
  params: Record<string, string | undefined>;
  locals: Record<string, any>;
  use(assets: Assets): void;
  scope(cid: string, node: Child): Child;
};

export const raw = (html: string): Raw => ({ [RAW]: html });
export const isRaw = (value: unknown): value is Raw => typeof value === 'object' && value !== null && RAW in value;
export const isVNode = (value: unknown): value is VNode => typeof value === 'object' && value !== null && 'type' in value && 'props' in value;

export function jsx(type: VNode['type'], props: Props, key?: unknown): VNode {
  return { type, props: key === undefined ? props : { ...props, key } };
}

export const jsxs = jsx;
export const jsxDEV = jsx;

export declare namespace JSX {
  type Element = VNode;
  type ElementType = string | ((ctx: any) => unknown);
  interface IntrinsicElements { [name: string]: any }
  interface ElementChildrenAttribute { children: {} }
  type LibraryManagedAttributes<C, P> = C extends (ctx: Ctx<infer Props>) => unknown ? Partial<Props> & { slot?: string; children?: Child } & Record<string, unknown> : P;
}
