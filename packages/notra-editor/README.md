# notra-editor

A block-based rich text editor for React with a Notion-style editing experience, built on
[Tiptap 3](https://tiptap.dev), [shadcn/ui](https://ui.shadcn.com) (Base UI) and
[Tailwind CSS 4](https://tailwindcss.com). It has the default shadcn/ui look, so it fits right into
shadcn/ui applications.

- **Slash commands**: type `/` to insert blocks, with search, keyboard navigation and Markdown hints.
- **Formatting toolbar**: turn blocks into other types, bold, italic, underline, strikethrough, code, links, text and background colors.
- **Block handle**: drag and drop blocks, insert blocks with `+`, duplicate, delete or convert them from the block menu.
- **Rich blocks**: headings, bulleted, numbered and to-do lists, toggle lists, quotes, callouts, code blocks with syntax highlighting, tables, resizable images, videos and dividers.
- **Markdown everywhere**: Markdown shortcuts while typing, Markdown paste, Markdown import and export. Front matter, HTML and syntax the editor does not support are kept as source.
- **Markdown files**: optionally write unchanged blocks back byte for byte, so that saving a file kept in Git only changes what was edited.
- **Configurable features**: turn single features off; the menus follow.
- **Images**: paste, drop or pick images and upload them with your own handler.
- **Videos**: upload video files with your own handler, or embed videos of YouTube, Vimeo and Bilibili.
- **shadcn/ui look**: menus and toolbars are shadcn/ui components with the default style and neutral theme, the content follows the shadcn/ui typography, and icons come from Lucide.
- **Theming**: light and dark mode, CSS variables, internationalization (English and Simplified Chinese built in).
- **Drop-in styles**: one self-contained stylesheet that works with or without Tailwind CSS in your app.
- **SSR ready**: works with the Next.js App Router and other server-rendering frameworks.
- **Renderer**: display documents without the editor, as HTML rendered on the server, for example the posts of a blog.

## Installation

```bash
pnpm add notra-editor
```

`react` and `react-dom` 19 or newer are required as peer dependencies.

npm has version 3.0.0-canary.4. What has changed here since then is listed as unreleased in the
[changelog](./CHANGELOG.md).

notra-editor depends on Tiptap 3.33 (`~3.33.0`): its Markdown support replaces internals of
Tiptap's Markdown extension, which a newer Tiptap version can change. Applications that use Tiptap
packages themselves should use the same version, so that a single copy of Tiptap is installed.

## Quick start

```tsx
import { NotraEditor } from "notra-editor"
import "notra-editor/styles.css"

export function MyEditor() {
  return (
    <NotraEditor content="<p>Hello <strong>world</strong></p>" onUpdate={(editor) => console.log(editor.getJSON())} />
  )
}
```

## Controlling the editor

Use the `useNotraEditor` hook when you need the [editor instance](https://tiptap.dev/docs/editor/api/editor),
for example to save the content from outside of the editor:

```tsx
import { NotraEditorView, useNotraEditor } from "notra-editor"

export function Document() {
  const editor = useNotraEditor({
    content: "# Hello\n\nStart writing…",
    contentType: "markdown",
  })

  return (
    <>
      <NotraEditorView editor={editor} />
      <button type="button" onClick={() => save(editor?.getMarkdown())}>
        Save
      </button>
    </>
  )
}
```

### Content formats

| Format   | Load                                          | Read                   |
| -------- | --------------------------------------------- | ---------------------- |
| JSON     | `content={json}`                              | `editor.getJSON()`     |
| HTML     | `content="<p>…</p>"`                          | `editor.getHTML()`     |
| Markdown | `content="# …"` with `contentType="markdown"` | `editor.getMarkdown()` |

JSON is the lossless format and the recommended way to store documents. To store documents as
Markdown, see [Markdown files](#markdown-files).

`editor.commands.setContent(content, options)` replaces the whole document. To apply changes made
outside of the editor (synchronization, another window, AI edits), use `updateContent`: it only
changes what differs and keeps the selection and the scroll position.

```ts
editor.commands.updateContent(markdown, { contentType: "markdown" })
```

`updateContent` does not emit an `update` event unless `emitUpdate: true` is passed, so that saving
on update does not echo external changes; pass `addToHistory: false` to keep the change out of the
undo history. Changes are not merged: use Tiptap's collaboration extensions for concurrent editing.

## Features

Every feature is enabled by default. Turn features off, or configure them, with `features`. The
slash menu, the formatting toolbar and the block menu only offer enabled features.

```tsx
;<NotraEditor
  features={{
    table: false,
    textColor: false,
    image: { resize: false },
    typography: { emDash: false }, // Tiptap Typography options turn off single rules
  }}
/>
```

| Feature                                                                                                       | Options                                            |
| ------------------------------------------------------------------------------------------------------------- | -------------------------------------------------- |
| `heading`, `bulletList`, `orderedList`, `taskList`, `toggle`, `blockquote`, `callout`, `codeBlock`, `divider` | –                                                  |
| `table`                                                                                                       | `{ resizable?: boolean; blocksInCells?: boolean }` |
| `image`                                                                                                       | `{ resize?: boolean }`                             |
| `video`                                                                                                       | –                                                  |
| `bold`, `italic`, `underline`, `strike`, `code`, `link`, `textColor`, `highlight`                             | –                                                  |
| `typography`                                                                                                  | Tiptap `TypographyOptions`                         |

Features only control what can be created. Content is never dropped when it is loaded: headings of
levels 4 to 6 are kept although the menus offer levels 1 to 3, and content the editor cannot
represent is kept as source (see below).

## Markdown

Markdown is read and written with [Tiptap's Markdown extension](https://tiptap.dev/docs/editor/markdown),
with these additions:

- **Front matter** (YAML `---` or TOML `+++`), **HTML comments** and **HTML** the editor cannot
  represent without losing elements or attributes (`<div align="center">`, `<picture>`, `<kbd>`,
  MDX components…) are kept as source blocks or inline source, shown as editable source and
  written back verbatim. In HTML and JSON the source is plain text: it is never rendered as HTML.
  Backspace and Delete do not join source blocks with the text around them, and front matter stays
  at the start of the document when blocks are added or moved above it.
- **Footnotes** (`[^1]` and `[^1]: …`) are kept as inline source and source blocks.
- **Images inside of text** (an image in a sentence, badges in a heading, linked images) are kept as
  inline source: images are blocks in the editor. An image on its own line is an image block.
- Blocks the editor cannot read, for example tables when `table` is disabled, are kept as source
  blocks (kind `markdown`) instead of being dropped.
- **GitHub alerts** (`> [!NOTE]`, `[!TIP]`, `[!IMPORTANT]`, `[!WARNING]`, `[!CAUTION]`) are callouts.
- **Toggle lists** are written as `<details>` blocks, which GitHub renders; Tiptap's `:::details`
  syntax is still read. HTML in a summary that the editor does not represent (`<a id="…">`,
  `<kbd>`) is kept as inline source. Toggles start collapsed, also `<details open>`: whether a
  toggle is expanded is not saved.
- Lists are read like other CommonMark implementations: `9.` followed by `10.`, text after a code
  block in an item, the whole text of task items; `A. Title` is a paragraph. Ordered lists with
  tasks (`1. [x] Done`) are kept as source blocks. A list that follows a list of its kind is written
  with the other marker (`*` after `-`, `1)` after `1.`), so that Markdown does not read the two
  lists as one, and blocks of list items are written so that they stay in the item (`-` and a
  divider on the next line, a blank line before blocks that cannot follow text directly, no spaces
  at the start of the text of an item). Items without text are written as `-` or `- [ ]`, nested
  ones as `- &nbsp;` (like Tiptap), and read back as empty items: tasks without text are empty
  tasks, as in Tiptap, while GitHub shows them as text.
- Written Markdown follows the style of the Markdown that was read: emphasis with `_` or `*`
  (`__` or `**`), hard breaks as two spaces, a backslash or `<br>`, and links whose text is their URL
  as the URL or between `<` and `>`. Emphasis that CommonMark would not read with delimiters, next to
  punctuation as in `用户选择**「推荐」**的方案` or `2026**-10-14**`, is written as HTML:
  `<strong>「推荐」</strong>`. The content of `<strong>`, `<em>` and `<del>` is read as Markdown, as in
  CommonMark, and marks around inline source (`[a <kbd>K</kbd> b](url)`) are kept.
- Link and image destinations with spaces are written between angle brackets (`[notes](<My Notes.md>)`).
- Character references such as `&copy;` and `&nbsp;` are read as the characters they stand for
  (named references are looked up in the DOM, so they stay as written without one). Non-breaking
  spaces are written as `&nbsp;`, or as characters in Markdown that writes them so.
- Line breaks inside of paragraphs (soft line breaks) stay line breaks when paragraphs are joined.
  Headings are a single line: when a paragraph becomes a heading or is joined with one, its line
  breaks become spaces, which is how Markdown shows them.
- Resized images are written as `<img>` tags, so that their size is kept.
- Videos are written as HTML, which is read back as videos when it is alone on its line: video files
  as `<video src="…" controls></video>`, and videos of YouTube, Vimeo and Bilibili as
  `<iframe src="…" allowfullscreen></iframe>` with the URL of their player. Other video HTML (with
  `autoplay`, `<source>` elements or a size) is kept as source.
- Code blocks get a fence longer than the backtick runs of their code, so that code that contains a
  fence (a Markdown sample, for example) is not cut off.
- Text is only escaped where it would read as Markdown syntax: `snake_case`, `[note]`, `a -> b`,
  `Record<string, number>` and `R&D` stay as they are, while text that starts like a block (`1.`,
  `#`, `-`, `>`, four spaces, `[x]` in a list item) or ends a heading with `#` is escaped, and so
  are URLs and email addresses in text that is not a link (`https\://…`), which would become
  links. Empty headings are kept.

### Markdown files

For documents stored as Markdown files, enable `markdown.preserveSource` (experimental): the parts
of the file that were not edited are written back as they were read, so that saving changes as
little of the file as possible.

```tsx
const editor = useNotraEditor({
  content: fileText,
  contentType: "markdown",
  markdown: { preserveSource: true },
})

// Saving only changes what was edited.
await saveFile(editor?.getMarkdown())

// Changes made to the file outside of the editor become the new source.
editor?.commands.updateContent(newFileText, { contentType: "markdown" })
```

The source is the Markdown content the editor was created with, or the Markdown passed to
`setContent` or `updateContent` with `contentType: "markdown"`.

When Markdown cannot be matched block by block with the document, the whole document is written
again instead: `isPreservingMarkdownSource(editor)` returns `false` and `markdown.onSourceMismatch`
is called, for example to warn before saving.

```tsx
useNotraEditor({
  content: fileText,
  contentType: "markdown",
  markdown: { preserveSource: true, onSourceMismatch: () => showWarning("The file will be reformatted") },
})
```

With `preserveSource`, the features start from `markdownFeatures`: the features Markdown cannot store
(text colors, highlights, image sizes, videos, blocks in table cells) and smart typography, which
changes what is typed, are off. Table cells then hold text like the cells of Markdown tables: Enter adds a
line break (`<br>`), pasted blocks become lines of the cell, and blocks cannot be inserted into cells.
Features set explicitly in `features` take precedence. The preset can also be used on its own:
`features={{ ...markdownFeatures, table: false }}`.

### Markdown dialects and source blocks

Keep the syntax of a Markdown dialect (math, shortcodes of static site generators…) as source with
`createRawSyntax`, and pass the result to `extensions`:

```tsx
import { createRawSyntax } from "notra-editor"

const math = createRawSyntax({ name: "math", level: "block", pattern: /^\$\$\n[\s\S]*?\n\$\$(?:\n|$)/ })
const inlineMath = createRawSyntax({ name: "math", level: "inline", pattern: /^\$[^$\n]+\$/ })

<NotraEditor contentType="markdown" content={text} extensions={[math, inlineMath]} />
```

Source blocks are displayed as source. Display them differently with `renderRawBlock`, for example
front matter as a property list or sanitized HTML; the source is shown while the block is edited.
The `kind` of a block is `frontmatter`, `html`, `definition` (link definitions), `footnote`,
`callout` (alerts when callouts are disabled), `markdown` (blocks the editor cannot read) or the
name of a dialect syntax.

```tsx
;<NotraEditor renderRawBlock={(source, kind) => (kind === "frontmatter" ? <Properties yaml={source} /> : null)} />
```

## Server-side rendering

The package is marked with `"use client"`, so it can be imported from Server Components.
Tiptap detects server rendering and Next.js automatically; pass `immediatelyRender={false}`
to make it explicit and silence the development warning.

The editor renders its content in the browser. To display documents in the HTML of the server, for
example for search engines, use [`NotraRenderer`](#displaying-documents).

## Displaying documents

To display documents without the editor, for example the posts of a blog, render their JSON with
`NotraRenderer` from `notra-editor/renderer`. The content looks like in the editor, but it is plain
HTML: in Server Components and with server-side rendering, displaying it needs no JavaScript in the
browser, and in the browser the renderer only adds a few kilobytes. `notra-editor/content.css` holds
the styles of the content alone (`styles.css` includes them).

```tsx
import { NotraRenderer } from "notra-editor/renderer"
import "notra-editor/content.css"

export default async function Post({ params }: { params: Promise<{ slug: string }> }) {
  const post = await getPost((await params).slug)
  return <NotraRenderer content={post.content} />
}
```

The renderer reads JSON (`editor.getJSON()`). For documents stored as Markdown, store their JSON
with them to display them.

- **Code blocks** are highlighted like in the editor with a lowlight instance (`pnpm add lowlight`):
  `<NotraRenderer lowlight={createLowlight(common)} />`. Without one, code is not highlighted.
- **Toggles** are `<details>` elements, which open and close without JavaScript.
- **Images and videos** are displayed from the stored `src`. `resolveImageUrl` and `resolveVideoUrl`
  turn it into another URL; they are synchronous, so resolve URLs that need a request (signed URLs)
  before rendering.
- **Links** to `javascript:` and other schemes that the editor does not accept are rendered as text.
- **Source blocks** are shown as source like in the editor, except front matter, link reference
  definitions and HTML comments, which are not displayed. `renderRawBlock` displays them
  differently, like in the editor (return `false` to display nothing):

  ```tsx
  <NotraRenderer
    content={post.content}
    // `sanitize` is your HTML sanitizer, for example DOMPurify.
    renderRawBlock={(source, kind) =>
      kind === "html" ? <div dangerouslySetInnerHTML={{ __html: sanitize(source) }} /> : null
    }
  />
  ```

- **Labels** of callouts and source blocks are English by default. Pass `dictionary={zhCN}`, imported
  from `notra-editor/renderer` in Server Components (`notra-editor` only exports client references
  there).

Render nodes and marks differently with `renderNode` and `renderMark`, for example nodes of your own
extensions, or links with the router of your application. Return `null` to render them as usual.
Nodes of other extensions that are not rendered display their content.

```tsx
import Link from "next/link"

;<NotraRenderer
  content={post.content}
  renderMark={(mark, children) =>
    mark.type === "link" && mark.attrs?.href.startsWith("/") ? <Link href={mark.attrs.href}>{children}</Link> : null
  }
/>
```

### Table of contents, excerpts and feeds

`getHeadings` returns the headings of a document with ids like GitHub's (`getting-started`), which
`headingIds` gives the rendered headings. `getText` returns the text of a document, for excerpts or
search indexes. For feeds, render the HTML with `renderToStaticMarkup` of `react-dom/server`.

```tsx
import { getHeadings, getText, type JSONContent, NotraRenderer } from "notra-editor/renderer"

// For the description of the page.
const description = getText(post.content, { blockSeparator: " " }).slice(0, 160)

function Article({ content }: { content: JSONContent }) {
  const toc = getHeadings(content).filter((heading) => heading.level <= 3)
  return (
    <article>
      <nav>
        {toc.map((heading) => (
          <a key={heading.id} href={`#${heading.id}`}>
            {heading.text}
          </a>
        ))}
      </nav>
      <NotraRenderer content={content} headingIds />
    </article>
  )
}
```

## Image uploads

Images can be pasted or dropped. Like in Notion, the `/image` command inserts an image placeholder
with a panel below it, whose tabs upload an image or embed one from a link. Closing the panel
keeps the placeholder: click it, or select it and press Enter, to open the panel again. The
placeholder shows the upload until the image replaces it. Placeholders are kept in HTML and JSON
and left out of Markdown; custom menus insert one with `editor.commands.insertImagePlaceholder()`.

Provide `uploadImage` to store images and return the `src` to store in the document. Without a
handler, images are embedded as data URLs.

```tsx
;<NotraEditor
  uploadImage={async (file) => {
    const body = new FormData()
    body.append("file", file)
    const response = await fetch("/api/upload", { method: "POST", body })
    const { url } = await response.json()
    return url
  }}
/>
```

When the stored `src` cannot be displayed as is (private storage that needs signed URLs, paths
relative to a Markdown file, custom protocols of desktop applications), provide `resolveImageUrl`.
It turns the stored `src` into a URL to display, synchronously or asynchronously; the document
keeps the stored `src`.

```tsx
;<NotraEditor
  uploadImage={async (file) => `images/${await saveToRepository(file)}`}
  resolveImageUrl={async (src) => getSignedUrl(src)}
/>
```

## Videos

Like images, the `/video` command inserts a video placeholder with a panel below it. Links to video
files play with the controls of the browser; links to videos of YouTube, Vimeo and Bilibili play in
the player of the site, which is embedded with the URL of the player as `src`. Placeholders are kept
like those of images; custom menus insert one with `editor.commands.insertVideoPlaceholder()`.

Provide `uploadVideo` to upload video files, which can then also be pasted or dropped: the
placeholder shows the upload until the video replaces it. Without a handler, videos are only
embedded from links. `resolveVideoUrl` turns the stored `src` of video files into a URL to play,
like `resolveImageUrl` for images.

```tsx
;<NotraEditor
  uploadVideo={async (file) => `videos/${await saveToRepository(file)}`}
  resolveVideoUrl={async (src) => getSignedUrl(src)}
/>
```

## Links

Typed text becomes a link like in GitHub's Markdown: URLs with a scheme (`https://…`) or starting
with `www.`, and email addresses. File names such as `README.md` or `app.py` stay text.

Links open in a new tab. To open them yourself (with the router of a single-page application or
the shell of a desktop application), provide `onLinkClick`. It is called for clicks on links of
read-only content and for the "open link" buttons; return `true` when the link was handled.

```tsx
;<NotraEditor
  onLinkClick={(href) => {
    if (!href.startsWith("/")) return false
    router.push(href)
    return true
  }}
/>
```

## Theming

The stylesheet is self-contained: every utility class is prefixed (`nt:`) and every design
token is a `--notra-*` CSS variable, so it never conflicts with the styles of your app. The
default values are those of the shadcn/ui neutral theme.

### Dark mode

By default the editor follows a `dark` class or a `data-theme="dark"` attribute on any
ancestor element (the convention used by shadcn/ui and `next-themes`). You can also force a
theme with the `theme` prop: `"light"`, `"dark"` or `"system"`.

### Design tokens

Override any token on `:root` (or on a wrapper element):

```css
:root {
  --notra-radius: 0.5rem;
  --notra-font-sans: "Inter", sans-serif;
  --notra-primary: oklch(0.55 0.2 260);
  --notra-z-index: 1000; /* stacking order of menus and popovers */
}
```

| Token                                                                | Purpose                        |
| -------------------------------------------------------------------- | ------------------------------ |
| `--notra-background`, `--notra-foreground`                           | Editor surface and text        |
| `--notra-popover`, `--notra-popover-foreground`                      | Menus and popovers             |
| `--notra-primary`, `--notra-accent`, `--notra-muted` (+ foregrounds) | Interactive states             |
| `--notra-border`, `--notra-input`, `--notra-ring`                    | Borders and focus rings        |
| `--notra-radius`, `--notra-font-sans`, `--notra-font-mono`           | Shape and typography           |
| `--notra-content-font`, `--notra-content-size`                       | Font and size of the content   |
| `--notra-text-{color}`, `--notra-highlight-{color}`                  | Text and highlight colors      |
| `--notra-syntax-*`                                                   | Code block syntax highlighting |

The content has the font of the editor (`--notra-font-sans`) unless `--notra-content-font` gives it
one of its own, which the menus do not take. `--notra-content-size` is the size of its text, `1rem` by
default: headings, code and the spaces between blocks stay in proportion to it.

### Using your shadcn/ui theme

If your app uses shadcn/ui, map the editor tokens to your theme:

```css
:root,
.dark {
  --notra-background: var(--background);
  --notra-foreground: var(--foreground);
  --notra-popover: var(--popover);
  --notra-popover-foreground: var(--popover-foreground);
  --notra-primary: var(--primary);
  --notra-primary-foreground: var(--primary-foreground);
  --notra-muted: var(--muted);
  --notra-muted-foreground: var(--muted-foreground);
  --notra-accent: var(--accent);
  --notra-accent-foreground: var(--accent-foreground);
  --notra-border: var(--border);
  --notra-input: var(--input);
  --notra-ring: var(--ring);
  --notra-radius: var(--radius);
  --notra-font-sans: var(--font-sans);
}
```

The text and highlight colors (`gray`, `red`, `orange`, `yellow`, `green`, `blue`, `purple` and
`pink`) come from the Tailwind CSS palette, the syntax highlighting from the GitHub themes used by
the shadcn/ui code block.

### Layout

The root element accepts a `className`; utility classes from your own Tailwind CSS setup can
override its defaults (for example `bg-transparent` or `min-h-96`). The editable area has the
class `notra-content` and reserves space on the left for the block handle. The empty block that
shows a placeholder has the classes and attribute of Tiptap's placeholder: `is-empty`,
`is-editor-empty` when the document is empty, and `data-placeholder`.

Menus, popovers and tooltips are rendered into `document.body`. Inside a dialog with a focus trap,
a shadow root or a fullscreen element, pass the element to render them into as `portalContainer`.

## Internationalization

```tsx
import { NotraEditor, zhCN } from "notra-editor"

// Use a built-in locale…
<NotraEditor dictionary={zhCN} />

// …or override single strings.
<NotraEditor dictionary={{ placeholder: { default: "Write something…" } }} />
```

## Customizing slash commands

```tsx
import { CalendarIcon } from "lucide-react"

;<NotraEditor
  slashCommands={(items) => [
    ...items.filter((item) => item.id !== "table"),
    {
      id: "date",
      group: "basic",
      icon: CalendarIcon,
      title: "Today's date",
      keywords: ["date", "today"],
      run: ({ editor, range }) => {
        editor.chain().focus().deleteRange(range).insertContent(new Date().toLocaleDateString()).run()
      },
    },
  ]}
/>
```

## Adding Tiptap extensions

Pass additional [Tiptap extensions](https://tiptap.dev/docs/editor/extensions/overview) with
the `extensions` option. To build a completely custom setup, `createNotraExtensions()` returns
the extension list used by the editor.

## API

### `<NotraEditor />` and `useNotraEditor(options)`

| Option              | Type                               | Default   | Description                                             |
| ------------------- | ---------------------------------- | --------- | ------------------------------------------------------- |
| `content`           | `Content`                          | –         | Initial content (JSON, HTML or Markdown).               |
| `contentType`       | `"json" \| "html" \| "markdown"`   | `"html"`  | How to parse string content.                            |
| `editable`          | `boolean`                          | `true`    | Whether the content can be edited.                      |
| `autofocus`         | `FocusPosition`                    | `false`   | Focus the editor on creation.                           |
| `placeholder`       | `string`                           | –         | Placeholder of empty paragraphs.                        |
| `dictionary`        | `PartialNotraDictionary`           | English   | UI strings.                                             |
| `features`          | `NotraFeatures`                    | all       | Enables, disables or configures features.               |
| `markdown`          | `NotraMarkdownOptions`             | –         | `preserveSource`, `onSourceMismatch` (Markdown files).  |
| `extensions`        | `AnyExtension[]`                   | `[]`      | Additional Tiptap extensions.                           |
| `uploadImage`       | `(file: File) => Promise<string>`  | data URLs | Uploads images and returns the `src` to store.          |
| `resolveImageUrl`   | `(src) => string \| Promise`       | –         | Turns a stored `src` into a URL to display.             |
| `uploadVideo`       | `(file: File) => Promise<string>`  | –         | Uploads video files and returns the `src` to store.     |
| `resolveVideoUrl`   | `(src) => string \| Promise`       | –         | Turns the stored `src` of a video file into a URL.      |
| `onLinkClick`       | `(href, event) => boolean \| void` | –         | Opens links; return `true` when handled.                |
| `renderRawBlock`    | `(source, kind) => ReactNode`      | –         | Displays source blocks differently.                     |
| `slashCommands`     | `(items) => SlashCommandItem[]`    | –         | Customizes the slash command menu.                      |
| `immediatelyRender` | `boolean`                          | auto      | Render during the first render. Set to `false` for SSR. |
| `onCreate`          | `(editor: Editor) => void`         | –         | Called once the editor is ready.                        |
| `onUpdate`          | `(editor: Editor) => void`         | –         | Called on every content change.                         |

### `<NotraEditor />` and `<NotraEditorView />`

| Prop              | Type                            | Default | Description                                               |
| ----------------- | ------------------------------- | ------- | --------------------------------------------------------- |
| `editor`          | `Editor \| null`                | –       | `NotraEditorView` only.                                   |
| `theme`           | `"light" \| "dark" \| "system"` | inherit | Forces a color theme.                                     |
| `className`       | `string`                        | –       | Class name of the root element.                           |
| `blockHandle`     | `boolean`                       | `true`  | Shows the drag handle next to blocks.                     |
| `bubbleMenu`      | `boolean`                       | `true`  | Shows the formatting toolbar.                             |
| `tooltipDelay`    | `number`                        | `500`   | Milliseconds of hovering before a button's tooltip shows. |
| `portalContainer` | `HTMLElement \| null`           | body    | Element that menus are rendered into.                     |

### `<NotraRenderer />`

| Prop              | Type                            | Default | Description                                               |
| ----------------- | ------------------------------- | ------- | --------------------------------------------------------- |
| `content`         | `JSONContent`                   | –       | The document (`editor.getJSON()`).                        |
| `className`       | `string`                        | –       | Class name of the root element.                           |
| `theme`           | `"light" \| "dark"`             | inherit | Forces a color theme.                                     |
| `dictionary`      | `PartialNotraDictionary`        | English | Labels of callouts and source blocks.                     |
| `lowlight`        | lowlight instance               | –       | Highlights code blocks like the editor.                   |
| `resolveImageUrl` | `(src) => string`               | –       | Turns a stored `src` into the URL of the image.           |
| `resolveVideoUrl` | `(src) => string`               | –       | Turns the stored `src` of a video file into a URL.        |
| `headingIds`      | `boolean`                       | `false` | Gives headings the ids that `getHeadings` returns.        |
| `renderRawBlock`  | `(source, kind) => ReactNode`   | –       | Displays source blocks differently.                       |
| `renderNode`      | `(node, children) => ReactNode` | –       | Renders nodes differently (`null` renders them as usual). |
| `renderMark`      | `(mark, children) => ReactNode` | –       | Renders marks differently (`null` renders them as usual). |

## Browser support

The latest versions of Chrome, Edge, Firefox and Safari (Safari 16.4 or newer).

## License

[MIT](./LICENSE)
