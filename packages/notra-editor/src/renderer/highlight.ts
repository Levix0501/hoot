import { createElement, type ReactNode } from "react"

/** A node of the syntax tree (hast) that lowlight returns. */
export interface NotraLowlightNode {
  type: string
  value?: string
  properties?: Record<string, unknown>
  children?: NotraLowlightNode[]
}

/**
 * The part of the lowlight API that highlights code blocks: an instance
 * created with `createLowlight`, as in the editor.
 */
export interface NotraLowlight {
  highlight(language: string, value: string): { children: NotraLowlightNode[] }
  highlightAuto(value: string): { children: NotraLowlightNode[] }
  registered(aliasOrLanguage: string): boolean
}

function getClassName(properties: Record<string, unknown> | undefined): string | undefined {
  const className = properties?.className
  if (Array.isArray(className)) {
    return className.join(" ")
  }
  return typeof className === "string" ? className : undefined
}

/** Turns highlighted code into elements: spans with the `hljs-*` classes that the stylesheet colors. */
function toElements(nodes: NotraLowlightNode[]): ReactNode[] {
  return nodes.map((node) => {
    if (node.type === "text") {
      return node.value ?? ""
    }
    if (node.type !== "element") {
      return null
    }
    return createElement("span", { className: getClassName(node.properties) }, ...toElements(node.children ?? []))
  })
}

function getText(nodes: NotraLowlightNode[]): string {
  return nodes.map((node) => (node.type === "text" ? (node.value ?? "") : getText(node.children ?? []))).join("")
}

/**
 * Highlights code like the editor: in its language when lowlight knows it,
 * and in the language that lowlight detects otherwise.
 */
export function highlightCode(lowlight: NotraLowlight, code: string, language: string | null): ReactNode[] {
  const tree =
    language && lowlight.registered(language) ? lowlight.highlight(language, code) : lowlight.highlightAuto(code)
  // Without a detected language, lowlight returns no nodes: the code stays plain text, as in the editor.
  return getText(tree.children) === code ? toElements(tree.children) : [code]
}
