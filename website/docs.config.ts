import { dirname } from 'node:path';
import { createRequire } from 'node:module';
import { defineSite } from '@0001-labs/docs-kit';

export default defineSite({
  site: 'https://aa.0001.dev',
  title: 'Aa',
  description: "Aa, a text editor for apps: formatted text, stored as Markdown, drawn as Design system 1's prose.",
  publicDir: '../public',
  ds1: dirname(createRequire(import.meta.url).resolve('@0001-labs/design-system-1/dist/index.js')),
  docPage: './src/DocPage.tsx',
  redirects: { '/playground/': '/' },
  social: [{ icon: 'github', label: 'GitHub', href: 'https://github.com/0001-labs/Aa' }],
  vite: { server: { port: 5196, fs: { allow: ['..'] } } },
  sidebar: [
        { label: "Editor", link: "/" },
        {
          label: "Start here",
          items: [
            { label: "Overview", slug: "start-here/overview" },
            { label: "Install", slug: "start-here/install" },
            { label: "Design system 1", slug: "start-here/design-system-1" },
          ],
        },
        {
          label: "Writing",
          items: [
            { label: "Formatting", slug: "writing/formatting" },
            { label: "Links", slug: "writing/links" },
            { label: "Inline controls", slug: "writing/partials" },
            { label: "Headings", slug: "writing/headings" },
            { label: "Lists and boxes", slug: "writing/lists" },
            { label: "Quotes and code", slug: "writing/quotes-and-code" },
            { label: "Callouts", slug: "writing/callouts" },
            { label: "Tables", slug: "writing/tables" },
            { label: "Columns", slug: "writing/columns" },
            { label: "Table of contents", slug: "writing/table-of-contents" },
            { label: "Equations", slug: "writing/equations" },
            { label: "Media", slug: "writing/media" },
          ],
        },
        {
          label: "Editing",
          items: [
            { label: "Toolbar", slug: "editing/toolbar" },
            { label: "Writer mode", slug: "editing/writer" },
            { label: "Menus", slug: "editing/menus" },
            { label: "Selecting", slug: "editing/selecting" },
            { label: "Undo", slug: "editing/undo" },
            { label: "Find and replace", slug: "editing/find" },
            { label: "Keyboard", slug: "editing/keyboard" },
            { label: "On a phone", slug: "editing/phone" },
          ],
        },
        {
          label: "AI",
          items: [
            { label: "Asking", slug: "ai/asking" },
            { label: "Correction", slug: "ai/correction" },
          ],
        },
        {
          label: "Together",
          items: [
            { label: "Comments", slug: "together/comments" },
            { label: "Shared editing", slug: "together/shared-editing" },
          ],
        },
        {
          label: "Diagrams",
          items: [
            { label: "Diagrams", slug: "diagrams/diagrams" },
            { label: "The board", slug: "diagrams/board" },
            { label: "The language", slug: "diagrams/language" },
          ],
        },
        {
          label: "Building",
          items: [
            { label: "Options", slug: "building/options" },
            { label: "Methods", slug: "building/methods" },
            { label: "Atoms", slug: "building/atoms" },
            { label: "Commands", slug: "building/commands" },
            { label: "Decorations", slug: "building/decorations" },
            { label: "Styling", slug: "building/styling" },
            { label: "Plain text", slug: "building/plain-text" },
          ],
        },
      ],
});
