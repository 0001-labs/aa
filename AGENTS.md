# Aa

> **Read first:** `/Users/joachim/.agents/harness-instructions.md` (harness instructions), `/Users/joachim/0001/AGENTS.md` (0001). This file wins where they differ.

Ezo list: [`91MiVe`](https://ezo.gs/91MiVe) (Aa), where this project's documentation lives.

Read `.id` first. Name records by their ID, namespaces and taxonomies by their shorthand; every module, entry point, export, custom element, event and command has one there. `vp run id`, part of `vp run check`, names the `system id allocate` line for anything new, and `aa --help` shows each command's ID.

Aa is the text editor of 0001's products: Ezo's notes and writing blocks, Link's comments and messages, and whatever comes next. It is Markdown drawn as you write it, Notion's architecture on 0001's own terms. Public at https://github.com/0001-labs/Aa (`origin`, `main` pushed with its tags), linked from the right side of the docs header.

## Read before changes

| Guide | Covers |
| --- | --- |
| [Writing and Markdown](docs/agents/writing.md) | Blocks, marks, the parser, keys, paste, undo, typing speed, lazy files |
| [Drawing, menus and phones](docs/agents/drawing.md) | Styles, type, tables, tabs, code blocks, toolbar, slash and block menus, touch, languages |
| [Atoms, mentions and controls](docs/agents/atoms.md) | Pictures, product atoms, `@`, inline controls, table of contents |
| [Comments and the CLI](docs/agents/comments.md) | Threads, walls, writer mode, comments kept in Markdown, `aa` |
| [Diagrams](docs/agents/diagrams.md) | The `diagram` block, its editing and marker charts |
| [Moving blocks](docs/agents/moving.md) | Drops, lanes, columns, pictures on the grid |
| [Aa in a product](docs/agents/products.md) | Element, options, styles, plain text, server parsing, what a product owns |

## Rules

- **The document is Markdown**, stored as written. No edit may leave Markdown syntax on the screen.
- **One editable element a block.** The browser types and composes; Aa owns every other key.
- **One door for changes.** Change a block's source only through `replaceRange`, `editBlock` or `setSource`. Never splice delimiters by hand.
- **A key must not cost work in proportion to the document.** No sibling rules between blocks.
- **One settle per drop**, one undo step per action.
- **Comments never leave with the text.** Downloads use `exportMarkdown`, never `editor.value`.
- **Aa is a library.** Storage, people, permissions, uploads and domain atoms stay in the product. Controls come from Design system 1, movement from Drag.
- Text blocks, the code font and icons come from Design system 1 through `scripts/ds1-sheets.mjs`. Change them there. Every measure and colour is a `--ds-*` token with a fallback.
- Every word Aa shows goes through `word()` and into every table.

## System parts

System node: `aa`. Follow the studio’s Selecting System requirements workflow; inspect current edges for Stack dependencies and their evidence.

- Recorded relationships — dependency: `stack-lit`, `stack-ga`; shared: `ds1`, `sharing`, `documentation`; local: `editing`.
- Website traffic: `public/google-analytics.js` measures page views on aa.0001.dev with analytics and advertising storage disabled, no banner, and existing opt-outs honored. It sends the public page path, UTM campaign fields and the referrer origin. The editor content is outside this integration.
- Coverage: relationships select guides, not proof of acceptance. Proposed (`opportunity`) and unknown (`unverified`) relationships stay distinct; verify applicable requirements for the current change.

## Scripts

TypeScript, Lit components from Design system 1, Vite+ through `vp` and pnpm.

- [Aa’s site](https://aa.0001.dev) is served by Consistency. Edit and publish it in the [Consistency editor](https://consistency.site/?open=11GZHK).
- `vp run build` — rebuild the editor and CLI before `node bombadil/run.mjs`. Use `regressions` for table selections, line breaks, block boundaries and rename undo.
- `vp run check` — type check

**Release immediately.** When a change is done and its checks pass, commit, push and release it at once, without asking. From a clean `main` run `vp run release patch --dry-run`, then without `--dry-run`. Use `minor` for something new, `major` when products break and `alpha` for a preview. It commits the version and pushes a tag; GitHub Actions publishes through npm trusted publishing. Confirm with `npm view`. `current` retries a failed push.

English. Do not add Co-Authored-By lines to commits. No tool names anywhere.
