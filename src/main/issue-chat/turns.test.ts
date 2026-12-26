import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { issueMediaMarkdown } from '../../shared/issue-media'
import { removeTestFolder } from '../test-support'
import { askingTurn, namingTurn, turnOutcome, turnText, type JobTurn } from './turns'

const STOREFRONT = { id: 1, root: '/work/storefront', name: 'storefront', icon: null }
const DOCS = { id: 2, root: '/work/docs', name: 'docs', icon: null }

let folder: string

beforeEach(() => {
  folder = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'hoot-turns-')))
})

afterEach(() => removeTestFolder(folder))

/** An issue the user wrote, in Storefront unless changed. */
const naming = (
  changes: { projectId?: number | null; title?: string; description?: string } = {},
) =>
  namingTurn(
    {
      run: 'n1',
      projectId: 1,
      title: '',
      description: 'The coupon field is too narrow.',
      ...changes,
    },
    [STOREFRONT, DOCS],
  )

describe('namingTurn', () => {
  it('starts a conversation of its own about the issue as the user wrote it', async () => {
    expect(await naming({ title: 'Widen it' })).toEqual({
      job: 'name',
      conversation: 'n1',
      picked: null,
      text: '',
      draft: {
        title: 'Widen it',
        projectId: 1,
        priority: 0,
        branch: null,
        description: 'The coupon field is too narrow.',
      },
      attachments: [],
      projects: [STOREFRONT, DOCS],
    })
  })

  it('attaches the pictures and videos the description shows that are there, as what models take them for', async () => {
    const file = (name: string) => {
      fs.writeFileSync(path.join(folder, name), name)
      return path.join(folder, name)
    }
    const shot = file('shot.png')
    const drawing = file('drawing.svg')
    const clip = file('clip.mp4')
    const gone = path.join(folder, 'gone.png')
    const description = [shot, gone, drawing, clip, shot]
      .map((at) => issueMediaMarkdown(at))
      .join('\n\n')
    const turn = await naming({ description })
    expect(turn.attachments).toEqual([
      { name: 'shot.png', kind: 'image', path: shot, fresh: true },
      { name: 'drawing.svg', kind: 'file', path: drawing, fresh: true },
      { name: 'clip.mp4', kind: 'video', path: clip, fresh: true },
    ])
    expect(turn.draft?.description).toBe(description)
  })
})

describe('turnText', () => {
  it('puts an issue to be named by its project and what the user wrote, without the other projects', async () => {
    const turn = await naming({ title: 'Widen it' })
    expect(turnText(turn, [])).toBe(
      '<project>storefront</project>\n\n<title>Widen it</title>\n\n<description>\nThe coupon field is too narrow.\n</description>\n\nName this task.',
    )
    expect(turnText(await naming({ projectId: null }), [])).toBe(
      '<description>\nThe coupon field is too narrow.\n</description>\n\nName this task.',
    )
  })

  it("puts what the user says in the chat with the projects it can be about, and the draft's", () => {
    const turn: JobTurn = {
      job: 'write',
      conversation: 'c1',
      picked: null,
      text: 'Only VAT',
      draft: { title: 'Fix it', projectId: 2, priority: 0, branch: null, description: 'Edited' },
      attachments: [],
      projects: [STOREFRONT, DOCS],
    }
    const text = turnText(turn, [])
    expect(text).toContain('<projects>\n- storefront\n- docs\n</projects>')
    expect(text).toContain('<draft>\n<project>docs</project>')
    expect(text).toContain('<request>\nOnly VAT\n</request>')
  })

  it('puts what an agent is asked as it is', () => {
    expect(turnText(askingTurn('q1', '  <1>Hello</1>\n'), [])).toBe('  <1>Hello</1>\n')
  })
})

describe('turnOutcome', () => {
  it('reads names as an issue of the project it was in, without a description', async () => {
    expect(
      turnOutcome('<title>Widen the coupon field</title><priority>low</priority>', await naming()),
    ).toEqual({
      kind: 'issue',
      issue: {
        title: 'Widen the coupon field',
        projectId: 1,
        priority: 4,
        branch: null,
        description: '',
      },
    })
  })

  it('passes on what the agent says instead of names, and fails for nothing', async () => {
    const turn = await naming()
    expect(turnOutcome('What is it about?', turn)).toEqual({
      kind: 'reply',
      text: 'What is it about?',
    })
    expect(() => turnOutcome(' ', turn)).toThrow('The model answered with nothing.')
  })

  it('passes on what one that was asked answers as it is, an issue or not, and fails for nothing', () => {
    const turn = askingTurn('q1', 'Say it as an issue.')
    for (const said of ['<issue><title>Fix it</title></issue>', ' Hello.\n']) {
      expect(turnOutcome(said, turn)).toEqual({ kind: 'reply', text: said })
    }
    expect(() => turnOutcome(' \n', turn)).toThrow('The model answered with nothing.')
  })
})
