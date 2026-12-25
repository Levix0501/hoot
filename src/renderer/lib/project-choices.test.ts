import { describe, expect, it } from 'vitest'
import { en } from '../../shared/i18n/en'
import { remoteId, type RemoteComputer } from '../../shared/remote'
import type { IssueProject } from './issue-projects'
import { projectOptions } from './project-choices'

const gamma: IssueProject = {
  id: 1,
  root: '/work/gamma',
  name: 'gamma',
  icon: null,
  computer: null,
}
const hotel: IssueProject = {
  id: 2,
  root: '/work/hotel',
  name: 'hotel',
  icon: null,
  computer: null,
}

const mini: RemoteComputer = {
  id: 'a'.repeat(64),
  slot: 1,
  name: 'Mac mini',
  address: 'mini.local',
  connection: 'connected',
  projects: [{ id: 1, root: '/srv/api-server', name: 'api-server', icon: null }],
  agents: null,
  platform: 'darwin',
  windowsPty: null,
}
const apiServer: IssueProject = {
  id: remoteId(1, 1),
  root: `hoot-remote:${mini.id}:/srv/api-server`,
  name: 'api-server',
  icon: null,
  computer: mini,
}

describe('projectOptions', () => {
  it('offers no project first, then the projects in the order of the list', () => {
    expect(projectOptions([gamma, hotel], en)).toEqual([
      { value: null, label: 'No project' },
      { value: 1, label: 'gamma' },
      { value: 2, label: 'hotel' },
    ])
    expect(projectOptions([], en)).toEqual([{ value: null, label: 'No project' }])
  })

  it('offers the projects alone where one is needed', () => {
    expect(projectOptions([gamma, hotel], en, { withNone: false })).toEqual([
      { value: 1, label: 'gamma' },
      { value: 2, label: 'hotel' },
    ])
    expect(projectOptions([], en, { withNone: false })).toEqual([])
  })

  it("names another computer's projects with the computer's name, unless told not to", () => {
    expect(projectOptions([gamma, apiServer], en)).toEqual([
      { value: null, label: 'No project' },
      { value: 1, label: 'gamma' },
      { value: remoteId(1, 1), label: 'Mac mini · api-server' },
    ])
    expect(projectOptions([apiServer], en, { withComputers: false })).toEqual([
      { value: null, label: 'No project' },
      { value: remoteId(1, 1), label: 'api-server' },
    ])
  })
})
