// @vitest-environment node
import { readdirSync, readFileSync } from "node:fs"
import { dirname, join, relative } from "node:path"
import { fileURLToPath } from "node:url"
import type { JSONContent } from "@tiptap/core"
import { common, createLowlight } from "lowlight"
import { renderToStaticMarkup, renderToString } from "react-dom/server"
import { describe, expect, it } from "vitest"

import {
  getHeadings,
  getText,
  type NotraMark,
  NotraRenderer,
  type NotraRendererProps,
  zhCN,
} from "../src/renderer/index"

const lowlight = createLowlight(common)

/** Renders a document and returns the HTML of its content, without the root element. */
function render(content: JSONContent[], props: Partial<NotraRendererProps> = {}): string {
  const html = renderToStaticMarkup(<NotraRenderer content={{ type: "doc", content }} {...props} />)
  const match = /^<div class="notra-scope notra-content">([\s\S]*)<\/div>$/.exec(html)
  if (!match) throw new Error(`Unexpected root element: ${html}`)
  return match[1] ?? ""
}

const text = (value: string, ...marks: NotraMark[]): JSONContent =>
  marks.length > 0 ? { type: "text", text: value, marks } : { type: "text", text: value }
const paragraph = (...content: JSONContent[]): JSONContent =>
  content.length > 0 ? { type: "paragraph", content } : { type: "paragraph" }
const heading = (level: number, value: string): JSONContent => ({
  type: "heading",
  attrs: { level },
  content: value ? [text(value)] : [],
})
const bold: NotraMark = { type: "bold" }
const link = (href: string): NotraMark => ({
  type: "link",
  attrs: { href, target: "_blank", rel: "noopener noreferrer nofollow", class: null, title: null },
})

describe("NotraRenderer", () => {
  it("renders the content on the server", () => {
    const html = renderToString(<NotraRenderer content={{ type: "doc", content: [heading(1, "My post")] }} />)
    expect(html).toBe('<div class="notra-scope notra-content"><h1>My post</h1></div>')
  })

  it("renders text blocks", () => {
    expect(
      render([
        heading(2, "Title"),
        paragraph(text("Hello")),
        { type: "blockquote", content: [paragraph(text("Quote"))] },
        { type: "horizontalRule" },
      ]),
    ).toBe("<h2>Title</h2><p>Hello</p><blockquote><p>Quote</p></blockquote><hr/>")
  })

  it("shows empty blocks and line breaks at the end of a block like the editor", () => {
    expect(
      render([paragraph(), paragraph(text("a"), { type: "hardBreak" }), paragraph(text("b")), heading(3, "")]),
    ).toBe("<p><br/></p><p>a<br/><br/></p><p>b</p><h3><br/></h3>")
  })

  it("leaves out the empty paragraphs at the end of the document", () => {
    expect(render([paragraph(text("a")), { type: "horizontalRule" }, paragraph(), paragraph()])).toBe("<p>a</p><hr/>")
  })

  it("renders marks", () => {
    const marks: NotraMark[] = [
      { type: "italic" },
      { type: "underline" },
      { type: "strike" },
      { type: "code" },
      { type: "textStyle", attrs: { color: "var(--notra-text-blue)" } },
    ]
    expect(render([paragraph(...marks.map((mark) => text(mark.type, mark)))])).toBe(
      '<p><em>italic</em><u>underline</u><s>strike</s><code>code</code><span style="color:var(--notra-text-blue)">textStyle</span></p>',
    )
    expect(
      render([
        paragraph(
          text("a", { type: "highlight", attrs: { color: "var(--notra-highlight-red)" } }),
          text("b", { type: "highlight", attrs: { color: null } }),
        ),
      ]),
    ).toBe(
      '<p><mark data-color="var(--notra-highlight-red)" style="background-color:var(--notra-highlight-red);color:inherit">a</mark><mark>b</mark></p>',
    )
  })

  it("renders the marks that text next to each other shares once", () => {
    expect(render([paragraph(text("a "), text("link ", link("/docs")), text("bold", link("/docs"), bold))])).toBe(
      '<p>a <a href="/docs" target="_blank" rel="noopener noreferrer nofollow">link <strong>bold</strong></a></p>',
    )
    // Links with different targets stay apart.
    expect(render([paragraph(text("a", link("/a")), text("b", link("/b")))])).toBe(
      '<p><a href="/a" target="_blank" rel="noopener noreferrer nofollow">a</a><a href="/b" target="_blank" rel="noopener noreferrer nofollow">b</a></p>',
    )
  })

  it("renders links to unknown schemes as text", () => {
    for (const href of [
      "javascript:alert(1)",
      " JavaScript:alert(1)",
      "java\tscript:alert(1)",
      "data:text/html,x",
      "",
    ]) {
      expect(render([paragraph(text("x", link(href)))])).toBe("<p>x</p>")
    }
    for (const href of ["https://example.com", "mailto:a@example.com", "/docs", "#top", "?page=2", "docs/a.md"]) {
      expect(render([paragraph(text("x", link(href)))])).toContain(`href="${href}"`)
    }
  })

  it("does not write colors that leave their CSS declaration", () => {
    const color = "red; background-image: url(https://example.com/track)"
    expect(render([paragraph(text("a", { type: "textStyle", attrs: { color } }))])).toBe("<p>a</p>")
    expect(render([paragraph(text("a", { type: "highlight", attrs: { color } }))])).toBe("<p><mark>a</mark></p>")
  })

  it("renders lists", () => {
    const item = (value: string): JSONContent => ({ type: "listItem", content: [paragraph(text(value))] })
    expect(
      render([
        { type: "bulletList", content: [item("a")] },
        { type: "orderedList", attrs: { start: 3, type: null }, content: [item("b")] },
        { type: "orderedList", attrs: { start: 1, type: "a" }, content: [item("c")] },
      ]),
    ).toBe('<ul><li><p>a</p></li></ul><ol start="3"><li><p>b</p></li></ol><ol type="a"><li><p>c</p></li></ol>')
  })

  it("renders task lists with checkboxes that cannot be changed", () => {
    const task = (checked: boolean, value: string): JSONContent => ({
      type: "taskItem",
      attrs: { checked },
      content: [paragraph(text(value))],
    })
    expect(render([{ type: "taskList", content: [task(true, "Done"), task(false, "To do")] }])).toBe(
      '<ul data-type="taskList">' +
        '<li data-type="taskItem" data-checked="true"><label><input type="checkbox" disabled="" checked=""/></label><div><p>Done</p></div></li>' +
        '<li data-type="taskItem" data-checked="false"><label><input type="checkbox" disabled=""/></label><div><p>To do</p></div></li>' +
        "</ul>",
    )
  })

  it("renders toggles as details elements", () => {
    expect(
      render([
        {
          type: "details",
          content: [
            { type: "detailsSummary", content: [text("Summary")] },
            { type: "detailsContent", content: [paragraph(text("Hidden"))] },
          ],
        },
      ]),
    ).toBe('<details><summary>Summary</summary><div data-type="detailsContent"><p>Hidden</p></div></details>')
  })

  it("renders callouts with their localized label", () => {
    const callout = (type: string): JSONContent => ({
      type: "callout",
      attrs: { type },
      content: [paragraph(text("Text"))],
    })
    expect(render([callout("tip"), callout("unknown")])).toBe(
      '<div data-type="callout" data-callout-type="tip" data-label="Tip"><p>Text</p></div>' +
        '<div data-type="callout" data-callout-type="note" data-label="Note"><p>Text</p></div>',
    )
    expect(render([callout("warning")], { dictionary: zhCN })).toContain('data-label="警告"')
  })

  it("highlights code blocks with lowlight like the editor", () => {
    const code = (value: string, language: string | null = null): JSONContent => ({
      type: "codeBlock",
      attrs: { language },
      content: value ? [text(value)] : [],
    })
    expect(render([code("const a = 1", "js")], { lowlight })).toBe(
      '<pre><code class="language-js"><span class="hljs-keyword">const</span> a = <span class="hljs-number">1</span></code></pre>',
    )
    // The language is detected when it is missing or unknown, and the code stays plain text when none is.
    expect(render([code("<div>Hi</div>", "unknown")], { lowlight })).toMatch(
      /^<pre><code class="language-unknown">.*<span class="hljs-/,
    )
    expect(render([code("plain")], { lowlight })).toBe("<pre><code>plain</code></pre>")
    expect(render([code("const a = 1", "js")])).toBe('<pre><code class="language-js">const a = 1</code></pre>')
    expect(render([code("a\n"), code("")])).toBe("<pre><code>a\n<br/></code></pre><pre><code><br/></code></pre>")
  })

  it("sizes table columns like the editor", () => {
    const cell = (type: string, attrs: Record<string, unknown>, value: string): JSONContent => ({
      type,
      attrs: { colspan: 1, rowspan: 1, colwidth: null, align: null, ...attrs },
      content: [paragraph(text(value))],
    })
    const table = (cells: JSONContent[]): JSONContent => ({
      type: "table",
      content: [{ type: "tableRow", content: cells }],
    })
    expect(
      render([
        table([cell("tableHeader", { colwidth: [120] }, "a"), cell("tableHeader", { align: "center" }, "b")]),
        table([cell("tableCell", { colspan: 2, colwidth: [100, 50] }, "c")]),
      ]),
    ).toBe(
      '<div class="tableWrapper"><table style="min-width:145px"><colgroup><col style="width:120px"/><col style="min-width:25px"/></colgroup>' +
        '<tbody><tr><th><p>a</p></th><th style="text-align:center"><p>b</p></th></tr></tbody></table></div>' +
        '<div class="tableWrapper"><table style="width:150px"><colgroup><col style="width:100px"/><col style="width:50px"/></colgroup>' +
        '<tbody><tr><td colSpan="2"><p>c</p></td></tr></tbody></table></div>',
    )
  })

  it("renders images with their resolved URL", () => {
    const image = (attrs: Record<string, unknown>): JSONContent => ({
      type: "image",
      attrs: { src: null, alt: null, title: null, width: null, height: null, ...attrs },
    })
    expect(
      render([image({ src: "a.png", alt: "A", title: "T" }), image({ src: "b.png", width: 200, height: "100" })], {
        resolveImageUrl: (src) => `https://cdn.example.com/${src}`,
      }),
    ).toBe(
      '<img src="https://cdn.example.com/a.png" alt="A" title="T" loading="lazy" decoding="async"/>' +
        '<img src="https://cdn.example.com/b.png" width="200" height="100" loading="lazy" decoding="async"/>',
    )
    expect(render([image({ src: "data:image/png;base64,AAAA" })])).toContain('src="data:image/png;base64,AAAA"')
    expect(render([image({ src: "javascript:alert(1)" }), image({})])).toBe("")
  })

  it("renders videos in the player of their site or of the browser", () => {
    const video = (src: string): JSONContent => ({ type: "video", attrs: { src } })
    expect(render([video("https://youtu.be/dQw4w9WgXcQ")])).toBe(
      '<div data-type="video"><iframe src="https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ" title="YouTube" ' +
        'allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" ' +
        'allowFullScreen="" referrerPolicy="strict-origin-when-cross-origin" loading="lazy"></iframe></div>',
    )
    expect(render([video("videos/a.mp4")], { resolveVideoUrl: (src) => `/media/${src}` })).toBe(
      '<div data-type="video"><video src="/media/videos/a.mp4" controls="" preload="metadata"></video></div>',
    )
  })

  it("leaves out placeholders of images and videos", () => {
    expect(render([{ type: "imagePlaceholder" }, { type: "videoPlaceholder" }, paragraph(text("a"))])).toBe("<p>a</p>")
  })

  it("shows source blocks like the editor, except the ones without content", () => {
    const raw = (kind: string, source: string): JSONContent => ({
      type: "rawBlock",
      attrs: { kind, delimiter: null },
      content: [text(source)],
    })
    expect(
      render([
        raw("frontmatter", "title: Hello"),
        raw("html", '<div align="center">x</div>'),
        raw("html", "<!-- a comment -->\n<!-- another -->"),
        raw("definition", "[id]: https://example.com"),
        raw("math", "$$\nx\n$$"),
      ]),
    ).toBe(
      '<pre data-type="raw-block" data-kind="html" data-label="HTML"><code>&lt;div align=&quot;center&quot;&gt;x&lt;/div&gt;</code></pre>' +
        '<pre data-type="raw-block" data-kind="math" data-label="math"><code>$$\nx\n$$</code></pre>',
    )
  })

  it("displays source blocks with renderRawBlock", () => {
    const blocks: JSONContent[] = [
      { type: "rawBlock", attrs: { kind: "frontmatter" }, content: [text("title: Hello")] },
      { type: "rawBlock", attrs: { kind: "html" }, content: [text("<br>")] },
      { type: "rawBlock", attrs: { kind: "footnote" }, content: [text("[^1]: Note")] },
    ]
    const html = render(blocks, {
      renderRawBlock: (source, kind) => {
        if (kind === "frontmatter") return <dl>{source}</dl>
        return kind === "html" ? false : null
      },
    })
    expect(html).toBe(
      '<div class="notra-raw-block"><dl>title: Hello</dl></div>' +
        '<pre data-type="raw-block" data-kind="footnote" data-label="Footnote"><code>[^1]: Note</code></pre>',
    )
  })

  it("shows inline source like the editor, except comments", () => {
    const raw = (source: string): JSONContent => ({ type: "rawInline", attrs: { kind: "html", source } })
    expect(render([paragraph(text("a "), raw("<kbd>K</kbd>"), raw("<!-- note -->"))])).toBe(
      '<p>a <span data-type="raw-inline" data-kind="html">&lt;kbd&gt;K&lt;/kbd&gt;</span></p>',
    )
  })

  it("renders nodes and marks with renderNode and renderMark", () => {
    const content = [
      paragraph(
        { type: "mention", attrs: { id: "1", label: "Ada" } },
        text(" "),
        text("docs", link("/docs")),
        text(" "),
        text("site", link("https://example.com")),
      ),
      heading(2, "Title"),
    ]
    const html = render(content, {
      renderNode: (node, children) => {
        if (node.type === "mention") return <span className="mention">@{node.attrs?.label}</span>
        if (node.type === "heading") return <h2 className="title">{children}</h2>
        return null
      },
      renderMark: (mark, children) =>
        mark.type === "link" && mark.attrs?.href.startsWith("/") ? (
          <a href={`/app${mark.attrs.href}`}>{children}</a>
        ) : null,
    })
    expect(html).toBe(
      '<p><span class="mention">@Ada</span> <a href="/app/docs">docs</a> ' +
        '<a href="https://example.com" target="_blank" rel="noopener noreferrer nofollow">site</a></p>' +
        '<h2 class="title">Title</h2>',
    )
  })

  it("renders the content of nodes of other extensions", () => {
    expect(render([{ type: "columns", content: [paragraph(text("a")), paragraph(text("b"))] }])).toBe(
      "<p>a</p><p>b</p>",
    )
  })

  it("applies a theme and a class name to the root element", () => {
    const content: JSONContent = { type: "doc", content: [] }
    expect(renderToStaticMarkup(<NotraRenderer content={content} theme="dark" className="prose" />)).toBe(
      '<div class="notra-scope notra-content dark prose"></div>',
    )
    expect(renderToStaticMarkup(<NotraRenderer content={content} theme="light" />)).toBe(
      '<div class="notra-scope notra-content notra-light"></div>',
    )
    expect(renderToStaticMarkup(<NotraRenderer content={null} />)).toBe('<div class="notra-scope notra-content"></div>')
  })
})

describe("headings", () => {
  const content: JSONContent = {
    type: "doc",
    content: [
      heading(1, "Getting started"),
      heading(2, "Getting started"),
      { type: "blockquote", content: [heading(3, "C'est la vie: déjà vu!")] },
      heading(2, "快速开始 Quick start"),
      heading(2, "🚀"),
      {
        type: "heading",
        attrs: { level: 4 },
        content: [text("Install "), { type: "rawInline", attrs: { kind: "html", source: "<kbd>npm</kbd>" } }],
      },
    ],
  }

  it("returns the headings with ids like GitHub's", () => {
    expect(getHeadings(content)).toEqual([
      { id: "getting-started", level: 1, text: "Getting started" },
      { id: "getting-started-1", level: 2, text: "Getting started" },
      { id: "cest-la-vie-déjà-vu", level: 3, text: "C'est la vie: déjà vu!" },
      { id: "快速开始-quick-start", level: 2, text: "快速开始 Quick start" },
      { id: "heading", level: 2, text: "🚀" },
      { id: "install-npm", level: 4, text: "Install npm" },
    ])
  })

  it("gives headings the same ids with headingIds", () => {
    const html = renderToStaticMarkup(<NotraRenderer content={content} headingIds />)
    const ids = [...html.matchAll(/<h\d id="([^"]+)"/g)].map((match) => match[1])
    expect(ids).toEqual(getHeadings(content).map((item) => item.id))
    expect(renderToStaticMarkup(<NotraRenderer content={content} />)).not.toContain(" id=")
  })
})

describe("getText", () => {
  it("returns the text of the blocks of a document", () => {
    const content: JSONContent = {
      type: "doc",
      content: [
        { type: "rawBlock", attrs: { kind: "frontmatter" }, content: [text("title: Hello")] },
        heading(1, "Title"),
        paragraph(text("Line", bold), { type: "hardBreak" }, text("next ")),
        {
          type: "bulletList",
          content: [
            { type: "listItem", content: [paragraph(text("a"))] },
            {
              type: "listItem",
              content: [paragraph(text("b ")), paragraph({ type: "rawInline", attrs: { source: "<kbd>K</kbd>" } })],
            },
          ],
        },
        { type: "image", attrs: { src: "a.png" } },
        { type: "codeBlock", attrs: { language: null }, content: [text("x = 1\ny = 2")] },
      ],
    }
    expect(getText(content)).toBe("Title\n\nLine\nnext \n\na\n\nb \n\nK\n\nx = 1\ny = 2")
    expect(getText(content, { blockSeparator: " " })).toBe("Title Line\nnext  a b  K x = 1\ny = 2")
    expect(getText(null)).toBe("")
  })
})

describe("renderer entry", () => {
  const RENDERER = fileURLToPath(new URL("../src/renderer", import.meta.url))
  const SRC = dirname(RENDERER)

  /** Resolves an import of a source file to a source file, or returns `null` for packages. */
  function resolveImport(from: string, specifier: string): string | null {
    if (specifier.startsWith("#")) {
      return join(SRC, specifier.slice(1))
    }
    if (!specifier.startsWith(".")) {
      return null
    }
    const base = join(dirname(from), specifier)
    const candidates = [base, `${base}.ts`, `${base}.tsx`, join(base, "index.ts")]
    const found = candidates.find((candidate) => {
      try {
        return readdirSync(dirname(candidate)).includes(candidate.slice(dirname(candidate).length + 1))
      } catch {
        return false
      }
    })
    if (!found) throw new Error(`Cannot resolve ${specifier} from ${from}`)
    return found
  }

  /** Follows the imports that remain at runtime (not `import type`) from the renderer entry. */
  function collectRuntimeImports() {
    const files = new Set<string>()
    const packages = new Set<string>()
    const visit = (file: string) => {
      if (files.has(file)) return
      files.add(file)
      const source = readFileSync(file, "utf8")
      for (const match of source.matchAll(/^(?:import|export)\s+(type\s+)?(?:[^"';]*?\s+from\s+)?"([^"]+)"/gm)) {
        const [, typeOnly, specifier = ""] = match
        if (typeOnly) continue
        const resolved = resolveImport(file, specifier)
        if (resolved) visit(resolved)
        else packages.add(specifier)
      }
    }
    visit(join(RENDERER, "index.ts"))
    // Windows separates the folders of a path with backslashes.
    const names = [...files].map((file) => relative(SRC, file).replaceAll("\\", "/"))
    return { files: names.sort(), packages: [...packages].sort() }
  }

  it("does not depend on the editor, Tiptap or ProseMirror at runtime", () => {
    const { files, packages } = collectRuntimeImports()
    expect(packages).toEqual(["react"])
    expect(files.filter((file) => !file.startsWith("renderer/"))).toEqual([
      "extensions/callout-types.ts",
      "extensions/video-embed.ts",
      "i18n/dictionary.ts",
      "i18n/en.ts",
      "i18n/zh-cn.ts",
    ])
    for (const file of files) {
      expect(readFileSync(join(SRC, file), "utf8"), file).not.toMatch(/^["']use client["']/m)
    }
  })
})
