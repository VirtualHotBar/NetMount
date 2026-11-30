import { describe, it, expect } from 'vitest'
import { getRcloneNetworkArgs } from '../runtimeArgs'
import { RCLONE_NETWORK_CONFIG } from '../../../constants'

describe('getRcloneNetworkArgs', () => {
  it('passes idle and connect timeouts to rclone', () => {
    expect(getRcloneNetworkArgs()).toEqual([
      `--timeout=${RCLONE_NETWORK_CONFIG.IO_TIMEOUT}`,
      `--contimeout=${RCLONE_NETWORK_CONFIG.CONNECT_TIMEOUT}`,
    ])
  })

  it('uses second-based durations', () => {
    for (const arg of getRcloneNetworkArgs()) {
      expect(arg).toMatch(/^--(timeout|contimeout)=\d+s$/)
    }
  })
})
