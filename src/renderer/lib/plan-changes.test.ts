// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import type { ChatViewItem } from '../../shared/chat-view'
import { markdownHtml } from './markdown-html'
import { planChanges, planVersions } from './plan-changes'

const elementsOf = (markdown: string): Element[] => {
  const template = document.createElement('template')
  template.innerHTML = markdownHtml(markdown)
  return [...template.content.children]
}

/** What shows of a plan that said something else `before`, and how many of its lines are new, and gone. */
const changes = (before: string, now: string) => {
  const { blocks, added, removed } = planChanges(elementsOf(before), elementsOf(now))
  return { shows: blocks.join('\n'), counts: [added, removed] }
}

const planOf = (steps: readonly string[]) =>
  `# Plan\n\n## Steps\n\n${steps.join('\n')}\n\n## End\n\nTest.`

const plan = (id: string, text: string, approved = false): ChatViewItem => ({
  kind: 'plan',
  id,
  text,
  approved,
})

describe('planChanges', () => {
  it('has the words of a line that are new, and those that are gone, where they were', () => {
    const { shows, counts } = changes(
      '# Colors\n\nPut the colors into variables, then use them.',
      '# Colors\n\nPut all colors into **variables**, then use `these`.',
    )
    expect(shows).toBe(
      '<h1 data-same="">Colors</h1>\n<p>Put <s>the</s><ins>all</ins> colors into <strong>variables</strong>, then use <s>them</s><ins><code>these</code></ins>.</p>',
    )
    expect(counts).toEqual([1, 1])
  })

  it('has the items of a list with the numbers they have now, but for those that are gone', () => {
    const { shows, counts } = changes(
      '1. Read the button\n2. Change its colors\n3. Run the tests',
      '1. Read the button\n2. Run the tests\n3. Write down what changed',
    )
    expect(shows).toBe(
      '<ol><li value="1" data-same="">Read the button</li>' +
        '<li data-gone=""><s>Change its colors</s></li>' +
        '<li value="2" data-same="">Run the tests</li>' +
        '<li value="3"><ins>Write down what changed</ins></li></ol>',
    )
    expect(counts).toEqual([1, 1])
  })

  it('has an item as it was where only a list under it is new', () => {
    const { shows, counts } = changes('- One\n- Another thing', '- One\n- Another thing\n  - more')
    expect(shows).toContain('<li>Another thing<ul>\n<li><ins>more</ins></li>\n</ul></li>')
    expect(counts).toEqual([1, 0])
  })

  it('has code as a patch, and the rows of a table one by one', () => {
    const code = changes(
      '```bash\nnpm test\nnpm run lint\n```',
      '```bash\nnpm test\nnpm start\n```',
    )
    expect(code.shows).toBe(
      '<pre><code class="language-diff"> npm test\n-npm run lint\n+npm start\n</code></pre>',
    )
    expect(code.counts).toEqual([1, 1])
    const head = '| File | Change |\n| - | - |\n| a.css | colors |'
    const table = changes(head, `${head}\n| b.css | none |`)
    expect(table.shows).toContain('<td><ins>b.css</ins></td>\n<td><ins>none</ins></td>')
    expect(table.counts).toEqual([1, 0])
  })

  it('has only what is around the changes of a long plan, under its titles', () => {
    const steps = Array.from({ length: 20 }, (_, at) => `${at + 1}. Step number ${at + 1}`)
    const { shows } = changes(planOf(steps), planOf(steps.with(9, '10. Step number ten')))
    expect(shows).toBe(
      [
        '<h1 data-same="">Plan</h1>',
        '<h2 data-same="">Steps</h2>',
        '<ol><li data-gap=""></li>' +
          '<li value="9" data-same="">Step number 9</li>' +
          '<li value="10">Step number <s>10</s><ins>ten</ins></li>' +
          '<li value="11" data-same="">Step number 11</li>' +
          '<li data-gap=""></li></ol>',
        '<h2 data-same="">End</h2>',
        '<p data-same="">Test.</p>',
      ].join('\n'),
    )
  })

  it('counts nothing where only how it is written is another', () => {
    expect(changes('# Plan\n\n* One\n* Two', '# Plan\n\n- One\n- **Two**').counts).toEqual([0, 0])
  })
})

describe('planVersions', () => {
  it('has each version of a plan after the first, with the one before it', () => {
    const [first, second, third] = [
      'Change the colors of the button, then test it',
      'Change the colors of the button and the link, then test it',
      'Change the colors of the link, then test it twice',
    ]
    const said: ChatViewItem = { kind: 'message', id: 'm', text: 'The link too' }
    expect(planVersions([plan('1', first!), said, plan('2', second!), plan('3', third!)])).toEqual(
      new Map([
        ['2', { number: 2, before: first }],
        ['3', { number: 3, before: second }],
      ]),
    )
  })

  it('has none of a plan that is about something else, or comes after the user went by one', () => {
    const [colors, texts] = ['Change the colors of the button', 'Translate what the pages say']
    expect(planVersions([plan('1', colors!), plan('2', texts!)]).size).toBe(0)
    expect(planVersions([plan('1', colors!, true), plan('2', `${colors} again`)]).size).toBe(0)
    // One that is only begun says nothing yet.
    expect(planVersions([plan('1', colors!), plan('2', '')]).size).toBe(0)
  })
})
