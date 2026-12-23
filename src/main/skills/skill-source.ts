import { parseArgs } from 'node:util'
import { parse } from 'shell-quote'

/** What the user typed to find skills: their source, and those of it they asked for, `*` for all. */
export interface SkillSourceText {
  source: string
  names: string[]
}

/** The options of `skills add` that take values, as the program reads them. */
const OPTIONS = {
  skill: { type: 'string', short: 's' },
  agent: { type: 'string', short: 'a' },
  subagent: { type: 'string' },
  exclude: { type: 'string' },
  rename: { type: 'string' },
  metadata: { type: 'string' },
} as const

/** The arguments of `skills add` in the command a skill's page gives to copy; `null` for another text. */
function addArguments(text: string): string[] | null {
  const words = parse(text).filter((word) => typeof word === 'string')
  const program = words.findIndex((word) => /^skills(@.+)?$/.test(word))
  return program !== -1 && /^(add|a|install|i)$/.test(words[program + 1] ?? '')
    ? words.slice(program + 2)
    : null
}

/** The source a page of skills.sh is about, `https://skills.sh/owner/repo/skill`; any other as it is. */
function fromSkillsSite(source: string): SkillSourceText {
  const page = /^(?:https?:\/\/)?(?:www\.)?skills\.sh\/([^/?#]+\/[^/?#]+)(?:\/([^/?#]+))?/.exec(
    source,
  )
  if (page === null) return { source, names: [] }
  return { source: page[1]!, names: page[2] === undefined ? [] : [page[2]] }
}

/**
 * Reads what the user typed or pasted: a source, as the skills program takes
 * it, the command that adds skills from one, or its page on skills.sh.
 */
export function parseSkillSource(text: string): SkillSourceText {
  const args = addArguments(text)
  if (args === null) return fromSkillsSite(text.trim())
  const { tokens } = parseArgs({
    args,
    options: OPTIONS,
    strict: false,
    allowPositionals: true,
    tokens: true,
  })
  const sources: string[] = []
  const skills: string[] = []
  // An option takes the words after it too, up to the next option.
  let words = sources
  for (const token of tokens) {
    if (token.kind === 'positional') words.push(token.value)
    if (token.kind !== 'option') continue
    if (token.value === undefined) words = sources
    else {
      const values = token.name === 'skill' ? skills : []
      values.push(token.value)
      words = token.inlineValue ? sources : values
    }
  }
  const { source, names } = fromSkillsSite(sources[0] ?? '')
  return { source, names: [...names, ...skills] }
}
