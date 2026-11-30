import { Message, Modal } from '@arco-design/web-react'
import { invoke } from '@tauri-apps/api/core'
import { relaunch } from '@tauri-apps/plugin-process'
import { open } from '@tauri-apps/plugin-shell'
import { check } from '@tauri-apps/plugin-updater'
import { t } from 'i18next'
import { logger } from '../../services/LoggerService'
import { saveNmConfig } from '../../services/ConfigService'
import { reupMountService } from '../../services/storage/MountService'
import { getVfsUploadQueues } from '../../services/storage/VfsQueueService'
import { rclone_api_post } from '../../utils/rclone/request'

const releasesUrl = 'https://github.com/VirtualHotBar/NetMount/releases'
let checking = false

async function hasActiveTransfers(): Promise<boolean> {
  await reupMountService(true)
  const [queues, stats] = await Promise.all([
    getVfsUploadQueues(),
    rclone_api_post('/core/stats', {}, 'throw', AbortSignal.timeout(5_000)),
  ])
  return !stats
    || (Array.isArray(stats.transferring) && stats.transferring.length > 0)
    || (Array.isArray(stats.checking) && stats.checking.length > 0)
    || queues.groups.some(group => group.items.length > 0)
    || queues.ambiguous.length > 0
    || queues.unavailable.length > 0
}

async function checkUpdate(silent = true): Promise<void> {
  if (checking) return
  checking = true
  try {
    const { portable } = await invoke<{ portable: boolean }>('get_app_paths')
    const update = await check({ timeout: 15_000 })
    if (!update) {
      if (!silent) Message.info(t('already_latest_version'))
      return
    }

    await new Promise<void>(resolve => {
      Modal.confirm({
        title: t('update_available'),
        content: `${t('latest_version')} ${update.version}`,
        okText: t(portable ? 'download_from_github' : 'download_and_install'),
        cancelText: t('later'),
        closable: false,
        maskClosable: false,
        onCancel: () => {
          void update.close().catch(() => undefined)
          resolve()
        },
        onOk: async () => {
          try {
            if (portable) {
              await open(`${releasesUrl}/latest`)
            } else {
              if (await hasActiveTransfers()) {
                Message.warning(t('update_wait_for_transfers'))
                return
              }
              await update.download()
              if (await hasActiveTransfers()) {
                Message.warning(t('update_wait_for_transfers'))
                return
              }
              await saveNmConfig()
              await update.install()
              await relaunch()
            }
          } catch (error) {
            logger.error('Update installation failed', error instanceof Error ? error : new Error(String(error)), 'Update')
            Message.error(t('update_failed'))
          } finally {
            await update.close().catch(() => undefined)
            resolve()
          }
        },
      })
    })
  } catch (error) {
    logger.error('Update check failed', error instanceof Error ? error : new Error(String(error)), 'Update')
    if (!silent) Message.error(t('check_update_failed'))
  } finally {
    checking = false
  }
}

export { checkUpdate }
