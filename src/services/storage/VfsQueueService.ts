import { rcloneInfo } from '../rclone'
import { rclone_api_post } from '../../utils/rclone/request'
import type { VfsQueueItem } from '../../type/rclone/vfsQueue'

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
  unavailable: string[]
}

interface VfsExpediteResult {
  total: number
  failed: number
}

const QUEUE_REQUEST_TIMEOUT_MS = 5000

async function requestVfs(path: string, body: object) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), QUEUE_REQUEST_TIMEOUT_MS)
  try {
    return await rclone_api_post(path, body, 'throw', controller.signal)
  } finally {
    clearTimeout(timer)
  }
}

async function getVfsQueue(fs: string): Promise<VfsQueueItem[]> {
  const response = await requestVfs('/vfs/queue', { fs })
  if (!response) throw new Error('No VFS upload queue response')
  const queue = response.queue
  if (queue === undefined) return [] // rclone omits it when VFS caching is disabled.
  if (!Array.isArray(queue)) throw new Error('Invalid VFS upload queue response')
  return queue
}

async function getVfsUploadQueues(): Promise<VfsQueueResult> {
  const storages = [...new Set(rcloneInfo.mountList.map(mount => mount.storageName).filter(Boolean))]
  // Identical VFS options can share a VFS across multiple mounts. Query once per fs
  // and trust rclone to distinguish a usable queue from several actual VFS instances.
  const results = await Promise.allSettled(storages.map(getVfsQueue))
  const data: VfsQueueResult = { groups: [], ambiguous: [], unavailable: [] }
  for (const [index, result] of results.entries()) {
    const fs = storages[index]!
    if (result.status === 'fulfilled') {
      if (result.value.length) data.groups.push({ fs, items: result.value })
    } else if (String(result.reason).includes('more than one VFS active with name')) {
      data.ambiguous.push(fs)
    } else {
      data.unavailable.push(fs)
    }
  }
  return data
}

async function expediteVfsUploads(groups: VfsQueueGroup[]): Promise<VfsExpediteResult> {
  const targets = groups.flatMap(group => group.items
    .filter(item => !item.uploading)
    .map(item => ({ fs: group.fs, id: item.id })))
  let failed = 0
  const pending = targets.values()

  await Promise.all(Array.from({ length: Math.min(4, targets.length) }, async () => {
    for (const target of pending) {
      try {
        await requestVfs('/vfs/queue-set-expiry', { ...target, expiry: -1000000000 })
      } catch {
        failed++
      }
    }
  }))

  return { total: targets.length, failed }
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
  summarizeVfsQueues,
}
export type { VfsQueueGroup, VfsQueueSummary, VfsQueueResult, VfsExpediteResult }
