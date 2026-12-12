import type { ActionTemplate } from "@antithesishq/bombadil/browser";
import { at, key, paste, place, press, typed } from "./actions.ts";

export type Scenario = { name: string; doc: string; steps: ActionTemplate[]; expect: string };

const comesBack = "aa.undoRedoAll(); const p = aa.problems.find(p => p.kind === 'undo_redo'); return !p || p.detail + ' ' + p.value";
const is = (value: string) => "return editor.value === " + JSON.stringify(value) + " || editor.value";

export const SCENARIOS: Scenario[] = [
  { name: "typing lands at the caret", doc: "One two", steps: [place(0, 2), typed(" three")], expect: is("One two three") },
  { name: "undo and redo come back: paragraphs", doc: "One\n\nTwo", steps: [at(".aa-block", 2), typed(" more words"), press(13), typed("new line")], expect: comesBack },
  { name: "undo and redo come back: tabs", doc: '<tabs>\n<tab name="A">\nFirst tab\n</tab>\n<tab name="B">\nSecond\n</tab>\n</tabs>', steps: [at("[data-kind=tabs] .aa-block", 2), typed(" more")], expect: comesBack },
  { name: "undo and redo come back: columns", doc: "<columns>\n<column>\nLeft\n</column>\n<column>\nRight\n</column>\n</columns>", steps: [at("[data-kind=columns] .aa-block", 2), typed(" more")], expect: comesBack },
  { name: "undo and redo come back: callout", doc: "> [!💡] Title\n> Body", steps: [at(".aa-block", 2), typed(" more")], expect: comesBack },
  { name: "undo and redo come back: indent", doc: "- one\n- two", steps: [at(".aa-block:nth-child(2)", 2), press(9), typed(" x")], expect: comesBack },
  { name: "undo and redo come back: table", doc: "| a | b |\n| --- | --- |\n| c | d |", steps: [at("[data-cell]", 2), typed("x")], expect: comesBack },
  { name: "undo and redo come back: bold", doc: "One two", steps: [at(".aa-block", 2), key("a", false, true, false), key("b", false, true, false)], expect: comesBack },
  { name: "a pasted table stands apart from the words before it", doc: "Words here", steps: [place(0, 2), paste("a\tb\nc\td", "")], expect: is("Words here\n\n| a | b |\n| --- | --- |\n| c | d |") },
  { name: "a pasted table parts the words around it", doc: "Words here", steps: [place(0, 1), paste("a\tb", "")], expect: "return /^Words?\\n\\n\\| a \\| b \\|\\n\\| --- \\| --- \\|\\n\\n ?\\w/.test(editor.value) || editor.value" },
  { name: "a table pasted into an empty bullet takes its place", doc: "- ", steps: [at(".aa-block", 2), paste("a\tb", "")], expect: is("| a | b |\n| --- | --- |") },
  { name: "tabs pasted into code stay tabs", doc: "```\ncode\n```", steps: [at(".aa-block", 2), paste("a\tb", "")], expect: "return editor.value.includes('a\\tb') || editor.value" },
];
void key; void press;
