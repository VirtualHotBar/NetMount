import { describe, it, expect, vi } from 'vitest'
import {
  expediteVfsUploads,
  planQueueQueries,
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

import { rclone_api_post } from '../../../utils/rclone/request'

function item(id: number, size: number, uploading = false): VfsQueueItem {
  return { name: `f${id}`, id, size, expiry: 0, tries: 0, delay: 0, uploading }
}

describe('planQueueQueries', () => {
  it('returns unique storages and reports duplicated ones', () => {
    expect(
      planQueueQueries([
        { storageName: 'webdav:' },
        { storageName: 's3:' },
        { storageName: 'webdav:' },
        { storageName: '' },
      ])
    ).toEqual({ unique: ['s3:'], ambiguous: ['webdav:'] })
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
      .mockResolvedValueOnce(undefined)

    const result = await expediteVfsUploads([
      { fs: 'webdav:', items: [item(1, 10), item(2, 20)] },
    ])

    expect(result).toEqual({ total: 2, failed: 1 })
  })
})
