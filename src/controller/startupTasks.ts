import { nmConfig } from '../services/ConfigService'
import { rcloneInfo } from '../services/rclone'
import { normalizeMountPath } from '../repositories/mount/mountHelpers'
import { reupMountService } from '../services/storage/MountService'
import { reupStorage, searchStorage } from '../services/storage/StorageManager'
import { addOpenlistInRclone } from '../utils/openlist/openlist'
import { mountStorage } from './storage/mount/mount'
import { checkNotice } from './update/notice'
import { updateStorageInfoList } from './storage/allList'
import { startTaskScheduler } from './task/task'
import { hooks } from '../services/hook'
import { logger } from '../services/LoggerService'
import { t } from 'i18next'
import { Notification } from '@arco-design/web-react'
import { reupRcloneVersion, reupOpenlistVersion } from './versionCheck'

export async function runStartupTasksInBackground() {
  hooks.startup.storageInitDone = false
  hooks.startup.storageSyncing = true
  hooks.startup.storageInitFailed = false
  hooks.upStartup()

  const failedSteps = new Set<string>()
  const runStep = async (label: string, fn: () => Promise<unknown>) => {
    try {
      await fn()
      return true
    } catch (e) {
      logger.error(`[startup] ${label} failed`, e as Error, 'StartupTasks', { step: label })
      if (!failedSteps.has(label)) {
        failedSteps.add(label)
        Notification.warning({
          id: `startup_step_failed_${label.replace(/\s+/g, '_')}`,
          title: t('warning'),
          content: t('startup_task_failed', { step: label }),
        })
      }
      return false
    }
  }

  const refreshStoragesAndMounts = async () => {
    hooks.startup.storageSyncing = true
    hooks.upStartup()

    const providersReady = await runStep(
      'update storage providers',
      updateStorageInfoList
    )
    const storagesReady = await runStep('refresh storages', reupStorage)
    const bridgeReady = await runStep('connect OpenList to rclone', addOpenlistInRclone)
    const mountsReady = await runStep('refresh mounts', reupMountService)
    if (mountsReady) {
      await runStep('auto mount', () => restoreAutoMounts(bridgeReady))
    }

    const refreshOk = storagesReady && bridgeReady && mountsReady && providersReady
    hooks.startup.storageInitDone = refreshOk
    hooks.startup.storageSyncing = false
    hooks.startup.storageInitFailed = !refreshOk
    hooks.upStartup()
    if (refreshOk) failedSteps.clear()
  }

  hooks.retryStartupStorageSync = refreshStoragesAndMounts

  await Promise.allSettled([
    runStep('check notice', async () => {
      await checkNotice()
      hooks.upNotice()
    }),
    runStep('sync versions', async () => {
      await Promise.allSettled([reupRcloneVersion(), reupOpenlistVersion()])
    }),
  ])

  await refreshStoragesAndMounts()
  await runStep('start task scheduler', startTaskScheduler)
  await runStep('main startup hooks', main)
}

async function restoreAutoMounts(openlistReady: boolean) {
  for (const mount of nmConfig.mount.lists) {
    if (!mount.autoMount) continue
    const storage = searchStorage(mount.storageName)
    if (!storage || (storage.framework === 'openlist' && !openlistReady)) continue
    const target = normalizeMountPath(mount.mountPath)
    if (rcloneInfo.mountList.some(active => normalizeMountPath(active.mountPath) === target)) continue
    await mountStorage(mount)
  }
}

async function main() {
  if (window.location.pathname.includes('mount')) {
    Notification.success({
      id: 'install_success',
      title: t('success'),
      content: 'WinFsp ' + t('install_success'),
    })
  }
}
