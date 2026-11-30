import { describe, it, expect, vi } from 'vitest'
import { summarizeVfsQueues } from '../VfsQueueService'

vi.mock('../../rclone', () => ({
  rcloneInfo: {
    mountList: [],
  },
}))

vi.mock('../../../utils/rclone/request', () => ({
  rclone_api_post: vi.fn(),
}))

describe('summarizeVfsQueues', () => {
  it('returns zeros for an empty queue', () => {
    expect(summarizeVfsQueues([])).toEqual({ files: 0, bytes: 0, uploading: 0 })
  })

  it('aggregates files, bytes and uploading count across mounts', () => {
    const summary = summarizeVfsQueues([
      {
        fs: 'webdav:',
        items: [
          { name: 'a.txt', id: 1, size: 100, expiry: 0, tries: 0, delay: 0, uploading: true },
          { name: 'b.txt', id: 2, size: 200, expiry: 0, tries: 0, delay: 0, uploading: false },
        ],
      },
      {
        fs: 's3:',
        items: [
          { name: 'c.txt', id: 3, size: 300, expiry: 0, tries: 0, delay: 0, uploading: false },
        ],
      },
    ])

    expect(summary).toEqual({ files: 3, bytes: 600, uploading: 1 })
  })

  it('treats missing size as zero', () => {
    const summary = summarizeVfsQueues([
      {
        fs: 'webdav:',
        items: [
          {
            name: 'a.txt',
            id: 1,
            size: undefined as unknown as number,
            expiry: 0,
            tries: 0,
            delay: 0,
            uploading: false,
          },
        ],
      },
    ])

    expect(summary.bytes).toBe(0)
  })
})
