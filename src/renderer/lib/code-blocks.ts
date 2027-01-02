import { fileMention } from './file-mentions'

/** A block of code of Markdown, as what it says it is in and what is in it tell. */
export type CodeBlock =
  /** Commands, for the shell of this language. */
  | { kind: 'command'; text: string; language: 'sh' | 'ps1' }
  | {
      kind: 'code'
      text: string
      /** What it is in, as it says; `null` for a text, whose lines have no numbers. */
      language: string | null
      /** The file whose code it is, where it says that instead. */
      file: string | null
    }
  /** A Mermaid diagram, to draw from its source where it says that. */
  | { kind: 'mermaid'; text: string }

const SHELLS = new Set(['bash', 'sh', 'shell', 'zsh', 'fish', 'ksh'])
const POWERSHELLS = new Set(['powershell', 'pwsh', 'ps1'])
/** What a terminal shows: the commands after its prompt, and what they print. */
const TERMINALS = new Set(['console', 'terminal', 'shellsession', 'shell-session'])
const TEXTS = new Set(['', 'text', 'txt', 'plain', 'plaintext', 'output', 'log'])

/** The commands in a text that is in the language of a shell, each without its prompt, where it has one; `null` for a script, and for what a terminal shows. */
function commandsIn(text: string, isTerminal: boolean): string | null {
  const lines = text.split('\n').filter((line) => line.trim() !== '')
  if (lines.length === 0 || text.startsWith('#!')) return null
  if (!lines.some((line) => line.startsWith('$ '))) return isTerminal ? null : text
  const areCommands = lines.every(
    (line, index) =>
      line.startsWith('$ ') || line.startsWith('#') || lines[index - 1]?.endsWith('\\') === true,
  )
  return areCommands ? text.replace(/^\$ /gm, '') : null
}

/** What a block of code is, by what it says it is in, if it says that. */
export function codeBlock(says: string, code: string, isWindows: boolean): CodeBlock {
  const text = code.replace(/\n+$/, '')
  const language = says.toLowerCase()
  const isTerminal = TERMINALS.has(language)
  if (isTerminal || SHELLS.has(language)) {
    const commands = commandsIn(text, isTerminal)
    if (commands !== null) return { kind: 'command', text: commands, language: 'sh' }
    // What a program printed, among its commands.
    if (isTerminal || /^\$ /m.test(text)) return { kind: 'code', text, language: null, file: null }
  }
  if (isWindows && POWERSHELLS.has(language) && text !== '') {
    return { kind: 'command', text, language: 'ps1' }
  }
  if (TEXTS.has(language)) return { kind: 'code', text, language: null, file: null }
  if (language === 'mermaid') return { kind: 'mermaid', text }
  const file = /[./\\]/.test(says) ? fileMention(says) : null
  return { kind: 'code', text, language: says, file: file?.path ?? null }
}
