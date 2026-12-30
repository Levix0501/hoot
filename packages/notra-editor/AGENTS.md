# notra-editor

Block-based rich text editor for React (Tiptap 3 + shadcn/ui on Base UI + Tailwind CSS 4) with a
Notion-style editing experience and the default shadcn/ui look.

It lives in the repository of Hoot, the application that uses it, but stays a library of its own,
which can move out and be published again:

- The sources import nothing from the rest of the repository and know nothing of Hoot. What Hoot
  needs differently becomes an option for any application, such as `tooltipDelay`.
- `package.json` declares every package that the sources import. The folder is linked into Hoot,
  whose own `package.json` lists the same packages with the same ranges and installs them: change
  both, then run `pnpm install` at the root. It is no pnpm workspace, since in one Changesets would
  tag Hoot's releases `hoot@1.2.3` instead of `v1.2.3`.
- Hoot reads the sources (`exports`). `pnpm pack` and `pnpm publish` put `dist` in their place
  (`publishConfig.exports`), and `private` keeps the package from being published by accident.
- What users of the library notice is listed as unreleased in `CHANGELOG.md`, and new options in
  `README.md`.

## Commands

Run from the root of the repository:

- `pnpm dev`: Hoot with the editor sources and HMR
- `pnpm check`: types, lint, formatting and tests of Hoot and of the editor
- `pnpm exec vitest run --project notra-editor`: editor unit tests (Vitest, jsdom)
- `pnpm --dir packages/notra-editor build`: the published files in `dist`, checked with publint

`.oxlintrc.json` and `.oxfmtrc.json` hold the rules and the code style of the package, which
`pnpm lint` and `pnpm format` apply to it. oxfmt with the path of a folder inside of the package
takes Hoot's style instead.

## Architecture

- `src/extensions/`: Tiptap extensions. `kit.ts` assembles them from the `features` option;
  `notra-core.ts` holds runtime state (dictionary, handlers) in editor storage.
- `src/extensions/markdown/`: Markdown support on top of `@tiptap/markdown`: marked tokenizers (each
  editor has its own marked instance, whose block tokenizers only get the paragraph that is read to
  find where they start, and only starts at the start of a line count), source blocks for content
  the editor cannot represent (`fallback.ts` keeps blocks that no extension reads), all lists read
  by `list-syntax.ts` (Tiptap's list readers are turned off) and kept apart by `list-markers.ts`,
  minimal escaping (`escaping.ts`), inline writing in `inline.ts` (emphasis that CommonMark would
  not read is written as HTML, link targets, autolinks and references), the style of the file
  (`detectStyle` in `context.ts`), and `source.ts` with `source-snapshot.ts` and `source-writer.ts`,
  which write unchanged blocks, list items, table rows and the parts of toggles back verbatim
  (`source.ts` keeps the last sources, for undo after `updateContent`: blocks, items and rows that
  the chosen source does not have are written with another one). Some of it replaces internals of
  `@tiptap/markdown` (`encodeTextForMarkdown`, `getMarkOpening`, `getMarkClosing`,
  `applyMarkToContent`, `renderNodesWithMarkBoundaries`, `getMarksToOpenForSerialization`);
  `test/markdown*.test.ts` covers them. This is why the `@tiptap/*` dependencies allow a single
  minor version (`~3.33.0`): upgrade them together and run the tests before widening the range.
- Line breaks in the text of paragraphs are Markdown soft line breaks: `soft-breaks.ts` keeps
  ProseMirror from turning them into hard breaks when text blocks are joined, and turns them into
  spaces in headings, which are a single line.
- `update-content.ts` compares documents node by node (Myers' algorithm on the children of a node)
  and only replaces complete nodes or text inside of a text block: ProseMirror does not fit open
  content into isolating nodes (source blocks, table cells, toggles), which split or got a new node
  for the end of a changed range.
- Whether a toggle is expanded is a viewing state, not an attribute (Tiptap's `persist` stays off):
  documents that differ from their Markdown in it made `preserveSource` rewrite edited toggles and
  `updateContent` collapse them.
- `markdownFeatures` turns off what Markdown cannot store; `table.ts` holds the text-only table
  cells it uses (`blocksInCells: false`).
- `media-placeholder.ts`: the blocks that `/image` and `/video` insert, with their panel in
  `components/media-panel.tsx`. Uploads and the open panel are tracked by the node of the
  placeholder, which stays the same when the block is moved or brought back by undo. Markdown
  cannot store placeholders: `markdown/placeholders.ts` leaves them out before `ListMarkers` writes
  the lists around them apart.
- `video.ts`: video files play in `<video>`, videos of YouTube, Vimeo and Bilibili in the player of
  their site (`video-embed.ts` turns their links into player URLs; other iframes are never read).
  Markdown stores videos as HTML: `NotraParagraph` reads a `<video>` alone on its line (inline HTML
  for CommonMark) as a block, and parse rules that select on `controls` and `allowfullscreen` make
  `canRepresentHtml` keep these attributes.
- `src/components/`: React UI (bubble menu, slash menu, block handle, table menu, media panel).
  `components/ui/` contains shadcn/ui components.
- `src/renderer/`: `NotraRenderer` (`notra-editor/renderer`), which renders JSON documents to React
  elements without Tiptap or ProseMirror, on the server or in the browser. Its elements match the
  DOM of the editor (node views included), which the styles target: toggles are `<details>`
  elements, the rest has the structure, classes and `data-*` attributes of the editor.
  `test/renderer-parity.test.tsx` compares the renderer with the read-only editor and fails when the
  schema gets nodes, marks or attributes the renderer does not know. The entry gets no `"use
  client"` banner (`tsdown.config.ts`) and only imports React and modules without dependencies
  (`callout-types.ts`, `video-embed.ts`, `i18n/`), which `test/renderer.test.tsx` checks.
- Styles: `src/styles/` holds the tokens, the reset scoped to `.notra-scope` and the content styles,
  shared by `styles.css` (the editor) and `content.css` (the renderer). Editing states and UI stay in
  `styles.css`; rules there that would match the DOM of the renderer are scoped to `.notra-editor`.
  Tiptap adds ProseMirror's CSS to the page after the stylesheet: a content style that it also sets
  needs a higher specificity in the editor (`.notra-content.ProseMirror pre`).
- `src/blocks/block-types.ts`: block types shared by the slash menu and the "turn into" menus.
- The library is built with tsdown (JS + d.ts) and the Tailwind CLI (`dist/styles.css`, `dist/content.css`).

## Conventions

- Every Tailwind class uses the `nt:` prefix; tokens are `--notra-*` CSS variables. Never emit
  unprefixed utilities or global selectors from the stylesheet.
- Styling follows shadcn/ui defaults: use shadcn/ui components (style `base-nova`, neutral theme)
  and Lucide icons instead of custom widgets; content styles follow the shadcn/ui typography.
- Add shadcn components from this folder with `pnpm exec shadcn add <name>`, then make portaled
  content use `useNotraPortal()` (container + scope/theme class) and replace global variables in
  class names (`var(--radius-md)` -> `--theme(--radius-md)`,
  `var(--foreground)` -> `--theme(--color-foreground)`); `test/conventions.test.ts` enforces it.
- Use `#` subpath imports with file extensions for internal modules (`#lib/portal.tsx`).
- Interactions inside floating menus must not steal editor focus unnecessarily; use
  `preventFocusLoss` on buttons and refocus the editor in commands (`editor.chain().focus()`).
- Code, comments and docs are in English.
