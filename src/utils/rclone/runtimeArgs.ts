import { RCLONE_NETWORK_CONFIG } from '../../constants'

/**
 * 缩短 rclone 的网络空闲/连接超时，避免断网或高延迟时
 * Windows 资源管理器在挂载盘上无限等待。
 * 用户仍可通过额外的 rclone 参数覆盖。
 */
function getRcloneNetworkArgs(): string[] {
  return [
    `--timeout=${RCLONE_NETWORK_CONFIG.IO_TIMEOUT}`,
    `--contimeout=${RCLONE_NETWORK_CONFIG.CONNECT_TIMEOUT}`,
  ]
}

export { getRcloneNetworkArgs }
