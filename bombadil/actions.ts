import { extract, registerCustomAction, type ActionTemplate } from "@antithesishq/bombadil/browser";

type Problem = { kind: string; detail: string; value: string };
type Harness = { problems: Problem[]; changes: number; editor: { value: string; element: HTMLElement }; reset(markdown?: string): void; undoRedoAll(): void; dark(on: boolean): void; check(): void };
const aa = (window: Window) => (window as unknown as { aa?: Harness }).aa;
const target = (document: Document) => {
  const active = document.activeElement;
  return (active && active !== document.body ? active : document.querySelector("#editor [contenteditable=true]")) ?? document.body;
};
const blocks = (document: Document) => [...document.querySelectorAll<HTMLElement>("#editor [contenteditable=true], #editor [data-cell]")];

export const page = extract(state => {
  const harness = aa(state.window);
  const active = state.document.activeElement;
  return {
    ready: !!harness,
    problems: (harness?.problems ?? []).map(problem => problem.kind + ": " + problem.detail + (problem.value ? " || " + problem.value : "")),
    editing: !!active?.closest?.("#editor"),
    blocks: state.document.querySelectorAll("#editor .aa-block").length,
    value: harness?.editor.value.slice(0, 2000) ?? "",
    log: (state.window as unknown as { aaLog?: string[] }).aaLog ?? [],
    done: !!(state.window as unknown as { aaDone?: boolean }).aaDone,
  };
});

export const place = registerCustomAction("place", async (document: Document, window: Window, index: number, where: number) => {
  const all = blocks(document);
  if (!all.length) return;
  const block = all[index % all.length];
  block.focus();
  const range = document.createRange();
  const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT);
  const texts: Text[] = [];
  for (let node = walker.nextNode(); node; node = walker.nextNode()) if (!(node.parentElement?.closest(".aa-syntax"))) texts.push(node as Text);
  if (!texts.length) { range.selectNodeContents(block); range.collapse(where === 0); }
  else if (where === 0) range.setStart(texts[0], 0);
  else if (where === 2) range.setStart(texts[texts.length - 1], texts[texts.length - 1].length);
  else { const text = texts[Math.floor(texts.length / 2)]; range.setStart(text, Math.floor(text.length / 2)); }
  range.collapse(true);
  const selection = window.getSelection()!;
  selection.removeAllRanges();
  selection.addRange(range);
});

export const at = registerCustomAction("at", async (document: Document, window: Window, selector: string, where: number) => {
  const element = document.querySelector<HTMLElement>("#editor " + selector);
  if (!element) { ((window as unknown as { aaLog?: string[] }).aaLog ??= []).push("nothing matches " + selector); return; }
  const editable = (element.isContentEditable ? element : element.querySelector<HTMLElement>("[contenteditable=true]")) ?? element;
  (editable.closest<HTMLElement>("[contenteditable=true]") ?? editable).focus();
  const walker = document.createTreeWalker(editable, NodeFilter.SHOW_TEXT);
  const texts: Text[] = [];
  for (let node = walker.nextNode(); node; node = walker.nextNode()) if (!node.parentElement?.closest(".aa-syntax")) texts.push(node as Text);
  const range = document.createRange();
  if (!texts.length) { range.selectNodeContents(editable); range.collapse(where === 0); }
  else if (where === 0) range.setStart(texts[0], 0);
  else range.setStart(texts[texts.length - 1], texts[texts.length - 1].length);
  range.collapse(true);
  window.getSelection()!.removeAllRanges();
  window.getSelection()!.addRange(range);
});

export const span = registerCustomAction("span", async (document: Document, window: Window, from: number, to: number) => {
  const all = blocks(document);
  if (all.length < 1) return;
  const a = all[from % all.length], b = all[to % all.length];
  a.focus();
  const range = document.createRange();
  const first = document.createTreeWalker(a, NodeFilter.SHOW_TEXT).nextNode();
  const lastWalker = document.createTreeWalker(b, NodeFilter.SHOW_TEXT);
  let last: Node | null = null;
  for (let node = lastWalker.nextNode(); node; node = lastWalker.nextNode()) last = node;
  if (!first || !last) return;
  const selection = window.getSelection()!;
  selection.removeAllRanges();
  selection.setBaseAndExtent(first, Math.min(1, first.textContent?.length ?? 0), last, Math.max(0, (last.textContent?.length ?? 0) - 1));
  void range;
});

export const key = registerCustomAction("key", async (document: Document, _window: Window, name: string, shift: boolean, meta: boolean, alt: boolean) => {
  const code = name.length === 1 ? (/[0-9]/.test(name) ? "Digit" + name : "Key" + name.toUpperCase()) : name;
  const event = new KeyboardEvent("keydown", { key: name, code, shiftKey: shift, metaKey: meta, ctrlKey: false, altKey: alt, bubbles: true, cancelable: true, composed: true });
  target(document).dispatchEvent(event);
  target(document).dispatchEvent(new KeyboardEvent("keyup", { key: name, code, shiftKey: shift, metaKey: meta, altKey: alt, bubbles: true, composed: true }));
});

export const paste = registerCustomAction("paste", async (document: Document, _window: Window, text: string, html: string) => {
  const data = new DataTransfer();
  data.setData("text/plain", text);
  if (html) data.setData("text/html", html);
  target(document).dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true, composed: true }));
});

export const compose = registerCustomAction("compose", async (document: Document, _window: Window, text: string) => {
  const into = target(document);
  into.dispatchEvent(new CompositionEvent("compositionstart", { data: "", bubbles: true, composed: true }));
  into.dispatchEvent(new CompositionEvent("compositionupdate", { data: text, bubbles: true, composed: true }));
  document.execCommand("insertText", false, text);
  into.dispatchEvent(new CompositionEvent("compositionend", { data: text, bubbles: true, composed: true }));
});

export const undoRedoAll = registerCustomAction("undoRedoAll", async (_document: Document, window: Window) => { aa(window)?.undoRedoAll(); });
export const dark = registerCustomAction("dark", async (_document: Document, window: Window, on: boolean) => { aa(window)?.dark(on); });
export const reset = registerCustomAction("reset", async (_document: Document, window: Window, markdown: string) => { aa(window)?.reset(markdown); });

export const expect = registerCustomAction("expect", async (document: Document, window: Window, name: string, body: string) => {
  const harness = aa(window)!;
  const log = ((window as unknown as { aaLog?: string[] }).aaLog ??= []);
  try {
    const verdict = new Function("aa", "editor", "document", "window", body)(harness, harness.editor, document, window);
    if (verdict !== true) log.push(name + ": " + (typeof verdict === "string" ? verdict : JSON.stringify(verdict)) + " || " + JSON.stringify(harness.editor.value).slice(0, 400));
  } catch (error) {
    log.push(name + ": threw " + String(error));
  }
});

export const finish = registerCustomAction("finish", async (_document: Document, window: Window) => { (window as unknown as { aaDone?: boolean }).aaDone = true; });

export const typed = (text: string): ActionTemplate => ({ TypeText: { text: { Regexp: text.replace(/[\\|*()[\]{}.+?^$]/g, match => "\\" + match) } } });
export const press = (code: number): ActionTemplate => ({ PressKey: { code } });
