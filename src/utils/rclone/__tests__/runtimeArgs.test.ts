import { describe, it, expect } from 'vitest'
import { getRcloneNetworkArgs } from '../runtimeArgs'

describe('getRcloneNetworkArgs', () => {
  it('keeps rclone defaults when unset', () => {
    expect(getRcloneNetworkArgs()).toEqual([])
    expect(getRcloneNetworkArgs(undefined, undefined)).toEqual([])
  })

  it('passes configured timeouts only', () => {
    expect(getRcloneNetworkArgs(30)).toEqual(['--timeout=30s'])
    expect(getRcloneNetworkArgs(undefined, 10)).toEqual(['--contimeout=10s'])
    expect(getRcloneNetworkArgs(30, 10)).toEqual([
      '--timeout=30s',
      '--contimeout=10s',
    ])
  })

  it('ignores zero and negative values', () => {
    expect(getRcloneNetworkArgs(0, 0)).toEqual([])
    expect(getRcloneNetworkArgs(-1, -1)).toEqual([])
  })
})
