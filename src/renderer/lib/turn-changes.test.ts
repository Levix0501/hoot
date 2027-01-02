import { describe, expect, it } from 'vitest'
import type { ToolCall } from '../../shared/chat-view'
import type { ShownItem } from './steps'
import { TURN_CHANGES_TAIL, turnChangesMap } from './turn-changes'

const FOLDER = '/repo/app'

function call(overrides: Partial<ToolCall> & { id: string; name: string }): ToolCall {
  return {
    subject: '',
    file: null,
    lines: null,
    status: 'done',
    parts: [],
    ...overrides,
  }
}

describe('turnChangesMap', () => {
  it('aggregates multiple edits to the same file across step runs in one turn', () => {
    const items: ShownItem[] = [
      { kind: 'message', id: 'u1', text: 'Update image component' },
      {
        kind: 'steps',
        id: 's1',
        steps: [
          call({
            id: 'c1',
            name: 'Read',
            file: `${FOLDER}/src/image.tsx`,
            subject: `${FOLDER}/src/image.tsx`,
          }),
          call({
            id: 'c2',
            name: 'Write',
            file: `${FOLDER}/src/use-in-view.ts`,
            subject: `${FOLDER}/src/use-in-view.ts`,
            lines: { added: 20, removed: 0 },
            parts: [{ kind: 'code', text: 'export {}', name: 'use-in-view.ts' }],
          }),
          call({
            id: 'c3',
            name: 'Edit',
            file: `${FOLDER}/src/image.tsx`,
            subject: `${FOLDER}/src/image.tsx`,
            lines: { added: 10, removed: 2 },
            parts: [{ kind: 'patch', patch: '@@' }],
          }),
        ],
      },
      { kind: 'prose', id: 'p1', text: 'Refining styles now.' },
      {
        kind: 'steps',
        id: 's2',
        steps: [
          call({
            id: 'c4',
            name: 'Edit',
            file: `${FOLDER}/src/use-in-view.ts`,
            subject: `${FOLDER}/src/use-in-view.ts`,
            lines: { added: 4, removed: 1 },
            parts: [{ kind: 'patch', patch: '@@' }],
          }),
          call({
            id: 'c5',
            name: 'Edit',
            file: `${FOLDER}/src/image.tsx`,
            subject: `${FOLDER}/src/image.tsx`,
            lines: { added: 3, removed: 1 },
            parts: [{ kind: 'patch', patch: '@@' }],
          }),
          call({
            id: 'c6',
            name: 'Edit',
            file: `${FOLDER}/src/failed.ts`,
            subject: `${FOLDER}/src/failed.ts`,
            lines: { added: 5, removed: 0 },
            status: 'failed',
          }),
        ],
      },
      { kind: 'prose', id: 'p2', text: 'All done.' },
    ]

    const map = turnChangesMap(items, FOLDER, true)
    expect(map.size).toBe(1)
    const summary = map.get(TURN_CHANGES_TAIL)!
    expect(summary.added).toBe(37)
    expect(summary.removed).toBe(4)
    expect(summary.files).toEqual([
      {
        path: 'src/use-in-view.ts',
        fullPath: `${FOLDER}/src/use-in-view.ts`,
        name: 'use-in-view.ts',
        folder: 'src',
        oldPath: null,
        kind: 'created',
        added: 24,
        removed: 1,
      },
      {
        path: 'src/image.tsx',
        fullPath: `${FOLDER}/src/image.tsx`,
        name: 'image.tsx',
        folder: 'src',
        oldPath: null,
        kind: 'modified',
        added: 13,
        removed: 3,
      },
    ])
  })

  it('drops files created and deleted in the same turn, and keeps deleted existing files', () => {
    const items: ShownItem[] = [
      { kind: 'message', id: 'u1', text: 'Clean up' },
      {
        kind: 'steps',
        id: 's1',
        steps: [
          call({
            id: 'c1',
            name: 'Write',
            file: `${FOLDER}/tmp.ts`,
            subject: `${FOLDER}/tmp.ts`,
            lines: { added: 5, removed: 0 },
            parts: [{ kind: 'code', text: 'x', name: 'tmp.ts' }],
          }),
          call({
            id: 'c2',
            name: 'Delete',
            file: `${FOLDER}/tmp.ts`,
            subject: `${FOLDER}/tmp.ts`,
            lines: { added: 0, removed: 5 },
          }),
          call({
            id: 'c3',
            name: 'Delete',
            file: `${FOLDER}/legacy.ts`,
            subject: `${FOLDER}/legacy.ts`,
            lines: { added: 0, removed: 18 },
          }),
        ],
      },
    ]

    const map = turnChangesMap(items, FOLDER, true)
    const summary = map.get(TURN_CHANGES_TAIL)!
    expect(summary.files).toHaveLength(1)
    expect(summary.files[0]).toMatchObject({
      path: 'legacy.ts',
      kind: 'deleted',
      added: 0,
      removed: 18,
    })
  })

  it('handles multi-file calls and renames cleanly', () => {
    const items: ShownItem[] = [
      { kind: 'message', id: 'u1', text: 'Refactor' },
      {
        kind: 'steps',
        id: 's1',
        steps: [
          call({
            id: 'c1',
            name: 'Edit',
            subject: 'a.ts, b.ts',
            changes: [
              call({
                id: 'c1/0',
                name: 'Edit',
                file: `${FOLDER}/src/old.ts`,
                subject: `${FOLDER}/src/old.ts`,
                lines: { added: 2, removed: 1 },
              }),
              call({
                id: 'c1/1',
                name: 'Edit',
                file: `${FOLDER}/src/new.ts`,
                subject: `${FOLDER}/src/old.ts → ${FOLDER}/src/new.ts`,
                lines: { added: 3, removed: 0 },
              }),
            ],
          }),
        ],
      },
    ]

    const map = turnChangesMap(items, FOLDER, true)
    const summary = map.get(TURN_CHANGES_TAIL)!
    expect(summary.files).toEqual([
      {
        path: 'src/new.ts',
        fullPath: `${FOLDER}/src/new.ts`,
        name: 'new.ts',
        folder: 'src',
        oldPath: 'src/old.ts',
        kind: 'renamed',
        added: 5,
        removed: 1,
      },
    ])
  })

  it('anchors earlier turns before ended/stopped and omits read-only or in-progress turns', () => {
    const items: ShownItem[] = [
      { kind: 'message', id: 'u1', text: 'Turn 1' },
      {
        kind: 'steps',
        id: 's1',
        steps: [
          call({
            id: 'c1',
            name: 'Edit',
            file: `${FOLDER}/a.ts`,
            subject: `${FOLDER}/a.ts`,
            lines: { added: 4, removed: 1 },
          }),
        ],
      },
      { kind: 'prose', id: 'p1', text: 'Done 1' },
      { kind: 'ended', id: 'e1', took: 3000 },
      { kind: 'message', id: 'u2', text: 'Turn 2 question' },
      {
        kind: 'steps',
        id: 's2',
        steps: [
          call({
            id: 'c2',
            name: 'Read',
            file: `${FOLDER}/a.ts`,
            subject: `${FOLDER}/a.ts`,
          }),
        ],
      },
      { kind: 'prose', id: 'p2', text: 'Answer' },
      { kind: 'ended', id: 'e2', took: 1200 },
      { kind: 'message', id: 'u3', text: 'Turn 3 running' },
      {
        kind: 'steps',
        id: 's3',
        steps: [
          call({
            id: 'c3',
            name: 'Edit',
            file: `${FOLDER}/b.ts`,
            subject: `${FOLDER}/b.ts`,
            lines: { added: 9, removed: 0 },
          }),
        ],
      },
    ]

    const whileRunning = turnChangesMap(items, FOLDER, false)
    expect([...whileRunning.keys()]).toEqual(['e1'])

    const whenDone = turnChangesMap(items, FOLDER, true)
    expect([...whenDone.keys()]).toEqual(['e1', TURN_CHANGES_TAIL])
    expect(whenDone.get('e1')!.files.map((f) => f.path)).toEqual(['a.ts'])
    expect(whenDone.get(TURN_CHANGES_TAIL)!.files.map((f) => f.path)).toEqual(['b.ts'])
  })
})
