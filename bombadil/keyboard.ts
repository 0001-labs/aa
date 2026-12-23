import { actions } from "@antithesishq/bombadil";
import { weighted, type ActionTemplate } from "@antithesishq/bombadil/browser";
import { key, page, undoRedoKeys } from "./actions.ts";
export { noUncaughtExceptions, noConsoleErrors } from "@antithesishq/bombadil/browser/defaults/properties";
export { editor_invariants_hold } from "./explore.ts";

const CHORDS: [string, boolean, boolean, boolean][] = [
  ["Tab", true, false, false], ["b", false, true, false], ["k", false, true, false], ["/", false, true, false], ["z", false, true, false],
  ["a", false, true, false], ["ArrowDown", true, false, false], ["ArrowUp", true, false, false], ["Enter", false, true, false], ["m", true, true, false],
];

export const keys = weighted([
  [10, actions((): ActionTemplate[] => [9, 13, 27, 32, 37, 38, 39, 40, 8].map(code => ({ PressKey: { code } })))],
  [5, actions((): ActionTemplate[] => [{ TypeText: { text: { Regexp: "[a-z]{1,5}( )?" } } }, { TypeText: { text: { Regexp: "(/|/h|/ta|@|- |## )" } } }])],
  [1, actions((): ActionTemplate[] => [undoRedoKeys()])],
  [4, actions((): ActionTemplate[] => CHORDS.map(([name, shift, meta, alt]) => key(name, shift, meta, alt)))],
]).when(() => page.current.ready);
