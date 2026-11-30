import { invoke } from '@tauri-apps/api/core'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useRcloneStore } from '../../stores/useRcloneStore'
import { useOpenlistStore } from '../../stores/useOpenlistStore'
import { restartRclone, startRclone, stopRclone } from '../rclone/process'
import { restartOpenlist, startOpenlist, stopOpenlist } from '../openlist/process'
import { reupOpenlistVersion } from '../../controller/versionCheck'
import { startSidecarAndWait } from '../sidecarService'
import { getAvailablePorts } from '../index'
import { openlist_api_get } from '../openlist/request'

vi.mock('../../services/ConfigService', () => ({
  nmConfig: {
    framework: { rclone: { user: 'test' }, openlist: { user: 'test' } },
    settings: {},
  },
  osInfo: { osType: 'linux' },
}))

vi.mock('../index', async () => ({
  formatPath: (path: string) => path,
  getAvailablePorts: vi.fn(),
  mergeObjects: (await import('../general')).mergeObjects,
}))

vi.mock('../netmountPaths', () => ({
  activeCacheDir: () => '/test/cache',
  netmountLogDir: () => '/test/log/',
  rcloneConfigFile: () => '/test/rclone.conf',
  rcloneLogFile: () => '/test/log/rclone.log',
  openlistLogFile: () => '/test/openlist/log/log.log',
  openlistDataDir: () => '/test/openlist/',
}))

vi.mock('../sidecarService', () => ({
  startSidecarAndWait: vi.fn(),
  stopSidecarGracefully: vi.fn(),
  restartSidecar: async (stop: () => Promise<void>, start: () => Promise<void>) => {
    await stop()
    await start()
  },
}))

vi.mock('../sidecar', () => ({ runSidecarOnce: vi.fn() }))
vi.mock('../rclone/request', () => ({ rclone_api_noop: vi.fn(), rclone_api_post: vi.fn() }))
vi.mock('../openlist/request', () => ({
  openlist_api_ping: vi.fn(),
  openlist_api_get: vi.fn(),
  openlist_api_post: vi.fn(),
}))

describe('component lifecycle with frozen store state', () => {
  beforeEach(() => {
    useRcloneStore.getState().reset()
    useOpenlistStore.getState().reset()
    vi.mocked(invoke).mockImplementation(async cmd => cmd === 'read_json_file' ? {} : undefined)
    vi.mocked(getAvailablePorts).mockResolvedValue([5100, 5101])
    vi.mocked(startSidecarAndWait).mockResolvedValueOnce(100).mockResolvedValueOnce(101)
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('starts and restarts rclone after a mount list update', async () => {
    useRcloneStore.getState().setMountList([])
    expect(Object.isFrozen(useRcloneStore.getState().process)).toBe(true)

    await startRclone()
    expect(useRcloneStore.getState().process.child).toEqual({ pid: 100 })
    expect(useRcloneStore.getState().endpoint.localhost.port).toBe(5101)
    expect(useRcloneStore.getState().localArgs.path.tempDir).toBe('/test/cache/rclone/')

    await restartRclone()
    expect(useRcloneStore.getState().process.child).toEqual({ pid: 101 })
    await stopRclone()
    expect(useRcloneStore.getState().process.child).toBeUndefined()
  })

  it('starts OpenList with an empty profile and reauthenticates on its existing port', async () => {
    useOpenlistStore.getState().setVersion({ version: 'previous' })
    expect(Object.isFrozen(useOpenlistStore.getState().openlistConfig.database)).toBe(true)
    const fetch = vi.fn(async () => new Response(JSON.stringify({ data: { token: 'test-token' } })))
    vi.stubGlobal('fetch', fetch)
    vi.mocked(openlist_api_get).mockImplementation(async endpoint =>
      endpoint === '/api/admin/setting/get'
        ? { code: 200, data: { value: 'v4.1.10' } }
        : { code: 200, data: { content: [{ username: 'test', permission: 768 }] } }
    )

    await startOpenlist()
    expect(useOpenlistStore.getState().endpoint.auth.token).toBe('test-token')
    const endpoint = useOpenlistStore.getState().endpoint.url
    expect(endpoint).toContain(':5101')
    expect(useOpenlistStore.getState().process.child).toEqual({ pid: 100 })
    await reupOpenlistVersion()
    expect(useOpenlistStore.getState().version.version).toBe('v4.1.10')

    await restartOpenlist()
    expect(getAvailablePorts).toHaveBeenCalledOnce()
    expect(useOpenlistStore.getState().endpoint.url).toBe(endpoint)
    expect(useOpenlistStore.getState().endpoint.auth.token).toBe('test-token')
    expect(useOpenlistStore.getState().process.child).toEqual({ pid: 101 })
    expect(fetch).toHaveBeenCalledTimes(4)
    await stopOpenlist()
    expect(useOpenlistStore.getState().process.child).toBeUndefined()
    expect(useOpenlistStore.getState().endpoint.auth.token).toBe('')
  })
})
