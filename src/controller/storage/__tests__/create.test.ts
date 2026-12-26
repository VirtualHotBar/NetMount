import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createStorage } from '../create'
import { rclone_api_post } from '../../../utils/rclone/request'
import { searchStorage, reupStorage } from '../storage'
import { searchStorageInfo } from '../allList'

vi.mock('@arco-design/web-react', () => ({
  Message: {
    error: vi.fn(),
  },
}))

vi.mock('i18next', () => ({
  t: (key: string) => key,
}))

vi.mock('../../../utils/rclone/request', () => ({
  rclone_api_post: vi.fn(),
}))

vi.mock('../../../utils/openlist/request', () => ({
  openlist_api_post: vi.fn(),
}))

vi.mock('../allList', () => ({
  searchStorageInfo: vi.fn(),
}))

vi.mock('../storage', () => ({
  searchStorage: vi.fn(),
  reupStorage: vi.fn().mockResolvedValue(undefined),
}))

describe('createStorage (rclone)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(searchStorageInfo).mockReturnValue({
      type: 'webdav',
      label: 'storage.webdav',
      description: 'description.webdav',
      framework: 'rclone',
      defaultParams: { name: 'webdav_new', parameters: [] },
    })
    vi.mocked(rclone_api_post).mockResolvedValue({})
  })

  it('calls /config/create with type and parameters for a new rclone storage', async () => {
    vi.mocked(searchStorage).mockReturnValue(undefined)

    const ok = await createStorage('my-dav', 'webdav', {
      url: 'https://example.com/dav',
      user: 'alice',
      pass: 'secret',
    })

    expect(ok).toBe(true)
    expect(rclone_api_post).toHaveBeenCalledWith('/config/create', {
      name: 'my-dav',
      type: 'webdav',
      parameters: {
        url: 'https://example.com/dav',
        user: 'alice',
        pass: 'secret',
      },
    })
    expect(reupStorage).toHaveBeenCalledTimes(1)
  })

  it('calls /config/update without type when editing an existing rclone storage', async () => {
    vi.mocked(searchStorage).mockReturnValue({
      name: 'my-dav',
      type: 'webdav',
      framework: 'rclone',
    })

    const ok = await createStorage('my-dav', 'webdav', {
      url: 'https://new.example.com/dav',
    })

    expect(ok).toBe(true)
    expect(rclone_api_post).toHaveBeenCalledWith('/config/update', {
      name: 'my-dav',
      parameters: {
        url: 'https://new.example.com/dav',
      },
    })
    expect(reupStorage).toHaveBeenCalledTimes(1)
  })
})
