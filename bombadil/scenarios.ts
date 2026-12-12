import type { ActionTemplate } from "@antithesishq/bombadil/browser";
import { at, expect, key, paste, place, press, press_on, typed } from "./actions.ts";

export type Scenario = { name: string; doc: string; steps: ActionTemplate[]; expect: string };

const comesBack = "aa.undoRedoAll(); const p = aa.problems.find(p => p.kind === 'undo_redo'); return !p || p.detail + ' ' + p.value";
const is = (value: string) => "return editor.value === " + JSON.stringify(value) + " || editor.value";

export const SCENARIOS: Scenario[] = [
  { name: "typing lands at the caret", doc: "One two", steps: [place(0, 2), typed(" three")], expect: is("One two three") },
  { name: "undo and redo come back: paragraphs", doc: "One\n\nTwo", steps: [at(".aa-block", -1), typed(" more words"), press(13), typed("new line")], expect: comesBack },
  { name: "undo and redo come back: tabs", doc: '<tabs>\n<tab name="A">\nFirst tab\n</tab>\n<tab name="B">\nSecond\n</tab>\n</tabs>', steps: [at("[data-kind=tabs] .aa-block", -1), typed(" more")], expect: comesBack },
  { name: "undo and redo come back: columns", doc: "<columns>\n<column>\nLeft\n</column>\n<column>\nRight\n</column>\n</columns>", steps: [at("[data-kind=columns] .aa-block", -1), typed(" more")], expect: comesBack },
  { name: "undo and redo come back: callout", doc: "> [!💡] Title\n> Body", steps: [at(".aa-block", -1), typed(" more")], expect: comesBack },
  { name: "undo and redo come back: indent", doc: "- one\n- two", steps: [at(".aa-block:nth-child(2)", -1), press(9), typed(" x")], expect: comesBack },
  { name: "undo and redo come back: table", doc: "| a | b |\n| --- | --- |\n| c | d |", steps: [at("[data-cell]", -1), typed("x")], expect: comesBack },
  { name: "undo and redo come back: bold", doc: "One two", steps: [at(".aa-block", -1), key("a", false, true, false), key("b", false, true, false)], expect: comesBack },
  { name: "a pasted table stands apart from the words before it", doc: "Words here", steps: [place(0, 2), paste("a\tb\nc\td", "")], expect: is("Words here\n\n| a | b |\n| --- | --- |\n| c | d |") },
  { name: "a pasted table parts the words around it", doc: "Words here", steps: [place(0, 1), paste("a\tb", "")], expect: "return /^Words?\\n\\n\\| a \\| b \\|\\n\\| --- \\| --- \\|\\n\\n ?\\w/.test(editor.value) || editor.value" },
  { name: "a table pasted into an empty bullet takes its place", doc: "- ", steps: [at(".aa-block", -1), paste("a\tb", "")], expect: is("| a | b |\n| --- | --- |") },
  { name: "tabs pasted into code stay tabs", doc: "```\ncode\n```", steps: [at(".aa-block", -1), paste("a\tb", "")], expect: "return editor.value.includes('a\\tb') || editor.value" },
  { name: "[] and a space make a box", doc: "", steps: [at(".aa-block", 0), typed("[] task")], expect: is("- [ ] task") },
  { name: "--- in an empty block makes a divider", doc: "", steps: [at(".aa-block", 0), typed("---")], expect: "return !!editor.element.querySelector('.aa-block[data-kind=divider]') || editor.value" },
  { name: "backspace at a heading's start makes it a paragraph", doc: "## Title", steps: [at(".aa-block", 0), press(8)], expect: is("Title") },
  { name: "## and a space make a heading", doc: "Words", steps: [at(".aa-block", 0), typed("## ")], expect: is("## Words") },
  { name: "enter on an empty bullet ends the list", doc: "- one", steps: [at(".aa-block", -1), press(13), press(13), typed("after")], expect: is("- one\n\nafter") },
  { name: "enter on an empty quote line ends the quote", doc: "> one", steps: [at(".aa-block", -1), press(13), press(13), typed("after")], expect: is("> one\n\nafter") },
  { name: "backspace after a divider takes it away", doc: "---\n\nAfter", steps: [at(".aa-block:nth-child(2)", 0), press(8)], expect: is("After") },
  { name: "a closing pair of stars makes bold and leaves no stars", doc: "Line", steps: [at(".aa-block", -1), typed(" **two words**")], expect: "return (editor.value === 'Line **two words**' && !editor.element.innerText.includes('*')) || editor.value + ' / ' + editor.element.innerText" },
  { name: "enter numbers the next step", doc: "1. first", steps: [at(".aa-block", -1), press(13), typed("second")], expect: is("1. first\n2. second") },
  { name: "tab nests a bullet, shift-tab brings it out", doc: "- one\n- two", steps: [at(".aa-block:nth-child(2)", -1), press(9), expect("nested", "return editor.value === '- one\\n  - two' || editor.value"), key("Tab", true, false, false)], expect: is("- one\n- two") },
  { name: "enter on an empty last row leaves the table", doc: "| a | b |\n| --- | --- |\n| c | d |", steps: [at("[data-cell='1:1']", -1), press(13), press(13), typed("after")], expect: "return /^\\| a \\| b \\|\\n\\| --- \\| --- \\|\\n\\| c \\| d \\|\\n\\nafter$/.test(editor.value) || editor.value" },
  { name: "cmd-alt-2 makes a heading", doc: "Words", steps: [at(".aa-block", -1), key("2", false, true, true)], expect: is("## Words") },
  { name: "cmd-enter ticks a box", doc: "- [ ] task", steps: [at(".aa-block", -1), key("Enter", false, true, false)], expect: is("- [x] task") },
  { name: "shift-enter breaks a line in a paragraph", doc: "One", steps: [at(".aa-block", -1), key("Enter", true, false, false), typed("Two")], expect: "return editor.value.replace(/\\\\?\\n/, '|') === 'One|Two' || editor.value" },
  { name: "escape leaves editing", doc: "Words", steps: [at(".aa-block", -1), press(27)], expect: "return (!editor.element.contains(document.activeElement) && !(document.getSelection()?.rangeCount && editor.element.contains(document.getSelection().anchorNode) && !document.getSelection().isCollapsed)) || 'still editing: ' + document.activeElement?.outerHTML?.slice(0, 120)" },
  { name: "a fence typed before other blocks closes, so the blocks after it stay blocks", doc: "Words\n\nAfter", steps: [at(".aa-block", 0), typed("\`\`\`")], expect: "return editor.value === '```Words\\n```\\n\\nAfter' || editor.value" },
  { name: "an equation opened before other blocks closes", doc: "Words\n\nAfter", steps: [at(".aa-block", -1), press(13), typed("$$")], expect: "return editor.value === 'Words\\n\\n$$\\n$$\\n\\nAfter' || editor.value" },
  { name: "undo while a tab is being named takes the new tab back and keeps redo", doc: "<tabs>\n<tab name=\"A\">\nFirst\n</tab>\n</tabs>\n\nAfter", steps: [press_on(".aa-tab-add"), typed("q")], expect: "const before = editor.value; aa.editor.undo(); const undone = editor.value; const redid = aa.editor.redo(); return (undone === aa.start && redid) || JSON.stringify({ before, undone, redid, now: editor.value })" },
  { name: "a new tab named and entered keeps its name", doc: "<tabs>\n<tab name=\"A\">\nFirst\n</tab>\n</tabs>\n\nAfter", steps: [press_on(".aa-tab-add"), typed("Plan"), press(13)], expect: "return editor.value === " + "\"<tabs>\\n<tab name=\\\"A\\\">\\nFirst\\n</tab>\\n<tab name=\\\"Plan\\\">\\n</tab>\\n</tabs>\\n\\nAfter\"" + " || editor.value" },
  { name: "a new tab named and left keeps its name", doc: "<tabs>\n<tab name=\"A\">\nFirst\n</tab>\n</tabs>\n\nAfter", steps: [press_on(".aa-tab-add"), typed("Plan"), at(".aa-block:last-child", -1)], expect: "return editor.value === " + "\"<tabs>\\n<tab name=\\\"A\\\">\\nFirst\\n</tab>\\n<tab name=\\\"Plan\\\">\\n</tab>\\n</tabs>\\n\\nAfter\"" + " || editor.value" },
  { name: "an address typed in a paragraph folds once the caret leaves", doc: "Words\n\nAfter", steps: [at(".aa-block", 5), typed(" https://example.com"), at(".aa-block:last-child", -1)], expect: "aa.check(); return !aa.problems.length || JSON.stringify(aa.problems)" },
  { name: "an address typed into an address folds once the caret leaves", doc: "See https://example.com now\n\nAfter", steps: [at(".aa-block", 15), typed("ab"), at(".aa-block:last-child", -1)], expect: "aa.check(); return !aa.problems.length || JSON.stringify(aa.problems)" },
  { name: "an address typed in a table cell folds once the caret leaves", doc: "| A | B |\n| --- | --- |\n| one | two |\n\nAfter", steps: [at("[data-cell='1:1']", 3), typed(" https://example.com"), at(".aa-block:last-child", -1)], expect: "aa.check(); return !aa.problems.length || JSON.stringify(aa.problems)" },
  { name: "an equation typed in a paragraph is drawn once the caret leaves", doc: "Words\n\nAfter", steps: [at(".aa-block", 5), typed(" $E = mc^2$"), at(".aa-block:last-child", -1)], expect: "aa.check(); return !aa.problems.length || JSON.stringify(aa.problems)" },
  { name: "an equation edited in a paragraph is drawn once the caret leaves", doc: "Say $E = mc^2$ now\n\nAfter", steps: [at(".aa-block", 4), typed("x"), at(".aa-block:last-child", -1)], expect: "aa.check(); return !aa.problems.length || JSON.stringify(aa.problems)" },
  { name: "an address the caret was in folds when a tab is added", doc: "See https://example.com and $E = mc^2$ now\n\n<tabs>\n<tab name=\"A\">\nFirst\n</tab>\n<tab name=\"B\">\nSecond\n</tab>\n</tabs>", steps: [at(".aa-block", 8), press_on(".aa-tab-add")], expect: "aa.check(); return !aa.problems.length || JSON.stringify(aa.problems)" },
  { name: "an address the caret was in folds when another tab is chosen", doc: "See https://example.com and $E = mc^2$ now\n\n<tabs>\n<tab name=\"A\">\nFirst\n</tab>\n<tab name=\"B\">\nSecond\n</tab>\n</tabs>", steps: [at(".aa-block", 8), press_on(".aa-tab[data-tab='1']")], expect: "aa.check(); return !aa.problems.length || JSON.stringify(aa.problems)" },
  { name: "an equation the caret was in is drawn when another tab is chosen", doc: "See https://example.com and $E = mc^2$ now\n\n<tabs>\n<tab name=\"A\">\nFirst\n</tab>\n<tab name=\"B\">\nSecond\n</tab>\n</tabs>", steps: [at(".aa-block", 20), press_on(".aa-tab[data-tab='1']")], expect: "aa.check(); return !aa.problems.length || JSON.stringify(aa.problems)" },
  { name: "words pasted before an escaped star keep it escaped", doc: "a\\*b\n\nAfter", steps: [at(".aa-block", 1), paste("x", "")], expect: "return editor.value === 'ax\\\\*b\\n\\nAfter' || editor.value" },
  { name: "words typed before an escaped star keep it escaped", doc: "a\\*b\n\nAfter", steps: [at(".aa-block", 1), typed("x")], expect: "return editor.value === 'ax\\\\*b\\n\\nAfter' || editor.value" },
  { name: "words pasted before an escaped pipe in a cell keep the row whole", doc: "| [\\| | B |\n| --- | --- |\n| one | two |", steps: [at("[data-cell='0:0']", 1), paste("x", "")], expect: "return editor.value.split('\\n')[0] === '| [x\\\\| | B |' || editor.value" },
  { name: "words pasted after a hidden escape keep it escaped", doc: "a\\*b\n\nAfter", steps: [at(".aa-block", 1, true), paste("x", "")], expect: "return editor.value === 'ax\\\\*b\\n\\nAfter' || editor.value" },
  { name: "words typed after a hidden escape keep it escaped", doc: "a\\*b\n\nAfter", steps: [at(".aa-block", 1, true), typed("x")], expect: "return editor.value === 'ax\\\\*b\\n\\nAfter' || editor.value" },
  { name: "words pasted after a hidden escape in a cell keep the row whole", doc: "| [\\| | B |\n| --- | --- |\n| one | two |", steps: [at("[data-cell='0:0']", 1, true), paste("x", "")], expect: "return editor.value.split('\\n')[0] === '| [x\\\\| | B |' || editor.value" },
  { name: "enter after a hidden escape keeps it escaped", doc: "a\\*b", steps: [at(".aa-block", 1, true), press(13)], expect: "return editor.value === 'a\\n\\n\\\\*b' || editor.value" },
  { name: "an address the caret was in folds when the caret goes into a column", doc: "See https://example.com now\n\n<columns>\n<column>\nLeft\n</column>\n<column>\nRight\n</column>\n</columns>", steps: [at(".aa-block", 8), at("[data-kind=columns] .aa-block", -1)], expect: "aa.check(); return !aa.problems.length || JSON.stringify(aa.problems)" },
];
void key; void press;
