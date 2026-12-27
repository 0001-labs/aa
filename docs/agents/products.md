# Aa in a product

> **Read first** · [Aa](../../AGENTS.md).

- **`<aa-editor>`** is the element (`src/element.ts`, `defineAaEditor()`): `value` is the Markdown, `input` fires on each change, `readonly` and `placeholder` are attributes. `createEditor(host, options)` is the same without an element. Light DOM, so the page's rules reach it.
- **From outside**: `selection()` says where the selection is, `replace(start, end, text)` writes and `rangeOf(start, end)` gives those words as a range in the page (the bar over selected words stands by it, so it stays over them while its own field has the focus), all in offsets into the Markdown, as a picker or an upload needs; `onFiles` receives files pasted or dropped, which Aa never keeps itself.

## Product expansions

Aa is the shared vanilla TypeScript text-editing engine. Caret/focus, native selection, text keyboard behavior, formatting, Markdown, text history and generic extension points belong here. Check and build those in Aa independently of its consumers. `createEditor` is the framework-independent API; `<aa-editor>` and optional framework adapters wrap it. `editor.dismiss()` leaves editing without changing content or history.

Each product owns its expansion: domain atoms, commands, persistence, permissions and authenticated services. Compose these through Aa's public options and adapters, keeping the copied core unchanged. Document product expansions in their private product/System records; Aa's public documentation covers the shared editor and generic extension API only. Shared geometry and controls belong to Design system 1; shared movement belongs to Drag.

## Plain text

`createPlainEditor(host, { value, readOnly, onChange })` provides one native plain-text block for short specimens and simple writing surfaces. It shares Aa's rounded native-selection painter and inherits the surrounding typography. It has no Markdown conversion, toolbar, menus, atoms or document model; the browser owns multiline input, clipboard, IME and undo. This single-block mode is an intentional exception to the Markdown document/history rules. Use `createEditor` for documents.

With `placeholder` the empty field says it in the muted ink.

## Using it in a product

```ts
import { defineAaEditor } from '@0001-labs/aa'
defineAaEditor()
```

```html
<aa-editor placeholder="Write"></aa-editor>
```

Aa brings its own styles (`src/styles.ts`): `aa.css` with its fonts and the Design system 1 sheets it imports is built into `aa.js` (`?inline`, with `cssTarget` keeping `light-dark()`), and the first editor in a document or shadow root puts it first in the head or that root, before it draws. A product imports nothing beside the script, as with a Design system 1 component. A page that imports `aa.css` itself keeps it and gets no second copy (`--aa-sheet` on `:root` says it is there); one whose Content Security Policy allows no inline style or `data:` fonts must. The fonts ride as data in the script, so they cost every product about 70 kB gzipped whether or not it shows code.

A product that installs Design system 1 resolves Aa with the `design-system-1` condition. Design system 1's Vite plugin sets it; other builds add it to their resolve conditions. Aa then imports the product's own components, icons, language and Drag instead of carrying copies (`dist/shared`, built by `hostPackages` in `scripts/build.mjs`), and leaves language settings to the product.

Products install an exact release of `@0001-labs/aa` from npm; it ships no source maps. Aa takes Drag and Design system 1 from npm, too.

## Server parsing

`src/parse.ts` and the optional `parse` build export expose the editor’s block/run parser, tables, callout heads, comment reactions, initials and clean Markdown export without loading DOM components. Server integrations import `@0001-labs/aa/parse`. Product renderers own their output format and must strip source comments with `exportMarkdown` before external export. Build with `node scripts/build.mjs parse.js`; the built entry runs in Node without browser globals.
