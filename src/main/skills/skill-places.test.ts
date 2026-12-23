import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { toEnv } from '../env/env'
import { gitEnvironment } from '../git/git'
import { removeTestFolder } from '../test-support'
import { findPlaces, type SkillsProject } from './skill-places'

describe('findPlaces', () => {
  const context = { git: 'git', env: gitEnvironment(toEnv(process.env)) }
  let home: string

  beforeEach(() => {
    home = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'hoot-skill-places-')))
  })

  afterEach(async () => {
    await removeTestFolder(home)
  })

  const write = (...file: string[]) => {
    fs.mkdirSync(path.dirname(path.join(home, ...file)), { recursive: true })
    fs.writeFileSync(path.join(home, ...file), '')
  }

  const git = (folder: string, ...args: string[]) =>
    execFileSync(context.git, ['-C', path.join(home, folder), ...args], { env: context.env })

  /** A project in the home folder, a repository unless told otherwise, with the repositories in it. */
  const project = (id: number, name: string, inner: string[] = [], repository = true) => {
    const root = path.join(home, name)
    for (const folder of [root, ...inner.map((relative) => path.join(root, relative))]) {
      fs.mkdirSync(folder, { recursive: true })
      if (repository) execFileSync(context.git, ['init', '-q', folder], { env: context.env })
    }
    const repositories = [root, ...inner.map((relative) => path.join(root, relative))]
    return { id, name: path.basename(name), root, repositories }
  }

  const found = async (...projects: SkillsProject[]) =>
    (await findPlaces(home, projects, context)).map(({ id, path: folder, global }) => [
      id,
      path.relative(home, folder).replaceAll('\\', '/'),
      global,
    ])

  it('has every project, and the folders of one that have skills', async () => {
    const shop = project(3, 'shop', ['packages/api'])
    write('shop', 'apps', 'web', '.claude', 'skills', 'one', 'SKILL.md')
    write('shop', 'apps', 'web', '.agents', 'skills', 'one', 'SKILL.md')
    write('shop', 'apps', 'admin', '.agents', 'skills', 'two', 'SKILL.md')
    write('shop', '.claude', 'skills', 'three', 'SKILL.md')
    write('shop', 'packages', 'api', 'docs', '.agents', 'skills', 'four', 'SKILL.md')
    write('shop', 'skills', 'five', 'SKILL.md')
    git('shop', 'add', 'apps/web')
    write('shop', '.gitignore')
    fs.writeFileSync(path.join(home, 'shop', '.gitignore'), 'out\n')
    write('shop', 'out', '.agents', 'skills', 'six', 'SKILL.md')
    expect(await found(shop, project(4, 'blog'))).toEqual([
      ['global', '', true],
      ['3/', 'shop', false],
      ['3/apps/admin', 'shop/apps/admin', false],
      ['3/apps/web', 'shop/apps/web', false],
      ['3/packages/api/docs', 'shop/packages/api/docs', false],
      ['4/', 'blog', false],
    ])
  })

  it.skipIf(process.platform === 'win32')(
    'has a folder whose skills are behind a link',
    async () => {
      const shop = project(1, 'shop')
      write('shop', 'skills', 'one', 'SKILL.md')
      fs.mkdirSync(path.join(home, 'shop', 'web', '.claude'), { recursive: true })
      fs.symlinkSync('../../skills', path.join(home, 'shop', 'web', '.claude', 'skills'))
      expect((await found(shop)).at(-1)).toEqual(['1/web', 'shop/web', false])
    },
  )

  it('has a project outside Git, and none that is gone', async () => {
    const gone = { id: 2, name: 'gone', root: path.join(home, 'gone'), repositories: [] }
    expect(await found(project(1, 'notes', [], false), gone)).toEqual([
      ['global', '', true],
      ['1/', 'notes', false],
    ])
  })

  it('has a folder once: the home folder for every project, one of a project inside another for that', async () => {
    const outer = project(1, 'outer', ['inner'])
    write('outer', 'inner', '.agents', 'skills', 'one', 'SKILL.md')
    write('outer', 'inner', 'docs', '.agents', 'skills', 'one', 'SKILL.md')
    const inner = project(2, 'outer/inner')
    const whole = { id: 3, name: 'home', root: home, repositories: [home] }
    expect(await found(outer, inner, whole)).toEqual([
      ['global', '', true],
      ['1/', 'outer', false],
      ['2/', 'outer/inner', false],
      ['2/docs', 'outer/inner/docs', false],
    ])
  })
})
