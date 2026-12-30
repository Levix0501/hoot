import { describe, expect, it } from 'vitest'
import { defaultAgentLaunchSettings, defaultLaunchSettings, withYoloMode } from './launch-settings'

describe('launch settings', () => {
  it('start with YOLO mode on, and an agent with nothing set', () => {
    expect(defaultLaunchSettings()).toEqual({ yoloMode: true })
    expect(defaultAgentLaunchSettings()).toEqual({
      enabled: true,
      model: null,
      effort: null,
      extraArgs: [],
    })
  })

  it('turns YOLO mode on and off, once the settings are known', () => {
    expect(withYoloMode(defaultLaunchSettings(), false)).toEqual({ yoloMode: false })
    expect(withYoloMode(null, false)).toBeNull()
  })
})
