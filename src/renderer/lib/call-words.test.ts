import { describe, expect, it } from 'vitest'
import type { ToolCall } from '../../shared/chat-view'
import { callSubject, callWords, pathIn } from './call-words'

/** A call that is done, of the tool `name` for `subject`. */
const call = (name: string, subject: string, more: Partial<ToolCall> = {}): ToolCall => ({
  id: 'c1',
  name,
  subject,
  file: null,
  lines: null,
  status: 'done',
  parts: [],
  ...more,
})

/** A call about the file at `path`. */
const ofFile = (name: string, path: string, more: Partial<ToolCall> = {}) =>
  call(name, path, { file: path, ...more })

/** A command, for `purpose`. */
const command = (text: string, more: Partial<ToolCall> = {}, name = 'Bash') =>
  call(name, text.split('\n', 1)[0]!, {
    parts: [{ kind: 'command', text, language: 'sh', purpose: 'Do something' }],
    ...more,
  })

const words = (of: ToolCall, folder = '/work') => {
  const { verb, what, more } = callWords(of, folder)
  return more === '' ? [verb, what] : [verb, what, more]
}

/** What the line of a command says of it, in a session in `folder`. */
const line = (text: string, folder = '/home/me/shop') => words(command(text), folder)[1]

/** The words of a call that changes files at once, each by `changes`. */
const several = (...changes: ToolCall[]) => callWords(call('Edit', '…', { changes }), '/work')

describe('callWords', () => {
  it('goes by the path of a file, from the folder of the session on', () => {
    expect(words(ofFile('Read', '/work/src/lib/a.ts'))).toEqual(['read', 'src/lib/a.ts'])
    expect(words(ofFile('Read', '/etc/hosts'))).toEqual(['read', '/etc/hosts'])
    expect(words(ofFile('Edit', 'C:\\work\\src\\a.ts'), 'C:\\work')).toEqual(['edit', 'src\\a.ts'])
    const moved = call('Edit', '/work/src/a.ts → /work/lib/b.ts', { file: '/work/lib/b.ts' })
    expect(words(moved)).toEqual(['edit', 'src/a.ts → lib/b.ts'])
    expect(callSubject(moved, '/work')).toBe('src/a.ts → lib/b.ts')
  })

  it('goes by all the files that a call changes at once, and by what it does to every one', () => {
    const lines = { added: 1, removed: 0 }
    const made = ofFile('Write', '/work/new.ts', { lines })
    const both = several(ofFile('Edit', '/work/src/a.ts'), made)
    expect(both).toMatchObject({ verb: 'edit', files: ['src/a.ts', 'new.ts'] })
    expect(several(made, made)).toMatchObject({ verb: 'create', files: ['new.ts'] })
    const gone = ofFile('Delete', '/work/a.ts')
    expect(several(gone, ofFile('Delete', '/work/b.ts')).verb).toBe('delete')
  })

  it('tells a new file from one that was written over, once that is known', () => {
    const lines = { added: 2, removed: 0 }
    const code = { kind: 'code' as const, text: 'one\ntwo', name: 'a.ts' }
    expect(words(ofFile('Write', '/work/a.ts', { lines, parts: [code] }))[0]).toBe('create')
    const patch = { kind: 'patch' as const, patch: '' }
    expect(words(ofFile('Write', '/work/a.ts', { lines, parts: [patch] }))[0]).toBe('edit')
    expect(words(ofFile('Write', '/work/a.ts', { parts: [code] }))[0]).toBe('edit')
  })

  it('goes by a command on one line, whatever the agent says it is for', () => {
    expect(callWords(command('pnpm test\n  pwd'), '/work')).toEqual({
      verb: 'run',
      what: 'pnpm test pwd',
      more: '',
      isCode: true,
    })
    // What watches something else than a command goes by its name.
    expect(words(command('tail -f a.log', {}, 'Monitor'))).toEqual(['run', 'tail -f a.log'])
    expect(words(call('Monitor', 'Deploys'))).toEqual([null, 'Monitor', 'Deploys'])
  })

  it('leaves the folder of the session out of a command, and nothing but that', () => {
    expect(line('cd /home/me/shop/src && cat "/home/me/shop/src/a.ts" /home/me/shop')).toBe(
      'cd …/src && cat "…/src/a.ts" …',
    )
    for (const other of ['cat /home/me/shop-2/a.ts', 'cat /mnt/home/me/shop/a.ts', 'ls /home/me']) {
      expect(line(other)).toBe(other)
    }
    expect(line('cd C:\\shop\\src', 'C:\\shop')).toBe('cd …\\src')
    expect(line('ls /', '/')).toBe('ls /')
  })

  it('leaves out that a command first goes where it runs anyway', () => {
    for (const goes of ['cd /home/me/shop && ', 'cd "/home/me/shop/"; ', "cd '/home/me/shop'\n"]) {
      expect(line(`${goes}pnpm test`)).toBe('pnpm test')
    }
    expect(line('cd /home/me/shop')).toBe('cd …')
  })

  it('goes by the folder listed, the page opened, and the words searched for', () => {
    expect(words(call('List', '/work/src/lib'))).toEqual(['read', 'src/lib'])
    for (const folder of ['.', '', '/work']) {
      expect(words(call('List', folder))).toEqual(['read', 'work'])
    }
    const page = 'https://www.react.dev/learn/?a=1'
    expect(words(call('WebFetch', page))).toEqual(['fetch', 'react.dev/learn/?a=1'])
    expect(words(call('Web search', 'https://react.dev/'))).toEqual(['fetch', 'react.dev'])
    expect(callWords(call('Web search', 'owls'), '/work')).toMatchObject({
      verb: 'search',
      isCode: false,
    })
    expect(callWords(call('Grep', 'use\\w+'), '/work')).toMatchObject({
      what: 'use\\w+',
      isCode: true,
    })
  })

  it('goes by the name of any other tool, as words, and by what a subagent or the user is asked', () => {
    expect(words(call('chrome-devtools: take_screenshot', ''))).toEqual([
      null,
      'Take screenshot',
      'chrome-devtools',
    ])
    expect(words(call('github: get_issue', 'Bug'))).toEqual([null, 'Get issue', 'Bug'])
    expect(words(call('TaskStop', ''))).toEqual([null, 'Task stop'])
    expect(words(call('Skill', 'commit'))).toEqual(['skill', 'commit'])
    expect(words(call('TodoWrite', 'Change `a.ts`'))).toEqual(['todos', '', 'Change a.ts'])
    expect(words(call('TaskList', ''))).toEqual(['readTodos', ''])
    expect(words(call('Agent', 'Review `the diff`'))).toEqual(['agent', 'Review the diff'])
    expect(words(call('AskUserQuestion', 'Change **all** of `a.ts`?'))).toEqual([
      null,
      'Change all of a.ts?',
    ])
  })

  it('has no more of a call that is being written than what it does, up to when that is known', () => {
    const writing = true
    expect(words(ofFile('Read', '', { file: null, writing }))).toEqual(['read', ''])
    expect(words(ofFile('Read', '/work/a.ts', { writing }))).toEqual(['read', 'a.ts'])
    expect(words(call('Bash', '', { writing }))).toEqual(['run', ''])
    expect(words(command('pnpm test', { writing }))).toEqual(['run', 'pnpm test'])
    expect(words(call('Agent', '', { writing }))).toEqual(['agent', ''])
    // Nobody will say it any more.
    expect(words(call('Bash', ''))).toEqual([null, 'Bash'])
  })
})

describe('pathIn', () => {
  it('leaves out the folder of the session, and nothing but that', () => {
    expect(pathIn('/work', '/work/src/a.ts')).toBe('src/a.ts')
    expect(pathIn('/work', '/workshop/a.ts')).toBe('/workshop/a.ts')
  })
})
