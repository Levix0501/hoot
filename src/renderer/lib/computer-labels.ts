import type { Labels } from '../../shared/labels'
import { sameComputer } from './issue-projects'

/**
 * The labels, label groups and labels given to issues of the computer of an
 * issue, a label or a project, by its id in the window: an issue is given
 * only its own computer's labels.
 */
export function labelsOfComputerOf(labels: Labels, id: number): Labels {
  return {
    ...labels,
    groups: labels.groups.filter((group) => sameComputer(group.id, id)),
    labels: labels.labels.filter((label) => sameComputer(label.id, id)),
    issueLabels: labels.issueLabels.filter((entry) => sameComputer(entry.labelId, id)),
  }
}

/** This computer's labels, label groups and labels given to its issues, without other computers'. */
export function ownLabels(labels: Labels): Labels {
  // Any id of this computer's tells them apart: all are below the other computers'.
  return labelsOfComputerOf(labels, 0)
}
