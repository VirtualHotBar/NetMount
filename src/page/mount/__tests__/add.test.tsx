import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { MemoryRouter } from 'react-router-dom'
import AddMount_page from '../add'
import type { MountListItem } from '../../../type/config'

beforeAll(() => {
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    value: (query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addListener: () => {},
      removeListener: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => false,
    }),
  })
})

const mockNavigate = vi.fn()
const mockAddMountStorage = vi.fn().mockResolvedValue(true)
const mockEditMountStorage = vi.fn().mockResolvedValue(undefined)
const mockMountStorage = vi.fn().mockResolvedValue(true)
const mockNotifyError = vi.fn()
const mockNotifySuccess = vi.fn()
const mockGetAvailableDriveLetter = vi.fn().mockResolvedValue('Z:')
const mockMounts: MountListItem[] = []
let mockSearchParams = new URLSearchParams()
let mockOs = 'windows'

vi.mock('react-router-dom', async () => {
  const actual = await vi.importActual<typeof import('react-router-dom')>('react-router-dom')
  return {
    ...actual,
    useNavigate: () => mockNavigate,
  }
})

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string) => key,
  }),
}))

vi.mock('@arco-design/web-react', async () => {
  const actual = await vi.importActual<typeof import('@arco-design/web-react')>(
    '@arco-design/web-react'
  )
  return {
    ...actual,
    Notification: {
      error: (...args: unknown[]) => mockNotifyError(...args),
      success: (...args: unknown[]) => mockNotifySuccess(...args),
      warning: vi.fn(),
    },
  }
})

const mockHomeDir = vi.fn(async () => 'C:/Users/alice')
const mockDesktopDir = vi.fn(async () => 'C:/Users/alice/Desktop')

vi.mock('@tauri-apps/api/path', () => ({
  homeDir: () => mockHomeDir(),
  desktopDir: () => mockDesktopDir(),
}))

vi.mock('../../../services/ConfigService', () => ({
  osInfo: { osType: 'windows' },
}))

vi.mock('../../../services/rclone', () => ({
  rcloneInfo: {
    endpoint: { isLocal: true },
    get version() {
      return { os: mockOs }
    },
    storageList: [{ name: 'dav', type: 'webdav', framework: 'rclone', hide: false }],
  },
}))

vi.mock('../../../controller/storage/allList', () => ({
  searchStorageInfo: () => ({ label: 'storage.webdav' }),
}))

vi.mock('../../../controller/storage/mount/mount', () => ({
  addMountStorage: (...args: unknown[]) => mockAddMountStorage(...args),
  editMountStorage: (...args: unknown[]) => mockEditMountStorage(...args),
  getAvailableDriveLetter: () => mockGetAvailableDriveLetter(),
  getMountStorage: (mountPath: string) =>
    mockMounts.find(
      item =>
        item.mountPath.replace(/\\/g, '/').replace(/\/$/, '') ===
        mountPath.replace(/\\/g, '/').replace(/\/$/, '')
    ),
  mountStorage: (...args: unknown[]) => mockMountStorage(...args),
}))

vi.mock('../../../utils', async () => {
  const actual = await vi.importActual<typeof import('../../../utils')>('../../../utils')
  return {
    ...actual,
    getURLSearchParam: (key: string) => mockSearchParams.get(key) || '',
    getWinFspInstallState: vi.fn(async () => true),
    showPathInExplorer: vi.fn(),
  }
})

describe('AddMount_page', () => {
  beforeEach(() => {
    mockOs = 'windows'
    mockMounts.length = 0
    mockSearchParams = new URLSearchParams()
    mockNavigate.mockClear()
    mockAddMountStorage.mockClear()
    mockEditMountStorage.mockClear()
    mockMountStorage.mockClear()
    mockNotifyError.mockClear()
    mockNotifySuccess.mockClear()
    mockGetAvailableDriveLetter.mockClear()
    mockGetAvailableDriveLetter.mockResolvedValue('Z:')
    mockHomeDir.mockReset().mockResolvedValue('C:/Users/alice')
    mockDesktopDir.mockReset().mockResolvedValue('C:/Users/alice/Desktop')
    mockAddMountStorage.mockImplementation(
      async (storageName: string, mountPath: string, parameters: MountListItem['parameters'], autoMount = true) => {
        mockMounts.push({ storageName, mountPath, parameters, autoMount })
        return true
      }
    )
    mockMountStorage.mockResolvedValue(true)
  })

  it('syncs loaded edit parameters into both basic and advanced form fields', async () => {
    mockMounts.push({
      storageName: 'dav',
      mountPath: 'C:/Users/alice/Desktop/dav',
      autoMount: true,
      parameters: {
        vfsOpt: { ReadOnly: true },
        mountOpt: { AllowOther: true, VolumeName: 'SavedVol' },
      },
    })
    mockSearchParams = new URLSearchParams(
      'edit=true&mountPath=' + encodeURIComponent('C:/Users/alice/Desktop/dav')
    )

    render(
      <MemoryRouter>
        <AddMount_page />
      </MemoryRouter>
    )

    await waitFor(() => {
      const readOnlyCheckbox = screen.getByLabelText('read_only') as HTMLInputElement
      expect(readOnlyCheckbox.checked).toBe(true)
    })

    fireEvent.click(screen.getByRole('button', { name: 'show_all_options' }))

    await waitFor(() => {
      const allowOtherSwitch = screen.getByLabelText('AllowOther')
      expect(allowOtherSwitch.getAttribute('aria-checked')).toBe('true')
    })
  })

  it('detects duplicate mount paths after expanding ~/Desktop/', async () => {
    mockMounts.push({
      storageName: 'dav',
      mountPath: 'C:/Users/alice/Desktop/dav',
      autoMount: true,
      parameters: { vfsOpt: {}, mountOpt: {} },
    })

    render(
      <MemoryRouter>
        <AddMount_page />
      </MemoryRouter>
    )

    fireEvent.click(screen.getByRole('button', { name: 'mount' }))

    await waitFor(() => {
      expect(mockNotifyError).toHaveBeenCalledTimes(1)
    })
    expect(mockAddMountStorage).not.toHaveBeenCalled()
  })

  it('prevents changing mount path in edit mode to another existing mount path', async () => {
    mockMounts.push(
      {
        storageName: 'dav',
        mountPath: 'C:/Users/alice/Desktop/dav',
        autoMount: true,
        parameters: { vfsOpt: {}, mountOpt: {} },
      },
      {
        storageName: 'dav',
        mountPath: 'C:/Users/alice/Desktop/existing',
        autoMount: true,
        parameters: { vfsOpt: {}, mountOpt: {} },
      }
    )
    mockSearchParams = new URLSearchParams(
      'edit=true&mountPath=' + encodeURIComponent('C:/Users/alice/Desktop/dav')
    )

    render(
      <MemoryRouter>
        <AddMount_page />
      </MemoryRouter>
    )

    await waitFor(() => {
      expect(screen.getByLabelText('custom')).toBeTruthy()
    })
    fireEvent.click(screen.getByLabelText('custom'))
    const pathInput = screen.getAllByPlaceholderText('please_input')[0]!
    fireEvent.change(pathInput, { target: { value: 'C:/Users/alice/Desktop/existing' } })
    fireEvent.click(screen.getByRole('button', { name: 'save' }))

    await waitFor(() => {
      expect(mockNotifyError).toHaveBeenCalledTimes(1)
    })
    expect(mockEditMountStorage).not.toHaveBeenCalled()
  })
})
