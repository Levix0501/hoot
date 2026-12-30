// The renderer is not a client component: it renders on the server without
// any JavaScript in the browser. It must not import the editor, Tiptap or
// ProseMirror (see `test/renderer.test.tsx`).

export type { JSONContent } from "@tiptap/core"
export type { NotraDictionary, PartialNotraDictionary } from "#i18n/dictionary.ts"
export { en } from "#i18n/en.ts"
export { zhCN } from "#i18n/zh-cn.ts"
export { getHeadings, type NotraHeadingItem } from "./headings"
export type { NotraLowlight, NotraLowlightNode } from "./highlight"
export { type NotraMark, NotraRenderer, type NotraRendererProps } from "./renderer"
export { type GetTextOptions, getText } from "./text"
