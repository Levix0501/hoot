import { describe, expect, it } from 'vitest'
import { composeTurn, parseReply, withShown } from './issue-writer-protocol'

describe('composeTurn', () => {
  it('puts the request alone when nothing else goes with it', () => {
    expect(composeTurn({ text: '  The total is wrong \n', draft: null, attachments: [] })).toBe(
      '<request>\nThe total is wrong\n</request>',
    )
  })

  it('sends the draft as the user has it, then what is attached with its path, then the request', () => {
    const text = composeTurn({
      text: 'Make it urgent',
      draft: { title: 'Fix the total', priority: 3, description: '\nThe cart adds tax twice.\n' },
      attachments: withShown(
        [
          { name: 'cart.png', kind: 'image', path: '/media/a.png', fresh: true },
          { name: 'old.png', kind: 'image', path: '/media/b.png', fresh: false },
          { name: 'run.mov', kind: 'video', path: '/media/c.mov', fresh: true },
          { name: 'log.txt', kind: 'file', path: '/media/d.txt', fresh: true },
          { name: 'designs', kind: 'folder', path: '/Users/me/designs', fresh: false },
        ],
        ['text', 'image'],
      ),
    })
    expect(text).toBe(
      [
        '<draft>',
        '<title>Fix the total</title>',
        '<priority>medium</priority>',
        '<description>',
        'The cart adds tax twice.',
        '</description>',
        '</draft>',
        '',
        '<attachments>',
        '- cart.png (picture, shown with this message): /media/a.png',
        '- old.png (picture, not shown): /media/b.png',
        '- run.mov (video, not shown): /media/c.mov',
        '- log.txt (file): /media/d.txt',
        '- designs (folder): /Users/me/designs',
        '</attachments>',
        '',
        '<request>\nMake it urgent\n</request>',
      ].join('\n'),
    )
  })
})

describe('withShown', () => {
  it('shows only pictures of this message to models that take pictures', () => {
    const attachments = [
      { name: 'a.png', kind: 'image' as const, path: '/a.png', fresh: true },
      { name: 'b.png', kind: 'image' as const, path: '/b.png', fresh: false },
    ]
    expect(withShown(attachments, ['text']).map((one) => one.shown)).toEqual([false, false])
    expect(withShown(attachments, ['text', 'image']).map((one) => one.shown)).toEqual([true, false])
  })
})

describe('parseReply', () => {
  it('reads an issue', () => {
    expect(
      parseReply(
        '<issue>\n<title>Fix the cart total</title>\n<priority>High</priority>\n<description>\nTax is added twice in `cart.js`.\n\n- [ ] Totals match\n</description>\n</issue>',
      ),
    ).toEqual({
      kind: 'issue',
      issue: {
        title: 'Fix the cart total',
        priority: 2,
        description: 'Tax is added twice in `cart.js`.\n\n- [ ] Totals match',
      },
    })
  })

  it('tidies the title and takes an unknown priority as none', () => {
    expect(
      parseReply(
        'Here it is:\n<issue><title>## "Fix the total."</title><priority>soon</priority><description>Body</description></issue>',
      ),
    ).toEqual({
      kind: 'issue',
      issue: { title: 'Fix the total', priority: 0, description: 'Body' },
    })
  })

  it('takes a description fenced as a whole out of its fence', () => {
    expect(
      parseReply(
        '<issue><title>A</title><priority>low</priority><description>\n```markdown\n- one\n```\n</description></issue>',
      ),
    ).toEqual({ kind: 'issue', issue: { title: 'A', priority: 4, description: '- one' } })
  })

  it('keeps what was written of a reply cut off inside the description', () => {
    expect(
      parseReply('<issue><title>Fix it</title><priority>urgent</priority><description>Half of'),
    ).toEqual({ kind: 'issue', issue: { title: 'Fix it', priority: 1, description: 'Half of' } })
  })

  it("takes the description's first line as a missing title", () => {
    expect(
      parseReply('<issue><priority>none</priority><description>Totals are off\nmore</description>'),
    ).toEqual({
      kind: 'issue',
      issue: { title: 'Totals are off', priority: 0, description: 'Totals are off\nmore' },
    })
  })

  it('reads an issue written as JSON', () => {
    expect(
      parseReply('```json\n{"title": "Fix it", "priority": "medium", "body": "Why"}\n```'),
    ).toEqual({ kind: 'issue', issue: { title: 'Fix it', priority: 3, description: 'Why' } })
  })

  it('takes anything else as what the agent says', () => {
    expect(parseReply('  Which page do you mean?  ')).toEqual({
      kind: 'reply',
      text: 'Which page do you mean?',
    })
    expect(parseReply('{"note": 1}')).toEqual({ kind: 'reply', text: '{"note": 1}' })
    expect(parseReply('   ')).toEqual({ kind: 'empty' })
  })
})
