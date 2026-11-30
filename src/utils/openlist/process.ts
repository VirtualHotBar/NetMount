import { Child } from '@tauri-apps/plugin-shell'
import { formatPath, getAvailablePorts } from '../index'
import { openlistInfo } from '../../services/openlist'
import { useOpenlistStore } from '../../stores/useOpenlistStore'
import { nmConfig, osInfo } from '../../services/ConfigService'
import { logger } from '../../services/LoggerService'
import { LOCALHOST_URLS } from '../../constants'
import {
  ensureOpenlistWebdavPermissions,
  getOpenlistToken,
  modifyOpenlistConfig,
  setOpenlistPass,
} from './openlist'
import { openlist_api_ping } from './request'
import { addParams, openlistDataDir } from './paths'
import { activeCacheDir, openlistLogFile } from '../netmountPaths'
import { restartSidecar, startSidecarAndWait, stopSidecarGracefully } from '../sidecarService'
import { parseExtraCliArgs } from '../cliArgs'

async function startOpenlist(reuseEndpoint = false) {
  const { updateEndpoint, updateOpenlistConfig, updateProcess } = useOpenlistStore.getState()
  updateEndpoint({ auth: { token: '' } })
  updateOpenlistConfig({
    temp_dir: formatPath(activeCacheDir() + '/openlist/', osInfo.osType === 'windows'),
  })

  if (!reuseEndpoint || !openlistInfo.endpoint.url) {
    const port = (await getAvailablePorts(2))[1]
    if (!port) throw new Error('No available port for OpenList')
    updateOpenlistConfig({ scheme: { ...openlistInfo.openlistConfig.scheme, http_port: port } })
    updateEndpoint({ url: `${LOCALHOST_URLS.OPENLIST}:${port}` })
  }
  logger.info('OpenList will start on port', 'OpenList', { port: openlistInfo.openlistConfig.scheme?.http_port })
  logger.info('OpenList endpoint URL', 'OpenList', { url: openlistInfo.endpoint.url })

  // 先保存配置到文件
  await modifyOpenlistConfig()

  // 无条件重置 admin 密码，避免升级/迁移导致的密码不一致
  try {
    await setOpenlistPass(nmConfig.framework.openlist.password)
  } catch (e) {
    // 预启动阶段重置失败（例如 CLI 不可用），继续启动，稍后再尝试修复
    logger.warn('OpenList pre-start password reset failed, will retry after server starts', 'OpenList', { error: e })
  }

  const args: string[] = [
    'server',
    ...addParams(),
    ...parseExtraCliArgs(nmConfig.framework.openlist.extraArgs),
  ]

  // 使用 Rust 端启动 sidecar，确保由主进程创建
  // 传入数据目录作为工作目录，确保 openlist 能正确找到数据库文件
  const dataDir = openlistDataDir()
  let pid: number
  try {
    pid = await startSidecarAndWait({
      binary: 'binaries/openlist',
      name: 'openlist',
      args,
      readyCheck: openlist_api_ping,
      timeoutMs: 30_000,
      cwd: dataDir,
    })
  } catch (e) {
    logger.error('Failed to spawn OpenList', e as Error, 'OpenList')
    throw new Error(`Failed to spawn OpenList: ${e}`)
  }

  updateProcess({ child: { pid } as Child, log: '', logFile: openlistLogFile() })
  logger.info('openlist spawned from Rust', 'OpenList', { pid })

  try {
    // Reauthenticate after a restart. A successful HTTP ping does not imply a valid admin session.
    try {
      await getOpenlistToken()
    } catch {
      // On a new profile the admin account may only exist after server startup.
      await setOpenlistPass(nmConfig.framework.openlist.password)
      await getOpenlistToken()
    }
    await ensureOpenlistWebdavPermissions(nmConfig.framework.openlist.user)
    updateEndpoint({ auth: { token: '' } })
    await getOpenlistToken()
  } catch (error) {
    await stopOpenlist()
    throw error
  }
}

async function stopOpenlist() {
  await stopSidecarGracefully({
    binary: 'binaries/openlist',
    name: 'openlist',
  })
  const { updateProcess, updateEndpoint } = useOpenlistStore.getState()
  updateProcess({ child: undefined })
  updateEndpoint({ auth: { token: '' } })
}

async function restartOpenlist() {
  await restartSidecar(stopOpenlist, () => startOpenlist(true))
}

export { addParams, startOpenlist, stopOpenlist, openlistDataDir, restartOpenlist }
