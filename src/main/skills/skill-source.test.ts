import { describe, expect, it } from 'vitest'
import { parseSkillSource } from './skill-source'

describe('parseSkillSource', () => {
  it.each([
    'vercel-labs/agent-skills',
    'vercel-labs/agent-skills@web-design-guidelines',
    'https://github.com/vercel-labs/agent-skills/tree/main/skills/react-best-practices',
    'git@github.com:vercel-labs/agent-skills.git',
    'C:\\Users\\me\\skills',
    '~/my skills',
  ])('leaves a source as it is: %s', (source) => {
    expect(parseSkillSource(` ${source}\n`)).toEqual({ source, names: [] })
  })

  it.each([
    ['npx skills add owner/repo', []],
    ['$ npx -y skills@latest add owner/repo -g -y', []],
    ['bunx skills a owner/repo --skill one', ['one']],
    ['pnpm dlx skills add owner/repo --skill one two -a claude-code codex', ['one', 'two']],
    ['npx skills add owner/repo -s one -s "Two Words" --copy', ['one', 'Two Words']],
    ['npx skills add --skill=one owner/repo', ['one']],
    ['npx skills add -a claude-code -g owner/repo', []],
    ["npx skills add owner/repo --skill '*'", ['*']],
    ['npx skills add https://skills.sh/owner/repo --skill one', ['one']],
  ])('reads the command that adds skills: %s', (command, names) => {
    expect(parseSkillSource(command)).toEqual({ source: 'owner/repo', names })
  })

  it.each([
    ['https://skills.sh/owner/repo', []],
    ['https://www.skills.sh/owner/repo/one?tab=audits', ['one']],
    ['skills.sh/owner/repo/one', ['one']],
  ])('reads the address of a page of skills.sh: %s', (address, names) => {
    expect(parseSkillSource(address)).toEqual({ source: 'owner/repo', names })
  })
})
