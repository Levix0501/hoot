/**
 * Skills: runs the skills program (`npx skills`), which finds, installs and
 * updates skills, in a process of its own, as Hoot's own executable running
 * as Node.js (ELECTRON_RUN_AS_NODE). It does what the main process asks of it
 * (see `SkillsFunctions`) until that lets go of it; with `COMMAND_LINE` as
 * its first argument, it is the program's command line instead, which alone
 * can check for updates and install them.
 */
import fs from 'node:fs'
import path from 'node:path'
import { createBirpc } from 'birpc'
import {
  getSupportedAgents,
  installSkills,
  listSkills,
  removeSkills,
  resolveSource,
  type SkillSource,
} from 'skills'
import { serializeRpcMessage } from '../pty-host/rpc-errors'
import { skillFolderName, type SkillFolder } from '../shared/skills'
import { hideWindows } from './hide-windows'
import { COMMAND_LINE, type SkillsFunctions, type SkillsList, type SkillsRoot } from './protocol'

if (process.platform === 'win32') hideWindows()
// The programs this one starts are to run as themselves.
delete process.env.ELECTRON_RUN_AS_NODE

/** Whose folders the program takes them for: Claude Code's, and that of Codex, one of the agents that share it. */
const AGENTS: Record<SkillFolder, string> = { claude: 'claude-code', shared: 'codex' }

/** What the program is to work with, none of which is reported to anyone. */
function optionsFor({ path: cwd, global }: SkillsRoot) {
  return { cwd, scope: global ? 'global' : 'project', telemetry: false } as const
}

/** The page of a source on GitHub, or the source itself where it is an address. */
function pageOf(source: string, type: string): string | null {
  if (type === 'github') return `https://github.com/${source}`
  return /^https?:\/\//.test(source) ? source : null
}

/** One of the folders agents look for skills in. */
function folderOf(folder: SkillFolder, { path: root, global }: SkillsRoot): string {
  const agent = getSupportedAgents().find(({ id }) => id === AGENTS[folder])!
  return global ? agent.globalSkillsDir! : path.join(root, agent.projectSkillsDir)
}

async function list(root: SkillsRoot): Promise<SkillsList> {
  const { skills } = await listSkills({ ...optionsFor(root), agents: Object.values(AGENTS) })
  const pathFor = (skill: (typeof skills)[number], folder: SkillFolder) =>
    skill.targets.find((target) => target.agent === AGENTS[folder])?.path ?? null
  return {
    skills: skills.map((skill) => ({
      name: skill.name,
      description: skill.description,
      source: skill.source ?? null,
      page: skill.source && skill.lock ? pageOf(skill.source, skill.lock.sourceType) : null,
      paths: { claude: pathFor(skill, 'claude'), shared: pathFor(skill, 'shared') },
    })),
    folders: { claude: folderOf('claude', root), shared: folderOf('shared', root) },
  }
}

/** The search for the skills of a source, which the main process may give up. */
const search = new AbortController()

/** The source found last, with what was downloaded of it. */
let found: Promise<SkillSource> | null = null

/** Settles once the process has done all it was asked for. */
let done: Promise<unknown> = Promise.resolve()

const functions: SkillsFunctions = {
  list: (roots) => Promise.all(roots.map(list)),

  async find(text) {
    found = resolveSource(text, { signal: search.signal })
    const { source: from, skills } = await found
    const source =
      from.type === 'github' ? from.url.replace(/^https:\/\/github\.com\/|\.git$/g, '') : from.url
    return {
      source,
      page: pageOf(source, from.type),
      skills: skills
        // The program takes this name for all of them, and could not install that one alone.
        .filter(({ name }) => name !== '*')
        .map(({ name, description }) => ({ name, description })),
    }
  },

  async install(names, root, claude) {
    if (found === null) throw new Error('No source was found to install skills from.')
    const { failed } = await installSkills(await found, {
      ...optionsFor(root),
      skills: names,
      agents: claude ? [AGENTS.shared, AGENTS.claude] : [AGENTS.shared],
      // One folder, which a link leads to from the other.
      mode: 'symlink',
    })
    if (failed.length > 0) throw new Error(failed[0]!.message)
  },

  async forget(names, root) {
    const shared = folderOf('shared', root)
    const folders = names
      // Their names may stand for others to the program: `*` for all, that of a source for those from it.
      .map(skillFolderName)
      // Where a folder is there still, it is that of another skill, which the program would delete.
      .filter((folder) => !fs.existsSync(path.join(shared, folder)))
    const { failed } = await removeSkills(folders, optionsFor(root))
    if (failed.length > 0) throw new Error(failed[0]!.message)
  },
}

if (process.argv[2] === COMMAND_LINE) {
  process.argv.splice(2, 1)
  await import('skills/bin/cli.mjs')
} else {
  createBirpc<Record<string, never>, SkillsFunctions>(functions, {
    post: (message) => {
      if (process.connected) process.send?.(message)
    },
    on: (handler) => {
      process.on('message', (message) => {
        done = Promise.allSettled([done, handler(message)])
      })
    },
    serialize: serializeRpcMessage,
  })
  // The main process let go of this one, or ended: whatever is under way is
  // finished, but for a search, and what was downloaded is deleted.
  process.once('disconnect', () => {
    search.abort()
    void done
      .then(async () => (await found)?.dispose())
      .catch(() => {})
      .finally(() => process.exit())
  })
}
