import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { MemoryRouter } from 'react-router-dom'
import { AddTask_page } from '../add'
import type { TaskListItem } from '../../../type/config'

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
const mockSaveTask = vi.fn().mockResolvedValue(true)
const mockTasks: TaskListItem[] = []
let mockSearchParams = new URLSearchParams()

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

vi.mock('../../../services/ConfigService', () => ({
  nmConfig: {
    get task() {
      return mockTasks
    },
  },
  roConfig: {
    options: {
      task: {
        runMode: { defIndex: 0, select: ['start', 'time', 'interval', 'disposable'] },
        taskType: { defIndex: 3, select: ['copy', 'move', 'delete', 'sync', 'bisync'] },
        dateMultiplier: {
          defIndex: 0,
          select: [
            { name: 'day', value: 1 },
            { name: 'week', value: 7 },
            { name: 'month', value: 30 },
          ],
        },
        intervalMultiplier: {
          defIndex: 0,
          select: [
            { name: 'hour', value: 3600 },
            { name: 'minute', value: 60 },
            { name: 'second', value: 1 },
          ],
        },
      },
    },
  },
}))

vi.mock('../../../services/rclone', () => ({
  rcloneInfo: {
    storageList: [
      { name: 'src', type: 'local', framework: 'rclone', hide: false },
      { name: 'dst', type: 'local', framework: 'rclone', hide: false },
    ],
  },
}))

vi.mock('../../../controller/task/task', () => ({
  saveTask: (task: TaskListItem) => mockSaveTask(task),
}))

vi.mock('../../../utils', async () => {
  const actual = await vi.importActual<typeof import('../../../utils')>('../../../utils')
  return {
    ...actual,
    getURLSearchParam: (key: string) => mockSearchParams.get(key) || '',
  }
})

describe('AddTask_page', () => {
  beforeEach(() => {
    mockTasks.length = 0
    mockNavigate.mockClear()
    mockSaveTask.mockClear()
    mockSearchParams = new URLSearchParams()
  })

  it('preserves saved interval value when editing an interval task', async () => {
    mockTasks.push({
      name: 'interval-task',
      taskType: 'sync',
      source: { storageName: 'src', path: '/a/' },
      target: { storageName: 'dst', path: '/b/' },
      enable: false,
      run: {
        mode: 'interval',
        interval: 180,
        time: { intervalDays: 1, h: 10, m: 30, s: 0 },
      },
      runInfo: {},
    })
    mockSearchParams = new URLSearchParams('edit=true&taskName=interval-task')

    render(
      <MemoryRouter>
        <AddTask_page />
      </MemoryRouter>
    )

    fireEvent.click(screen.getByRole('button', { name: 'save' }))

    await waitFor(() => {
      expect(mockSaveTask).toHaveBeenCalledTimes(1)
    })
    expect(mockSaveTask.mock.calls[0]?.[0]?.run?.interval).toBe(180)
  })

  it('preserves saved intervalDays value when editing a time task', async () => {
    mockTasks.push({
      name: 'time-task',
      taskType: 'sync',
      source: { storageName: 'src', path: '/a/' },
      target: { storageName: 'dst', path: '/b/' },
      enable: false,
      run: {
        mode: 'time',
        time: { intervalDays: 14, h: 10, m: 30, s: 0 },
      },
      runInfo: {},
    })
    mockSearchParams = new URLSearchParams('edit=true&taskName=time-task')

    render(
      <MemoryRouter>
        <AddTask_page />
      </MemoryRouter>
    )

    fireEvent.click(screen.getByRole('button', { name: 'save' }))

    await waitFor(() => {
      expect(mockSaveTask).toHaveBeenCalledTimes(1)
    })
    expect(mockSaveTask.mock.calls[0]?.[0]?.run?.time?.intervalDays).toBe(14)
  })

  it('retains newlines while typing multi-line filter rules and saves trimmed non-empty lines', async () => {
    render(
      <MemoryRouter>
        <AddTask_page />
      </MemoryRouter>
    )

    const textarea = screen.getByPlaceholderText('filter_rules_placeholder') as HTMLTextAreaElement
    fireEvent.change(textarea, { target: { value: '+ *.jpg\n' } })
    expect(textarea.value).toBe('+ *.jpg\n')

    fireEvent.change(textarea, { target: { value: '+ *.jpg\n- *.tmp\n' } })
    expect(textarea.value).toBe('+ *.jpg\n- *.tmp\n')

    fireEvent.click(screen.getByRole('button', { name: 'add' }))

    await waitFor(() => {
      expect(mockSaveTask).toHaveBeenCalledTimes(1)
    })
    expect(mockSaveTask.mock.calls[0]?.[0]?.parameters?.filterRules).toEqual(['+ *.jpg', '- *.tmp'])
  })
})
