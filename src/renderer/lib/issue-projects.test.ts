import { describe, expect, it } from 'vitest'
import type { Project } from '../../shared/ipc'
import { remoteId, type RemoteComputer } from '../../shared/remote'
import {
  computerOfId,
  issuePlace,
  issueProjects,
  projectFolder,
  projectsOfIssueComputer,
  sameComputer,
} from './issue-projects'

const gamma: Project = { id: 1, root: '/work/gamma', name: 'gamma' }

function computer(
  slot: number,
  name: string,
  projects: RemoteComputer['projects'],
): RemoteComputer {
  return {
    id: String(slot).repeat(64),
    slot,
    name,
    address: `${name}.local`,
    connection: 'connected',
    projects,
    agents: null,
    platform: 'darwin',
    windowsPty: null,
  }
}

const mini = computer(1, 'Mac mini', [
  { id: 1, root: '/srv/api-server', name: 'api-server' },
  { id: 4, root: '/srv/web', name: 'web' },
])
const studio = computer(2, 'Studio', [{ id: 1, root: '/Users/me/site', name: 'site' }])

describe('issueProjects', () => {
  it("lists this computer's projects, then each other computer's, by their ids and folders in the window", () => {
    expect(issueProjects([gamma], [mini, studio])).toEqual([
      { id: 1, root: '/work/gamma', name: 'gamma', computer: null },
      {
        id: remoteId(1, 1),
        root: `hoot-remote:${mini.id}:/srv/api-server`,
        name: 'api-server',
        computer: mini,
      },
      { id: remoteId(1, 4), root: `hoot-remote:${mini.id}:/srv/web`, name: 'web', computer: mini },
      {
        id: remoteId(2, 1),
        root: `hoot-remote:${studio.id}:/Users/me/site`,
        name: 'site',
        computer: studio,
      },
    ])
  })
})

describe('computerOfId', () => {
  it("is null for this computer's ids, the computer for another's, and undefined once it was removed", () => {
    expect(computerOfId([mini, studio], 7)).toBeNull()
    expect(computerOfId([mini, studio], remoteId(2, 7))).toBe(studio)
    expect(computerOfId([mini], remoteId(2, 7))).toBeUndefined()
  })
})

describe('sameComputer', () => {
  it("tells whether two ids are of the same computer's", () => {
    expect(sameComputer(1, 2)).toBe(true)
    expect(sameComputer(remoteId(1, 1), remoteId(1, 9))).toBe(true)
    expect(sameComputer(1, remoteId(1, 1))).toBe(false)
    expect(sameComputer(remoteId(1, 1), remoteId(2, 1))).toBe(false)
  })
})

describe('projectsOfIssueComputer', () => {
  it('offers an issue the projects of its own computer alone', () => {
    const projects = issueProjects([gamma], [mini, studio])
    expect(projectsOfIssueComputer(projects, 3).map(({ name }) => name)).toEqual(['gamma'])
    expect(projectsOfIssueComputer(projects, remoteId(1, 3)).map(({ name }) => name)).toEqual([
      'api-server',
      'web',
    ])
  })
})

describe('issuePlace', () => {
  const projects = issueProjects([gamma], [mini])

  it("says a project's name, with its computer's before it for another computer's", () => {
    expect(issuePlace({ id: 3, projectId: 1 }, projects, [mini])).toBe('gamma')
    expect(issuePlace({ id: remoteId(1, 3), projectId: remoteId(1, 4) }, projects, [mini])).toBe(
      'Mac mini · web',
    )
  })

  it("says the computer's name for another computer's issue without a project, and nothing for one of this computer's", () => {
    expect(issuePlace({ id: remoteId(1, 3), projectId: null }, projects, [mini])).toBe('Mac mini')
    expect(issuePlace({ id: 3, projectId: null }, projects, [mini])).toBeNull()
    expect(issuePlace({ id: remoteId(2, 3), projectId: null }, projects, [mini])).toBeNull()
  })
})

describe('projectFolder', () => {
  it("is a project's folder as its own computer knows it", () => {
    const [local, remote] = issueProjects([gamma], [mini])
    expect(projectFolder(local!)).toBe('/work/gamma')
    expect(projectFolder(remote!)).toBe('/srv/api-server')
  })
})
