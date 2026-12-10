import { describe, expect, it } from 'vitest'
import {
  ISSUES_GROUP_HEIGHT,
  draggedIssuesGroupHeight,
  issuesGroupHeightWithin,
} from './issues-group-height'

describe('issuesGroupHeightWithin', () => {
  it('keeps a height of 120 or more, in whole pixels', () => {
    expect(issuesGroupHeightWithin(340)).toBe(340)
    expect(issuesGroupHeightWithin(500.4)).toBe(500)
    expect(issuesGroupHeightWithin(500.6)).toBe(501)
    expect(issuesGroupHeightWithin(2000)).toBe(2000)
  })

  it('raises a lower height to 120', () => {
    expect(issuesGroupHeightWithin(60)).toBe(120)
    expect(issuesGroupHeightWithin(-5)).toBe(120)
  })

  it('keeps to the room the sidebar has, but never goes below 120', () => {
    expect(issuesGroupHeightWithin(600, 450)).toBe(450)
    expect(issuesGroupHeightWithin(300, 450)).toBe(300)
    expect(issuesGroupHeightWithin(300, 90)).toBe(120)
  })

  it('takes the default height for a value that is not a number', () => {
    for (const value of [undefined, null, '300', Number.NaN, Infinity, -Infinity, {}]) {
      expect(issuesGroupHeightWithin(value)).toBe(ISSUES_GROUP_HEIGHT.default)
    }
  })
})

describe('draggedIssuesGroupHeight', () => {
  it('grows as the edge is dragged up, and shrinks as it is dragged down', () => {
    expect(draggedIssuesGroupHeight(340, 500, 450, 800)).toBe(390)
    expect(draggedIssuesGroupHeight(340, 500, 560, 800)).toBe(280)
  })

  it('stops at 120 and at the room the sidebar has', () => {
    expect(draggedIssuesGroupHeight(340, 500, 900, 800)).toBe(120)
    expect(draggedIssuesGroupHeight(340, 500, 0, 600)).toBe(600)
  })
})
