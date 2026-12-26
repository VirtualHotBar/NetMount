import type { TaskListItem } from '../../type/config'
import { runTask } from './runner'
import { delTask } from './task'
import { logger } from '../../services/LoggerService'

const MAX_TIMEOUT_MS = 2_147_483_647

class TaskScheduler {
  tasks: TaskListItem[]
  private runningTasks: Set<string>
  private scheduleGenerations: Map<string, number>

  constructor() {
    this.tasks = []
    this.runningTasks = new Set()
    this.scheduleGenerations = new Map()
  }

  public async addTask(task: TaskListItem) {
    this.cancelTask(task.name)
    if (!task.enable) {
      return
    }
    const generation = (this.scheduleGenerations.get(task.name) ?? 0) + 1
    this.scheduleGenerations.set(task.name, generation)
    this.tasks.push(task)
    this.scheduleTask(task, generation)
  }

  private isGenerationActive(taskName: string, generation: number): boolean {
    return this.scheduleGenerations.get(taskName) === generation
  }

  private scheduleLongTimeout(
    task: TaskListItem,
    delayMs: number,
    generation: number,
    callback: () => void
  ) {
    const targetTime = Date.now() + Math.max(0, delayMs)
    const arm = () => {
      if (!this.isGenerationActive(task.name, generation)) {
        return
      }
      const remaining = targetTime - Date.now()
      task.run.runId = window.setTimeout(() => {
        if (!this.isGenerationActive(task.name, generation)) {
          return
        }
        if (targetTime - Date.now() > 0) {
          arm()
          return
        }
        task.run.runId = undefined
        callback()
      }, Math.min(Math.max(0, remaining), MAX_TIMEOUT_MS))
    }
    arm()
  }

  private scheduleTask(task: TaskListItem, generation: number) {
    switch (task.run.mode) {
      case 'start':
        void this.executeTask(task)
        this.cancelTask(task.name)
        break
      case 'disposable':
        void this.executeTask(task)
        this.cancelTask(task.name)
        break
      case 'time': {
        const executeTaskInterval = () => {
          if (!this.isGenerationActive(task.name, generation)) {
            return
          }
          const now = new Date()
          const scheduledTime = new Date(now)
          scheduledTime.setHours(task.run.time.h, task.run.time.m, task.run.time.s, 0)

          if (scheduledTime <= now) {
            scheduledTime.setDate(scheduledTime.getDate() + Math.max(1, task.run.time.intervalDays))
          }

          this.scheduleLongTimeout(task, scheduledTime.getTime() - now.getTime(), generation, async () => {
            await this.executeTask(task)
            if (this.isGenerationActive(task.name, generation)) {
              executeTaskInterval()
            }
          })
        }
        executeTaskInterval()
        break
      }
      case 'interval': {
        const intervalSeconds = task.run.interval
        if (!intervalSeconds || !Number.isFinite(intervalSeconds) || intervalSeconds <= 0) {
          logger.error(`Invalid task interval: ${intervalSeconds}`, undefined, 'TaskScheduler')
          break
        }
        const intervalMs = intervalSeconds * 1000
        if (intervalMs <= MAX_TIMEOUT_MS) {
          task.run.runId = window.setInterval(async () => {
            if (!this.isGenerationActive(task.name, generation)) {
              return
            }
            await this.executeTask(task)
          }, intervalMs)
        } else {
          const scheduleNext = () => {
            this.scheduleLongTimeout(task, intervalMs, generation, async () => {
              await this.executeTask(task)
              if (this.isGenerationActive(task.name, generation)) {
                scheduleNext()
              }
            })
          }
          scheduleNext()
        }
        break
      }
      default:
        logger.error(`Invalid task mode: ${task.run.mode}`, undefined, 'TaskScheduler')
    }
  }

  public async executeTask(task: TaskListItem) {
    // 防止同一任务重叠执行
    if (this.runningTasks.has(task.name)) {
      logger.debug(`Task ${task.name} is already running, skipping`, 'TaskScheduler')
      return
    }

    this.runningTasks.add(task.name)
    try {
      const updatedTask = await runTask(task)
      this.tasks = this.tasks.map(t => (t.name === updatedTask.name ? updatedTask : t))

      // disposable 模式：任务完成后删除
      if (updatedTask.run.mode === 'disposable') {
        delTask(updatedTask.name)
      }
    } finally {
      this.runningTasks.delete(task.name)
    }
  }

  cancelTask(taskName: string) {
    this.scheduleGenerations.set(taskName, (this.scheduleGenerations.get(taskName) ?? 0) + 1)
    const matchingTasks = this.tasks.filter(t => t.name === taskName)
    for (const task of matchingTasks) {
      if (task.run.runId !== undefined) {
        window.clearInterval(task.run.runId)
        window.clearTimeout(task.run.runId)
        task.run.runId = undefined
      }
    }
    this.tasks = this.tasks.filter(t => t.name !== taskName)
  }
}

export { TaskScheduler }
