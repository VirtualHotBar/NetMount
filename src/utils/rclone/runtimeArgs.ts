/**
 * 构建可选的 rclone 网络超时参数。
 * 未配置时不传参，保持 rclone 默认值（IO 空闲 5m、连接 1m）；
 * 显式配置 0 表示关闭该超时（rclone 语义）。
 */
function normalizeSeconds(value?: unknown): number | undefined {
  if (typeof value !== 'number') return undefined
  const seconds = value
  if (!Number.isFinite(seconds) || seconds < 0) return undefined
  if (seconds === 0) return 0
  return Math.min(3600, Math.max(1, Math.floor(seconds)))
}

function getRcloneNetworkArgs(ioTimeoutSec?: number, connectTimeoutSec?: number): string[] {
  const args: string[] = []
  const ioTimeout = normalizeSeconds(ioTimeoutSec)
  const connectTimeout = normalizeSeconds(connectTimeoutSec)

  if (ioTimeout !== undefined) {
    args.push(`--timeout=${ioTimeout}s`)
  }
  if (connectTimeout !== undefined) {
    args.push(`--contimeout=${connectTimeout}s`)
  }

  return args
}

export { getRcloneNetworkArgs, normalizeSeconds }
