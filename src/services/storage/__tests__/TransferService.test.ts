/**
 * TransferService 单元测试
 */

import { describe, it, expect, vi, beforeEach } from 'vitest'
import {
  copyDir,
  copyFile,
  moveFile,
  moveDir,
  sync,
} from '../TransferService'

// Mock 依赖模块
vi.mock('../../../utils/rclone/request', () => ({
  rclone_api_post: vi.fn(),
  rclone_api_exec_async: vi.fn(),
}))

vi.mock('../StorageManager', () => ({
  convertStoragePath: (name: string, path?: string, _isDir?: boolean, noStorageName?: boolean, onlyStorageName?: boolean) => {
    if (!name) return ''
    return `${noStorageName ? '' : `${name}:`}${onlyStorageName ? '' : path?.replace(/^\//, '') ?? ''}`
  },
  formatPathRclone: (path: string) => path.replace(/^\/|\/$/g, ''),
  getFileName: (path: string) => path.split('/').pop() || '',
}))

describe('TransferService', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  describe('file transfers', () => {
    it('joins destination folder and source filename with a slash', async () => {
      const { rclone_api_post } = await import('../../../utils/rclone/request')
      await copyFile('src', '/files/photo.jpg', 'dst', '/pictures')
      expect(rclone_api_post).toHaveBeenCalledWith('/operations/copyfile', {
        srcFs: 'src:', srcRemote: 'files/photo.jpg', dstFs: 'dst:', dstRemote: 'pictures/photo.jpg',
      }, 'throw')
    })

    it('uses the exact file target for file-to-file moves', async () => {
      const { rclone_api_post } = await import('../../../utils/rclone/request')
      await moveFile('src', '/files/photo.jpg', 'dst', '/pictures/renamed.jpg', undefined, true)
      expect(rclone_api_post).toHaveBeenCalledWith('/operations/movefile', {
        srcFs: 'src:', srcRemote: 'files/photo.jpg', dstFs: 'dst:', dstRemote: 'pictures/renamed.jpg',
      }, 'throw')
    })

    it('propagates an upload failure', async () => {
      const { rclone_api_post } = await import('../../../utils/rclone/request')
      vi.mocked(rclone_api_post).mockRejectedValueOnce(new Error('Permission denied'))
      await expect(copyFile('src', '/file', 'dst', '/dir')).rejects.toThrow('Permission denied')
    })
  })

  describe('copyDir', () => {
    it('should copy directory successfully', async () => {
      const { rclone_api_exec_async } = await import('../../../utils/rclone/request')
      vi.mocked(rclone_api_exec_async).mockResolvedValueOnce(true)

      await copyDir('src-storage', '/source-folder', 'dst-storage', '/dest-folder', ['- *.tmp'])

      expect(rclone_api_exec_async).toHaveBeenCalledWith('/sync/copy', {
        srcFs: 'src-storage:source-folder', dstFs: 'dst-storage:dest-folder/source-folder',
        _filter: { FilterRule: ['- *.tmp'] },
      })
    })

    it('should throw error when storage name is empty', async () => {
      await expect(copyDir('', '/folder', 'dst', '/folder')).rejects.toThrow('Source or destination storage name is empty')
    })

    it('should throw error when path is empty', async () => {
      await expect(copyDir('src', '', 'dst', '/folder')).rejects.toThrow('Source path is empty')
    })

    it('should throw error when copy fails', async () => {
      const { rclone_api_exec_async } = await import('../../../utils/rclone/request')
      vi.mocked(rclone_api_exec_async).mockResolvedValueOnce(false)

      await expect(copyDir('src', '/folder', 'dst', '/folder')).rejects.toThrow('Copy directory failed')
    })
  })

  describe('moveDir', () => {
    it('should move directory successfully', async () => {
      const { rclone_api_exec_async } = await import('../../../utils/rclone/request')
      vi.mocked(rclone_api_exec_async).mockResolvedValueOnce(true)

      await moveDir('src-storage', '/source-folder', 'dst-storage', '/dest-folder')

      expect(rclone_api_exec_async).toHaveBeenCalledWith('/sync/move', expect.any(Object))
    })

    it('should support renaming during move', async () => {
      const { rclone_api_exec_async } = await import('../../../utils/rclone/request')
      vi.mocked(rclone_api_exec_async).mockResolvedValueOnce(true)

      await moveDir('src', '/folder', 'dst', '/dest', 'new-name')

      expect(rclone_api_exec_async).toHaveBeenCalled()
    })

    it('should throw error when move fails', async () => {
      const { rclone_api_exec_async } = await import('../../../utils/rclone/request')
      vi.mocked(rclone_api_exec_async).mockResolvedValueOnce(false)

      await expect(moveDir('src', '/folder', 'dst', '/folder')).rejects.toThrow('Move directory failed')
    })
  })

  describe('sync', () => {
    it('should perform one-way sync', async () => {
      const { rclone_api_exec_async } = await import('../../../utils/rclone/request')
      vi.mocked(rclone_api_exec_async).mockResolvedValueOnce(true)

      await sync('src', '/folder1', 'dst', '/folder2')

      expect(rclone_api_exec_async).toHaveBeenCalledWith('/sync/sync', expect.any(Object))
    })

    it('should perform bidirectional sync when bisync is true', async () => {
      const { rclone_api_exec_async } = await import('../../../utils/rclone/request')
      vi.mocked(rclone_api_exec_async).mockResolvedValueOnce(true)

      await sync('src', '/folder1', 'dst', '/folder2', true)

      expect(rclone_api_exec_async).toHaveBeenCalledWith('/sync/bisync', {
        path1: 'src:folder1', path2: 'dst:folder2', compare: 'size,checksum',
      })
    })

    it('should throw error when sync fails', async () => {
      const { rclone_api_exec_async } = await import('../../../utils/rclone/request')
      vi.mocked(rclone_api_exec_async).mockResolvedValueOnce(false)

      await expect(sync('src', '/folder1', 'dst', '/folder2')).rejects.toThrow('Sync failed')
    })

    it('should throw error for bidirectional sync failure', async () => {
      const { rclone_api_exec_async } = await import('../../../utils/rclone/request')
      vi.mocked(rclone_api_exec_async).mockResolvedValueOnce(false)

      await expect(sync('src', '/folder1', 'dst', '/folder2', true)).rejects.toThrow('Bidirectional sync failed')
      expect(rclone_api_exec_async).toHaveBeenCalledTimes(1)
    })
  })
})
