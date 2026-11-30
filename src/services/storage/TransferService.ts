import { rclone_api_post, rclone_api_exec_async } from '../../utils/rclone/request'
import { convertStoragePath, formatPathRclone, getFileName } from './StorageManager'

function destinationPath(directory: string, name: string): string {
  const base = formatPathRclone(directory)
  return [base, name].filter(Boolean).join('/')
}

async function transferFile(
  operation: '/operations/copyfile' | '/operations/movefile',
  storageName: string,
  path: string,
  destStorageName: string,
  destPath: string,
  pathF2f: boolean,
  newName?: string
) {
  const srcFs = convertStoragePath(storageName, undefined, undefined, undefined, true)
  const dstFs = convertStoragePath(destStorageName, undefined, undefined, undefined, true)
  const srcRemote = convertStoragePath(storageName, path, undefined, true)
  const fileName = newName || getFileName(formatPathRclone(path))
  const targetPath = pathF2f ? destPath : destinationPath(destPath, fileName)
  const dstRemote = convertStoragePath(destStorageName, targetPath, undefined, true)
  if (!srcFs || !dstFs || !srcRemote || !dstRemote || !fileName || !targetPath) {
    throw new Error('Invalid source or destination file path')
  }
  await rclone_api_post(operation, { srcFs, srcRemote, dstFs, dstRemote }, 'throw')
}

async function copyFile(
  storageName: string,
  path: string,
  destStorageName: string,
  destPath: string,
  pathF2f = false
) {
  await transferFile('/operations/copyfile', storageName, path, destStorageName, destPath, pathF2f)
}

async function moveFile(
  storageName: string,
  path: string,
  destStorageName: string,
  destPath: string,
  newName?: string,
  pathF2f = false
) {
  await transferFile('/operations/movefile', storageName, path, destStorageName, destPath, pathF2f, newName)
}

async function transferDir(
  operation: '/sync/copy' | '/sync/move',
  storageName: string,
  path: string,
  destStorageName: string,
  destPath: string,
  newName?: string,
  filterRules?: string[]
) {
  if (!storageName || !destStorageName) throw new Error('Source or destination storage name is empty')
  if (!path) throw new Error('Source path is empty')

  const name = newName || getFileName(formatPathRclone(path))
  const srcFs = convertStoragePath(storageName, path, true)
  const dstFs = convertStoragePath(destStorageName, destinationPath(destPath, name), true)
  if (!srcFs || !dstFs) throw new Error('Invalid source or destination path')
  const params = { srcFs, dstFs, ...filterParams(filterRules) }
  if (!(await rclone_api_exec_async(operation, params))) {
    throw new Error(`${operation === '/sync/copy' ? 'Copy' : 'Move'} directory failed: ${srcFs} -> ${dstFs}`)
  }
}

async function copyDir(
  storageName: string,
  path: string,
  destStorageName: string,
  destPath: string,
  filterRules?: string[]
) {
  await transferDir('/sync/copy', storageName, path, destStorageName, destPath, undefined, filterRules)
}

async function moveDir(
  storageName: string,
  path: string,
  destStorageName: string,
  destPath: string,
  newName?: string,
  filterRules?: string[]
) {
  await transferDir('/sync/move', storageName, path, destStorageName, destPath, newName, filterRules)
}

function filterParams(filterRules?: string[]) {
  return filterRules?.length ? { _filter: { FilterRule: filterRules } } : {}
}

async function sync(
  storageName: string,
  path: string,
  destStorageName: string,
  destPath: string,
  bisync?: boolean,
  resync?: boolean,
  filterRules?: string[]
) {
  if (!storageName || !destStorageName) throw new Error('Source or destination storage name is empty')
  if (!path || !destPath) throw new Error('Source or destination path is empty')

  const srcFs = convertStoragePath(storageName, path, true)
  const dstFs = convertStoragePath(destStorageName, destPath, true)
  if (!srcFs || !dstFs) throw new Error('Invalid source or destination path')

  const filter = filterParams(filterRules)
  if (bisync) {
    const params = {
      path1: srcFs,
      path2: dstFs,
      compare: 'size,checksum',
      ...(resync === true ? { resync: true } : {}),
      ...filter,
    }
    if (!(await rclone_api_exec_async('/sync/bisync', params))) {
      throw new Error(`Bidirectional sync failed: ${srcFs} <-> ${dstFs}`)
    }
  } else if (!(await rclone_api_exec_async('/sync/sync', { srcFs, dstFs, ...filter }))) {
    throw new Error(`Sync failed: ${srcFs} -> ${dstFs}`)
  }
}

export { copyFile, copyDir, moveFile, moveDir, sync }
