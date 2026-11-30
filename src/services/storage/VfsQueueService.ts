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

async function getVfsQueue(fs: string): Promise<VfsQueueItem[]> {
  if (!fs) return []
  const res = (await rclone_api_post('/vfs/queue', { fs }, true)) as
    | VfsQueueResponse
    | undefined
  return res?.queue ?? []
}

async function getVfsUploadQueues(): Promise<VfsQueueGroup[]> {
  const mounts = rcloneInfo.mountList ?? []
  const groups: VfsQueueGroup[] = []

  for (const mount of mounts) {
    const items = await getVfsQueue(mount.storageName)
    if (items.length > 0) {
      groups.push({ fs: mount.storageName, items })
    }
  }

  return groups
}

async function expediteVfsUploads(groups: VfsQueueGroup[]): Promise<void> {
  const calls = groups.flatMap(group =>
    group.items.map(item =>
      rclone_api_post('/vfs/queue-set-expiry', {
        fs: group.fs,
        id: item.id,
        expiry: -1000000000,
      })
    )
  )
  await Promise.all(calls)
}

function summarizeVfsQueues(groups: VfsQueueGroup[]): VfsQueueSummary {
  const items = groups.flatMap(group => group.items)
  return {
    files: items.length,
    bytes: items.reduce((total, item) => total + (item.size || 0), 0),
    uploading: items.filter(item => item.uploading).length,
  }
}

export { getVfsQueue, getVfsUploadQueues, expediteVfsUploads, summarizeVfsQueues }
export type { VfsQueueGroup, VfsQueueSummary }
