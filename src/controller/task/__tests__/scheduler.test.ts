import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { TaskListItem } from '../../../type/config'
import { TaskScheduler } from '../scheduler'
import { runTask } from '../runner'

vi.mock('../runner', () => ({
  runTask: vi.fn(async (task: TaskListItem) => task),
}))

vi.mock('../task', () => ({
  delTask: vi.fn(),
}))

function createTask(overrides: Partial<TaskListItem> = {}): TaskListItem {
  return {
    name: 'test-task',
    taskType: 'sync',
    source: { storageName: 'src', path: '/a/' },
    target: { storageName: 'dst', path: '/b/' },
    enable: true,
    run: {
      mode: 'interval',
      time: { intervalDays: 1, h: 10, m: 30, s: 0 },
      interval: 60,
    },
    runInfo: {},
    ...overrides,
  }
}

describe('TaskScheduler', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(2026, 0, 1, 9, 0, 0, 0))
    vi.mocked(runTask).mockClear()
    vi.mocked(runTask).mockImplementation(async (task: TaskListItem) => task)
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('interprets interval values in seconds instead of milliseconds', async () => {
    const scheduler = new TaskScheduler()
    const task = createTask({
      run: {
        mode: 'interval',
        time: { intervalDays: 1, h: 0, m: 0, s: 0 },
        interval: 60,
      },
    })

    await scheduler.addTask(task)

    await vi.advanceTimersByTimeAsync(60)
    expect(runTask).not.toHaveBeenCalled()

    await vi.advanceTimersByTimeAsync(58_940)
    expect(runTask).not.toHaveBeenCalled()

    await vi.advanceTimersByTimeAsync(1_000)
    expect(runTask).toHaveBeenCalledTimes(1)

    scheduler.cancelTask(task.name)
  })

  it('cancels active timers cleanly after re-adding the same task name', async () => {
    const scheduler = new TaskScheduler()
    const first = createTask({ name: 'dup-task' })
    const second = createTask({ name: 'dup-task' })

    await scheduler.addTask(first)
    scheduler.cancelTask('dup-task')
    await scheduler.addTask(second)
    scheduler.cancelTask('dup-task')

    await vi.advanceTimersByTimeAsync(120_000)
    expect(runTask).not.toHaveBeenCalled()
    expect(vi.getTimerCount()).toBe(0)
  })

  it('chunks delays exceeding 32-bit setTimeout limit for monthly time tasks', async () => {
    const scheduler = new TaskScheduler()
    const task = createTask({
      name: 'monthly-task',
      run: {
        mode: 'time',
        time: { intervalDays: 30, h: 9, m: 0, s: 0 },
      },
    })

    await scheduler.addTask(task)

    await vi.advanceTimersByTimeAsync(1_000)
    expect(runTask).not.toHaveBeenCalled()

    const twentyFiveDaysMs = 25 * 24 * 60 * 60 * 1000
    await vi.advanceTimersByTimeAsync(twentyFiveDaysMs)
    expect(runTask).not.toHaveBeenCalled()

    const remainingFiveDaysMs = 5 * 24 * 60 * 60 * 1000
    await vi.advanceTimersByTimeAsync(remainingFiveDaysMs)
    expect(runTask).toHaveBeenCalledTimes(1)

    scheduler.cancelTask(task.name)
  })

  it('does not re-schedule a time task cancelled while executing', async () => {
    let resolveRun!: (task: TaskListItem) => void
    vi.mocked(runTask).mockImplementationOnce(
      () =>
        new Promise<TaskListItem>(resolve => {
          resolveRun = resolve
        })
    )

    const scheduler = new TaskScheduler()
    const task = createTask({
      name: 'inflight-time',
      run: {
        mode: 'time',
        time: { intervalDays: 1, h: 9, m: 0, s: 5 },
      },
    })

    await scheduler.addTask(task)
    await vi.advanceTimersByTimeAsync(5_000)
    expect(runTask).toHaveBeenCalledTimes(1)

    scheduler.cancelTask(task.name)
    resolveRun(task)
    await Promise.resolve()
    await Promise.resolve()

    await vi.advanceTimersByTimeAsync(2 * 24 * 60 * 60 * 1000)
    expect(runTask).toHaveBeenCalledTimes(1)
    expect(vi.getTimerCount()).toBe(0)
  })
})
