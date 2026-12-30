import { render, waitFor } from "@testing-library/react"
import { type Editor, getSchema, type JSONContent } from "@tiptap/core"
import { common, createLowlight } from "lowlight"
import { describe, expect, it, vi } from "vitest"

import { NotraEditor } from "../src/components/notra-editor"
import { markdownFeatures, type NotraFeatures } from "../src/extensions/features"
import { createNotraExtensions } from "../src/extensions/kit"
import { createDictionary } from "../src/i18n/dictionary"
import { NotraRenderer } from "../src/renderer/index"
import { RENDERED_TYPES } from "../src/renderer/renderer"

const lowlight = createLowlight(common)

const FEATURES: Record<string, NotraFeatures | undefined> = {
  all: undefined,
  markdown: markdownFeatures,
  none: Object.fromEntries(
    [
      "heading",
      "bulletList",
      "orderedList",
      "taskList",
      "toggle",
      "callout",
      "codeBlock",
      "table",
      "image",
      "video",
    ].map((name) => [name, false]),
  ),
}

function getAttributes(features: NotraFeatures | undefined) {
  const schema = getSchema(createNotraExtensions({ dictionary: createDictionary(), features }))
  const attributes = (types: Record<string, { spec: { attrs?: object } }>) =>
    Object.fromEntries(Object.entries(types).map(([name, type]) => [name, Object.keys(type.spec.attrs ?? {}).sort()]))
  return { nodes: attributes(schema.nodes), marks: attributes(schema.marks) }
}

describe("renderer coverage", () => {
  it.each(Object.entries(FEATURES))("renders every node and mark of the schema (%s features)", (_name, features) => {
    const { nodes, marks } = getAttributes(features)
    const missingNodes = Object.keys(nodes).filter((name) => name !== "doc" && name !== "text")
    expect(missingNodes.filter((name) => !RENDERED_TYPES.nodes.includes(name))).toEqual([])
    expect(Object.keys(marks).filter((name) => !RENDERED_TYPES.marks.includes(name))).toEqual([])
  })

  // When this fails, the schema changed: render the new attributes in `src/renderer/renderer.ts`
  // (or confirm that they do not change what is displayed) and update this list.
  it("knows every attribute of the schema", () => {
    expect(getAttributes(undefined)).toEqual({
      nodes: {
        blockquote: [],
        bulletList: [],
        callout: ["type"],
        codeBlock: ["language"],
        details: [],
        detailsContent: [],
        detailsSummary: [],
        doc: [],
        hardBreak: [],
        heading: ["level"],
        horizontalRule: [],
        image: ["alt", "height", "src", "title", "width"],
        imagePlaceholder: [],
        listItem: [],
        orderedList: ["start", "type"],
        paragraph: [],
        rawBlock: ["delimiter", "kind"],
        rawInline: ["kind", "source"],
        table: [],
        tableCell: ["align", "colspan", "colwidth", "rowspan"],
        tableHeader: ["align", "colspan", "colwidth", "rowspan"],
        tableRow: [],
        taskItem: ["checked"],
        taskList: [],
        text: [],
        video: ["src"],
        videoPlaceholder: [],
      },
      marks: {
        bold: [],
        code: [],
        highlight: ["color"],
        italic: [],
        link: ["class", "href", "rel", "target", "title"],
        strike: [],
        textStyle: ["color"],
        underline: [],
      },
    })
  })
})

const RICH_TEXT = `
<h1>Title</h1>
<h4>Level four</h4>
<p>Text <strong>bold <em>both</em></strong> <u>u</u> <s>s</s> <code>code</code> <a href="https://example.com">link <strong>bold</strong></a> <span style="color: var(--notra-text-blue)">blue</span> <mark data-color="var(--notra-highlight-yellow)" style="background-color: var(--notra-highlight-yellow)">mark</mark><br>after a break</p>
<ul><li><p>one</p><ul><li><p>nested</p></li></ul></li><li><p>two</p></li></ul>
<ol start="3"><li><p>three</p></li></ol>
<ul data-type="taskList"><li data-type="taskItem" data-checked="true"><p>done</p></li><li data-type="taskItem" data-checked="false"><p>to do</p></li></ul>
<details><summary>Summary <strong>bold</strong></summary><div data-type="detailsContent"><p>Hidden</p><ul><li><p>item</p></li></ul></div></details>
<blockquote><p>Quote</p></blockquote>
<div data-type="callout" data-callout-type="warning"><p>Careful</p></div>
<pre><code class="language-ts">const answer: number = 42
// done
</code></pre>
<pre><code>plain text</code></pre>
<hr>
<table><tbody><tr><th colwidth="120"><p>A</p></th><th><p>B</p></th></tr><tr><td><p>1</p></td><td><p>2</p></td></tr></tbody></table>
<img src="https://example.com/a.png" alt="A" title="Image">
<img src="https://example.com/b.png" width="200" height="100">
<video src="https://example.com/a.mp4" controls></video>
<iframe src="https://www.youtube.com/embed/dQw4w9WgXcQ" allowfullscreen></iframe>
<p>Last</p>
`

const MARKDOWN = `---
title: Hello
---

# Markdown

Text with **bold**, _italic_, \`code\`, a [link](https://example.com) and <kbd>K</kbd>.[^1]

> [!TIP]
> A tip.

<details>
<summary>Summary</summary>

Hidden text.

</details>

- [x] Done
- [ ] To do

1. One
2. Two

| A | B |
| --- | :-: |
| 1 | 2 |

\`\`\`js
const a = 1
\`\`\`

<div align="center">Centered</div>

<!-- A comment -->

[^1]: The note.
`

async function renderEditor(content: string, contentType: "html" | "markdown") {
  let editor: Editor | undefined
  const { container } = render(
    <NotraEditor
      content={content}
      contentType={contentType}
      editable={false}
      onCreate={(instance) => {
        editor = instance
      }}
    />,
  )
  await waitFor(() => expect(editor).toBeDefined())
  const element = container.querySelector<HTMLElement>(".notra-content")
  if (!element) throw new Error("The editor content was not rendered")
  // Images are shown once they are loaded, which jsdom does not do.
  return { json: (editor as Editor).getJSON(), element }
}

/** Source blocks that the renderer does not display (`isHiddenRawBlock`). */
const HIDDEN_SOURCE = 'pre[data-type="raw-block"]:is([data-kind="frontmatter"], [data-kind="definition"])'

/**
 * Turns the DOM of the editor into the DOM that the renderer is meant to
 * produce: without the elements of the editing UI, with a `<details>` element
 * for toggles and the image for images.
 */
function normalizeEditor(element: HTMLElement): HTMLElement {
  const root = element.cloneNode(true) as HTMLElement
  for (const node of root.querySelectorAll(`img.ProseMirror-separator, li > label > span, ${HIDDEN_SOURCE}`)) {
    node.remove()
  }
  for (const node of root.querySelectorAll<HTMLElement>('pre[data-type="raw-block"][data-kind="html"]')) {
    if (/^\s*(?:<!--[\s\S]*?-->\s*)+$/.test(node.textContent ?? "")) node.remove()
  }
  for (const toggle of root.querySelectorAll('div[data-type="details"]')) {
    const details = document.createElement("details")
    details.append(...toggle.querySelectorAll(':scope > div > summary, :scope > div > [data-type="detailsContent"]'))
    toggle.replaceWith(details)
  }
  for (const container of root.querySelectorAll("[data-resize-container]")) {
    const image = container.querySelector("img")
    if (image) container.replaceWith(image)
  }
  // The trailing paragraph that the editor adds after the last block.
  const last = root.lastElementChild
  if (last?.tagName === "P" && last.textContent === "") last.remove()
  return root
}

/** Attributes that the stylesheet or the meaning of the content depend on. */
const ATTRIBUTES = ["data-type", "data-checked", "data-callout-type", "data-label", "data-kind", "start", "colspan"]

/** Describes the elements of a block (without line breaks, which the editor adds itself) and its text. */
function describeBlock(block: Element): { elements: string[]; text: string } {
  const elements: string[] = []
  const visit = (element: Element) => {
    if (element.tagName === "BR") return
    const attributes = ATTRIBUTES.filter((name) => element.hasAttribute(name))
      // The node view of task items does not write `data-type`, which their list has.
      .filter((name) => !(name === "data-type" && element.tagName === "LI"))
      .map((name) => `[${name}=${element.getAttribute(name)}]`)
    const classes = [...element.classList].filter((name) => !name.startsWith("ProseMirror")).map((name) => `.${name}`)
    elements.push(`${element.tagName.toLowerCase()}${attributes.join("")}${classes.join("")}`)
    for (const child of element.children) visit(child)
  }
  visit(block)
  return { elements, text: block.textContent ?? "" }
}

function describeContent(element: HTMLElement) {
  return [...element.children].map(describeBlock)
}

describe("renderer parity with the editor", () => {
  it.each([
    ["rich text", RICH_TEXT, "html"],
    ["Markdown", MARKDOWN, "markdown"],
  ] as const)("renders %s like the read-only editor displays it", async (_name, content, contentType) => {
    const editor = await renderEditor(content, contentType)
    const errors = vi.spyOn(console, "error")
    const { container } = render(<NotraRenderer content={editor.json} lowlight={lowlight} />)
    expect(errors).not.toHaveBeenCalled()
    errors.mockRestore()

    const rendered = container.firstElementChild as HTMLElement
    expect(rendered.className).toBe("notra-scope notra-content")
    expect(describeContent(rendered)).toEqual(describeContent(normalizeEditor(editor.element)))
  })

  it("keeps the content of the documents of the tests", async () => {
    // Guards the tests above against documents that lose their content when they are read.
    const { json } = await renderEditor(MARKDOWN, "markdown")
    const types = new Set<string>()
    const visit = (node: JSONContent) => {
      types.add(node.type ?? "")
      node.content?.forEach(visit)
    }
    visit(json)
    expect([...types].sort()).toEqual(
      expect.arrayContaining(["callout", "codeBlock", "details", "rawBlock", "rawInline", "table", "taskList"]),
    )
  })
})
