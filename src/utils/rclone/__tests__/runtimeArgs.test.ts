import { describe, it, expect } from 'vitest'
import { getRcloneNetworkArgs, normalizeSeconds } from '../runtimeArgs'

describe('getRcloneNetworkArgs', () => {
  it('keeps rclone defaults when unset', () => {
    expect(getRcloneNetworkArgs()).toEqual([])
    expect(getRcloneNetworkArgs(undefined, undefined)).toEqual([])
  })

  it('passes configured timeouts only', () => {
    expect(getRcloneNetworkArgs(30)).toEqual(['--timeout=30s'])
    expect(getRcloneNetworkArgs(undefined, 10)).toEqual(['--contimeout=10s'])
    expect(getRcloneNetworkArgs(30, 10)).toEqual(['--timeout=30s', '--contimeout=10s'])
  })

  it('treats 0 as explicitly disabled and ignores negatives', () => {
    expect(getRcloneNetworkArgs(0, 0)).toEqual(['--timeout=0s', '--contimeout=0s'])
    expect(getRcloneNetworkArgs(-1, -1)).toEqual([])
  })

  it('clamps and rejects invalid values from hand-edited config', () => {
    expect(normalizeSeconds(5000)).toBe(3600)
    expect(normalizeSeconds(2.7)).toBe(2)
    for (const value of ['abc', '', null, false, []]) {
      expect(normalizeSeconds(value)).toBeUndefined()
    }
  })
})
