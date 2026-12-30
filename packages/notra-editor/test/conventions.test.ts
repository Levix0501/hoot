// @vitest-environment node
import { readdirSync, readFileSync } from "node:fs"
import { dirname, join, relative } from "node:path"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"

import manifest from "../package.json"

const SRC = fileURLToPath(new URL("../src", import.meta.url))

function listSourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) return listSourceFiles(path)
    return /\.tsx?$/.test(entry.name) ? [path] : []
  })
}

const files = listSourceFiles(SRC).map((path) => ({
  path,
  name: relative(SRC, path),
  text: readFileSync(path, "utf8"),
}))

/**
 * The stylesheet only defines namespaced variables, so class names copied from
 * shadcn/ui must not reference its global variables (e.g. `var(--radius)`).
 * Use `--theme(--radius-md)` or `--theme(--color-foreground)` instead.
 */
describe("source conventions", () => {
  it("only references namespaced CSS variables", () => {
    const allowed = /^--(notra-|nt-)|^--gap$/
    const offenders = files.flatMap(({ name, text }) =>
      [...text.matchAll(/var\((--[\w-]+)/g)]
        .map((match) => match[1] ?? "")
        .filter((variable) => !allowed.test(variable))
        .map((variable) => `${name}: ${variable}`),
    )
    expect(offenders).toEqual([])
  })

  it("has no empty `nt:` class name tokens", () => {
    // The shadcn CLI prefixes empty class strings, producing `"nt:"`.
    const offenders = files.filter(({ text }) => /(?<![\w-])nt:(?=[\s"'`])/.test(text)).map(({ name }) => name)
    expect(offenders).toEqual([])
  })
})

/**
 * The repository around the package has modules and installed packages of its
 * own, which an import finds as well. Whoever installs the package has only
 * what it declares.
 */
describe("package boundaries", () => {
  const declared = new Set(Object.keys({ ...manifest.dependencies, ...manifest.peerDependencies }))

  function isAllowed(path: string, specifier: string): boolean {
    if (specifier.startsWith("#")) return true
    if (specifier.startsWith(".")) return !relative(SRC, join(dirname(path), specifier)).startsWith("..")
    const parts = specifier.split("/")
    return declared.has(parts.slice(0, specifier.startsWith("@") ? 2 : 1).join("/"))
  }

  it("only imports its own modules and the packages it declares", () => {
    const imports = files.flatMap(({ path, name, text }) =>
      [...text.matchAll(/^(?:import|export)\s+(?:[^"';]*?\s+from\s+)?"([^"]+)"|\bimport\("([^"]+)"\)/gm)].map(
        ([, fromStatement, fromCall]) => ({ path, name, specifier: fromStatement ?? fromCall ?? "" }),
      ),
    )
    expect(imports.length).toBeGreaterThan(files.length)
    const offenders = imports
      .filter(({ path, specifier }) => !isAllowed(path, specifier))
      .map(({ name, specifier }) => `${name}: ${specifier}`)
    expect(offenders).toEqual([])
  })
})
