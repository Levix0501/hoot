import { describe, expect, it } from 'vitest'
import {
  composeNaming,
  ISSUE_NAMER_PROMPT,
  issueNamerInstructions,
  NAMED_TEXT_LENGTH,
  parseNames,
} from './issue-namer-protocol'
import { ISSUE_WRITER_PROMPT } from './issue-writer-protocol'

/** The names a reply gives, as `parseNames` reads them. */
const names = (title: string, priority: number, branch: string | null) => ({
  kind: 'issue',
  issue: { title, project: null, priority, branch, description: '' },
})

/** How a prompt has an agent judge a priority and name a branch, a line a rule. */
const rules = (prompt: string): string[] =>
  prompt.split('\n').filter((line) => /^ {2}- |^- branch:/.test(line))

/** The branch read from a reply that names `written`. */
const branchOf = (written: string): string | null => {
  const reply = parseNames(`<title>Widen it</title><branch>${written}</branch>`)
  if (reply.kind !== 'issue') throw new Error(`Read as ${reply.kind}.`)
  return reply.issue.branch
}

describe('issueNamerInstructions', () => {
  const FORM = /<issue>\n[\s\S]*?\n<\/issue>/

  it('are the prompt as it is, where it names the form Hoot reads the names from', () => {
    expect(issueNamerInstructions(ISSUE_NAMER_PROMPT)).toBe(ISSUE_NAMER_PROMPT)
    const own = 'Short titles.\n\n<title>...</title>'
    expect(issueNamerInstructions(own)).toBe(own)
  })

  it('name the same form after a prompt of the user’s that names none', () => {
    const instructions = issueNamerInstructions('Short titles.')
    expect(instructions.startsWith('Short titles.\n\n')).toBe(true)
    expect(FORM.exec(instructions)?.[0]).toBe(FORM.exec(ISSUE_NAMER_PROMPT)?.[0])
  })

  it('judge a priority and name a branch as the agent that writes issues does', () => {
    const writer = rules(ISSUE_WRITER_PROMPT)
    expect(rules(ISSUE_NAMER_PROMPT)).toHaveLength(5)
    for (const rule of rules(ISSUE_NAMER_PROMPT)) {
      expect(writer.some((line) => line.startsWith(rule))).toBe(true)
    }
  })
})

/** What the agent is given of a description. */
const given = (description: string): string =>
  composeNaming({ project: null, title: '', description, attachments: [] })

describe('composeNaming', () => {
  it('puts the description alone where nothing else is known', () => {
    expect(
      composeNaming({
        project: null,
        title: ' ',
        description: '\nThe coupon field is too narrow.\n\n',
        attachments: [],
      }),
    ).toBe('<description>\nThe coupon field is too narrow.\n</description>')
  })

  it('names the project, what the description shows and the title the user gave it, then the description', () => {
    const attachments = [
      { name: 'a.png', kind: 'image' as const, path: '/m/a.png', fresh: true, shown: true },
      { name: 'b.mp4', kind: 'video' as const, path: '/m/b.mp4', fresh: true, shown: false },
    ]
    expect(
      composeNaming({
        project: 'storefront',
        title: ' Widen the coupon field ',
        description: 'It cuts long codes off.',
        attachments,
      }),
    ).toBe(
      [
        '<project>storefront</project>',
        '',
        '<attachments>',
        '- a.png (picture, shown with this message): /m/a.png',
        '- b.mp4 (video, not shown): /m/b.mp4',
        '</attachments>',
        '',
        '<title>Widen the coupon field</title>',
        '',
        '<description>',
        'It cuts long codes off.',
        '</description>',
      ].join('\n'),
    )
  })

  it('gives the start and the end of a long description, and says that its middle is left out', () => {
    const log = 'x'.repeat(NAMED_TEXT_LENGTH)
    const text = given(`Start${log}Middle${log}End`)
    expect(text).toMatch(
      /^<description>\nStartx+\n\n\[The middle [^\]]+\]\n\nx+End\n<\/description>$/,
    )
    expect(text.length).toBeLessThan(NAMED_TEXT_LENGTH + 100)
  })

  it('gives a description whole up to that length', () => {
    const whole = 'x'.repeat(NAMED_TEXT_LENGTH)
    expect(given(`\n${whole}\n`)).toBe(`<description>\n${whole}\n</description>`)
  })

  it('leaves no half of a character where it cuts a long description', () => {
    // An emoji is two code units: with one more at either end, both cuts go through one.
    const text = given(`x${'🦉'.repeat(NAMED_TEXT_LENGTH)}x`)
    expect(text).toContain('left out')
    expect(text.isWellFormed()).toBe(true)
  })
})

describe('parseNames', () => {
  it('reads the names it is asked for, also without the tag around them', () => {
    const inner =
      '<title>Widen the coupon field</title>\n<priority>medium</priority>\n<branch>fix/coupon-field</branch>'
    const read = names('Widen the coupon field', 3, 'fix/coupon-field')
    expect(parseNames(`<issue>\n${inner}\n</issue>`)).toEqual(read)
    expect(parseNames(`Here you go:\n${inner}`)).toEqual(read)
  })

  it('tidies the title, and takes a priority that is none of Hoot’s as none', () => {
    expect(
      parseNames('<title>\n# "Widen the coupon field."\n</title><priority>asap</priority>'),
    ).toEqual(names('Widen the coupon field', 0, null))
  })

  it('keeps a branch as it wrote it where Git takes it, without the marks around it', () => {
    expect(branchOf('`feature/ABC-123_coupon`')).toBe('feature/ABC-123_coupon')
    expect(branchOf(' fix/coupon field ')).toBe('fix/coupon-field')
    // The closest there is of one Git refuses, and none of one with no name in it.
    expect(branchOf('fix/coupon..field')).toBe('fix/coupon-field')
    expect(branchOf('')).toBeNull()
  })

  it('takes anything else as what the agent says, and its tags alone as nothing', () => {
    expect(parseNames('  I need to know more.\n')).toEqual({
      kind: 'reply',
      text: 'I need to know more.',
    })
    expect(parseNames(' \n')).toEqual({ kind: 'empty' })
    expect(parseNames('<issue>\n<title></title>\n</issue>')).toEqual({ kind: 'empty' })
  })
})
