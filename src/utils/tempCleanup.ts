import { invoke } from '@tauri-apps/api/core'
import { logger } from '../services/LoggerService'
import { netmountDataDir } from './netmountPaths'

let periodicCleanupTimer: ReturnType<typeof setInterval> | undefined
const PERIODIC_CLEANUP_INTERVAL_MS = 4 * 60 * 60 * 1000

// The rclone VFS owns cache eviction and may need dirty files after a restart.
export async function cleanupTempFiles(): Promise<void> {
  const logDir = netmountDataDir().replace(/[\\/]+$/, '') + '/log'
  try {
    if (!(await invoke<boolean>('fs_exist_dir', { path: logDir }))) return

    await invoke('run_sidecar_once', {
      name: 'binaries/rclone',
      args: ['delete', logDir, '--max-depth', '1', '--include', 'rclone.log.*', '--min-age', '168h'],
      timeoutMs: 30000,
    })
  } catch (error) {
    logger.debug('Rotated log cleanup failed', 'TempCleanup', { error: String(error) })
  }
}

export function startPeriodicCleanup(): void {
  stopPeriodicCleanup()
  periodicCleanupTimer = setInterval(() => {
    void cleanupTempFiles()
  }, PERIODIC_CLEANUP_INTERVAL_MS)
}

export function stopPeriodicCleanup(): void {
  if (periodicCleanupTimer !== undefined) {
    clearInterval(periodicCleanupTimer)
    periodicCleanupTimer = undefined
  }
}
