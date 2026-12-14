import { describe, expect, it } from 'vitest'
import type { Labels } from '../../shared/labels'
import { remoteId } from '../../shared/remote'
import { labelsOfComputerOf, ownLabels } from './computer-labels'

const labels: Labels = {
  version: 3,
  groups: [
    { id: 1, name: 'Kind', workflow: null },
    { id: remoteId(1, 1), name: 'Kind', workflow: null },
  ],
  labels: [
    { id: 1, name: 'Bug', color: 'eb5757', description: '', groupId: 1 },
    { id: 2, name: 'Docs', color: '4ea7fc', description: '', groupId: null },
    { id: remoteId(1, 1), name: 'Bug', color: 'eb5757', description: '', groupId: remoteId(1, 1) },
  ],
  issueLabels: [
    { issueId: 5, labelId: 1 },
    { issueId: remoteId(1, 5), labelId: remoteId(1, 1) },
  ],
}

describe('labelsOfComputerOf', () => {
  it("keeps the labels of an issue's own computer alone", () => {
    expect(labelsOfComputerOf(labels, remoteId(1, 5))).toEqual({
      version: 3,
      groups: [{ id: remoteId(1, 1), name: 'Kind', workflow: null }],
      labels: [
        {
          id: remoteId(1, 1),
          name: 'Bug',
          color: 'eb5757',
          description: '',
          groupId: remoteId(1, 1),
        },
      ],
      issueLabels: [{ issueId: remoteId(1, 5), labelId: remoteId(1, 1) }],
    })
    expect(labelsOfComputerOf(labels, remoteId(2, 5))).toEqual({
      version: 3,
      groups: [],
      labels: [],
      issueLabels: [],
    })
  })
})

describe('ownLabels', () => {
  it("keeps this computer's labels alone", () => {
    expect(ownLabels(labels)).toEqual({
      version: 3,
      groups: [{ id: 1, name: 'Kind', workflow: null }],
      labels: [
        { id: 1, name: 'Bug', color: 'eb5757', description: '', groupId: 1 },
        { id: 2, name: 'Docs', color: '4ea7fc', description: '', groupId: null },
      ],
      issueLabels: [{ issueId: 5, labelId: 1 }],
    })
  })
})
