/**
 * Builds the phone's terminal page (`mobile/terminal`) from the desktop's
 * terminal code, with the repository's xterm.js and its patch, into one
 * HTML text with everything inside, which the app's web view loads:
 * `src/terminal/page.generated.ts`. It runs with the repository's own
 * packages, so `pnpm install` must have run at the repository's root.
 */
import { readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'vite'

const mobile = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const outDir = path.join(mobile, '.terminal-build')
const target = path.join(mobile, 'src', 'terminal', 'page.generated.ts')

await build({
  root: path.join(mobile, 'terminal'),
  configFile: false,
  logLevel: 'warn',
  base: './',
  build: {
    outDir,
    emptyOutDir: true,
    // The fonts too, as the page loads nothing.
    assetsInlineLimit: Number.MAX_SAFE_INTEGER,
    cssCodeSplit: false,
    modulePreload: false,
    reportCompressedSize: false,
  },
})

let html = readFileSync(path.join(outDir, 'index.html'), 'utf8')
const read = (file: string) => readFileSync(path.join(outDir, file), 'utf8')
html = html.replace(
  /<script type="module" crossorigin src="\.\/([^"]+)"><\/script>/g,
  (_tag, file: string) => {
    // Nothing in the script may end the element early.
    const code = read(file).replaceAll('</script', '<\\/script')
    return `<script type="module">${code}</script>`
  },
)
html = html.replace(
  /<link rel="stylesheet" crossorigin href="\.\/([^"]+)">/g,
  (_tag, file: string) => {
    return `<style>${read(file).replaceAll('</style', '<\\/style')}</style>`
  },
)
if (/<(script|link)[^>]+(src|href)="\.\//.test(html)) {
  throw new Error('The page still loads a file of its own.')
}

writeFileSync(
  target,
  `// Built by scripts/build-terminal.mts from mobile/terminal: not to be edited.\nexport const TERMINAL_PAGE = ${JSON.stringify(html)}\n`,
)
console.log(`${path.relative(mobile, target)}: ${Math.round(html.length / 1024)} KB`)
