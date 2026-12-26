import { describe, expect, it } from 'vitest'
import { popupSize } from './browser-extensions'

describe('popupSize', () => {
  it("is as large as the popup's content, within Chrome's limits", () => {
    expect(popupSize({ width: 276, height: 580 })).toEqual({ width: 276, height: 580 })
    expect(popupSize({ width: 0, height: 8 })).toEqual({ width: 25, height: 25 })
    expect(popupSize({ width: 1200, height: 900 })).toEqual({ width: 800, height: 600 })
  })
})
