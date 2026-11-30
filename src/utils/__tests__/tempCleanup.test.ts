import { invoke } from '@tauri-apps/api/core'
import { describe, expect, it, vi } from 'vitest'
import { cleanupTempFiles } from '../tempCleanup'

vi.mock('../netmountPaths', () => ({ netmountDataDir: () => '/netmount/' }))

describe('periodic cleanup', () => {
  it('deletes only aged rotated logs and leaves VFS write-back data to rclone', async () => {
    vi.mocked(invoke).mockResolvedValueOnce(true)

    await cleanupTempFiles()

    expect(invoke).toHaveBeenCalledTimes(2)
    expect(invoke).toHaveBeenLastCalledWith('run_sidecar_once', {
      name: 'binaries/rclone',
      args: ['delete', '/netmount/log', '--max-depth', '1', '--include', 'rclone.log.*', '--min-age', '168h'],
      timeoutMs: 30000,
    })
  })
})
