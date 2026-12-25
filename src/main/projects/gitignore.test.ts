import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { removeTestFolder } from '../test-support'
import { git, makeSandbox } from '../worktrees/test-support'
import { gitignoreFor, ignoring } from './gitignore'

let root: string
let repo: string

beforeAll(() => {
  root = makeSandbox('hoot-gitignore-').root
  repo = path.join(root, 'repo')
  fs.mkdirSync(repo)
  git(repo, 'init', '-q')
})

afterAll(() => removeTestFolder(root))

/** The paths, of those given, that Git leaves out with this `.gitignore`; none has to be there. */
function leftOut(gitignore: string, paths: readonly string[]): string[] {
  fs.writeFileSync(path.join(repo, '.gitignore'), gitignore)
  try {
    const input = paths.map((file) => `${file}\0`).join('')
    const output = execFileSync('git', ['check-ignore', '-z', '--stdin'], { cwd: repo, input })
    return output.toString().split('\0').filter(Boolean)
  } catch (error) {
    // Its way to say that it leaves none out.
    if ((error as { status?: number }).status === 1) return []
    throw error
  }
}

describe('gitignoreFor', () => {
  /** What a build leaves, or what a folder of anything else may well hold. */
  const maybeBuilt = ['dist/a', 'out/a', 'coverage/a', 'build/a', 'target/a', 'bin/a', 'vendor/a']

  it('leaves out of any folder what is nobody’s own file, and secrets', () => {
    const nobodys = [
      '.DS_Store',
      'sub/.DS_Store',
      '.env',
      'app/.env.local',
      'node_modules/a/index.js',
      'app/node_modules/a/index.js',
      '.venv/bin/python',
      'app/__pycache__/main.cpython-314.pyc',
    ]
    const own = ['README.md', '.env.example', 'env.ts', '.github/ci.yml', '.vscode/launch.json']
    expect(leftOut(gitignoreFor([]), [...nobodys, ...own, ...maybeBuilt])).toEqual(nobodys)
  })

  it('leaves out what a build leaves, by the files that tell what is built', () => {
    const built = (...files: string[]) => leftOut(gitignoreFor(files), maybeBuilt)
    expect(built('README.md', 'package.json.md', 'docs/cargo.toml')).toEqual([])
    expect(built('package.json')).toEqual(['dist/a', 'out/a', 'coverage/a'])
    expect(built('crates/one/Cargo.toml')).toEqual(['target/a'])
    expect(built('pyproject.toml')).toEqual(['dist/a', 'build/a'])
    expect(built('src/App/App.csproj')).toEqual(['bin/a'])
    // Of two together, each once.
    const both = gitignoreFor(['web/package.json', 'api/setup.py', 'api/pyproject.toml'])
    expect(leftOut(both, maybeBuilt)).toEqual(['dist/a', 'out/a', 'coverage/a', 'build/a'])
    expect(both.match(/^dist\/$/gm)).toHaveLength(1)
  })
})

describe('ignoring', () => {
  it('leaves out the one file or folder, not another of its name below', () => {
    const paths = ['data/big.bin', 'other/data/big.bin', 'sub/a', 'other/sub/a', 'subway']
    expect(leftOut([ignoring('data/big.bin'), ignoring('sub/')].join('\n'), paths)).toEqual([
      'data/big.bin',
      'sub/a',
    ])
  })

  // No file of Windows has these in its name.
  it.skipIf(process.platform === 'win32').each([
    ['st*r', 'star'],
    ['wh?t', 'what'],
    ['br[ac]kets', 'brakets'],
    ['back\\slash', 'backslash'],
    ['#number', 'number'],
    ['!not', 'not'],
    ['end ', 'end'],
    ['new\nline', 'line'],
  ])('leaves out %j, and not %j', (name, other) => {
    expect(leftOut(`${ignoring(name)}\n`, [name, other])).toEqual([name])
  })
})
