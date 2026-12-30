import { defineConfig } from "tsdown"

export default defineConfig({
  entry: {
    index: "src/index.ts",
    renderer: "src/renderer/index.ts",
  },
  format: "esm",
  platform: "browser",
  target: "es2022",
  dts: true,
  sourcemap: true,
  clean: true,
  // Every export of the editor is a client component (React Server Components).
  // The renderer is not: it renders on the server without JavaScript in the browser.
  banner: ({ fileName }) => (fileName === "index.js" ? { js: '"use client";' } : undefined),
  hooks: {
    "build:done": ({ chunks }) => {
      for (const chunk of chunks) {
        if (chunk.type !== "chunk" || !chunk.isEntry || !chunk.fileName.endsWith(".js")) continue
        const isClient = chunk.code.startsWith('"use client";')
        if (isClient !== (chunk.name === "index")) {
          throw new Error(`${chunk.fileName} ${isClient ? "must not" : "must"} start with "use client"`)
        }
      }
    },
  },
})
