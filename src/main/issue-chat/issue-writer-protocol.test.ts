import { describe, expect, it } from 'vitest'
import type { Project } from '../../shared/ipc'
import {
  composeTurn,
  ISSUE_WRITER_PROMPT,
  issueProject,
  issueWriterInstructions,
  parseReply,
  projectNamed,
  projectNames,
  withShown,
} from './issue-writer-protocol'

const HOOT: Project = { id: 1, root: '/work/hoot', name: 'hoot', icon: null }
const HAITU: Project = { id: 2, root: '/work/earn-haitu', name: 'earn-haitu', icon: null }
const APP_A: Project = { id: 3, root: '/a/app', name: 'app', icon: null }
const APP_B: Project = { id: 4, root: '/b/App', name: 'App', icon: null }

describe('issueWriterInstructions', () => {
  const FORM = /<issue>\n[\s\S]*?\n<\/issue>/

  it('are the prompt as it is, where it names the form Hoot reads an issue from', () => {
    expect(issueWriterInstructions(ISSUE_WRITER_PROMPT)).toBe(ISSUE_WRITER_PROMPT)
    const own = 'Write long issues.\n\n<issue>\n<title>...</title>\n</issue>'
    expect(issueWriterInstructions(own)).toBe(own)
  })

  it('name the same form after a prompt of the user’s that names none', () => {
    const instructions = issueWriterInstructions('Write long issues.')
    expect(instructions.startsWith('Write long issues.\n\n')).toBe(true)
    expect(FORM.exec(instructions)?.[0]).toBe(FORM.exec(ISSUE_WRITER_PROMPT)?.[0])
  })
})

describe('composeTurn', () => {
  it('puts the request alone when nothing else goes with it', () => {
    expect(
      composeTurn({
        text: '  The total is wrong \n',
        projects: [],
        picked: null,
        draft: null,
        attachments: [],
      }),
    ).toBe('<request>\nThe total is wrong\n</request>')
  })

  it('names the projects and the one picked, then the request', () => {
    expect(
      composeTurn({
        text: 'The total is wrong',
        projects: ['hoot', 'earn-haitu'],
        picked: 'hoot',
        draft: null,
        attachments: [],
      }),
    ).toBe(
      [
        '<projects>',
        '- hoot',
        '- earn-haitu',
        '</projects>',
        '',
        '<picked-project>hoot</picked-project>',
        '',
        '<request>\nThe total is wrong\n</request>',
      ].join('\n'),
    )
  })

  it('sends the draft as the user has it, then what is attached with its path, then the request', () => {
    const text = composeTurn({
      text: 'Make it urgent',
      projects: [],
      picked: null,
      draft: {
        title: 'Fix the total',
        project: 'earn-haitu',
        priority: 3,
        branch: 'fix/cart-total',
        description: '\nThe cart adds tax twice.\n',
      },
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
        '<project>earn-haitu</project>',
        '<description>',
        'The cart adds tax twice.',
        '</description>',
        '<title>Fix the total</title>',
        '<priority>medium</priority>',
        '<branch>fix/cart-total</branch>',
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

  it('sends a draft without a project or a branch with them empty', () => {
    expect(
      composeTurn({
        text: 'Make it urgent',
        projects: [],
        picked: null,
        draft: { title: 'Fix it', project: null, priority: 0, branch: null, description: 'Why' },
        attachments: [],
      }),
    ).toContain(
      '<project></project>\n<description>\nWhy\n</description>\n<title>Fix it</title>\n<priority>none</priority>\n<branch></branch>',
    )
  })
})

describe('projectNames', () => {
  it('names each project by its name, and those of the same name with their folders too', () => {
    expect(projectNames([HOOT, APP_A, HAITU, APP_B])).toEqual(
      new Map([
        [1, 'hoot'],
        [3, 'app (/a/app)'],
        [2, 'earn-haitu'],
        [4, 'App (/b/App)'],
      ]),
    )
  })
})

describe('projectNamed', () => {
  it('finds the project of a name as it is listed, whatever its case, spaces and punctuation', () => {
    const projects = [HOOT, HAITU, APP_A, APP_B]
    expect(projectNamed('hoot', projects)).toBe(1)
    expect(projectNamed('Earn Haitu', projects)).toBe(2)
    expect(projectNamed('App (/b/App)', projects)).toBe(4)
    expect(projectNamed('app (a/app)', projects)).toBe(3)
  })

  it('finds none for a name no project is listed by', () => {
    const projects = [HOOT, APP_A, APP_B]
    expect(projectNamed('notra', projects)).toBeNull()
    // Two projects have that name.
    expect(projectNamed('app', projects)).toBeNull()
    expect(projectNamed('…', projects)).toBeNull()
  })

  it('compares names in any script', () => {
    const chart: Project = { id: 9, root: '/work/海图', name: '海图', icon: null }
    expect(projectNamed('海图', [HOOT, chart])).toBe(9)
  })
})

describe('issueProject', () => {
  const turn = {
    draft: null,
    picked: null,
    projects: [HOOT, HAITU],
  }

  it('takes the project the agent named', () => {
    expect(issueProject('earn-haitu', { ...turn, picked: 1 })).toBe(2)
    expect(issueProject('hoot', { ...turn, draft: { projectId: 2 } })).toBe(1)
  })

  it('keeps the draft in its project where the agent named none of them', () => {
    expect(issueProject(null, { ...turn, draft: { projectId: 2 } })).toBe(2)
    expect(issueProject('notra', { ...turn, draft: { projectId: 2 } })).toBe(2)
    expect(issueProject(null, { ...turn, draft: { projectId: null }, picked: 1 })).toBeNull()
  })

  it('puts a new issue of no project named in the one picked, else in the only one', () => {
    expect(issueProject(null, { ...turn, picked: 2 })).toBe(2)
    expect(issueProject(null, turn)).toBeNull()
    expect(issueProject(null, { ...turn, projects: [HAITU] })).toBe(2)
    // One picked that is gone is none.
    expect(issueProject(null, { ...turn, picked: 7 })).toBeNull()
  })

  it('puts a new issue of a project no one is listed by in none', () => {
    expect(issueProject('notra', { ...turn, picked: 1 })).toBeNull()
    expect(issueProject('notra', { ...turn, projects: [HAITU] })).toBeNull()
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

/** A reply with an issue whose project is written as `project`. */
const withProject = (project: string) =>
  parseReply(`<issue><description>B</description><title>A</title><project>${project}</project>`)

/** A reply with an issue whose branch is written as `branch`. */
const withBranch = (branch: string) =>
  parseReply(`<issue><description>B</description><title>A</title><branch>${branch}</branch>`)

/** A reply with an issue whose priority is written as `priority`. */
const withPriority = (priority: string) =>
  parseReply(`<issue><description>B</description><title>A</title><priority>${priority}</priority>`)

/** A reply with an issue of `description` and `title`. */
const described = (title: string, description: string) =>
  parseReply(`<issue><description>\n${description}\n</description><title>${title}</title>`)

describe('parseReply', () => {
  const cartTotal = {
    kind: 'issue',
    issue: {
      title: 'Fix the cart total',
      project: 'storefront',
      priority: 2,
      branch: 'fix/cart-total',
      description: 'Tax is added twice in `cart.js`.\n\n- [ ] Totals match',
    },
  }

  it('reads an issue, its description first as the agent is asked to write it', () => {
    expect(
      parseReply(
        '<issue>\n<project>storefront</project>\n<description>\nTax is added twice in `cart.js`.\n\n- [ ] Totals match\n</description>\n<title>Fix the cart total</title>\n<priority>High</priority>\n<branch>fix/cart-total</branch>\n</issue>',
      ),
    ).toEqual(cartTotal)
  })

  it('reads an issue whose title comes first, as replies written before did', () => {
    expect(
      parseReply(
        '<issue>\n<title>Fix the cart total</title>\n<project>storefront</project>\n<priority>High</priority>\n<branch>fix/cart-total</branch>\n<description>\nTax is added twice in `cart.js`.\n\n- [ ] Totals match\n</description>\n</issue>',
      ),
    ).toEqual(cartTotal)
  })

  it('never takes a tag the description quotes for one of the issue', () => {
    expect(
      parseReply(
        '<issue>\n<description>\nThe tab shows `<title>Vite App</title>`, and `<branch>` is empty.\n</description>\n<title>Fix the page title</title>\n<priority>low</priority>\n</issue>',
      ),
    ).toMatchObject({
      issue: {
        title: 'Fix the page title',
        priority: 4,
        branch: null,
        description: 'The tab shows `<title>Vite App</title>`, and `<branch>` is empty.',
      },
    })
    // Nor ends the description where it quotes its own closing tag.
    expect(
      parseReply(
        '<issue><description>Write `<description>…</description>` first.</description><title>Reorder the reply</title></issue>',
      ),
    ).toMatchObject({
      issue: {
        title: 'Reorder the reply',
        description: 'Write `<description>…</description>` first.',
      },
    })
  })

  it('reads a description whose opening tag the agent left out', () => {
    // As a model wrote it when the description came first.
    expect(
      parseReply(
        '<issue>\n订单多了以后打开要等好几秒。\n改成分页。\n</description>\n<title>为订单列表添加分页</title>\n<priority>medium</priority>\n</issue>',
      ),
    ).toEqual({
      kind: 'issue',
      issue: {
        title: '为订单列表添加分页',
        project: null,
        priority: 3,
        branch: null,
        description: '订单多了以后打开要等好几秒。\n改成分页。',
      },
    })
    expect(
      parseReply(
        '<issue>\n<project>storefront</project>\nTax is added twice.\n</description>\n<title>Fix the cart total</title>\n</issue>',
      ),
    ).toMatchObject({
      issue: {
        title: 'Fix the cart total',
        project: 'storefront',
        description: 'Tax is added twice.',
      },
    })
  })

  it('reads a branch as one Git takes, and one with no English to it as none', () => {
    expect(withBranch(' `Feat/Dark Mode` ')).toMatchObject({ issue: { branch: 'feat/dark-mode' } })
    expect(withBranch('fix: login error')).toMatchObject({ issue: { branch: 'fix-login-error' } })
    expect(withBranch('fix/修复登录')).toMatchObject({ issue: { branch: null } })
    expect(withBranch('  ')).toMatchObject({ issue: { branch: null } })
    expect(parseReply('<issue><title>A</title><description>B</description>')).toMatchObject({
      issue: { branch: null },
    })
  })

  it("reads a project's name without the quotes around it, and an empty one as none", () => {
    expect(withProject(' `earn-haitu` ')).toMatchObject({ issue: { project: 'earn-haitu' } })
    expect(withProject('“海图”')).toMatchObject({ issue: { project: '海图' } })
    expect(withProject('  ')).toMatchObject({ issue: { project: null } })
  })

  it('tidies the title and takes an unknown priority as none', () => {
    expect(
      parseReply(
        'Here it is:\n<issue><title>## "Fix the total."</title><priority>soon</priority><description>Body</description></issue>',
      ),
    ).toEqual({
      kind: 'issue',
      issue: {
        title: 'Fix the total',
        project: null,
        priority: 0,
        branch: null,
        description: 'Body',
      },
    })
  })

  it('reads a priority word with the marks or the word "priority" a model may add', () => {
    expect(withPriority(' `High` ')).toMatchObject({ issue: { priority: 2 } })
    expect(withPriority('**urgent**')).toMatchObject({ issue: { priority: 1 } })
    expect(withPriority('Medium priority')).toMatchObject({ issue: { priority: 3 } })
    expect(withPriority('Priority: low')).toMatchObject({ issue: { priority: 4 } })
    // Never one of its words for the whole of it.
    expect(withPriority('not urgent')).toMatchObject({ issue: { priority: 0 } })
    expect(withPriority('high or medium')).toMatchObject({ issue: { priority: 0 } })
  })

  it('takes a description fenced as a whole out of its fence', () => {
    expect(
      parseReply(
        '<issue><title>A</title><priority>low</priority><description>\n```markdown\n- one\n```\n</description></issue>',
      ),
    ).toEqual({
      kind: 'issue',
      issue: { title: 'A', project: null, priority: 4, branch: null, description: '- one' },
    })
  })

  it('keeps what was written of a reply cut off inside the description', () => {
    expect(
      parseReply('<issue><title>Fix it</title><priority>urgent</priority><description>Half of'),
    ).toEqual({
      kind: 'issue',
      issue: { title: 'Fix it', project: null, priority: 1, branch: null, description: 'Half of' },
    })
    // Cut off before the title it was to sum up.
    expect(parseReply('<issue>\n<description>\nTotals are off.\nTax is')).toEqual({
      kind: 'issue',
      issue: {
        title: 'Totals are off',
        project: null,
        priority: 0,
        branch: null,
        description: 'Totals are off.\nTax is',
      },
    })
  })

  it("takes the description's first line as a missing title", () => {
    expect(
      parseReply('<issue><priority>none</priority><description>Totals are off\nmore</description>'),
    ).toEqual({
      kind: 'issue',
      issue: {
        title: 'Totals are off',
        project: null,
        priority: 0,
        branch: null,
        description: 'Totals are off\nmore',
      },
    })
  })

  it('leaves out a description that only says the title again', () => {
    // As a model wrote it for a request short enough to be the title.
    expect(
      described(
        '让 Agent 创建 issue 支持其他几个 Harness',
        '让 Agent 创建 issue 支持其他几个 Harness。',
      ),
    ).toMatchObject({ issue: { description: '' } })
    expect(described('让Agent 创建 issue', '“让 Agent 创建 Issue！”')).toMatchObject({
      issue: { description: '' },
    })
    expect(described('Fix the cart total', '**Fix the  cart total.**')).toMatchObject({
      issue: { description: '' },
    })
    expect(described('Fix login on Safari', 'Login on Safari.')).toMatchObject({
      issue: { description: '' },
    })
    // A title taken from the description is not said twice either.
    expect(parseReply('<issue><description>Totals are off.</description>')).toMatchObject({
      issue: { title: 'Totals are off', description: '' },
    })
    expect(parseReply('{"title": "Fix it", "body": "Fix it."}')).toMatchObject({
      issue: { title: 'Fix it', description: '' },
    })
  })

  it('keeps a description that says anything the title does not', () => {
    expect(
      described('Fix the cart total', 'Fix the cart total. Tax is added twice.'),
    ).toMatchObject({ issue: { description: 'Fix the cart total. Tax is added twice.' } })
    expect(described('Fix the parser crash on input', 'Input `{}`')).toMatchObject({
      issue: { description: 'Input `{}`' },
    })
    expect(described('Fix the parser crash', '{}')).toMatchObject({ issue: { description: '{}' } })
    expect(
      described('Fix the cart total', 'Fix the cart total.\n\n![cart](hoot-media://1/cart.png)'),
    ).toMatchObject({
      issue: { description: 'Fix the cart total.\n\n![cart](hoot-media://1/cart.png)' },
    })
  })

  it('reads an issue written as JSON', () => {
    expect(
      parseReply('```json\n{"title": "Fix it", "priority": "medium", "body": "Why"}\n```'),
    ).toEqual({
      kind: 'issue',
      issue: { title: 'Fix it', project: null, priority: 3, branch: null, description: 'Why' },
    })
    expect(parseReply('{"title": "Fix it", "project": "hoot", "branch": "fix/it"}')).toMatchObject({
      issue: { project: 'hoot', branch: 'fix/it' },
    })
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
