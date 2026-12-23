import fs from 'node:fs/promises'
import path from 'node:path'
import { GLOBAL_PLACE, type SkillPlace } from '../../shared/skills'
import type { SkillsRoot } from '../../skills/protocol'
import { runGit } from '../git/git'
import { eachLimited } from '../worktrees/changes'
import { relativeGitPath, type GitContext } from '../worktrees/repositories'

/** A project of the user's, and the folders of its repositories: its own, and those inside it. */
export interface SkillsProject {
  id: number
  name: string
  root: string
  repositories: string[]
}

/** Where skills are, and the folder that is for the skills program. */
export interface Place extends SkillsRoot, Pick<SkillPlace, 'id' | 'project' | 'folder'> {}

/** What Git is to list of a repository: what is in the two folders agents look in, or a link in the place of one. */
const PATHSPECS = ['.claude/skills', '.agents/skills'].flatMap((folder) => [
  `:(glob)**/${folder}`,
  `:(glob)**/${folder}/**`,
])

/** The folders of a repository with skills for the agents that work in them, unless Git ignores these. */
async function foldersWithSkills({ git, env }: GitContext, repository: string): Promise<string[]> {
  const { code, stdout } = await runGit(
    git,
    ['-C', repository, 'ls-files', '-z', '--cached', '--others', '--exclude-standard'].concat(
      '--',
      PATHSPECS,
    ),
    env,
  )
  if (code !== 0) return []
  const folders = stdout
    .split('\0')
    .flatMap((file) => /^(.*?)\/?\.(?:claude|agents)\/skills(?:\/|$)/.exec(file)?.[1] ?? [])
  return [...new Set(folders)].toSorted().map((folder) => path.join(repository, folder))
}

/**
 * Where the agents of this computer may have skills: in the user's home, for
 * every project, in each project, and in the folders of these that have some.
 */
export async function findPlaces(
  home: string,
  projects: readonly SkillsProject[],
  context: GitContext | null,
): Promise<Place[]> {
  const inProjects = await eachLimited(projects, async (project) => {
    const stats = await fs.stat(project.root).catch(() => null)
    if (stats?.isDirectory() !== true) return []
    const folders = await Promise.all(
      project.repositories.map((repository) =>
        context === null ? [] : foldersWithSkills(context, repository),
      ),
    )
    return [project.root, ...folders.flat()].map((folder): Place => {
      const relative = relativeGitPath(project.root, folder)
      return {
        id: `${project.id}/${relative}`,
        project: { id: project.id, name: project.name },
        folder: relative,
        path: folder,
        global: false,
      }
    })
  })
  const all = [
    { id: GLOBAL_PLACE, project: null, folder: '', path: home, global: true },
    ...inProjects.flat(),
  ]
  // A folder in two of them, one inside the other, is the inner one's.
  const nearest = new Map<string, Place>()
  for (const place of all) {
    const other = nearest.get(place.path)
    if (other === undefined || place.folder.length < other.folder.length) {
      nearest.set(place.path, place)
    }
  }
  return all.filter((place) => nearest.get(place.path) === place)
}
