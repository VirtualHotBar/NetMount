import { invoke } from '@tauri-apps/api/core'
import { openlistDataDir } from './paths'
import { openlistInfo } from '../../services/openlist'
import { nmConfig } from '../../services/ConfigService'
import { rclone_api_post } from '../rclone/request'
import { mergeObjects } from '../index'
import { openlist_api_get, openlist_api_post } from './request'
import { logger } from '../../services/LoggerService'
import { getOpenlistToken, setOpenlistPass } from './openlistAuth'

type OpenlistConfig = typeof openlistInfo.openlistConfig
type OpenlistConfigPartial = Partial<OpenlistConfig>

function joinDir(baseDir: string, child: string): string {
  if (!baseDir) return child
  const normalizedBase = baseDir.endsWith('/') ? baseDir : `${baseDir}/`
  const normalizedChild = child.startsWith('/') ? child.slice(1) : child
  return `${normalizedBase}${normalizedChild}`
}

function isAbsolutePath(path: string): boolean {
  if (!path) return false
  // unix abs: /foo, windows drive: C:/foo or C:\foo, UNC: \\server\share or //server/share
  return (
    path.startsWith('/') ||
    path.startsWith('\\\\') ||
    path.startsWith('//') ||
    (path.length > 1 && path[1] === ':')
  )
}

type OpenlistUser = {
  id: number
  username: string
  base_path?: string
  role?: number
  permission?: number
  disabled?: boolean
  sso_id?: string
}

const WEB_DAV_READ = 256
const WEB_DAV_MANAGE = 512

async function ensureOpenlistWebdavPermissions(username: string): Promise<void> {
  try {
    const res = await openlist_api_get('/api/admin/user/list')
    const resData = res.data as { content?: OpenlistUser[] } | undefined
    const list = resData?.content || []
    const user = list.find(u => u?.username === username)
    if (!user) {
      logger.warn('ensureOpenlistWebdavPermissions: user not found', 'OpenlistUtils', { username })
      return
    }

    const current = typeof user.permission === 'number' ? user.permission : 0
    const required = WEB_DAV_READ | WEB_DAV_MANAGE
    if ((current & required) === required) {
      return
    }

    const nextPermission = current | required
    const updateBody: OpenlistUser & { permission: number } = {
      id: user.id,
      username: user.username,
      base_path: user.base_path ?? '/',
      role: user.role ?? 0,
      permission: nextPermission,
      disabled: user.disabled ?? false,
      sso_id: user.sso_id ?? '',
    }

    const updateRes = await openlist_api_post('/api/admin/user/update', updateBody)
    if (updateRes.code !== 200) {
      logger.warn('ensureOpenlistWebdavPermissions: update failed', 'OpenlistUtils', { updateRes })
      return
    }

    logger.info('OpenList WebDAV permissions enabled', 'OpenlistUtils', { username, permission: nextPermission })
  } catch (e) {
    logger.warn('ensureOpenlistWebdavPermissions: failed', 'OpenlistUtils', { error: e })
  }
}

async function modifyOpenlistConfig(
  rewriteData: OpenlistConfigPartial = openlistInfo.openlistConfig
) {
  const dataDir = openlistDataDir()
  const configPath = joinDir(dataDir, 'config.json')

  // 确保数据目录及子目录存在
  try {
    await invoke('fs_make_dir', { path: dataDir })
    await invoke('fs_make_dir', { path: joinDir(dataDir, 'data') })
    await invoke('fs_make_dir', { path: joinDir(dataDir, 'log') })
    await invoke('fs_make_dir', { path: joinDir(dataDir, 'bleve') })
  } catch (e) {
    // 目录可能已存在
  }

  let oldOpenlistConfig: Record<string, unknown> = {}
  try {
    oldOpenlistConfig = (await invoke('read_json_file', { path: configPath })) as Record<
      string,
      unknown
    >
  } catch (e) {
    logger.info('OpenList config file not found or corrupted, using empty config', 'OpenlistUtils', { error: e })
  }

  // 合并配置 - 使用类型安全的合并方式
  const newOpenlistConfig: OpenlistConfig = mergeObjects(
    oldOpenlistConfig as OpenlistConfig,
    rewriteData
  )

  // 将绝对路径转换为相对路径（基于数据目录）
  const toRelativePath = (absolutePath: string) => {
    if (!absolutePath) return absolutePath
    // 如果已经是相对路径，直接返回
    if (!isAbsolutePath(absolutePath)) {
      return absolutePath
    }
    // 将路径标准化为使用正斜杠
    const normalizedPath = absolutePath.replace(/\\/g, '/')
    let normalizedDataDir = dataDir.replace(/\\/g, '/')
    // 确保数据目录以斜杠结尾，避免错误匹配
    if (!normalizedDataDir.endsWith('/')) {
      normalizedDataDir += '/'
    }
    // 如果路径以数据目录开头，转换为相对路径
    if (normalizedPath.startsWith(normalizedDataDir)) {
      const relativePath = normalizedPath.substring(normalizedDataDir.length)
      return relativePath.startsWith('/') ? relativePath.substring(1) : relativePath
    }
    return absolutePath
  }

  // 转换数据库路径为相对路径
  if (newOpenlistConfig.database?.db_file) {
    newOpenlistConfig.database = {
      ...newOpenlistConfig.database,
      db_file: toRelativePath(newOpenlistConfig.database.db_file),
    }
  }

  // 转换日志路径为相对路径
  if (newOpenlistConfig.log?.name) {
    newOpenlistConfig.log = {
      ...newOpenlistConfig.log,
      name: toRelativePath(newOpenlistConfig.log.name),
    }
  }

  // 转换 bleve 目录路径为相对路径
  if (newOpenlistConfig.bleve_dir) {
    newOpenlistConfig.bleve_dir = toRelativePath(newOpenlistConfig.bleve_dir)
  }

  // 转换 temp_dir 为相对路径
  if (newOpenlistConfig.temp_dir) {
    newOpenlistConfig.temp_dir = toRelativePath(newOpenlistConfig.temp_dir)
  }

  await invoke('write_json_file', { configData: newOpenlistConfig, path: configPath })
}

async function addOpenlistInRclone() {
  if (!openlistInfo.endpoint.auth.token) throw new Error('OpenList has not authenticated')

  const name = openlistInfo.markInRclone
  const { user, password } = nmConfig.framework.openlist
  const remotes = await rclone_api_post('/config/listremotes', {}, 'throw')
  const exists = Array.isArray(remotes?.remotes) && remotes.remotes.includes(name)
  await rclone_api_post(exists ? '/config/update' : '/config/create', {
    name,
    ...(exists ? {} : { type: 'webdav' }),
    parameters: {
      url: openlistInfo.endpoint.url + '/dav',
      vendor: 'other',
      user,
      pass: password,
    },
    opt: { obscure: true },
  }, 'throw')
}

export {
  getOpenlistToken,
  modifyOpenlistConfig,
  setOpenlistPass,
  addOpenlistInRclone,
  ensureOpenlistWebdavPermissions,
}
