import { extract, registerCustomAction, type ActionTemplate } from "@antithesishq/bombadil/browser";

type Problem = { kind: string; detail: string; value: string };
type Harness = { problems: Problem[]; changes: number; editor: { value: string; element: HTMLElement }; reset(markdown?: string): void; undoRedoAll(): void; undoRedoKeys(): Promise<void>; dark(on: boolean): void; check(): void };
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
    value: harness?.editor.value.slice(0, 2000).toWellFormed() ?? "",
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

export const at = registerCustomAction("at", async (document: Document, window: Window, selector: string, where: number, after = false) => {
  const element = document.querySelector<HTMLElement>("#editor " + selector);
  if (!element) { ((window as unknown as { aaLog?: string[] }).aaLog ??= []).push("nothing matches " + selector); return; }
  const editable = (element.isContentEditable ? element : element.querySelector<HTMLElement>("[contenteditable=true]")) ?? element;
  (editable.closest<HTMLElement>("[contenteditable=true]") ?? editable).focus();
  const walker = document.createTreeWalker(editable, NodeFilter.SHOW_TEXT);
  const texts: Text[] = [];
  for (let node = walker.nextNode(); node; node = walker.nextNode()) if (!node.parentElement?.closest(".aa-syntax")) texts.push(node as Text);
  const range = document.createRange();
  if (!texts.length) { range.selectNodeContents(editable); range.collapse(where === 0); }
  else {
    let left = where < 0 ? Infinity : where, node = texts[texts.length - 1], offset = node.length;
    for (const [index, text] of texts.entries()) {
      if (left < text.length || (left === text.length && !(after && texts[index + 1]))) { node = text; offset = left; break; }
      left -= text.length;
    }
    range.setStart(node, offset);
  }
  range.collapse(true);
  window.getSelection()!.removeAllRanges();
  window.getSelection()!.addRange(range);
});

export const at_start_of = registerCustomAction("at_start_of", async (document: Document, window: Window, selector: string) => {
  const element = document.querySelector<HTMLElement>("#editor " + selector);
  if (!element) { ((window as unknown as { aaLog?: string[] }).aaLog ??= []).push("nothing matches " + selector); return; }
  (element.closest<HTMLElement>("[contenteditable=true]") ?? element).focus();
  window.getSelection()!.collapse(element, 0);
});

export const pick = registerCustomAction("pick", async (document: Document, window: Window, selector: string, from: number, to: number) => {
  const element = document.querySelector<HTMLElement>("#editor " + selector);
  if (!element) { ((window as unknown as { aaLog?: string[] }).aaLog ??= []).push("nothing matches " + selector); return; }
  const editable = (element.isContentEditable ? element : element.querySelector<HTMLElement>("[contenteditable=true]")) ?? element;
  (editable.closest<HTMLElement>("[contenteditable=true]") ?? editable).focus();
  const walker = document.createTreeWalker(editable, NodeFilter.SHOW_TEXT);
  const texts: Text[] = [];
  for (let node = walker.nextNode(); node; node = walker.nextNode()) if (!node.parentElement?.closest(".aa-syntax")) texts.push(node as Text);
  const point = (where: number): [Text, number] => {
    let left = where;
    for (const text of texts) { if (left <= text.length) return [text, left]; left -= text.length; }
    const last = texts[texts.length - 1];
    return [last, last.length];
  };
  if (!texts.length) return;
  const [a, b] = [point(from), point(to)];
  window.getSelection()!.setBaseAndExtent(a[0], a[1], b[0], b[1]);
});

export const aa_select = registerCustomAction("aa_select", async (_document: Document, window: Window, fromBlock: number, fromOffset: number, toBlock: number, toOffset: number) => {
  const aa = (window as unknown as { aa: { editor: { focus(): void; selectRange(start: number, end?: number): void; value: string } } }).aa;
  const blocks = aa.editor.value.split("\n\n");
  const at = (block: number, offset: number) => blocks.slice(0, block).reduce((sum, each) => sum + each.length + 2, 0) + offset;
  aa.editor.focus();
  aa.editor.selectRange(at(fromBlock, fromOffset), at(toBlock, toOffset));
});

export const press_on = registerCustomAction("press_on", async (document: Document, window: Window, selector: string, inside = "") => {
  const host = document.querySelector<HTMLElement>("#editor " + selector);
  const element = inside ? host?.shadowRoot?.querySelector<HTMLElement>(inside) : host;
  if (!element) { ((window as unknown as { aaLog?: string[] }).aaLog ??= []).push("nothing matches " + selector); return; }
  element.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, cancelable: true, composed: true }));
  element.click();
});

export const focus_on = registerCustomAction("focus_on", async (document: Document, _window: Window, selector: string) => { document.querySelector<HTMLElement>("#editor " + selector)?.focus(); });

export const click_at = registerCustomAction("click_at", async (document: Document, _window: Window, x: number, y: number) => {
  const target = document.elementFromPoint(x, y) as HTMLElement | null;
  if (!target) return;
  const at = { bubbles: true, cancelable: true, composed: true, clientX: x, clientY: y, button: 0 };
  target.dispatchEvent(new PointerEvent("pointerdown", at));
  target.dispatchEvent(new MouseEvent("mousedown", at));
  target.closest<HTMLElement>("[contenteditable=true], button, a, input, textarea, select, [tabindex]")?.focus({ preventScroll: true });
  target.dispatchEvent(new PointerEvent("pointerup", at));
  target.dispatchEvent(new MouseEvent("mouseup", at));
  target.click();
});

export const drag_block = registerCustomAction("drag_block", async (document: Document, window: Window, from: number, to: number, below: boolean, across = 0.5) => {
  const all = [...document.querySelectorAll<HTMLElement>("#editor > .aa-block")];
  if (all.length < 2) return;
  const source = all[((from % all.length) + all.length) % all.length], target = all[((to % all.length) + all.length) % all.length];
  const pause = (ms: number) => new Promise(done => window.setTimeout(done, ms));
  const box = source.getBoundingClientRect(), goal = target.getBoundingClientRect();
  const x = box.left + box.width / 2, endX = goal.left + goal.width * across, y = box.top + Math.min(box.height / 2, 10), endY = goal.top + goal.height * (below ? 0.85 : 0.15);
  const capture = window.Element.prototype.setPointerCapture;
  window.Element.prototype.setPointerCapture = function (this: Element, id: number) { if (id !== 7) capture.call(this, id); };
  const fire = (type: string, at: number, buttons: number, far = 0) => { const clientX = x + (endX - x) * far; (document.elementFromPoint(clientX, at) ?? source).dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, composed: true, pointerId: 7, isPrimary: true, pointerType: "mouse", clientX, clientY: at, button: 0, buttons })); };
  fire("pointerdown", y, 1);
  await pause(500);
  for (let step = 1; step <= 12; step++) { fire("pointermove", y + (endY - y) * step / 12, 1, step / 12); await pause(20); }
  fire("pointerup", endY, 0, 1);
  await pause(700);
  window.Element.prototype.setPointerCapture = capture;
});

export const box_blocks = registerCustomAction("box_blocks", async (document: Document, window: Window, from: number, to: number, overWords: boolean) => {
  const all = document.querySelectorAll<HTMLElement>("#editor > .aa-block"), first = all[from].getBoundingClientRect(), last = all[to].getBoundingClientRect(), down = from <= to;
  const x = overWords ? first.left + 30 : first.left - 12, y = down ? first.top + 3 : first.bottom - 3, endX = last.left + 120, endY = down ? last.top + last.height / 2 : last.bottom - last.height / 2;
  const fire = (type: string, clientX: number, clientY: number, buttons: number) => (document.elementFromPoint(clientX, clientY) ?? document.body).dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, composed: true, pointerId: 7, isPrimary: true, pointerType: "mouse", clientX, clientY, button: 0, buttons, altKey: overWords }));
  fire("pointerdown", x, y, 1);
  for (let step = 1; step <= 8; step++) { fire("pointermove", x + (endX - x) * step / 8, y + (endY - y) * step / 8, 1); await new Promise(done => window.setTimeout(done, 16)); }
  fire("pointerup", endX, endY, 0);
  await new Promise(done => window.setTimeout(done, 100));
});

export const drag_grip = registerCustomAction("drag_grip", async (document: Document, window: Window, selector: string, across: number) => {
  const grip = document.querySelector<HTMLElement>("#editor " + selector);
  if (!grip) { ((window as unknown as { aaLog?: string[] }).aaLog ??= []).push("nothing matches " + selector); return; }
  const box = grip.getBoundingClientRect(), pause = (ms: number) => new Promise(done => window.setTimeout(done, ms));
  grip.setPointerCapture = () => {};
  const fire = (type: string, x: number) => grip.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 7, isPrimary: true, pointerType: "mouse", clientX: x, clientY: box.top + 2, button: 0, buttons: type === "pointerup" ? 0 : 1 }));
  fire("pointerdown", box.left);
  for (let step = 1; step <= 5; step++) { fire("pointermove", box.left + across * step / 5); await pause(10); }
  fire("pointerup", box.left + across);
  await pause(300);
});

export const press_menu = registerCustomAction("press_menu", async (document: Document, window: Window, at: number) => {
  const row = document.querySelectorAll<HTMLElement>("ds-context[open] > button")[at - 1];
  if (!row) { ((window as unknown as { aaLog?: string[] }).aaLog ??= []).push("no menu row " + at); return; }
  row.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, cancelable: true, composed: true }));
  row.click();
});

export const drag_in = registerCustomAction("drag_in", async (document: Document, window: Window, selector: string, inside: string, across: number, down: number) => {
  const from = document.querySelector<HTMLElement>("#editor " + selector)?.shadowRoot?.querySelector<HTMLElement>(inside);
  if (!from) { ((window as unknown as { aaLog?: string[] }).aaLog ??= []).push("nothing matches " + inside); return; }
  const box = from.getBoundingClientRect(), pause = (ms: number) => new Promise(done => window.setTimeout(done, ms));
  const fire = (type: string, part: number) => from.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, composed: true, pointerId: 7, isPrimary: true, pointerType: "mouse", clientX: box.left + box.width / 2 + across * part, clientY: box.top + box.height / 2 + down * part, button: 0, buttons: type === "pointerup" ? 0 : 1 }));
  fire("pointerdown", 0);
  for (let step = 1; step <= 5; step++) { fire("pointermove", step / 5); await pause(10); }
  fire("pointerup", 1);
  await pause(400);
});

export const scroll_by = registerCustomAction("scroll_by", async (_document: Document, window: Window, distance: number) => { window.scrollBy(0, distance); });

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
  target(document).dispatchEvent(new CompositionEvent("compositionend", { data: text, bubbles: true, composed: true }));
});

export const undoRedoAll = registerCustomAction("undoRedoAll", async (_document: Document, window: Window) => { aa(window)?.undoRedoAll(); });
export const undoRedoKeys = registerCustomAction("undoRedoKeys", async (_document: Document, window: Window) => { await aa(window)?.undoRedoKeys(); });
export const dark = registerCustomAction("dark", async (_document: Document, window: Window, on: boolean) => { aa(window)?.dark(on); });
export const reset = registerCustomAction("reset", async (_document: Document, window: Window, markdown: string) => { aa(window)?.reset(markdown); });

export const expect = registerCustomAction("expect", async (document: Document, window: Window, name: string, body: string) => {
  const harness = aa(window)!;
  const log = ((window as unknown as { aaLog?: string[] }).aaLog ??= []);
  try {
    const verdict = new Function("aa", "editor", "document", "window", body)(harness, harness.editor, document, window);
    if (verdict !== true) log.push(name + ": " + (typeof verdict === "string" ? verdict.replaceAll("\n", "\\n").slice(0, 400) : JSON.stringify(verdict)) + " || " + JSON.stringify(harness.editor.value).slice(0, 400));
  } catch (error) {
    log.push(name + ": threw " + String(error));
  }
});

export const finish = registerCustomAction("finish", async (_document: Document, window: Window) => { (window as unknown as { aaDone?: boolean }).aaDone = true; });

export const typed = (text: string): ActionTemplate => ({ TypeText: { text: { Regexp: text.replace(/[\\|*()[\]{}.+?^$]/g, match => "\\" + match) } } });
export const press = (code: number): ActionTemplate => ({ PressKey: { code } });
