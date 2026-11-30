interface VfsQueueItem {
  name: string
  id: number
  size: number
  expiry: number
  tries: number
  delay: number
  uploading: boolean
}

interface VfsQueueResponse {
  queue?: VfsQueueItem[]
}

interface VfsDiskCacheStats {
  bytesUsed: number
  erroredFiles: number
  files: number
  outOfSpace: boolean
  uploadsInProgress: number
  uploadsQueued: number
}

interface VfsStatsResponse {
  fs: string
  diskCache?: VfsDiskCacheStats
  inUse?: number
}

export { VfsQueueItem, VfsQueueResponse, VfsDiskCacheStats, VfsStatsResponse }
