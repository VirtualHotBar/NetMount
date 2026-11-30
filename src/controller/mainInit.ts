import { listenWindow, window as appWindow } from './window'
import { nmConfig, readNmConfig, roConfig, runtimeEnv } from '../services/ConfigService'
import { setThemeMode } from './setting/setting'
import { isServiceMode } from './setting/setting'
import { setLocalized } from './language/localized'
import { startRclone } from '../utils/rclone/process'
import { startOpenlist } from '../utils/openlist/process'
import { startUpdateCont } from './stats/continue'
import { startComponentWatchdog } from './componentWatchdog'
import { runStartupTasksInBackground } from './startupTasks'
import { getOsInfo } from '../utils/tauri/osInfo'
import { defaultCacheDir } from '../utils/netmountPaths'
import { homeDir } from '@tauri-apps/api/path'
import { t } from 'i18next'
import { logger } from '../services/LoggerService'
import { cleanupTempFiles, startPeriodicCleanup } from '../utils/tempCleanup'
import { invoke } from '@tauri-apps/api/core'

type SetStartStrFn = (str: string) => void

interface AppPaths {
  dataDir: string
  cacheDir: string
  portable: boolean
}

async function initializeCache(): Promise<void> {
  const configured = nmConfig.settings.path.cacheDir
  const fallback = defaultCacheDir()
  runtimeEnv.path.activeCacheDir = configured || fallback
  try {
    await invoke('fs_make_dir', { path: runtimeEnv.path.activeCacheDir })
  } catch (error) {
    logger.warn('Configured cache directory unavailable', 'MainInit', {
      path: runtimeEnv.path.activeCacheDir,
      error,
    })
    if (!configured || configured === fallback) throw error
    runtimeEnv.path.activeCacheDir = fallback
    await invoke('fs_make_dir', { path: fallback })
  }
}

export async function init(setStartStr: SetStartStrFn) {
  setStartStr(t('init'))
  const [home, paths] = await Promise.all([homeDir(), invoke<AppPaths>('get_app_paths')])
  runtimeEnv.path.homeDir = home
  runtimeEnv.path.dataDir = paths.dataDir
  runtimeEnv.path.defaultCacheDir = paths.cacheDir
  runtimeEnv.portable = paths.portable
  listenWindow()

  await getOsInfo()

  setStartStr(t('read_config'))
  await readNmConfig()

  if (nmConfig.settings.language) {
    await setLocalized(nmConfig.settings.language)
  } else {
    const matchingLang = roConfig.options.setting.language.select.find(
      lang => lang.langCode === navigator.language.toLowerCase()
    )
    const defaultLang =
      roConfig.options.setting.language.select[roConfig.options.setting.language.defIndex]
    nmConfig.settings.language = matchingLang?.value || defaultLang?.value || 'en'
    await setLocalized(nmConfig.settings.language)
  }

  await initializeCache()

  setThemeMode(nmConfig.settings.themeMode)

  setStartStr(t('start_framework'))

  // 启动组件时使用独立的 try-catch，避免单个组件失败导致整个初始化失败
  const rcloneError = await startRclone().catch(e => {
    logger.error('Failed to start rclone', e instanceof Error ? e : new Error(String(e)))
    return e as Error
  })

  await startOpenlist().catch(e => {
    logger.error('Failed to start openlist', e instanceof Error ? e : new Error(String(e)))
  })

  startUpdateCont()

  startComponentWatchdog()
  runStartupTasksInBackground()

  // 启动后清理过期临时文件（非阻塞）
  cleanupTempFiles().catch(() => {
    // 清理失败不影响主流程
  })

  // 启动定期清理任务（每4小时清理过期缓存）
  startPeriodicCleanup()

  // 检查是否在服务模式下运行（--service 标志）
  const serviceMode = await isServiceMode().catch(() => false)

  if (!nmConfig.settings.startHide && !serviceMode) {
    await appWindow.show()
    await appWindow.setFocus()
  }

  // 如果核心组件启动失败，抛出让上层显示错误
  if (rcloneError instanceof Error) {
    throw new Error(`Rclone startup failed: ${rcloneError.message}`)
  }

  logger.info('Application initialization complete', 'MainInit')
}
