import { beforeEach, describe, expect, it, vi } from 'vitest'
import { checkUpdate } from '../update'

const mocks = vi.hoisted(() => ({
  getPaths: vi.fn(),
  check: vi.fn(),
  close: vi.fn(),
  confirm: vi.fn(),
  download: vi.fn(),
  install: vi.fn(),
  reupMountService: vi.fn(),
  getVfsUploadQueues: vi.fn(),
  rcloneApiPost: vi.fn(),
  open: vi.fn(),
  relaunch: vi.fn(),
}))

vi.mock('@tauri-apps/api/core', () => ({ invoke: mocks.getPaths }))
vi.mock('@tauri-apps/plugin-process', () => ({ relaunch: mocks.relaunch }))
vi.mock('@tauri-apps/plugin-shell', () => ({ open: mocks.open }))
vi.mock('@tauri-apps/plugin-updater', () => ({ check: mocks.check }))
vi.mock('../../../services/ConfigService', () => ({ saveNmConfig: vi.fn() }))
vi.mock('../../../services/storage/MountService', () => ({ reupMountService: mocks.reupMountService }))
vi.mock('../../../services/storage/VfsQueueService', () => ({ getVfsUploadQueues: mocks.getVfsUploadQueues }))
vi.mock('../../../utils/rclone/request', () => ({ rclone_api_post: mocks.rcloneApiPost }))
vi.mock('@arco-design/web-react', () => ({
  Modal: { confirm: mocks.confirm },
  Message: { info: vi.fn(), error: vi.fn(), warning: vi.fn() },
}))

describe('checkUpdate', () => {
  beforeEach(() => {
    mocks.getPaths.mockResolvedValue({ portable: false })
    mocks.check.mockResolvedValue({
      version: '1.2.7',
      close: mocks.close,
      download: mocks.download,
      install: mocks.install,
    })
    mocks.close.mockResolvedValue(undefined)
    mocks.rcloneApiPost.mockResolvedValue({})
    mocks.getVfsUploadQueues.mockResolvedValue({ groups: [], ambiguous: [], unavailable: [] })
  })

  it('installs via the signed Tauri updater when confirmed', async () => {
    mocks.confirm.mockImplementation(({ onOk }) => void onOk())

    await checkUpdate()

    expect(mocks.install).toHaveBeenCalledOnce()
    expect(mocks.relaunch).toHaveBeenCalledOnce()
    expect(mocks.close).toHaveBeenCalledOnce()
  })

  it('defers installing if a transfer starts during the download', async () => {
    mocks.rcloneApiPost.mockResolvedValueOnce({}).mockResolvedValueOnce({ transferring: [{}] })
    mocks.confirm.mockImplementation(({ onOk }) => void onOk())

    await checkUpdate()

    expect(mocks.download).toHaveBeenCalledOnce()
    expect(mocks.install).not.toHaveBeenCalled()
  })

  it('opens the release page for a portable installation', async () => {
    mocks.getPaths.mockResolvedValue({ portable: true })
    mocks.confirm.mockImplementation(({ onOk }) => void onOk())

    await checkUpdate()

    expect(mocks.open).toHaveBeenCalledWith('https://github.com/VirtualHotBar/NetMount/releases/latest')
    expect(mocks.install).not.toHaveBeenCalled()
  })

  it('releases the update handle when the user cancels', async () => {
    mocks.confirm.mockImplementation(({ onCancel }) => onCancel())

    await checkUpdate()

    expect(mocks.close).toHaveBeenCalledOnce()
    expect(mocks.install).not.toHaveBeenCalled()
  })
})
