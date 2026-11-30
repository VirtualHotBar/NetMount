// Rclone API Response Types

import { RcloneVersion } from './rcloneInfo'

/**
 * Async job response from rclone API
 * Returned when starting an async operation with _async: true
 */
interface AsyncJobResponse {
  jobid: number
}

/**
 * Job status response from rclone API
 * Returned when querying job status via /job/status
 */
interface JobStatusResponse {
  jobid: number
  finished: boolean
  success: boolean
  error?: string
  output?: unknown
}

/**
 * Rclone version response from rclone API
 * Returned when querying version via /core/version
 */
interface RcloneVersionResponse extends RcloneVersion {}

/**
 * Mount list response from rclone API
 * Returned when querying mount points via /mount/listmounts
 */
interface MountListResponse {
  mountPoints: Array<{
    mountPoint: string
    mountedOn: string
    fs: string
  }>
}

/**
 * Runtime type guard for AsyncJobResponse
 */
function isAsyncJobResponse(data: unknown): data is AsyncJobResponse {
  return (
    typeof data === 'object' &&
    data !== null &&
    'jobid' in data &&
    typeof (data as Record<string, unknown>).jobid === 'number'
  )
}

/**
 * Runtime type guard for JobStatusResponse
 */
function isJobStatusResponse(data: unknown): data is JobStatusResponse {
  return (
    typeof data === 'object' &&
    data !== null &&
    'jobid' in data &&
    typeof (data as Record<string, unknown>).jobid === 'number' &&
    'finished' in data &&
    typeof (data as Record<string, unknown>).finished === 'boolean' &&
    'success' in data &&
    typeof (data as Record<string, unknown>).success === 'boolean'
  )
}

/**
 * Runtime type guard for RcloneVersionResponse
 */
function isRcloneVersionResponse(data: unknown): data is RcloneVersionResponse {
  return (
    typeof data === 'object' &&
    data !== null &&
    'version' in data &&
    typeof (data as Record<string, unknown>).version === 'string' &&
    'os' in data &&
    typeof (data as Record<string, unknown>).os === 'string' &&
    'arch' in data &&
    typeof (data as Record<string, unknown>).arch === 'string'
  )
}

/**
 * Runtime type guard for MountListResponse
 */
function parseMountListResponse(data: unknown): MountListResponse | undefined {
  if (typeof data !== 'object' || data === null || !('mountPoints' in data)) {
    return undefined
  }
  if (!Array.isArray(data.mountPoints)) return undefined

  const mountPoints: MountListResponse['mountPoints'] = []
  for (const item of data.mountPoints) {
    if (typeof item !== 'object' || item === null) return undefined
    const fs = item.Fs ?? item.fs
    const mountPoint = item.MountPoint ?? item.mountPoint
    const mountedOn = item.MountedOn ?? item.mountedOn
    if (typeof fs !== 'string' || typeof mountPoint !== 'string' || typeof mountedOn !== 'string') {
      return undefined
    }
    mountPoints.push({ fs, mountPoint, mountedOn })
  }

  return { mountPoints }
}

export {
  isAsyncJobResponse,
  isJobStatusResponse,
  isRcloneVersionResponse,
  parseMountListResponse,
}

export type {
  AsyncJobResponse,
  JobStatusResponse,
  RcloneVersionResponse,
  MountListResponse,
}
