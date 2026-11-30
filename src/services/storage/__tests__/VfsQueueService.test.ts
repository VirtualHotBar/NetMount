import { describe, it, expect, vi, beforeEach } from 'vitest'
import {
  expediteVfsUploads,
  getVfsUploadQueues,
  summarizeVfsQueues,
} from '../VfsQueueService'
import type { VfsQueueItem } from '../../../type/rclone/vfsQueue'

vi.mock('../../rclone', () => ({
  rcloneInfo: {
    mountList: [],
  },
}))

vi.mock('../../../utils/rclone/request', () => ({
  rclone_api_post: vi.fn(),
}))

import { rcloneInfo } from '../../rclone'
import { rclone_api_post } from '../../../utils/rclone/request'

function item(id: number, size: number, uploading = false): VfsQueueItem {
  return { name: `f${id}`, id, size, expiry: 0, tries: 0, delay: 0, uploading }
}

beforeEach(() => {
  vi.mocked(rclone_api_post).mockReset()
  rcloneInfo.mountList = []
})

describe('getVfsUploadQueues', () => {
  it('queries shared VFSes once and distinguishes an empty queue from errors', async () => {
    rcloneInfo.mountList = ['webdav:', 's3:', 'webdav:', 'missing:', 'off:'].map(
      (storageName, index) => ({ storageName, mountPath: `/mnt/${index}`, mountedTime: new Date() })
    )
    vi.mocked(rclone_api_post)
      .mockResolvedValueOnce({ queue: [item(1, 10)] })
      .mockRejectedValueOnce(new Error('more than one VFS active with name "s3:"'))
      .mockRejectedValueOnce(new Error('Network request failed'))
      .mockResolvedValueOnce({})

    await expect(getVfsUploadQueues()).resolves.toEqual({
      groups: [{ fs: 'webdav:', items: [item(1, 10)] }],
      ambiguous: ['s3:'],
      unavailable: ['missing:'],
    })
    expect(rclone_api_post).toHaveBeenCalledTimes(4)
  })
})

describe('summarizeVfsQueues', () => {
  it('returns zeros for an empty queue', () => {
    expect(summarizeVfsQueues([])).toEqual({ files: 0, bytes: 0, uploading: 0 })
  })

  it('aggregates files, bytes and uploading count across mounts', () => {
    const summary = summarizeVfsQueues([
      { fs: 'webdav:', items: [item(1, 100, true), item(2, 200)] },
      { fs: 's3:', items: [item(3, 300)] },
    ])

    expect(summary).toEqual({ files: 3, bytes: 600, uploading: 1 })
  })

  it('treats missing size as zero', () => {
    const summary = summarizeVfsQueues([
      { fs: 'webdav:', items: [item(1, undefined as unknown as number)] },
    ])

    expect(summary.bytes).toBe(0)
  })
})

describe('expediteVfsUploads', () => {
  it('counts failed requests instead of throwing', async () => {
    vi.mocked(rclone_api_post)
      .mockResolvedValueOnce({})
      .mockRejectedValueOnce(new Error('upload already left the queue'))

    const result = await expediteVfsUploads([
      { fs: 'webdav:', items: [item(1, 10), item(2, 20), item(3, 30, true)] },
    ])

    expect(result).toEqual({ total: 2, failed: 1 })
    expect(rclone_api_post).toHaveBeenCalledTimes(2)
  })
})
