import { rclone_api_post } from '../../utils/rclone/request'
import { parseMountListResponse } from '../../type/rclone/api'
import { useMountStore } from '../../stores/mountStore'
import type { MountList } from '../../type/rclone/rcloneInfo'
import { hooks } from '../hook'
import { rcloneInfo } from '../rclone'

export async function reupMountService(noRefreshUI?: boolean) {
  const response = parseMountListResponse(await rclone_api_post('/mount/listmounts', {}, 'throw'))
  if (!response) throw new Error('Invalid mount list response format')

  const mounts: MountList[] = response.mountPoints.map(item => ({
    storageName: item.fs,
    mountPath: item.mountPoint,
    mountedTime: new Date(item.mountedOn),
  }))

  rcloneInfo.mountList = mounts
  useMountStore.getState().setMountList(mounts)
  if (!noRefreshUI) hooks.upMount()
}
