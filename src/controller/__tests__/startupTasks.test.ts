import { beforeEach, describe, expect, it, vi } from 'vitest'
import { runStartupTasksInBackground } from '../startupTasks'
import { nmConfig } from '../../services/ConfigService'
import { rcloneInfo } from '../../services/rclone'
import { reupMountService } from '../../services/storage/MountService'
import { addOpenlistInRclone } from '../../utils/openlist/openlist'
import { mountStorage } from '../storage/mount/mount'
import { hooks } from '../../services/hook'
import type { MountListItem } from '../../type/config'

vi.mock('@arco-design/web-react', () => ({ Notification: { warning: vi.fn(), success: vi.fn() } }))
vi.mock('../../services/ConfigService', () => ({ nmConfig: { mount: { lists: [] } } }))
vi.mock('../../services/rclone', () => ({ rcloneInfo: { mountList: [] } }))
vi.mock('../../repositories/mount/mountHelpers', () => ({ normalizeMountPath: (path: string) => path }))
vi.mock('../../services/storage/MountService', () => ({ reupMountService: vi.fn() }))
vi.mock('../../services/storage/StorageManager', () => ({
  reupStorage: vi.fn(),
  searchStorage: (name: string) => ({ framework: name === 'openlist' ? 'openlist' : 'rclone' }),
}))
vi.mock('../../utils/openlist/openlist', () => ({ addOpenlistInRclone: vi.fn() }))
vi.mock('../storage/mount/mount', () => ({ mountStorage: vi.fn() }))
vi.mock('../storage/allList', () => ({ updateStorageInfoList: vi.fn() }))
vi.mock('../update/notice', () => ({ checkNotice: vi.fn() }))
vi.mock('../task/task', () => ({ startTaskScheduler: vi.fn() }))
vi.mock('../versionCheck', () => ({ reupRcloneVersion: vi.fn(), reupOpenlistVersion: vi.fn() }))
vi.mock('../../services/hook', () => ({
  hooks: { startup: {}, upStartup: vi.fn(), upNotice: vi.fn() },
}))

function configuredMount(storageName: string, mountPath: string, autoMount = true): MountListItem {
  return { storageName, mountPath, autoMount, parameters: { vfsOpt: {}, mountOpt: {} } }
}

describe('startup auto-mount', () => {
  beforeEach(() => {
    vi.mocked(mountStorage).mockResolvedValue(true)
    rcloneInfo.mountList = []
  })

  it('restores eligible saved mounts and skips active or manual entries', async () => {
    const local = configuredMount('rclone', '/mount/local')
    const bridged = configuredMount('openlist', '/mount/bridged')
    const active = configuredMount('rclone', '/mount/active')
    const manual = configuredMount('rclone', '/mount/manual', false)
    nmConfig.mount.lists = [local, bridged, active, manual]
    rcloneInfo.mountList = [{ ...active, mountedTime: new Date() }]

    await runStartupTasksInBackground()

    expect(reupMountService).toHaveBeenCalledOnce()
    expect(mountStorage).toHaveBeenCalledTimes(2)
    expect(mountStorage).toHaveBeenCalledWith(local)
    expect(mountStorage).toHaveBeenCalledWith(bridged)
  })

  it('restores native rclone mounts when OpenList is unavailable', async () => {
    const local = configuredMount('rclone', '/mount/local')
    const bridged = configuredMount('openlist', '/mount/bridged')
    nmConfig.mount.lists = [local, bridged]
    vi.mocked(addOpenlistInRclone).mockRejectedValueOnce(new Error('OpenList offline'))

    await runStartupTasksInBackground()

    expect(mountStorage).toHaveBeenCalledOnce()
    expect(mountStorage).toHaveBeenCalledWith(local)
    expect(hooks.startup.storageInitFailed).toBe(true)
  })
})
