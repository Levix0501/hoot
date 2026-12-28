import { describe, expect, it } from 'vitest'
import { windowSize } from './window-size'

const smallest = { minWidth: 480, minHeight: 600 }

describe('window size', () => {
  it('is 1280 by 820 where the screen has room, and can be made 480 by 600', () => {
    const size = { width: 1280, height: 820, ...smallest }
    expect(windowSize('darwin', { width: 1470, height: 841 })).toEqual(size)
    expect(windowSize('win32', { width: 1920, height: 1040 })).toEqual(size)
  })

  it('is as large as the free area of a small screen on macOS, but not below its smallest', () => {
    expect(windowSize('darwin', { width: 1440, height: 805 })).toEqual({
      width: 1280,
      height: 805,
      ...smallest,
    })
    expect(windowSize('darwin', { width: 1024, height: 555 })).toEqual({
      width: 1024,
      height: 600,
      ...smallest,
    })
  })

  it('is 85% as wide and 80% as high as that on Windows, but not below its smallest', () => {
    expect(windowSize('win32', { width: 1440, height: 852 })).toEqual({
      width: 1224,
      height: 682,
      ...smallest,
    })
    expect(windowSize('win32', { width: 1366, height: 728 })).toEqual({
      width: 1161,
      height: 600,
      ...smallest,
    })
  })

  it('is as high as the free area on Windows where that is lower than its smallest height', () => {
    expect(windowSize('win32', { width: 1097, height: 569 })).toEqual({
      width: 932,
      height: 569,
      minWidth: 480,
      minHeight: 569,
    })
  })
})
