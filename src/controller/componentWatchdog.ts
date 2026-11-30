import { WATCHDOG_CONFIG } from '../constants'
import { rcloneInfo } from '../services/rclone'
import { openlistInfo } from '../services/openlist'
import { rclone_api_noop } from '../utils/rclone/request'
import { openlist_api_ping } from '../utils/openlist/request'
import { restartRclone } from '../utils/rclone/process'
import { restartOpenlist } from '../utils/openlist/process'
import { Notification } from '@arco-design/web-react'
import { t } from 'i18next'
import { logger } from '../services/LoggerService'
import { nmConfig } from '../services/ConfigService'
import { addOpenlistInRclone } from '../utils/openlist/openlist'
import { openlistProvidersReady, refreshOpenlistProviders } from './storage/allList'
import { reupStorage } from '../services/storage/StorageManager'

let componentWatchdogTimer: number | undefined
let componentWatchdogStopping = false
let activeCheck: Promise<void> | undefined

export function startComponentWatchdog() {
  componentWatchdogStopping = false
  if (componentWatchdogTimer) {
    clearInterval(componentWatchdogTimer)
    componentWatchdogTimer = undefined
  }

  let rcloneFailCount = 0
  let openlistFailCount = 0
  let rcloneCooldownUntil = 0
  let openlistCooldownUntil = 0

  const { COOLDOWN_MS, INTERVAL_MS, FAIL_THRESHOLD } = WATCHDOG_CONFIG

  const check = async () => {
    if (componentWatchdogStopping) return
    const now = Date.now()

    if (rcloneInfo.process.child) {
      const ok = await rclone_api_noop()
      rcloneFailCount = ok ? 0 : rcloneFailCount + 1
      if (!ok && rcloneFailCount >= FAIL_THRESHOLD && now >= rcloneCooldownUntil) {
        rcloneCooldownUntil = now + COOLDOWN_MS
        rcloneFailCount = 0
        Notification.warning({
          id: 'rclone_auto_recover',
          title: t('transmit'),
          content: t('rclone_restarting'),
        })
        try {
          await restartRclone()
          Notification.success({
            id: 'rclone_auto_recover_ok',
            title: t('success'),
            content: t('rclone_restarted'),
          })
        } catch (e) {
          logger.error('restartRclone failed', e as Error, 'ComponentWatchdog')
        }
      }
    } else {
      rcloneFailCount = 0
    }

    if (componentWatchdogStopping) return
    const openlistHealthy = Boolean(openlistInfo.process.child && openlistInfo.endpoint.auth.token)
      && await openlist_api_ping()
    openlistFailCount = openlistHealthy ? 0 : openlistFailCount + 1

    if (componentWatchdogStopping || now < openlistCooldownUntil) return
    if (!openlistHealthy && openlistFailCount < FAIL_THRESHOLD) return
    if (openlistHealthy && openlistProvidersReady) return
    openlistCooldownUntil = now + COOLDOWN_MS
    try {
      if (!openlistHealthy) {
        openlistFailCount = 0
        Notification.warning({
          id: 'openlist_auto_recover',
          title: t('storage'),
          content: t('openlist_restarting'),
        })
        await restartOpenlist()
      }

      await addOpenlistInRclone()
      await refreshOpenlistProviders()
      await reupStorage()
      if (!openlistHealthy) {
        Notification.success({
          id: 'openlist_auto_recover_ok',
          title: t('success'),
          content: t('openlist_restarted'),
        })
      }
    } catch (error) {
      logger.error('OpenList recovery failed', error as Error, 'ComponentWatchdog')
    }
  }

  componentWatchdogTimer = window.setInterval(() => {
    if (!nmConfig.settings.autoRecoverComponents || activeCheck) return
    activeCheck = check().catch(error => {
      logger.error('Component health check failed', error as Error, 'ComponentWatchdog')
    }).finally(() => {
      activeCheck = undefined
    })
  }, INTERVAL_MS)
}

export async function pauseComponentWatchdog() {
  stopComponentWatchdog()
  await activeCheck
}

export function stopComponentWatchdog() {
  componentWatchdogStopping = true
  if (componentWatchdogTimer) {
    clearInterval(componentWatchdogTimer)
    componentWatchdogTimer = undefined
  }
}
