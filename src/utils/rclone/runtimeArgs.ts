/**
 * 构建可选的 rclone 网络超时参数。
 * 未配置时不传参，保持 rclone 默认值（IO 空闲 5m、连接 1m）。
 */
function getRcloneNetworkArgs(ioTimeoutSec?: number, connectTimeoutSec?: number): string[] {
  const args: string[] = []

  if (ioTimeoutSec && ioTimeoutSec > 0) {
    args.push(`--timeout=${ioTimeoutSec}s`)
  }
  if (connectTimeoutSec && connectTimeoutSec > 0) {
    args.push(`--contimeout=${connectTimeoutSec}s`)
  }

  return args
}

export { getRcloneNetworkArgs }
