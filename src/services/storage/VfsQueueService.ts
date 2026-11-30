import { rcloneInfo } from '../rclone'
import { rclone_api_post } from '../../utils/rclone/request'
import type { VfsQueueItem, VfsQueueResponse } from '../../type/rclone/vfsQueue'

interface VfsQueueGroup {
  fs: string
  items: VfsQueueItem[]
}

interface VfsQueueSummary {
  files: number
  bytes: number
  uploading: number
}

interface VfsQueueResult {
  groups: VfsQueueGroup[]
  ambiguous: string[]
}

interface VfsExpediteResult {
  total: number
  failed: number
}

interface MountRef {
  storageName: string
}

async function getVfsQueue(fs: string): Promise<VfsQueueItem[]> {
  if (!fs) return []
  const res = (await rclone_api_post('/vfs/queue', { fs }, true)) as
    | VfsQueueResponse
    | undefined
  return res?.queue ?? []
}

/**
 * rclone 的 VFS 以 fs 名为键；同一存储挂载到多个路径时
 * getVFS 会报 "more than one VFS active"，无法用 fs 区分。
 */
function planQueueQueries(mounts: MountRef[]): { unique: string[]; ambiguous: string[] } {
  const counts = new Map<string, number>()
  for (const mount of mounts) {
    if (!mount.storageName) continue
    counts.set(mount.storageName, (counts.get(mount.storageName) || 0) + 1)
  }

  const unique: string[] = []
  const ambiguous: string[] = []
  for (const [fs, count] of counts) {
    if (count > 1) {
      ambiguous.push(fs)
    } else {
      unique.push(fs)
    }
  }
  return { unique, ambiguous }
}

async function getVfsUploadQueues(): Promise<VfsQueueResult> {
  const { unique, ambiguous } = planQueueQueries(rcloneInfo.mountList ?? [])
  const groups: VfsQueueGroup[] = []

  for (const fs of unique) {
    const items = await getVfsQueue(fs)
    if (items.length > 0) {
      groups.push({ fs, items })
    }
  }

  return { groups, ambiguous }
}

async function expediteVfsUploads(groups: VfsQueueGroup[]): Promise<VfsExpediteResult> {
  const targets = groups.flatMap(group => group.items.map(item => ({ fs: group.fs, item })))
  const results = await Promise.all(
    targets.map(target =>
      rclone_api_post(
        '/vfs/queue-set-expiry',
        {
          fs: target.fs,
          id: target.item.id,
          expiry: -1000000000,
        },
        true
      )
    )
  )

  return {
    total: targets.length,
    failed: results.filter(result => result === undefined).length,
  }
}

function summarizeVfsQueues(groups: VfsQueueGroup[]): VfsQueueSummary {
  const items = groups.flatMap(group => group.items)
  return {
    files: items.length,
    bytes: items.reduce((total, item) => total + (item.size || 0), 0),
    uploading: items.filter(item => item.uploading).length,
  }
}

export {
  getVfsQueue,
  getVfsUploadQueues,
  expediteVfsUploads,
  planQueueQueries,
  summarizeVfsQueues,
}
export type { VfsQueueGroup, VfsQueueSummary, VfsQueueResult, VfsExpediteResult }
