import { always, actions } from "@antithesishq/bombadil";
import { weighted, type ActionTemplate } from "@antithesishq/bombadil/browser";
import { clicks, scroll } from "@antithesishq/bombadil/browser/defaults/actions";
import { compose, dark, drag_block, key, page, paste, place, span, undoRedoAll, undoRedoKeys } from "./actions.ts";
export { noUncaughtExceptions, noConsoleErrors } from "@antithesishq/bombadil/browser/defaults/properties";

const KEYS = [8, 46, 9, 13, 27, 32, 37, 38, 39, 40];
const CHORDS: [string, boolean, boolean, boolean][] = [
  ["b", false, true, false], ["i", false, true, false], ["u", false, true, false], ["e", false, true, false], ["k", false, true, false],
  ["z", false, true, false], ["z", true, true, false], ["a", false, true, false], ["d", false, true, false], ["x", true, true, false], ["s", true, true, false],
  ["Tab", true, false, false], ["Enter", true, false, false], ["Enter", false, true, false], ["ArrowUp", true, true, false], ["ArrowDown", true, true, false],
  ["ArrowUp", true, false, false], ["ArrowDown", true, false, false], ["ArrowLeft", true, false, false], ["ArrowRight", true, false, false],
  ["/", false, true, false], ["2", false, true, true], ["0", false, true, true], ["Escape", false, false, false], ["Backspace", false, false, true], ["Backspace", false, true, false],
];
const PASTES: [string, string][] = [
  ["line one\nline two", ""], ["a\tb\nc\td", ""], ["x | y", ""], ["**bold**", ""], ["https://example.com", ""], ["- one\n- two", ""],
  ["# Title\n\nWords", ""], ["", "<p>Rich <b>bold</b> and <i>italic</i></p><ul><li>item</li></ul>"], ["  spaced  ", ""], ["`code`", ""],
];

export const editor_invariants_hold = always(() => page.current.problems.length === 0);

export const explore = weighted([
  [8, actions((): ActionTemplate[] => Array.from({ length: Math.max(1, Math.min(page.current.blocks, 40)) }, (_, i) => [0, 1, 2].map(where => place(i, where))).flat())],
  [2, actions((): ActionTemplate[] => [span(0, 1), span(1, 3), span(2, 2), span(3, 6), span(0, 40)])],
  [9, actions((): ActionTemplate[] => [
    { TypeText: { text: { Regexp: "[a-z]{1,6}( [a-z]{1,5})?" } } },
    { TypeText: { text: { Regexp: "[*_~=|#>`<\\[\\]()!$-]{1,3}" } } },
    { TypeText: { text: { Regexp: "(- |1\\. |## |> |\\[ \\] |```|---|\\*\\*b\\*\\*|é|日本| )" } } },
  ])],
  [6, actions((): ActionTemplate[] => KEYS.map(code => ({ PressKey: { code } })))],
  [4, actions((): ActionTemplate[] => CHORDS.map(([name, shift, meta, alt]) => key(name, shift, meta, alt)))],
  [2, actions((): ActionTemplate[] => PASTES.map(([text, html]) => paste(text, html)))],
  [1, actions((): ActionTemplate[] => [compose("か"), compose("日本語")])],
  [1, actions((): ActionTemplate[] => [undoRedoAll()])],
  [3, actions((): ActionTemplate[] => [undoRedoKeys()])],
  [1, actions((): ActionTemplate[] => [drag_block(0, 2, true), drag_block(2, 0, false), drag_block(1, 3, true), drag_block(3, 1, false), drag_block(page.current.blocks - 1, 0, false)])],
  [4, clicks],
  [1, scroll],
  [1, actions((): ActionTemplate[] => [dark(true), dark(false), { SetViewport: { width: 390, height: 844 } }, { SetViewport: { width: 1440, height: 900 } }, { SetViewport: { width: 768, height: 1024 } }])],
]).when(() => page.current.ready);
