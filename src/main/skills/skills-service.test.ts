import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { build } from 'vite'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { skillFolderName, type SkillPlace, type SkillRef } from '../../shared/skills'
import { toEnv } from '../env/env'
import { gitEnvironment } from '../git/git'
import { removeTestFolder } from '../test-support'
import { SkillsService } from './skills-service'

/** The folder of the script that runs the skills program, bundled as Hoot has it. */
let scripts: string

beforeAll(async () => {
  scripts = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'hoot-skills-script-')))
  // The packages' own code runs as an ES module there, as in Hoot.
  fs.writeFileSync(path.join(scripts, 'package.json'), '{"type":"module"}')
  await build({
    configFile: false,
    logLevel: 'error',
    ssr: { noExternal: true },
    build: {
      ssr: path.resolve(import.meta.dirname, '../../skills/index.ts'),
      outDir: scripts,
      emptyOutDir: false,
      rolldownOptions: { output: { codeSplitting: false } },
    },
  })
})

afterAll(async () => {
  await removeTestFolder(scripts)
})

function write(folder: string, name: string, instructions = `Do ${name}.`): void {
  fs.mkdirSync(folder, { recursive: true })
  const file = `---\nname: ${JSON.stringify(name)}\ndescription: >-\n  What ${name}\n  is for\n---\n\n${instructions}\n`
  fs.writeFileSync(path.join(folder, 'SKILL.md'), file)
}

/** Adds skills to a place as the skills program does, from a source it knows. */
function addLocked(root: string, lock: string[], version: number, names: string[]): void {
  for (const name of names) write(path.join(root, '.agents', 'skills', skillFolderName(name)), name)
  const entry = { source: 'owner/repo', sourceType: 'github', computedHash: 'x' }
  const skills = Object.fromEntries(names.map((name) => [name, entry]))
  fs.writeFileSync(path.join(root, ...lock), JSON.stringify({ version, skills }))
}

const everywhere = (name: string): SkillRef => ({ place: 'global', name })
const inShop = (name: string): SkillRef => ({ place: '7/', name })

/** The skills of each place that has some: their names, and `c` and `s` for the folders they are in. */
function shape(places: SkillPlace[]): Record<string, string> {
  const having = places.filter(({ skills }) => skills.length > 0)
  return Object.fromEntries(
    having.map(({ id, skills }) => [
      id,
      skills
        .map(
          ({ name, folders }) => `${name}:${folders.claude ? 'c' : ''}${folders.shared ? 's' : ''}`,
        )
        .join(' '),
    ]),
  )
}

/** The skills with an update. */
function outdated(places: SkillPlace[]): string[] {
  return places.flatMap(({ id, skills }) =>
    skills.filter((skill) => skill.outdated).map(({ name }) => `${id} ${name}`),
  )
}

describe('SkillsService', () => {
  let home: string
  let trashed: string[]
  let service: SkillsService

  const inHome = (...parts: string[]) => path.join(home, ...parts)
  const gitContext = { git: 'git', env: gitEnvironment(toEnv(process.env)) }

  /**
   * Makes a program whose command line writes down where it runs and its
   * arguments, does what is given, prints results and ends as the skills
   * program's does. The rest is the program's.
   */
  const print = (results: object[] | string, code = 0, first = '') => {
    const text = typeof results === 'string' ? results : JSON.stringify(results)
    const program = pathToFileURL(path.join(scripts, 'index.js')).href
    fs.writeFileSync(
      inHome('stub.mjs'),
      `import fs from 'node:fs'
import path from 'node:path'
if (process.argv[2] === 'command-line') {
  const folder = path.relative(import.meta.dirname, process.cwd()).replaceAll('\\\\', '/')
  const line = [folder || '~', ...process.argv.slice(3)].join(' ')
  fs.appendFileSync(path.join(import.meta.dirname, 'arguments'), line + '\\n')
  ${first}
  process.stderr.write('Looking…\\n')
  process.stdout.write(${JSON.stringify(text)})
  process.exitCode = ${code}
} else await import(${JSON.stringify(program)})
`,
    )
  }

  /** Where its command line ran each time, and the arguments, in the order of the places. */
  const runs = () => {
    const file = inHome('arguments')
    const lines = fs.existsSync(file) ? fs.readFileSync(file, 'utf8').trim().split('\n') : []
    fs.rmSync(file, { force: true })
    return lines.toSorted()
  }

  /** Starts a service whose program is the script given, Hoot's own unless told otherwise. */
  const start = (script = path.join(scripts, 'index.js')) => {
    const { PATH, Path, SystemRoot, TEMP, TMP, TMPDIR } = process.env
    const login = { PATH: PATH ?? Path, SystemRoot, TEMP, TMP, TMPDIR, HOME: home }
    const root = inHome('shop')
    return new SkillsService({
      script,
      home,
      env: () => Promise.resolve(toEnv({ ...login, USERPROFILE: home })),
      gitContext: () => Promise.resolve(gitContext),
      projects: () => Promise.resolve([{ id: 7, name: 'shop', root, repositories: [root] }]),
      own: ['hoot-browser'],
      trash: async (folder) => {
        trashed.push(path.relative(home, folder).replaceAll('\\', '/'))
        await fs.promises.rm(folder, { recursive: true })
      },
    })
  }

  beforeEach(() => {
    home = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'hoot-skills-')))
    trashed = []
    service = start()
    fs.mkdirSync(inHome('.claude'))
    fs.mkdirSync(inHome('shop'))
    execFileSync('git', ['init', '-q', inHome('shop')], { env: gitContext.env })
  })

  afterEach(async () => {
    service.endSearch()
    await service.settled()
    await removeTestFolder(home)
  })

  it('has every place there can be skills, also without one', async () => {
    const shop = { id: 7, name: 'shop' }
    expect(await service.list()).toEqual([
      { id: 'global', project: null, folder: '', apart: true, skills: [] },
      { id: '7/', project: shop, folder: '', apart: true, skills: [] },
    ])
  })

  it("lists the skills of both folders, the user's own among them, in each place", async () => {
    write(inHome('.claude', 'skills', 'two'), 'two')
    write(inHome('.agents', 'skills', 'one'), 'one')
    fs.mkdirSync(inHome('.agents', 'skills', 'not-one'))
    write(inHome('shop', '.claude', 'skills', 'one'), 'one', 'Do one here.')
    write(inHome('shop', 'web', '.agents', 'skills', 'three'), 'three')
    // Hoot's own, as in its repository.
    write(inHome('shop', 'resources', '.agents', 'skills', 'hoot-browser'), 'hoot-browser')

    const places = await service.list()
    expect(shape(places)).toEqual({ global: 'one:s two:c', '7/': 'one:c', '7/web': 'three:s' })
    expect(places.map(({ id }) => id)).toEqual(['global', '7/', '7/web'])
    expect(places[0]!.skills[0]).toEqual({
      name: 'one',
      description: 'What one is for',
      source: null,
      page: null,
      folders: { claude: false, shared: true },
      outdated: false,
    })
    expect(await service.read(everywhere('one'))).toBe('Do one.')
    expect(await service.read(inShop('one'))).toBe('Do one here.')
    expect(await service.read(inShop('two'))).toBeNull()
    expect(service.folderOf(inShop('one'))).toBe(inHome('shop', '.claude', 'skills', 'one'))
  })

  it('finds the skills of a source, those asked for first, and installs them where they are to go', async () => {
    for (const name of ['one', 'two', 'three']) write(inHome('source', 'skills', name), name)
    await service.list()
    expect(await service.find('npx skills add ./source --skill Two')).toEqual({
      source: inHome('source'),
      page: null,
      skills: ['two', 'one', 'three'].map((name) => ({ name, description: `What ${name} is for` })),
      asked: ['two'],
    })
    const [first, second] = await Promise.all([
      service.install(['two'], 'global', false),
      service.install(['one', 'three'], '7/', true),
    ])
    expect(first.problem ?? second.problem).toBeNull()
    expect(shape(first.places)).toEqual({ global: 'two:s' })
    expect(shape(second.places)).toEqual({ global: 'two:s', '7/': 'one:cs three:cs' })
    expect(second.places[1]!.skills[0]!.source).not.toBeNull()
    expect(fs.lstatSync(inHome('shop', '.claude', 'skills', 'one')).isSymbolicLink()).toBe(true)
    expect(fs.existsSync(inHome('shop', 'skills-lock.json'))).toBe(true)
    expect(await service.read(inShop('one'))).toBe('Do one.')
  })

  it('asks for the only skill of a source', async () => {
    write(inHome('source'), 'one')
    await service.list()
    expect(await service.find('./source')).toMatchObject({ asked: ['one'] })
  })

  it('names the folders as the program does, in any script', async () => {
    const names = ['My Skill', 'c++', '_a.b_', 'Über Uns', '代码 审查', '写作', 'ひらがな', '???']
    names.forEach((name, index) => write(inHome('source', 'skills', `${index}`), name))
    await service.list()
    await service.find('./source')
    expect((await service.install(names, 'global', false)).problem).toBeNull()
    expect(fs.readdirSync(inHome('.agents', 'skills')).toSorted()).toEqual(
      names.map(skillFolderName).toSorted(),
    )
  })

  it('leaves out a skill by the name that stands for all of them', async () => {
    for (const name of ['one', '*']) write(inHome('source', 'skills', skillFolderName(name)), name)
    await service.list()
    expect(await service.find('./source')).toMatchObject({ skills: [{ name: 'one' }] })
  })

  it('puts nothing in the place of another skill, but installs those beside it', async () => {
    for (const name of ['My Skill', 'one']) write(inHome('source', 'skills', name), name)
    write(inHome('.claude', 'skills', 'my-skill'), 'mine')
    write(inHome('shop', '.claude', 'skills', 'my-skill'), 'My skill', 'Mine.')
    await service.list()
    await service.find('./source')
    const { places, problem } = await service.install(['My Skill', 'one'], 'global', false)
    expect(problem).toBe('"mine" is in the folder "My Skill" would go in.')
    expect(shape(places)).toEqual({ global: 'mine:c one:s', '7/': 'My skill:c' })
    // There already.
    expect((await service.install(['My Skill'], '7/', true)).problem).toBeNull()
    expect(await service.read(inShop('My skill'))).toBe('Mine.')
  })

  it('says why it found nothing, and why it cannot install then', async () => {
    fs.mkdirSync(inHome('empty'))
    expect(await service.find('./empty')).toEqual({
      problem: expect.stringMatching(/^No valid skills found/),
    })
    expect(await service.find('./gone')).toEqual({
      problem: expect.stringMatching(/^Local path does not exist/),
    })
    expect((await service.install(['one'], 'global', true)).problem).toBe(
      'The skills found are gone. Find them again.',
    )
    write(inHome('source'), 'one')
    await service.find('./source')
    expect((await service.install(['one'], '8/', true)).problem).toBe(
      'That folder is not there anymore.',
    )
  })

  it('gives up a search for the next one, and once it is ended, but not what it installs', async () => {
    write(inHome('source'), 'one')
    await service.list()
    const first = service.find('./source')
    const second = service.find('./source')
    expect(await first).toHaveProperty('problem')
    expect(await second).toHaveProperty('asked', ['one'])
    const installed = service.install(['one'], 'global', true)
    service.endSearch()
    expect((await installed).problem).toBeNull()
    expect((await service.install(['one'], '7/', true)).problem).not.toBeNull()

    const third = service.find('./source')
    service.endSearch()
    expect(await third).toHaveProperty('problem')
  })

  it('puts a skill in a folder and takes it out, one change after the other', async () => {
    write(inHome('.agents', 'skills', 'one'), 'one')
    write(inHome('shop', '.agents', 'skills', 'one'), 'one')
    await service.list()
    const changes = await Promise.all([
      service.setFolder(everywhere('one'), 'claude', true),
      service.setFolder(everywhere('one'), 'shared', false),
      service.setFolder(inShop('one'), 'claude', true),
      service.setFolder(inShop('gone'), 'claude', true),
    ])
    expect(changes.map(({ places, problem }) => [problem, shape(places)])).toEqual([
      [null, { global: 'one:cs', '7/': 'one:s' }],
      [null, { global: 'one:c', '7/': 'one:s' }],
      [null, { global: 'one:c', '7/': 'one:cs' }],
      [null, { global: 'one:c', '7/': 'one:cs' }],
    ])
    expect(trashed).toEqual([])

    const taken = inHome('shop', '.claude', 'skills', 'two')
    fs.mkdirSync(taken)
    write(inHome('shop', '.agents', 'skills', 'two'), 'two')
    expect((await service.setFolder(inShop('two'), 'claude', true)).problem).toBe(
      `Something else is at ${taken}.`,
    )
  })

  it('changes nothing where one folder is a link to the other', async () => {
    write(inHome('.agents', 'skills', 'one'), 'one')
    fs.symlinkSync(inHome('.agents', 'skills'), inHome('.claude', 'skills'), 'junction')
    const [place] = await service.list()
    expect(place).toMatchObject({ apart: false, skills: [{ folders: { claude: true } }] })
    const { places, problem } = await service.setFolder(everywhere('one'), 'claude', false)
    expect([places[0], problem]).toEqual([place, null])
  })

  it('moves a skill to the trash and forgets it, in its place alone', async () => {
    write(inHome('source'), 'one')
    write(inHome('.agents', 'skills', 'mine'), 'mine')
    await service.list()
    await service.find('./source')
    await service.install(['one'], 'global', true)
    await service.install(['one'], '7/', true)
    const locked = (...file: string[]) => {
      const lock = fs.readFileSync(inHome(...file), 'utf8')
      return Object.keys((JSON.parse(lock) as { skills: object }).skills)
    }
    const { places } = await service.remove([inShop('one')])
    expect(shape(places)).toEqual({ global: 'mine:s one:cs' })
    expect(locked('shop', 'skills-lock.json')).toEqual([])
    expect(locked('.agents', '.skill-lock.json')).toEqual(['one'])

    const both = [everywhere('one'), everywhere('mine'), everywhere('gone')]
    const removed = await service.remove(both)
    expect([shape(removed.places), removed.problem]).toEqual([{}, null])
    expect(locked('.agents', '.skill-lock.json')).toEqual([])
    expect(fs.readdirSync(inHome('.claude', 'skills'))).toEqual([])
    expect(trashed).toEqual([
      'shop/.agents/skills/one',
      '.agents/skills/mine',
      '.agents/skills/one',
    ])
  })

  it('forgets none but the skills removed, whatever their names are', async () => {
    // `*` stands for all of them to the program, and the name of a source for those from it.
    addLocked(home, ['.agents', '.skill-lock.json'], 3, ['one', 'two', '*', 'owner-repo'])
    write(inHome('.agents', 'skills', 'owner-repo'), 'owner/repo')
    // The folder of the one removed has another in it by now.
    write(inHome('.claude', 'skills', 'two'), 'two')
    write(inHome('.agents', 'skills', 'two'), 'mine')
    await service.list()
    const { places, problem } = await service.remove(['*', 'owner/repo', 'two'].map(everywhere))
    expect([shape(places), problem]).toEqual([{ global: 'mine:s one:s' }, null])
    const lock = fs.readFileSync(inHome('.agents', '.skill-lock.json'), 'utf8')
    expect(Object.keys((JSON.parse(lock) as { skills: object }).skills)).toEqual(['one', 'two'])
    expect(trashed.toSorted()).toEqual([
      '.agents/skills/owner-repo',
      '.agents/skills/unnamed-skill',
      '.claude/skills/two',
    ])
  })

  describe('with a command line that prints', () => {
    beforeEach(async () => {
      addLocked(home, ['.agents', '.skill-lock.json'], 3, ['one', 'two', 'three'])
      addLocked(inHome('shop'), ['skills-lock.json'], 2, ['one'])
      service = start(inHome('stub.mjs'))
      print([])
      await service.list()
    })

    it('tells which skills have a newer one, until they are updated', async () => {
      print(
        [
          { name: 'one', status: 'outdated', latestHash: '1' },
          { name: 'two', status: 'failed', error: 'No network' },
          { name: 'gone', status: 'missing' },
        ],
        1,
      )
      expect(outdated(await service.check())).toEqual(['global one', '7/ one'])
      expect(runs()).toEqual(['shop check --project --json', '~ check --global --json'])
      // Not again so soon.
      expect(outdated(await service.check())).toEqual(['global one', '7/ one'])
      expect(runs()).toEqual([])

      print([{ name: 'one', status: 'updated' }])
      const { places, problem } = await service.update([inShop('one')])
      expect(problem).toBeNull()
      expect(outdated(places)).toEqual(['global one'])
      expect(runs()).toEqual(['shop update --project --yes --json -- one'])

      print(
        [
          { name: 'one', status: 'failed', error: 'No network\nat a line' },
          { name: 'two', status: 'updated' },
        ],
        1,
      )
      const failed = await service.update([everywhere('one'), everywhere('two')])
      expect(failed.problem).toBe('No network')
      expect(outdated(failed.places)).toEqual(['global one'])
      expect(runs()).toEqual(['~ update --global --yes --json -- one two'])
    })

    it('updates the copy Claude Code has too, which the program does not', async () => {
      write(inHome('shop', '.claude', 'skills', 'one'), 'one')
      await service.list()
      const file = JSON.stringify(inHome('shop', '.agents', 'skills', 'one', 'SKILL.md'))
      print([{ name: 'one', status: 'updated' }], 0, `fs.writeFileSync(${file}, 'Newer.')`)
      expect((await service.update([inShop('one')])).problem).toBeNull()
      const copy = inHome('shop', '.claude', 'skills', 'one')
      expect(fs.readFileSync(path.join(copy, 'SKILL.md'), 'utf8')).toBe('Newer.')
      expect(fs.lstatSync(copy).isSymbolicLink()).toBe(false)
    })

    it('does not take a skill for outdated that was updated while it checked', async () => {
      print([{ name: 'one', status: 'outdated' }], 1)
      const checked = service.check()
      print([{ name: 'one', status: 'updated' }])
      await service.update([everywhere('one'), inShop('one')])
      expect(outdated(await checked)).toEqual([])
    })

    it('checks again after a check that failed, and says why an update did', async () => {
      print('', 3)
      expect(outdated(await service.check())).toEqual([])
      print([{ name: 'one', status: 'outdated' }], 1)
      expect(outdated(await service.check())).toEqual(['global one', '7/ one'])
      print('', 3)
      const { places, problem } = await service.update([everywhere('one')])
      expect(problem).toBe('Looking…')
      expect(outdated(places)).toEqual(['global one', '7/ one'])
    })

    it('asks nothing where no skill has a source, and updates nothing that is not named', async () => {
      runs()
      fs.rmSync(inHome('shop', 'skills-lock.json'))
      fs.rmSync(inHome('.agents', '.skill-lock.json'))
      await service.list()
      await service.check()
      expect((await service.update([])).problem).toBeNull()
      expect(runs()).toEqual([])
    })
  })

  it('keeps the skills it knew where the program does not run', async () => {
    write(inHome('.agents', 'skills', 'one'), 'one')
    fs.copyFileSync(path.join(scripts, 'index.js'), inHome('program.mjs'))
    service = start(inHome('program.mjs'))
    const places = await service.list()
    expect(shape(places)).toEqual({ global: 'one:s' })
    fs.writeFileSync(inHome('program.mjs'), 'process.exit(7)')
    expect(await service.setFolder(everywhere('one'), 'claude', true)).toEqual({
      places,
      problem: 'The skills program ended with code 7.',
    })
    await expect(service.list()).rejects.toThrow('ended with code 7')
    // Those removed go all the same, as Hoot may quit before the program has started.
    await service.remove([everywhere('one')])
    expect(trashed).toEqual(['.agents/skills/one'])
  })

  it('says so where the program cannot be started', async () => {
    fs.rmSync(home, { recursive: true })
    expect(await service.find('owner/repo')).toEqual({
      problem: expect.stringContaining('ENOENT'),
    })
  })
})
